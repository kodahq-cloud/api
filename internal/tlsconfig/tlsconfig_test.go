package tlsconfig

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"math/big"
	"testing"
	"time"
)

func generateTestCertAndKey(t *testing.T) (string, string) {
	t.Helper()
	priv, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatalf("generate key: %v", err)
	}
	tmpl := x509.Certificate{
		SerialNumber: big.NewInt(1),
		Subject:      pkix.Name{CommonName: "test-client"},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(time.Hour),
		KeyUsage:     x509.KeyUsageDigitalSignature | x509.KeyUsageCertSign,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageClientAuth, x509.ExtKeyUsageServerAuth},
		IsCA:         true,
		BasicConstraintsValid: true,
	}
	der, err := x509.CreateCertificate(rand.Reader, &tmpl, &tmpl, &priv.PublicKey, priv)
	if err != nil {
		t.Fatalf("create cert: %v", err)
	}
	keyDER, err := x509.MarshalECPrivateKey(priv)
	if err != nil {
		t.Fatalf("marshal key: %v", err)
	}
	certPEM := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
	keyPEM := pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: keyDER})
	return string(certPEM), string(keyPEM)
}

func TestBuild_Defaults(t *testing.T) {
	cfg, err := Build(Options{})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if cfg.InsecureSkipVerify {
		t.Fatal("expected InsecureSkipVerify=false by default when VerifySSL is nil")
	}
}

func TestBuild_VerifySSLFalse(t *testing.T) {
	v := false
	cfg, err := Build(Options{VerifySSL: &v})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !cfg.InsecureSkipVerify {
		t.Fatal("expected InsecureSkipVerify=true when VerifySSL=false")
	}
}

func TestBuild_VerifySSLTrue(t *testing.T) {
	v := true
	cfg, err := Build(Options{VerifySSL: &v})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if cfg.InsecureSkipVerify {
		t.Fatal("expected InsecureSkipVerify=false when VerifySSL=true")
	}
}

func TestBuild_ValidMTLSAndCA(t *testing.T) {
	certPEM, keyPEM := generateTestCertAndKey(t)
	v := true
	cfg, err := Build(Options{
		VerifySSL:     &v,
		CACertPEM:     certPEM,
		ClientCertPEM: certPEM,
		ClientKeyPEM:  keyPEM,
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(cfg.Certificates) != 1 {
		t.Fatalf("expected 1 client certificate, got %d", len(cfg.Certificates))
	}
	if cfg.RootCAs == nil {
		t.Fatal("expected RootCAs to be populated")
	}
}

func TestBuild_MissingKeyError(t *testing.T) {
	certPEM, _ := generateTestCertAndKey(t)
	if _, err := Build(Options{ClientCertPEM: certPEM}); err == nil {
		t.Fatal("expected error when ClientKeyPEM is missing")
	}
}

func TestBuild_InvalidCACertError(t *testing.T) {
	if _, err := Build(Options{CACertPEM: "not-a-pem"}); err == nil {
		t.Fatal("expected error for invalid CA PEM")
	}
}
