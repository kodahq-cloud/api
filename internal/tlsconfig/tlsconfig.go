package tlsconfig

import (
	"crypto/tls"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"fmt"
	"strings"
)

// Options configures TLS verification, custom CA, and mTLS client certificates.
type Options struct {
	VerifySSL            *bool
	CACertPEM            string
	ClientCertPEM        string
	ClientKeyPEM         string
	ClientCertPassphrase string
}

// Build constructs a *tls.Config from the provided options.
func Build(opts Options) (*tls.Config, error) {
	insecureSkipVerify := false
	if opts.VerifySSL != nil {
		insecureSkipVerify = !*opts.VerifySSL
	}

	cfg := &tls.Config{
		InsecureSkipVerify: insecureSkipVerify,
	}

	if caPEM := strings.TrimSpace(opts.CACertPEM); caPEM != "" {
		pool, err := x509.SystemCertPool()
		if err != nil || pool == nil {
			pool = x509.NewCertPool()
		}
		if !pool.AppendCertsFromPEM([]byte(caPEM)) {
			return nil, errors.New("failed to parse custom CA certificate PEM")
		}
		cfg.RootCAs = pool
	}

	certPEM := strings.TrimSpace(opts.ClientCertPEM)
	keyPEM := strings.TrimSpace(opts.ClientKeyPEM)
	if certPEM != "" || keyPEM != "" {
		if certPEM == "" || keyPEM == "" {
			return nil, errors.New("both client certificate PEM and private key PEM are required for mTLS")
		}
		decryptedKey, err := decryptKeyPEM([]byte(keyPEM), opts.ClientCertPassphrase)
		if err != nil {
			return nil, fmt.Errorf("failed to decrypt client private key: %w", err)
		}
		pair, err := tls.X509KeyPair([]byte(certPEM), decryptedKey)
		if err != nil {
			return nil, fmt.Errorf("failed to load mTLS client certificate pair: %w", err)
		}
		cfg.Certificates = []tls.Certificate{pair}
	}

	return cfg, nil
}

func decryptKeyPEM(keyPEM []byte, passphrase string) ([]byte, error) {
	block, rest := pem.Decode(keyPEM)
	if block == nil {
		return keyPEM, nil
	}
	//lint:ignore SA1019 legacy PEM encryption is still used by client key files
	if x509.IsEncryptedPEMBlock(block) {
		if passphrase == "" {
			return nil, errors.New("passphrase required for encrypted client private key")
		}
		//lint:ignore SA1019 legacy PEM encryption is still used by client key files
		der, err := x509.DecryptPEMBlock(block, []byte(passphrase))
		if err != nil {
			return nil, err
		}
		out := pem.EncodeToMemory(&pem.Block{
			Type:  block.Type,
			Bytes: der,
		})
		if len(rest) > 0 {
			out = append(out, rest...)
		}
		return out, nil
	}
	return keyPEM, nil
}
