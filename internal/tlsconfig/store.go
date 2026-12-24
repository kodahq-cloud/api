package tlsconfig

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/google/uuid"
	"github.com/zalando/go-keyring"
)

const (
	keyringService = "koda-api-mtls"
	keyringUser    = "master-key"
)

type ClientCertificateInput struct {
	ID         string `json:"id,omitempty"`
	Name       string `json:"name,omitempty"`
	Host       string `json:"host"`
	Port       string `json:"port,omitempty"`
	CertPEM    string `json:"cert_pem"`
	KeyPEM     string `json:"key_pem"`
	Passphrase string `json:"passphrase,omitempty"`
	Enabled    bool   `json:"enabled"`
}

// ClientCertificateView is returned to the UI without exposing secret key/passphrase material.
type ClientCertificateView struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	Host          string `json:"host"`
	Port          string `json:"port,omitempty"`
	HasKey        bool   `json:"has_key"`
	HasPassphrase bool   `json:"has_passphrase"`
	Enabled       bool   `json:"enabled"`
}

type storedCertRecord struct {
	ID                  string `json:"id"`
	Name                string `json:"name"`
	Host                string `json:"host"`
	Port                string `json:"port,omitempty"`
	CertPEM             string `json:"cert_pem"`
	EncryptedKeyPEM     string `json:"encrypted_key_pem"`
	EncryptedPassphrase string `json:"encrypted_passphrase,omitempty"`
	Enabled             bool   `json:"enabled"`
}

type CertStore struct {
	mu       sync.RWMutex
	filePath string
	key      []byte
	records  []storedCertRecord
}

func NewCertStore(filePath string) (*CertStore, error) {
	if filePath == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			home = os.TempDir()
		}
		filePath = filepath.Join(home, ".koda-api", "mtls_certs.json")
	}
	if err := os.MkdirAll(filepath.Dir(filePath), 0o700); err != nil {
		return nil, err
	}
	masterKey, err := loadOrCreateMasterKey(filepath.Join(filepath.Dir(filePath), ".mtls_key"))
	if err != nil {
		return nil, err
	}
	s := &CertStore{
		filePath: filePath,
		key:      masterKey,
	}
	_ = s.load()
	return s, nil
}

func loadOrCreateMasterKey(fallbackKeyPath string) ([]byte, error) {
	if secret, err := keyring.Get(keyringService, keyringUser); err == nil {
		if raw, derr := base64.StdEncoding.DecodeString(secret); derr == nil && len(raw) == 32 {
			return raw, nil
		}
	}
	if raw, err := os.ReadFile(fallbackKeyPath); err == nil {
		if decoded, derr := base64.StdEncoding.DecodeString(strings.TrimSpace(string(raw))); derr == nil && len(decoded) == 32 {
			return decoded, nil
		}
	}
	key := make([]byte, 32)
	if _, err := io.ReadFull(rand.Reader, key); err != nil {
		return nil, err
	}
	encoded := base64.StdEncoding.EncodeToString(key)
	if err := keyring.Set(keyringService, keyringUser, encoded); err != nil {
		_ = os.WriteFile(fallbackKeyPath, []byte(encoded), 0o600)
	}
	return key, nil
}

func (s *CertStore) encryptString(plaintext string) (string, error) {
	if plaintext == "" {
		return "", nil
	}
	block, err := aes.NewCipher(s.key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", err
	}
	ciphertext := gcm.Seal(nonce, nonce, []byte(plaintext), nil)
	return base64.StdEncoding.EncodeToString(ciphertext), nil
}

func (s *CertStore) decryptString(encoded string) (string, error) {
	if encoded == "" {
		return "", nil
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return "", err
	}
	block, err := aes.NewCipher(s.key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	if len(data) < gcm.NonceSize() {
		return "", errors.New("corrupt encrypted certificate data")
	}
	nonce, ct := data[:gcm.NonceSize()], data[gcm.NonceSize():]
	pt, err := gcm.Open(nil, nonce, ct, nil)
	if err != nil {
		return "", err
	}
	return string(pt), nil
}

func (s *CertStore) load() error {
	raw, err := os.ReadFile(s.filePath)
	if err != nil {
		return err
	}
	var recs []storedCertRecord
	if err := json.Unmarshal(raw, &recs); err != nil {
		return err
	}
	s.records = recs
	return nil
}

func (s *CertStore) persist() error {
	data, err := json.MarshalIndent(s.records, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(s.filePath, data, 0o600)
}

func toView(r storedCertRecord) ClientCertificateView {
	return ClientCertificateView{
		ID:            r.ID,
		Name:          r.Name,
		Host:          r.Host,
		Port:          r.Port,
		HasKey:        r.EncryptedKeyPEM != "",
		HasPassphrase: r.EncryptedPassphrase != "",
		Enabled:       r.Enabled,
	}
}

func (s *CertStore) List() []ClientCertificateView {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]ClientCertificateView, 0, len(s.records))
	for _, r := range s.records {
		out = append(out, toView(r))
	}
	return out
}

func (s *CertStore) Save(in ClientCertificateInput) (*ClientCertificateView, error) {
	if strings.TrimSpace(in.Host) == "" || strings.TrimSpace(in.CertPEM) == "" || strings.TrimSpace(in.KeyPEM) == "" {
		return nil, errors.New("host, cert_pem, and key_pem are required")
	}
	encKey, err := s.encryptString(strings.TrimSpace(in.KeyPEM))
	if err != nil {
		return nil, err
	}
	encPass, err := s.encryptString(in.Passphrase)
	if err != nil {
		return nil, err
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	id := strings.TrimSpace(in.ID)
	if id == "" {
		u, err := uuid.NewV7()
		if err != nil {
			u = uuid.Must(uuid.NewRandom())
		}
		id = u.String()
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		name = strings.TrimSpace(in.Host)
	}
	rec := storedCertRecord{
		ID:                  id,
		Name:                name,
		Host:                strings.TrimSpace(in.Host),
		Port:                strings.TrimSpace(in.Port),
		CertPEM:             strings.TrimSpace(in.CertPEM),
		EncryptedKeyPEM:     encKey,
		EncryptedPassphrase: encPass,
		Enabled:             in.Enabled,
	}

	updated := false
	for i := range s.records {
		if s.records[i].ID == id {
			s.records[i] = rec
			updated = true
			break
		}
	}
	if !updated {
		s.records = append(s.records, rec)
	}
	if err := s.persist(); err != nil {
		return nil, err
	}
	v := toView(rec)
	return &v, nil
}

func (s *CertStore) Toggle(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.records {
		if s.records[i].ID == id {
			s.records[i].Enabled = !s.records[i].Enabled
			return s.persist()
		}
	}
	return errors.New("certificate not found")
}

func (s *CertStore) Delete(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	next := make([]storedCertRecord, 0, len(s.records))
	for _, r := range s.records {
		if r.ID != id {
			next = append(next, r)
		}
	}
	s.records = next
	return s.persist()
}

func hostMatches(hostname, pattern string) bool {
	h := strings.ToLower(strings.TrimSpace(hostname))
	p := strings.ToLower(strings.TrimSpace(pattern))
	if h == "" || p == "" {
		return false
	}
	if p == "*" {
		return true
	}
	if strings.HasPrefix(p, "*.") {
		suffix := p[1:]
		return strings.HasSuffix(h, suffix) && len(h) > len(suffix)
	}
	return h == p
}

func (s *CertStore) MatchForURL(rawURL string) (certPEM, keyPEM, passphrase string, found bool) {
	u, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || u.Hostname() == "" {
		return "", "", "", false
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "https" && scheme != "grpcs" && scheme != "wss" {
		return "", "", "", false
	}
	hostname := u.Hostname()
	port := u.Port()
	if port == "" {
		port = "443"
	}

	s.mu.RLock()
	defer s.mu.RUnlock()
	for _, r := range s.records {
		if !r.Enabled || !hostMatches(hostname, r.Host) {
			continue
		}
		if r.Port != "" && r.Port != port {
			continue
		}
		k, err := s.decryptString(r.EncryptedKeyPEM)
		if err != nil {
			continue
		}
		p, _ := s.decryptString(r.EncryptedPassphrase)
		return r.CertPEM, k, p, true
	}
	return "", "", "", false
}
