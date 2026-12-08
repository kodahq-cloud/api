package tlsconfig

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCertStore_EncryptsAtRestAndMatchesURL(t *testing.T) {
	dir := t.TempDir()
	storePath := filepath.Join(dir, "certs.json")
	store, err := NewCertStore(storePath)
	if err != nil {
		t.Fatalf("NewCertStore failed: %v", err)
	}

	certPEM, keyPEM := generateTestCertAndKey(t)
	view, err := store.Save(ClientCertificateInput{
		Name:       "Prod mTLS",
		Host:       "*.internal.local",
		Port:       "8443",
		CertPEM:    certPEM,
		KeyPEM:     keyPEM,
		Passphrase: "super-secret-passphrase",
		Enabled:    true,
	})
	if err != nil {
		t.Fatalf("Save failed: %v", err)
	}
	if !view.HasKey || !view.HasPassphrase {
		t.Fatalf("expected HasKey and HasPassphrase to be true: %+v", view)
	}

	rawBytes, err := os.ReadFile(storePath)
	if err != nil {
		t.Fatalf("read store file: %v", err)
	}
	rawStr := string(rawBytes)
	if strings.Contains(rawStr, keyPEM) || strings.Contains(rawStr, "super-secret-passphrase") {
		t.Fatal("private key or passphrase must NOT be stored in plaintext on disk")
	}

	c, k, p, ok := store.MatchForURL("https://api.internal.local:8443/v1/test")
	if !ok || c == "" || k != strings.TrimSpace(keyPEM) || p != "super-secret-passphrase" {
		t.Fatalf("expected MatchForURL to decrypt matching cert/key/passphrase (ok=%v)", ok)
	}

	if err := store.Toggle(view.ID); err != nil {
		t.Fatalf("Toggle failed: %v", err)
	}
	if _, _, _, ok := store.MatchForURL("https://api.internal.local:8443/v1/test"); ok {
		t.Fatal("expected disabled certificate not to match")
	}
}
