package security_test

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/pem"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/kodahq-cloud/api/internal/infrastructure/security"
	"github.com/zalando/go-keyring"
)

func TestKeyManager_EncryptDecryptPrivateKey(t *testing.T) {
	keyring.MockInit()
	km := security.NewKeyManager()

	pubKey, privKey, err := km.GenerateRSAKeyPair()
	if err != nil {
		t.Fatalf("expected RSA generation success, got %v", err)
	}

	password := "SecretPass123!"

	encryptedPrivKey, err := km.EncryptPrivateKey(privKey, password)
	if err != nil {
		t.Fatalf("expected EncryptPrivateKey success, got %v", err)
	}

	decryptedPrivKey, err := km.DecryptPrivateKey(encryptedPrivKey, password)
	if err != nil {
		t.Fatalf("expected DecryptPrivateKey success, got %v", err)
	}

	if decryptedPrivKey != privKey {
		t.Errorf("decrypted private key does not match original private key")
	}

	// Test wrong password decryption failure
	_, err = km.DecryptPrivateKey(encryptedPrivKey, "WrongPassword!")
	if err == nil {
		t.Error("expected decryption failure with wrong password, got nil error")
	}

	// Test ExtractPublicKeyFromPrivateKey
	extractedPub, err := km.ExtractPublicKeyFromPrivateKey(privKey)
	if err != nil {
		t.Fatalf("expected ExtractPublicKeyFromPrivateKey success, got %v", err)
	}
	if extractedPub != pubKey {
		t.Errorf("extracted public key does not match generated public key")
	}

	// Test PKCS8 extraction
	rsaKey, _ := rsa.GenerateKey(rand.Reader, 2048)
	pkcs8Bytes, _ := x509.MarshalPKCS8PrivateKey(rsaKey)
	pkcs8PEM := pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: pkcs8Bytes})
	extractedPKCS8, err := km.ExtractPublicKeyFromPrivateKey(string(pkcs8PEM))
	if err != nil || extractedPKCS8 == "" {
		t.Errorf("PKCS8 extraction failed: %v", err)
	}

	// Test Save & Get KeyPair in Keychain
	testEmail := "testkeyring@example.com"
	if err := km.SaveKeyPair(testEmail, pubKey, privKey); err != nil {
		t.Fatalf("failed to save keypair in keychain: %v", err)
	}

	gotPub, gotPriv, err := km.GetKeyPair(testEmail)
	if err != nil {
		t.Fatalf("failed to get keypair from keychain: %v", err)
	}

	if gotPub != pubKey || gotPriv != privKey {
		t.Errorf("retrieved keypair does not match saved keypair")
	}

	// Test GetOrGenerateKeyPair (Existing)
	existingPub, existingPriv, err := km.GetOrGenerateKeyPair(testEmail)
	if err != nil || existingPub != pubKey || existingPriv != privKey {
		t.Errorf("expected existing keypair, got pub=%s, priv=%s", existingPub, existingPriv)
	}

	// Test GetOrGenerateKeyPair (New)
	newPub, newPriv, err := km.GetOrGenerateKeyPair("newuser@example.com")
	if err != nil || newPub == "" || newPriv == "" {
		t.Fatalf("failed to generate new keypair: %v", err)
	}

	// Test DeleteKeyPair
	if err := km.DeleteKeyPair(testEmail); err != nil {
		t.Fatalf("failed to delete keypair: %v", err)
	}
}

func TestAESAndRSAHelpers(t *testing.T) {
	key := "12345678901234567890123456789012"
	plaintext := "Sensitive Project Name"

	// 1. EncryptAES and DecryptAES (v2 prefix, full key entropy without 32-byte truncation)
	enc, err := security.EncryptAES(plaintext, key)
	if err != nil {
		t.Fatalf("EncryptAES failed: %v", err)
	}
	if !strings.HasPrefix(enc, "v2:") {
		t.Errorf("expected v2: prefix on EncryptAES output, got %q", enc)
	}

	dec, err := security.DecryptAES(enc, key)
	if err != nil || dec != plaintext {
		t.Errorf("DecryptAES failed: expected '%s', got '%s', err: %v", plaintext, dec, err)
	}

	// Keys sharing the first 32 bytes but differing after byte 32 must not cross-decrypt
	longKey1 := strings.Repeat("a", 32) + "SUFFIX_ONE"
	longKey2 := strings.Repeat("a", 32) + "SUFFIX_TWO"
	encLong, err := security.EncryptAES(plaintext, longKey1)
	if err != nil {
		t.Fatalf("EncryptAES longKey1 failed: %v", err)
	}
	if _, err := security.DecryptAES(encLong, longKey2); err == nil {
		t.Error("expected DecryptAES to fail when key differs after byte 32")
	}

	// DecryptAES invalid base64
	_, err = security.DecryptAES("invalid-b64!", key)
	if err == nil {
		t.Error("expected error for invalid base64")
	}

	// DecryptAES short ciphertext
	_, err = security.DecryptAES("AAAA", key)
	if err == nil {
		t.Error("expected error for short ciphertext")
	}

	// 2. RSA DecryptWithPrivateKey
	pubPEM, privPEM, _ := security.GenerateRSAKeyPair()
	rawSecret := []byte("AES-256-DEK-RANDOM-BYTES-32-LEN")

	encSecret, err := security.EncryptWithPublicKey(rawSecret, pubPEM)
	if err != nil {
		t.Fatalf("EncryptWithPublicKey failed: %v", err)
	}

	decSecret, err := security.DecryptWithPrivateKey(encSecret, privPEM)
	if err != nil || !bytes.Equal(rawSecret, decSecret) {
		t.Errorf("DecryptWithPrivateKey failed: expected %v, got %v, err: %v", rawSecret, decSecret, err)
	}

	// RSA Error cases
	_, err = security.EncryptWithPublicKey(rawSecret, "invalid-pem")
	if err == nil {
		t.Error("expected error on invalid public key PEM")
	}

	_, err = security.DecryptWithPrivateKey(encSecret, "invalid-pem")
	if err == nil {
		t.Error("expected error on invalid private key PEM")
	}

	_, err = security.DecryptWithPrivateKey("invalid-b64!", privPEM)
	if err == nil {
		t.Error("expected error on invalid base64 private key decrypt")
	}
}

func TestKeyManager_EdgeCases(t *testing.T) {
	keyring.MockInit()
	km := security.NewKeyManager()

	// Empty email error
	if err := km.SaveKeyPair("", "pub", "priv"); err == nil {
		t.Error("expected error on empty email SaveKeyPair")
	}
	if err := km.DeleteKeyPair(""); err == nil {
		t.Error("expected error on empty email DeleteKeyPair")
	}
	if _, _, err := km.GetKeyPair(""); err == nil {
		t.Error("expected error on empty email GetKeyPair")
	}
	if _, _, err := km.GetOrGenerateKeyPair(""); err == nil {
		t.Error("expected error on empty email GetOrGenerateKeyPair")
	}

	// Extract from invalid PEM
	if _, err := km.ExtractPublicKeyFromPrivateKey("invalid-pem"); err == nil {
		t.Error("expected error extracting public key from invalid PEM")
	}

	// Decrypt invalid private key
	if _, err := km.DecryptPrivateKey("invalid-b64", "pass"); err == nil {
		t.Error("expected error decrypting invalid private key base64")
	}

	// GenerateRandomKey
	randBytes, err := security.GenerateRandomKey(32)
	if err != nil || len(randBytes) != 32 {
		t.Errorf("GenerateRandomKey failed: %v", err)
	}

	// AES with non-32-byte key (derives sha256)
	shortKey := "short"
	encShort, err := security.EncryptAES("Secret Data", shortKey)
	if err != nil {
		t.Errorf("EncryptAES short key failed: %v", err)
	}
	decShort, err := security.DecryptAES(encShort, shortKey)
	if err != nil || decShort != "Secret Data" {
		t.Errorf("DecryptAES short key failed: %v", err)
	}

	// PKCS8 private key decrypt
	rsaPriv, _ := rsa.GenerateKey(rand.Reader, 2048)
	pkcs8Data, _ := x509.MarshalPKCS8PrivateKey(rsaPriv)
	pkcs8PEMBlock := pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: pkcs8Data})

	pubPKCS8Bytes, _ := x509.MarshalPKIXPublicKey(&rsaPriv.PublicKey)
	pubPKCS8PEM := pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: pubPKCS8Bytes})

	encSecretPKCS8, err := security.EncryptWithPublicKey([]byte("TestSecret"), string(pubPKCS8PEM))
	if err != nil {
		t.Errorf("EncryptWithPublicKey PKCS8 failed: %v", err)
	}
	decSecretPKCS8, err := security.DecryptWithPrivateKey(encSecretPKCS8, string(pkcs8PEMBlock))
	if err != nil || string(decSecretPKCS8) != "TestSecret" {
		t.Errorf("DecryptWithPrivateKey PKCS8 failed: %v", err)
	}
}

func TestKeyManager_V2FormatAndLegacyDecryptAndNoDiskLeak(t *testing.T) {
	keyring.MockInit()
	t.Setenv("HOME", t.TempDir())
	km := security.NewKeyManager()

	pubKey, privKey, err := km.GenerateRSAKeyPair()
	if err != nil {
		t.Fatalf("GenerateRSAKeyPair failed: %v", err)
	}
	password := "StrongPass!2026"

	// 1. EncryptPrivateKey must use v2 PBKDF2 format
	encV2, err := km.EncryptPrivateKey(privKey, password)
	if err != nil {
		t.Fatalf("EncryptPrivateKey failed: %v", err)
	}
	if !strings.HasPrefix(encV2, "v2:") {
		t.Fatalf("expected v2: prefix on encrypted private key")
	}

	// 2. DecryptPrivateKey must still support legacy unsalted SHA-256 format
	legacyKey := sha256.Sum256([]byte(password))
	block, err := aes.NewCipher(legacyKey[:])
	if err != nil {
		t.Fatalf("aes.NewCipher failed: %v", err)
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		t.Fatalf("cipher.NewGCM failed: %v", err)
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		t.Fatalf("rand.Read failed: %v", err)
	}
	legacyCipher := base64.StdEncoding.EncodeToString(gcm.Seal(nonce, nonce, []byte(privKey), nil))
	decLegacy, err := km.DecryptPrivateKey(legacyCipher, password)
	if err != nil || decLegacy != privKey {
		t.Fatalf("expected legacy DecryptPrivateKey to succeed, got err=%v", err)
	}

	// 3. SaveKeyPair must not write plaintext private key to disk when keyring succeeds
	email := "secure-user@example.com"
	if err := km.SaveKeyPair(email, pubKey, privKey); err != nil {
		t.Fatalf("SaveKeyPair failed: %v", err)
	}
	h := sha256.Sum256([]byte(email))
	privPath := filepath.Join(os.Getenv("HOME"), ".koda-api", "keys", hex.EncodeToString(h[:16])+"_priv.pem")
	if _, err := os.Stat(privPath); !os.IsNotExist(err) {
		t.Fatalf("expected no plaintext private key file on disk when keyring succeeds, stat err=%v", err)
	}
}

func TestRecoveryCode_GenerateNormalizeEncryptDecrypt(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	km := security.NewKeyManager()
	_, privKey, err := km.GenerateRSAKeyPair()
	if err != nil {
		t.Fatalf("GenerateRSAKeyPair failed: %v", err)
	}

	code, err := km.GenerateRecoveryCode()
	if err != nil {
		t.Fatalf("GenerateRecoveryCode failed: %v", err)
	}
	if !strings.HasPrefix(code, "KODA-") {
		t.Fatalf("expected KODA- prefix, got %s", code)
	}

	// Normalization should handle lowercase and missing hyphens
	noHyphens := strings.ToLower(strings.ReplaceAll(code, "-", ""))
	norm1, err := security.NormalizeRecoveryCode(code)
	if err != nil {
		t.Fatalf("NormalizeRecoveryCode failed: %v", err)
	}
	norm2, err := security.NormalizeRecoveryCode(noHyphens)
	if err != nil {
		t.Fatalf("NormalizeRecoveryCode(lowercase) failed: %v", err)
	}
	if norm1 != norm2 {
		t.Fatalf("expected identical normalized codes, got %s vs %s", norm1, norm2)
	}

	// Typo should fail checksum
	tampered := code[:len(code)-1] + "Z"
	if tampered == code {
		tampered = code[:len(code)-1] + "A"
	}
	if _, err := security.NormalizeRecoveryCode(tampered); err == nil {
		t.Fatalf("expected checksum mismatch for tampered recovery code")
	}

	enc, err := km.EncryptPrivateKeyWithRecoveryCode(privKey, code)
	if err != nil {
		t.Fatalf("EncryptPrivateKeyWithRecoveryCode failed: %v", err)
	}
	if !strings.HasPrefix(enc, "v3:") {
		t.Fatalf("expected v3: prefix, got %s", enc)
	}

	dec, err := km.DecryptPrivateKeyWithRecoveryCode(enc, noHyphens)
	if err != nil || dec != privKey {
		t.Fatalf("DecryptPrivateKeyWithRecoveryCode failed: err=%v", err)
	}
}

func TestHybridPayload_EncryptDecrypt(t *testing.T) {
	pub, priv, err := security.GenerateRSAKeyPair()
	if err != nil {
		t.Fatalf("GenerateRSAKeyPair failed: %v", err)
	}
	secret := []byte(`{"private_key":"-----BEGIN RSA PRIVATE KEY-----\nLONG...\n-----END RSA PRIVATE KEY-----","recovery_code":"KODA-1234"}`)
	enc, err := security.EncryptHybridPayload(secret, pub)
	if err != nil {
		t.Fatalf("EncryptHybridPayload failed: %v", err)
	}
	dec, err := security.DecryptHybridPayload(enc, priv)
	if err != nil {
		t.Fatalf("DecryptHybridPayload failed: %v", err)
	}
	if string(dec) != string(secret) {
		t.Fatalf("payload mismatch: got %q", string(dec))
	}
}
