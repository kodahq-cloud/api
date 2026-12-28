package service

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"runtime"
	"strings"

	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/infrastructure/database"
	"github.com/kodahq-cloud/api/internal/infrastructure/security"
	"github.com/kodahq-cloud/core/mobile"
	"github.com/rs/zerolog/log"
)

type deviceTransferPayload struct {
	PrivateKey   string `json:"private_key"`
	RecoveryCode string `json:"recovery_code,omitempty"`
}

// SetOAuthRunner injects the interactive OAuth browser flow runner from the Wails app layer.
func (s *auth) SetOAuthRunner(fn func(authURL, clientID, scope string) (code, verifier, redirectURI string, err error)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.oauthRunner = fn
}

func (s *auth) computeKeyStatus(u *domain.User) string {
	if u == nil || u.IsGuest || u.Email == "" {
		return "unlocked"
	}
	if strings.TrimSpace(u.PublicKey) == "" {
		return "needs_setup"
	}
	_, priv, err := s.keyManager.GetKeyPair(u.Email)
	if err != nil || strings.TrimSpace(priv) == "" {
		return "needs_unlock"
	}
	extractedPub, err := s.keyManager.ExtractPublicKeyFromPrivateKey(priv)
	if err != nil || strings.TrimSpace(extractedPub) != strings.TrimSpace(u.PublicKey) {
		return "needs_unlock"
	}
	return "unlocked"
}

func (s *auth) GetKeyStatus() string {
	s.mu.RLock()
	u := s.currentUser
	s.mu.RUnlock()
	return s.computeKeyStatus(u)
}

func (s *auth) UnlockWithRecoveryCode(ctx context.Context, recoveryCode string) error {
	s.mu.RLock()
	u := s.currentUser
	token := s.accessToken
	s.mu.RUnlock()

	if u == nil || token == "" {
		return domain.ErrUnauthorized
	}
	if strings.TrimSpace(u.EncryptedPrivateKey) == "" {
		return errors.New("no encrypted private key found on server")
	}

	privPEM, err := s.keyManager.DecryptPrivateKeyWithRecoveryCode(u.EncryptedPrivateKey, recoveryCode)
	if err != nil {
		return err
	}

	pubPEM, err := s.keyManager.ExtractPublicKeyFromPrivateKey(privPEM)
	if err != nil {
		return err
	}
	if strings.TrimSpace(u.PublicKey) != "" && strings.TrimSpace(pubPEM) != strings.TrimSpace(u.PublicKey) {
		return errors.New("decrypted private key does not match account public key")
	}

	if err := s.keyManager.SaveKeyPair(u.Email, pubPEM, privPEM); err != nil {
		return err
	}
	_ = s.keyManager.SaveRecoveryCode(u.Email, strings.TrimSpace(strings.ToUpper(recoveryCode)))
	return nil
}

func (s *auth) SetupEncryptionKeys(ctx context.Context) (string, error) {
	s.mu.RLock()
	u := s.currentUser
	token := s.accessToken
	s.mu.RUnlock()

	if u == nil || token == "" {
		return "", domain.ErrUnauthorized
	}

	pubPEM, privPEM, err := s.keyManager.GenerateRSAKeyPair()
	if err != nil {
		return "", err
	}
	recoveryCode, err := s.keyManager.GenerateRecoveryCode()
	if err != nil {
		return "", err
	}
	encryptedPrivKey, err := s.keyManager.EncryptPrivateKeyWithRecoveryCode(privPEM, recoveryCode)
	if err != nil {
		return "", err
	}

	updatedUser, err := s.client.SetupEncryptionKeys(ctx, token, pubPEM, encryptedPrivKey)
	if err != nil {
		return "", err
	}

	if err := s.keyManager.SaveKeyPair(u.Email, pubPEM, privPEM); err != nil {
		return "", err
	}
	if err := s.keyManager.SaveRecoveryCode(u.Email, recoveryCode); err != nil {
		log.Warn().Err(err).Msg("Failed to save recovery code to OS Keychain")
	}

	s.mu.Lock()
	if s.currentUser != nil {
		s.currentUser.PublicKey = updatedUser.PublicKey
		s.currentUser.EncryptedPrivateKey = updatedUser.EncryptedPrivateKey
	}
	s.mu.Unlock()

	if s.sessionStore != nil && updatedUser != nil {
		_ = s.sessionStore.SaveSession(updatedUser, token, s.refreshToken)
	}
	if s.userRepo != nil && updatedUser != nil {
		_ = s.userRepo.SaveUser(ctx, updatedUser)
	}

	return recoveryCode, nil
}

func (s *auth) ResetEncryptionKeys(ctx context.Context) (string, error) {
	return s.SetupEncryptionKeys(ctx)
}

func (s *auth) RotateRecoveryCode(ctx context.Context) (string, error) {
	s.mu.RLock()
	u := s.currentUser
	token := s.accessToken
	s.mu.RUnlock()

	if u == nil || token == "" {
		return "", domain.ErrUnauthorized
	}

	pubPEM, privPEM, err := s.keyManager.GetKeyPair(u.Email)
	if err != nil || strings.TrimSpace(privPEM) == "" {
		return "", errors.New("local private key is not unlocked on this device")
	}
	if pubPEM == "" {
		pubPEM, _ = s.keyManager.ExtractPublicKeyFromPrivateKey(privPEM)
	}

	newCode, err := s.keyManager.GenerateRecoveryCode()
	if err != nil {
		return "", err
	}
	encryptedPrivKey, err := s.keyManager.EncryptPrivateKeyWithRecoveryCode(privPEM, newCode)
	if err != nil {
		return "", err
	}

	updatedUser, err := s.client.SetupEncryptionKeys(ctx, token, pubPEM, encryptedPrivKey)
	if err != nil {
		return "", err
	}

	_ = s.keyManager.SaveRecoveryCode(u.Email, newCode)

	s.mu.Lock()
	if s.currentUser != nil && updatedUser != nil {
		s.currentUser.EncryptedPrivateKey = updatedUser.EncryptedPrivateKey
	}
	s.mu.Unlock()

	return newCode, nil
}

func (s *auth) ViewRecoveryCode(ctx context.Context, password string) (string, error) {
	s.mu.RLock()
	u := s.currentUser
	token := s.accessToken
	s.mu.RUnlock()

	if u == nil || token == "" {
		return "", domain.ErrUnauthorized
	}
	if !u.HasPassword {
		return "", errors.New("no password is set on this account; please verify via OAuth or set a password first")
	}
	if strings.TrimSpace(password) == "" {
		return "", errors.New("password is required to view recovery code")
	}

	valid, err := s.client.VerifyPassword(ctx, token, password)
	if err != nil {
		return "", err
	}
	if !valid {
		return "", domain.ErrInvalidCredentials
	}

	code, err := s.keyManager.GetRecoveryCode(u.Email)
	if err != nil || strings.TrimSpace(code) == "" {
		return "", errors.New("recovery code is not stored on this device; you can rotate to generate a new recovery code")
	}
	return code, nil
}

func (s *auth) ViewRecoveryCodeViaOAuth(ctx context.Context, provider string) (string, error) {
	s.mu.RLock()
	u := s.currentUser
	token := s.accessToken
	runner := s.oauthRunner
	s.mu.RUnlock()

	if u == nil || token == "" {
		return "", domain.ErrUnauthorized
	}
	if runner == nil {
		return "", errors.New("OAuth browser runner is not initialized")
	}
	cfg, err := s.client.GetOAuthConfig(ctx, provider)
	if err != nil {
		return "", err
	}
	stopKeepAlive := mobile.StartOAuthKeepAlive("Koda API")
	code, verifier, redirectURI, err := runner(cfg.AuthURL, cfg.ClientID, cfg.Scopes)
	stopKeepAlive()
	if err != nil {
		return "", err
	}
	resp, err := s.client.OAuthLogin(ctx, provider, code, verifier, redirectURI, "")
	if err != nil {
		return "", err
	}
	if resp.User.ID != u.ID {
		return "", errors.New("OAuth account does not match the currently signed-in user")
	}
	rc, err := s.keyManager.GetRecoveryCode(u.Email)
	if err != nil || strings.TrimSpace(rc) == "" {
		return "", errors.New("recovery code is not stored on this device; you can rotate to generate a new recovery code")
	}
	return rc, nil
}

func (s *auth) SetPassword(ctx context.Context, newPassword string) error {
	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()
	if token == "" {
		return domain.ErrUnauthorized
	}
	if err := s.client.SetPassword(ctx, token, newPassword); err != nil {
		return err
	}
	s.mu.Lock()
	if s.currentUser != nil {
		s.currentUser.HasPassword = true
	}
	s.mu.Unlock()
	return nil
}

func defaultDeviceName() string {
	hostname, _ := os.Hostname()
	if hostname != "" {
		return hostname + " (" + runtime.GOOS + ")"
	}
	return "Desktop (" + runtime.GOOS + ")"
}

func (s *auth) finishOAuthLogin(ctx context.Context, resp *domain.AuthResponse) (*domain.AuthResponse, error) {
	s.mu.Lock()
	s.currentUser = &resp.User
	s.accessToken = resp.Tokens.AccessToken
	s.refreshToken = resp.Tokens.RefreshToken
	s.mu.Unlock()

	if s.sessionStore != nil {
		_ = s.sessionStore.SaveSession(&resp.User, resp.Tokens.AccessToken, resp.Tokens.RefreshToken)
	}
	if err := database.SwitchActiveUserDB(resp.User.Email); err != nil {
		log.Warn().Err(err).Str("email", resp.User.Email).Msg("Failed to switch user SQLite database")
	}
	if s.userRepo != nil {
		_ = s.userRepo.SaveUser(ctx, &resp.User)
	}

	resp.KeyStatus = s.computeKeyStatus(&resp.User)
	if resp.KeyStatus == "needs_setup" && resp.Tokens.AccessToken != "" {
		if rc, kErr := s.SetupEncryptionKeys(ctx); kErr == nil && rc != "" {
			resp.RecoveryCode = rc
			resp.KeyStatus = "unlocked"
			s.mu.RLock()
			if s.currentUser != nil {
				resp.User = *s.currentUser
			}
			s.mu.RUnlock()
		} else if kErr != nil {
			log.Warn().Err(kErr).Str("email", resp.User.Email).Msg("Failed to auto-setup E2EE keys on OAuth login")
		}
	}
	return resp, nil
}

func (s *auth) GetGoogleWebClientID(ctx context.Context) (string, error) {
	if v := strings.TrimSpace(os.Getenv("GOOGLE_WEB_CLIENT_ID")); v != "" {
		return v, nil
	}
	cfg, err := s.client.GetOAuthConfig(ctx, "google")
	if err != nil {
		return "", err
	}
	id := strings.TrimSpace(cfg.ClientID)
	if id == "" {
		return "", errors.New("Google OAuth client ID is not configured on the server")
	}
	return id, nil
}

func (s *auth) OAuthLoginWithIDToken(ctx context.Context, provider, idToken string) (*domain.AuthResponse, error) {
	provider = strings.ToLower(strings.TrimSpace(provider))
	idToken = strings.TrimSpace(idToken)
	if idToken == "" {
		return nil, errors.New("missing OAuth ID token")
	}
	resp, err := s.client.OAuthLoginWithIDToken(ctx, provider, idToken, defaultDeviceName())
	if err != nil {
		return nil, err
	}
	return s.finishOAuthLogin(ctx, resp)
}

func (s *auth) OAuthLogin(ctx context.Context, provider string) (*domain.AuthResponse, error) {
	s.mu.RLock()
	runner := s.oauthRunner
	s.mu.RUnlock()
	if runner == nil {
		return nil, errors.New("OAuth browser runner is not initialized")
	}

	cfg, err := s.client.GetOAuthConfig(ctx, provider)
	if err != nil {
		return nil, err
	}

	stopKeepAlive := mobile.StartOAuthKeepAlive("Koda API")
	code, verifier, redirectURI, err := runner(cfg.AuthURL, cfg.ClientID, cfg.Scopes)
	stopKeepAlive()
	if err != nil {
		return nil, err
	}

	resp, err := s.client.OAuthLogin(ctx, provider, code, verifier, redirectURI, defaultDeviceName())
	if err != nil {
		return nil, err
	}

	return s.finishOAuthLogin(ctx, resp)
}

func (s *auth) ListLinkedIdentities(ctx context.Context) (*domain.LinkedIdentitiesResult, error) {
	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()
	if token == "" {
		return nil, domain.ErrUnauthorized
	}
	return s.client.ListLinkedIdentities(ctx, token)
}

func (s *auth) LinkOAuthIdentity(ctx context.Context, provider string) (*domain.OAuthIdentity, error) {
	s.mu.RLock()
	token := s.accessToken
	runner := s.oauthRunner
	s.mu.RUnlock()
	if token == "" {
		return nil, domain.ErrUnauthorized
	}
	if runner == nil {
		return nil, errors.New("OAuth browser runner is not initialized")
	}
	cfg, err := s.client.GetOAuthConfig(ctx, provider)
	if err != nil {
		return nil, err
	}
	stopKeepAlive := mobile.StartOAuthKeepAlive("Koda API")
	code, verifier, redirectURI, err := runner(cfg.AuthURL, cfg.ClientID, cfg.Scopes)
	stopKeepAlive()
	if err != nil {
		return nil, err
	}
	return s.client.LinkOAuthIdentity(ctx, token, provider, code, verifier, redirectURI)
}

func (s *auth) UnlinkOAuthIdentity(ctx context.Context, provider string) error {
	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()
	if token == "" {
		return domain.ErrUnauthorized
	}
	return s.client.UnlinkOAuthIdentity(ctx, token, provider)
}

func (s *auth) StartDeviceApproval(ctx context.Context) (*domain.DeviceApprovalInfo, error) {
	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()
	if token == "" {
		return nil, domain.ErrUnauthorized
	}

	tempPub, tempPriv, err := s.keyManager.GenerateRSAKeyPair()
	if err != nil {
		return nil, err
	}

	s.approvalMu.Lock()
	s.pendingPrivKey = tempPriv
	s.approvalMu.Unlock()

	return s.client.CreateDeviceApproval(ctx, token, tempPub, defaultDeviceName())
}

func (s *auth) PollDeviceApproval(ctx context.Context, requestID string) (*domain.DeviceApprovalInfo, error) {
	s.mu.RLock()
	u := s.currentUser
	token := s.accessToken
	s.mu.RUnlock()
	if u == nil || token == "" {
		return nil, domain.ErrUnauthorized
	}

	info, err := s.client.GetDeviceApprovalStatus(ctx, token, requestID)
	if err != nil {
		return nil, err
	}

	if info.Status == "approved" && info.EncryptedPayload != "" {
		s.approvalMu.Lock()
		tempPriv := s.pendingPrivKey
		s.approvalMu.Unlock()
		if tempPriv == "" {
			return nil, errors.New("ephemeral approval key is missing; please restart the request")
		}

		plainBytes, err := security.DecryptHybridPayload(info.EncryptedPayload, tempPriv)
		if err != nil {
			return nil, err
		}
		var payload deviceTransferPayload
		if err := json.Unmarshal(plainBytes, &payload); err != nil {
			return nil, err
		}
		pubPEM, err := s.keyManager.ExtractPublicKeyFromPrivateKey(payload.PrivateKey)
		if err != nil {
			return nil, err
		}
		if strings.TrimSpace(u.PublicKey) != "" && strings.TrimSpace(pubPEM) != strings.TrimSpace(u.PublicKey) {
			return nil, errors.New("transferred private key does not match account public key")
		}
		if err := s.keyManager.SaveKeyPair(u.Email, pubPEM, payload.PrivateKey); err != nil {
			return nil, err
		}
		if strings.TrimSpace(payload.RecoveryCode) != "" {
			_ = s.keyManager.SaveRecoveryCode(u.Email, payload.RecoveryCode)
		}

		s.approvalMu.Lock()
		s.pendingPrivKey = ""
		s.approvalMu.Unlock()

		info.Status = "completed"
		info.EncryptedPayload = ""
	}
	return info, nil
}

func (s *auth) ListPendingDeviceApprovals(ctx context.Context) ([]*domain.DeviceApprovalInfo, error) {
	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()
	if token == "" {
		return nil, domain.ErrUnauthorized
	}
	return s.client.ListPendingDeviceApprovals(ctx, token)
}

func (s *auth) ApproveDeviceRequest(ctx context.Context, requestID, tempPublicKey string) error {
	s.mu.RLock()
	u := s.currentUser
	token := s.accessToken
	s.mu.RUnlock()
	if u == nil || token == "" {
		return domain.ErrUnauthorized
	}

	_, privPEM, err := s.keyManager.GetKeyPair(u.Email)
	if err != nil || strings.TrimSpace(privPEM) == "" {
		return errors.New("this device does not have an unlocked private key")
	}
	recoveryCode, _ := s.keyManager.GetRecoveryCode(u.Email)

	raw, err := json.Marshal(deviceTransferPayload{
		PrivateKey:   privPEM,
		RecoveryCode: recoveryCode,
	})
	if err != nil {
		return err
	}
	encPayload, err := security.EncryptHybridPayload(raw, tempPublicKey)
	if err != nil {
		return err
	}
	return s.client.ApproveDevice(ctx, token, requestID, encPayload)
}

func (s *auth) RejectDeviceApproval(ctx context.Context, requestID string) error {
	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()
	if token == "" {
		return domain.ErrUnauthorized
	}
	return s.client.RejectDeviceApproval(ctx, token, requestID)
}
