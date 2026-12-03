package security_test

import (
	"bytes"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/pem"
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

	// 1. EncryptAES and DecryptAES
	enc, err := security.EncryptAES(plaintext, key)
	if err != nil {
		t.Fatalf("EncryptAES failed: %v", err)
	}

	dec, err := security.DecryptAES(enc, key)
	if err != nil || dec != plaintext {
		t.Errorf("DecryptAES failed: expected '%s', got '%s', err: %v", plaintext, dec, err)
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
