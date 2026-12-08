package security

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/rs/zerolog/log"
	"github.com/zalando/go-keyring"
)

type KeyManager interface {
	GenerateRSAKeyPair() (publicKeyPEM, privateKeyPEM string, err error)
	GetOrGenerateKeyPair(userEmail string) (publicKeyPEM, privateKeyPEM string, err error)
	SaveKeyPair(userEmail, publicKeyPEM, privateKeyPEM string) error
	GetKeyPair(userEmail string) (publicKeyPEM, privateKeyPEM string, err error)
	DeleteKeyPair(userEmail string) error
	ExtractPublicKeyFromPrivateKey(privateKeyPEM string) (string, error)
	GetAllPrivateKeys() ([]string, error)
	EncryptPrivateKey(privateKeyPEM, password string) (string, error)
	DecryptPrivateKey(encryptedPrivateKey, password string) (string, error)
}

type keyManager struct {
	serviceName string
}

func NewKeyManager() KeyManager {
	return &keyManager{
		serviceName: ServiceName,
	}
}

func (k *keyManager) GenerateRSAKeyPair() (string, string, error) {
	return GenerateRSAKeyPair()
}

func (k *keyManager) ExtractPublicKeyFromPrivateKey(privateKeyPEM string) (string, error) {
	block, _ := pem.Decode([]byte(strings.TrimSpace(privateKeyPEM)))
	if block == nil {
		return "", errors.New("failed to parse PEM block containing private key")
	}

	var privKey *rsa.PrivateKey
	var err error

	if block.Type == "RSA PRIVATE KEY" {
		privKey, err = x509.ParsePKCS1PrivateKey(block.Bytes)
		if err != nil {
			return "", fmt.Errorf("failed to parse PKCS1 private key: %w", err)
		}
	} else if block.Type == "PRIVATE KEY" {
		parsedKey, err := x509.ParsePKCS8PrivateKey(block.Bytes)
		if err != nil {
			return "", fmt.Errorf("failed to parse PKCS8 private key: %w", err)
		}
		var ok bool
		privKey, ok = parsedKey.(*rsa.PrivateKey)
		if !ok {
			return "", errors.New("not an RSA private key")
		}
	} else {
		return "", fmt.Errorf("unsupported key type: %s", block.Type)
	}

	pubBytes, err := x509.MarshalPKIXPublicKey(&privKey.PublicKey)
	if err != nil {
		return "", fmt.Errorf("failed to marshal public key: %w", err)
	}

	pubPEM := pem.EncodeToMemory(&pem.Block{
		Type:  "PUBLIC KEY",
		Bytes: pubBytes,
	})

	return string(pubPEM), nil
}

func getKeyDir() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	keyDir := filepath.Join(home, ".koda-api", "keys")
	if err := os.MkdirAll(keyDir, 0700); err != nil {
		return "", err
	}
	return keyDir, nil
}

func getEmailKeyFilePaths(userEmail string) (pubPath, privPath string, err error) {
	dir, err := getKeyDir()
	if err != nil {
		return "", "", err
	}
	h := sha256.Sum256([]byte(strings.ToLower(strings.TrimSpace(userEmail))))
	emailHex := hex.EncodeToString(h[:16])
	return filepath.Join(dir, emailHex+"_pub.pem"), filepath.Join(dir, emailHex+"_priv.pem"), nil
}

func loadOrCreateLocalKeystoreKey() (string, error) {
	dir, err := getKeyDir()
	if err != nil {
		return "", err
	}
	keyPath := filepath.Join(dir, ".keystore_key")
	if raw, err := os.ReadFile(keyPath); err == nil {
		if trimmed := strings.TrimSpace(string(raw)); trimmed != "" {
			return trimmed, nil
		}
	}
	keyBytes, err := GenerateRandomKey(32)
	if err != nil {
		return "", err
	}
	encoded := base64.StdEncoding.EncodeToString(keyBytes)
	if err := os.WriteFile(keyPath, []byte(encoded), 0600); err != nil {
		return "", err
	}
	return encoded, nil
}

func sealFallbackPrivateKey(privateKeyPEM string) (string, error) {
	sealingKey, err := loadOrCreateLocalKeystoreKey()
	if err != nil {
		return "", err
	}
	return EncryptAES(privateKeyPEM, sealingKey)
}

func unsealFallbackPrivateKey(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || strings.HasPrefix(trimmed, "-----BEGIN ") {
		return raw
	}
	sealingKey, err := loadOrCreateLocalKeystoreKey()
	if err != nil {
		return ""
	}
	dec, err := DecryptAES(trimmed, sealingKey)
	if err != nil {
		return ""
	}
	return dec
}

func (k *keyManager) SaveKeyPair(userEmail, publicKeyPEM, privateKeyPEM string) error {
	userEmail = strings.TrimSpace(strings.ToLower(userEmail))
	if userEmail == "" {
		return errors.New("email is required to save keypair")
	}

	pubKeyringSuccess := true
	if publicKeyPEM != "" {
		if err := keyring.Set(k.serviceName, userEmail+":rsa_public_key", publicKeyPEM); err != nil {
			log.Warn().Err(err).Str("email", userEmail).Msg("Failed to save public key to OS Keychain, using local keystore fallback")
			pubKeyringSuccess = false
		}
	}

	privKeyringSuccess := true
	if privateKeyPEM != "" {
		if err := keyring.Set(k.serviceName, userEmail+":rsa_private_key", privateKeyPEM); err != nil {
			log.Warn().Err(err).Str("email", userEmail).Msg("Failed to save private key to OS Keychain, using local keystore fallback")
			privKeyringSuccess = false
		}
	}

	// Only write encrypted private key to disk as a fallback when OS Keychain fails.
	pubFile, privFile, errPaths := getEmailKeyFilePaths(userEmail)
	if errPaths == nil {
		if publicKeyPEM != "" && !pubKeyringSuccess {
			_ = os.WriteFile(pubFile, []byte(publicKeyPEM), 0600)
		}
		if privateKeyPEM != "" {
			if privKeyringSuccess {
				_ = os.Remove(privFile)
			} else {
				sealedPriv, sealErr := sealFallbackPrivateKey(privateKeyPEM)
				if sealErr != nil {
					return fmt.Errorf("failed to encrypt fallback private key: %w", sealErr)
				}
				if err := os.WriteFile(privFile, []byte(sealedPriv), 0600); err != nil {
					return fmt.Errorf("failed to save private key to both Keychain and fallback file: %w", err)
				}
			}
		}
	} else if !privKeyringSuccess {
		return fmt.Errorf("failed to save private key to OS Keychain: %w", errPaths)
	}

	log.Info().Str("email", userEmail).Msg("RSA KeyPair successfully saved")
	return nil
}

func (k *keyManager) GetKeyPair(userEmail string) (string, string, error) {
	userEmail = strings.TrimSpace(strings.ToLower(userEmail))
	if userEmail == "" {
		return "", "", errors.New("email is required to get keypair")
	}

	pubKey, _ := keyring.Get(k.serviceName, userEmail+":rsa_public_key")
	privKey, errPriv := keyring.Get(k.serviceName, userEmail+":rsa_private_key")

	if errPriv != nil || privKey == "" {
		// Fallback to local keystore
		pubFile, privFile, errPaths := getEmailKeyFilePaths(userEmail)
		if errPaths == nil {
			if b, err := os.ReadFile(privFile); err == nil && len(b) > 0 {
				privKey = unsealFallbackPrivateKey(string(b))
			}
			if b, err := os.ReadFile(pubFile); err == nil && len(b) > 0 {
				pubKey = string(b)
			}
		}
	}

	if privKey == "" {
		return "", "", errors.New("no private key found in OS Keychain or local keystore for this email")
	}

	if pubKey == "" && privKey != "" {
		extractedPub, err := k.ExtractPublicKeyFromPrivateKey(privKey)
		if err == nil {
			pubKey = extractedPub
			_ = keyring.Set(k.serviceName, userEmail+":rsa_public_key", pubKey)
			if pubFile, _, errPaths := getEmailKeyFilePaths(userEmail); errPaths == nil {
				_ = os.WriteFile(pubFile, []byte(pubKey), 0600)
			}
		}
	}

	return pubKey, privKey, nil
}

func (k *keyManager) DeleteKeyPair(userEmail string) error {
	userEmail = strings.TrimSpace(strings.ToLower(userEmail))
	if userEmail == "" {
		return errors.New("email is required to delete keypair")
	}
	_ = keyring.Delete(k.serviceName, userEmail+":rsa_public_key")
	_ = keyring.Delete(k.serviceName, userEmail+":rsa_private_key")
	if pubFile, privFile, errPaths := getEmailKeyFilePaths(userEmail); errPaths == nil {
		_ = os.Remove(pubFile)
		_ = os.Remove(privFile)
	}
	log.Info().Str("email", userEmail).Msg("RSA KeyPair cleared from OS Keychain and local keystore")
	return nil
}

func (k *keyManager) GetAllPrivateKeys() ([]string, error) {
	dir, err := getKeyDir()
	if err != nil {
		return nil, err
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	var keys []string
	for _, entry := range entries {
		if !entry.IsDir() && strings.HasSuffix(entry.Name(), "_priv.pem") {
			content, err := os.ReadFile(filepath.Join(dir, entry.Name()))
			if err == nil && len(content) > 0 {
				if unsealed := unsealFallbackPrivateKey(string(content)); unsealed != "" {
					keys = append(keys, unsealed)
				}
			}
		}
	}
	return keys, nil
}

func (k *keyManager) GetOrGenerateKeyPair(userEmail string) (string, string, error) {
	pubPEM, privPEM, err := k.GetKeyPair(userEmail)
	if err == nil && pubPEM != "" && privPEM != "" {
		return pubPEM, privPEM, nil
	}

	newPubPEM, newPrivPEM, err := k.GenerateRSAKeyPair()
	if err != nil {
		return "", "", err
	}

	if err := k.SaveKeyPair(userEmail, newPubPEM, newPrivPEM); err != nil {
		return "", "", err
	}

	return newPubPEM, newPrivPEM, nil
}

const (
	privateKeyV2Prefix     = "v2:"
	privateKeySaltSize     = 16
	privateKeyPBKDF2Iters  = 600000
)

func deriveAESKeyLegacy(password string) []byte {
	hash := sha256.Sum256([]byte(password))
	return hash[:]
}

func (k *keyManager) EncryptPrivateKey(privateKeyPEM, password string) (string, error) {
	salt := make([]byte, privateKeySaltSize)
	if _, err := io.ReadFull(rand.Reader, salt); err != nil {
		return "", fmt.Errorf("failed to generate salt: %w", err)
	}

	key, err := pbkdf2.Key(sha256.New, password, salt, privateKeyPBKDF2Iters, 32)
	if err != nil {
		return "", fmt.Errorf("failed to derive encryption key: %w", err)
	}

	block, err := aes.NewCipher(key)
	if err != nil {
		return "", fmt.Errorf("failed to create cipher: %w", err)
	}

	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", fmt.Errorf("failed to create gcm: %w", err)
	}

	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", fmt.Errorf("failed to generate nonce: %w", err)
	}

	ciphertext := gcm.Seal(nil, nonce, []byte(privateKeyPEM), nil)
	payload := make([]byte, 0, len(salt)+len(nonce)+len(ciphertext))
	payload = append(payload, salt...)
	payload = append(payload, nonce...)
	payload = append(payload, ciphertext...)
	return privateKeyV2Prefix + base64.StdEncoding.EncodeToString(payload), nil
}

func (k *keyManager) DecryptPrivateKey(encryptedPrivateKey, password string) (string, error) {
	if strings.HasPrefix(encryptedPrivateKey, privateKeyV2Prefix) {
		data, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(encryptedPrivateKey, privateKeyV2Prefix))
		if err != nil {
			return "", fmt.Errorf("failed to decode base64 encrypted private key: %w", err)
		}
		if len(data) < privateKeySaltSize {
			return "", errors.New("ciphertext too short")
		}
		salt := data[:privateKeySaltSize]
		rest := data[privateKeySaltSize:]

		key, err := pbkdf2.Key(sha256.New, password, salt, privateKeyPBKDF2Iters, 32)
		if err != nil {
			return "", fmt.Errorf("failed to derive decryption key: %w", err)
		}
		return decryptGCMWithKey(rest, key)
	}

	// Legacy unsalted SHA-256 format fallback for existing accounts
	data, err := base64.StdEncoding.DecodeString(encryptedPrivateKey)
	if err != nil {
		return "", fmt.Errorf("failed to decode base64 encrypted private key: %w", err)
	}

	key := deriveAESKeyLegacy(password)
	return decryptGCMWithKey(data, key)
}

func decryptGCMWithKey(data, key []byte) (string, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", fmt.Errorf("failed to create cipher: %w", err)
	}

	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", fmt.Errorf("failed to create gcm: %w", err)
	}

	nonceSize := gcm.NonceSize()
	if len(data) < nonceSize {
		return "", errors.New("ciphertext too short")
	}

	nonce, ciphertext := data[:nonceSize], data[nonceSize:]
	plaintext, err := gcm.Open(nil, nonce, ciphertext, nil)
	if err != nil {
		return "", fmt.Errorf("failed to decrypt private key: %w", err)
	}

	return string(plaintext), nil
}

const aesV2Prefix = "v2:"

// deriveAESKeyV2 derives a full 256-bit key without truncating long keys or zero-padding short keys.
func deriveAESKeyV2(key string) []byte {
	sum := sha256.Sum256([]byte(key))
	return sum[:]
}

// getAESKeyLegacy preserves the historical slice/zero-pad key derivation for decrypting pre-v2 ciphertexts.
func getAESKeyLegacy(key string) []byte {
	k := []byte(key)
	if len(k) >= 32 {
		return k[:32]
	}
	padded := make([]byte, 32)
	copy(padded, k)
	return padded
}

// EncryptAES encrypts plaintext using AES-256-GCM and returns a versioned base64 encoded string.
func EncryptAES(plaintext string, key string) (string, error) {
	block, err := aes.NewCipher(deriveAESKeyV2(key))
	if err != nil {
		return "", fmt.Errorf("failed to create aes cipher: %w", err)
	}

	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", fmt.Errorf("failed to create gcm: %w", err)
	}

	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", fmt.Errorf("failed to generate nonce: %w", err)
	}

	ciphertext := gcm.Seal(nonce, nonce, []byte(plaintext), nil)
	return aesV2Prefix + base64.StdEncoding.EncodeToString(ciphertext), nil
}

// DecryptAES decrypts a base64 encoded AES-256-GCM ciphertext string.
func DecryptAES(encryptedText string, key string) (string, error) {
	var derivedKey []byte
	encoded := encryptedText
	if strings.HasPrefix(encryptedText, aesV2Prefix) {
		encoded = strings.TrimPrefix(encryptedText, aesV2Prefix)
		derivedKey = deriveAESKeyV2(key)
	} else {
		derivedKey = getAESKeyLegacy(key)
	}

	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return "", fmt.Errorf("failed to decode base64 ciphertext: %w", err)
	}

	return decryptGCMWithKey(data, derivedKey)
}

// GenerateRSAKeyPair generates a 2048-bit RSA key pair in PEM format.
func GenerateRSAKeyPair() (publicKeyPEM, privateKeyPEM string, err error) {
	privateKey, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		return "", "", fmt.Errorf("failed to generate rsa private key: %w", err)
	}

	privBytes := x509.MarshalPKCS1PrivateKey(privateKey)
	privPEM := pem.EncodeToMemory(&pem.Block{
		Type:  "RSA PRIVATE KEY",
		Bytes: privBytes,
	})

	pubBytes, err := x509.MarshalPKIXPublicKey(&privateKey.PublicKey)
	if err != nil {
		return "", "", fmt.Errorf("failed to marshal rsa public key: %w", err)
	}

	pubPEM := pem.EncodeToMemory(&pem.Block{
		Type:  "PUBLIC KEY",
		Bytes: pubBytes,
	})

	return string(pubPEM), string(privPEM), nil
}

// EncryptWithPublicKey encrypts raw data using an RSA public key (PEM formatted) with RSA-OAEP SHA-256 and returns base64 string.
func EncryptWithPublicKey(data []byte, publicKeyPEM string) (string, error) {
	block, _ := pem.Decode([]byte(publicKeyPEM))
	if block == nil {
		return "", errors.New("failed to parse PEM block containing public key")
	}

	pubInterface, err := x509.ParsePKIXPublicKey(block.Bytes)
	if err != nil {
		return "", fmt.Errorf("failed to parse public key: %w", err)
	}

	pub, ok := pubInterface.(*rsa.PublicKey)
	if !ok {
		return "", errors.New("not an RSA public key")
	}

	ciphertext, err := rsa.EncryptOAEP(sha256.New(), rand.Reader, pub, data, nil)
	if err != nil {
		return "", fmt.Errorf("failed to encrypt with rsa public key: %w", err)
	}

	return base64.StdEncoding.EncodeToString(ciphertext), nil
}

// DecryptWithPrivateKey decrypts base64 encoded ciphertext using an RSA private key (PEM formatted) with RSA-OAEP SHA-256.
func DecryptWithPrivateKey(ciphertextBase64 string, privateKeyPEM string) ([]byte, error) {
	data, err := base64.StdEncoding.DecodeString(ciphertextBase64)
	if err != nil {
		return nil, fmt.Errorf("failed to decode base64: %w", err)
	}

	block, _ := pem.Decode([]byte(privateKeyPEM))
	if block == nil {
		return nil, errors.New("failed to parse PEM block containing private key")
	}

	priv, err := x509.ParsePKCS1PrivateKey(block.Bytes)
	if err != nil {
		// Try PKCS8
		parsedKey, err2 := x509.ParsePKCS8PrivateKey(block.Bytes)
		if err2 != nil {
			return nil, fmt.Errorf("failed to parse private key: %w", err)
		}
		var ok bool
		priv, ok = parsedKey.(*rsa.PrivateKey)
		if !ok {
			return nil, errors.New("not an RSA private key")
		}
	}

	plaintext, err := rsa.DecryptOAEP(sha256.New(), rand.Reader, priv, data, nil)
	if err != nil {
		return nil, fmt.Errorf("failed to decrypt with rsa private key: %w", err)
	}

	return plaintext, nil
}

// GenerateRandomKey generates cryptographically secure random bytes of specified length
func GenerateRandomKey(size int) ([]byte, error) {
	bytes := make([]byte, size)
	if _, err := io.ReadFull(rand.Reader, bytes); err != nil {
		return nil, fmt.Errorf("failed to generate random key: %w", err)
	}
	return bytes, nil
}
