package service

import (
	"context"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math/rand/v2"
	"os"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/infrastructure/database"
	"github.com/kodahq-cloud/api/internal/infrastructure/security"
	"github.com/kodahq-cloud/api/internal/ports"
	pb "github.com/kodahq-cloud/proto/gen/go/koda-api/v1"

	"github.com/google/uuid"
	"github.com/rs/zerolog/log"
)



type auth struct {
	client          ports.AuthClient
	keyManager      security.KeyManager
	workspaceRepo   database.WorkspaceRepository
	projectRepo     database.ProjectRepository
	userRepo        database.UserRepository
	syncPendingRepo database.SyncPendingRepository
	syncLatestRepo  database.SyncLatestRepository
	sessionStore    security.SessionStore
	mu              sync.RWMutex
	refreshMu       sync.Mutex
	currentUser     *domain.User
	accessToken     string
	refreshToken    string
	syncTicker      *time.Ticker
	syncStopCh      chan struct{}
	stopAutoSync    chan struct{}
	autoSyncRunning bool
	chatStreams     map[string]context.CancelFunc
	chatStreamMu    sync.Mutex
	syncPendingMu   sync.Mutex
	dekCache        map[string]string
	dekMu           sync.RWMutex
	activity        activityState
	oauthRunner     func(authURL, clientID, scope string) (code, verifier, redirectURI string, err error)
	pendingPrivKey  string
	approvalMu      sync.Mutex
}

// NewAuth creates a new Auth instance wrapping HTTP AuthClient, KeyManager, WorkspaceRepository, ProjectRepository, UserRepository, SyncPendingRepository, SyncLatestRepository, and SessionStore
func NewAuth(
	client ports.AuthClient,
	keyManager security.KeyManager,
	workspaceRepo database.WorkspaceRepository,
	projectRepo database.ProjectRepository,
	userRepo database.UserRepository,
	syncPendingRepo database.SyncPendingRepository,
	syncLatestRepo database.SyncLatestRepository,
	sessionStore security.SessionStore,
) ports.Auth {
	a := &auth{
		client:          client,
		keyManager:      keyManager,
		workspaceRepo:   workspaceRepo,
		projectRepo:     projectRepo,
		userRepo:        userRepo,
		syncPendingRepo: syncPendingRepo,
		syncLatestRepo:  syncLatestRepo,
		sessionStore:    sessionStore,
		chatStreams:     make(map[string]context.CancelFunc),
		dekCache:        make(map[string]string),
	}

	// Restore session: prefer keychain, enrich with SQLite profile data
	if sessionStore != nil {
		if user, accessToken, refreshToken, err := sessionStore.GetSession(); err == nil && user != nil {
			a.currentUser = user
			a.accessToken = accessToken
			a.refreshToken = refreshToken
			if user.Email != "" {
				_ = database.SwitchActiveUserDB(user.Email)
			}
			// Enrich with local SQLite profile (id, name, timezone, language, theme survive app restarts)
			if userRepo != nil && user.Email != "" {
				ctx := context.Background()
				if localUser, err := userRepo.GetUser(ctx, user.Email); err == nil && localUser != nil {
					// Merge: SQLite data is more up-to-date for profile fields
					if localUser.ID != "" && a.currentUser.ID == "" {
						a.currentUser.ID = localUser.ID
					}
					if localUser.Name != "" {
						a.currentUser.Name = localUser.Name
					}
					if localUser.Timezone != "" {
						a.currentUser.Timezone = localUser.Timezone
					}
					if localUser.Language != "" {
						a.currentUser.Language = localUser.Language
					}
					if localUser.Theme != "" {
						a.currentUser.Theme = localUser.Theme
					}
					if localUser.PublicKey != "" && a.currentUser.PublicKey == "" {
						a.currentUser.PublicKey = localUser.PublicKey
					}
					if localUser.EncryptedPrivateKey != "" && a.currentUser.EncryptedPrivateKey == "" {
						a.currentUser.EncryptedPrivateKey = localUser.EncryptedPrivateKey
					}
					if localUser.CreatedAt != "" && a.currentUser.CreatedAt == "" {
						a.currentUser.CreatedAt = localUser.CreatedAt
					}
				}
			}
			if a.currentUser != nil && (a.currentUser.Email == "guest@local" || a.currentUser.ID == "guest") {
				a.currentUser.IsGuest = true
			}
		}
	}

	return a
}

func (s *auth) isGuest() bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.currentUser != nil && (s.currentUser.IsGuest || s.currentUser.Email == "guest@local" || s.currentUser.ID == "guest")
}

// detectLocalTimezone returns the device's IANA timezone name (e.g. "Asia/Jakarta"), falling back to "UTC".
func detectLocalTimezone() string {
	if tz := strings.TrimSpace(os.Getenv("TZ")); tz != "" && !strings.HasPrefix(tz, ":") {
		if _, err := time.LoadLocation(tz); err == nil {
			return tz
		}
	}
	if data, err := os.ReadFile("/etc/timezone"); err == nil {
		if tz := strings.TrimSpace(string(data)); tz != "" {
			if _, err := time.LoadLocation(tz); err == nil {
				return tz
			}
		}
	}
	if target, err := os.Readlink("/etc/localtime"); err == nil {
		if idx := strings.Index(target, "zoneinfo/"); idx != -1 {
			tz := strings.TrimSpace(target[idx+len("zoneinfo/"):])
			if tz != "" {
				if _, err := time.LoadLocation(tz); err == nil {
					return tz
				}
			}
		}
	}
	return "UTC"
}

func (s *auth) LoginGuest(ctx context.Context) (*domain.AuthResponse, error) {
	const guestEmail = "guest@local"
	const guestID = "guest"

	// Switch to isolated guest SQLite database before reading/creating guest data
	if err := database.SwitchActiveUserDB(guestEmail); err != nil {
		return nil, fmt.Errorf("failed to initialize guest database: %w", err)
	}

	// 1. Generate or retrieve RSA KeyPair locally for guest to encrypt/decrypt local workspaces and items
	var pubKey string
	if s.keyManager != nil {
		pub, _, err := s.keyManager.GetOrGenerateKeyPair(guestEmail)
		if err == nil {
			pubKey = pub
		} else {
			log.Warn().Err(err).Msg("Failed to generate RSA keypair for guest, continuing without encryption keys")
		}
	}

	now := time.Now().UTC().Format(time.RFC3339)
	guestUser := domain.User{
		ID:            guestID,
		Email:         guestEmail,
		Name:          "Guest",
		PublicKey:     pubKey,
		EmailVerified: true,
		IsGuest:       true,
		Timezone:      detectLocalTimezone(),
		Language:      "en",
		Theme:         "system",
		CreatedAt:     now,
	}

	// 2. Restore any persisted profile customizations if returning guest
	if s.userRepo != nil {
		if localUser, err := s.userRepo.GetUser(ctx, guestEmail); err == nil && localUser != nil {
			if localUser.Name != "" {
				guestUser.Name = localUser.Name
			}
			if localUser.Timezone != "" {
				guestUser.Timezone = localUser.Timezone
			}
			if localUser.Language != "" {
				guestUser.Language = localUser.Language
			}
			if localUser.Theme != "" {
				guestUser.Theme = localUser.Theme
			}
			if localUser.CreatedAt != "" {
				guestUser.CreatedAt = localUser.CreatedAt
			}
		}
	}

	// 3. Set active user and offline tokens in memory
	s.mu.Lock()
	s.currentUser = &guestUser
	s.accessToken = "guest-access-token"
	s.refreshToken = "guest-refresh-token"
	s.mu.Unlock()

	// 4. Save session in SessionStore so it survives app restarts
	if s.sessionStore != nil {
		_ = s.sessionStore.SaveSession(&guestUser, "guest-access-token", "guest-refresh-token")
	}

	// 5. Persist profile to local SQLite users table
	if s.userRepo != nil {
		_ = s.userRepo.SaveUser(ctx, &guestUser)
	}

	// 6. Ensure at least one active local workspace exists
	if s.workspaceRepo != nil {
		existingWS, err := s.workspaceRepo.GetLocalWorkspaces(ctx)
		hasActive := false
		if err == nil {
			for _, w := range existingWS {
				if w.Status == "" || strings.EqualFold(w.Status, "active") {
					hasActive = true
					break
				}
			}
		}
		if !hasActive {
			_, _ = s.CreateWorkspace(ctx, "Local Workspace")
		}
	}

	log.Info().Msg("Guest user logged in successfully in offline mode")

	return &domain.AuthResponse{
		User: guestUser,
		Tokens: domain.AuthTokens{
			AccessToken:  "guest-access-token",
			RefreshToken: "guest-refresh-token",
			ExpiresIn:    315360000,
		},
	}, nil
}

func (s *auth) Login(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error) {
	req.Email = strings.TrimSpace(strings.ToLower(req.Email))
	if req.Email == "" || req.Password == "" {
		return nil, errors.New("email and password are required")
	}

	if req.DeviceName == "" {
		hostname, _ := os.Hostname()
		if hostname != "" {
			req.DeviceName = hostname + " (" + runtime.GOOS + ")"
		} else {
			req.DeviceName = "Desktop (" + runtime.GOOS + ")"
		}
	}

	localPubKey, localPrivKey, _ := s.keyManager.GetKeyPair(req.Email)
	if localPubKey != "" {
		req.PublicKey = localPubKey
	}

	resp, err := s.client.PostLogin(ctx, req)
	if err != nil {
		return nil, err
	}

	// Check local OS Keychain vs server PublicKey (Recovery Code E2EE)
	if resp.User.PublicKey == "" {
		resp.KeyStatus = "needs_setup"
	} else if localPrivKey != "" {
		extractedPub, errPub := s.keyManager.ExtractPublicKeyFromPrivateKey(localPrivKey)
		if errPub == nil && strings.TrimSpace(extractedPub) == strings.TrimSpace(resp.User.PublicKey) {
			resp.KeyStatus = "unlocked"
		} else {
			resp.KeyStatus = "needs_unlock"
		}
	} else {
		resp.KeyStatus = "needs_unlock"
	}

	s.mu.Lock()
	s.currentUser = &resp.User
	s.accessToken = resp.Tokens.AccessToken
	s.refreshToken = resp.Tokens.RefreshToken
	s.mu.Unlock()

	if err := s.sessionStore.SaveSession(&resp.User, resp.Tokens.AccessToken, resp.Tokens.RefreshToken); err != nil {
		log.Warn().Err(err).Msg("Failed to persist session to OS Keychain")
	}

	// Switch to this user's isolated SQLite database before persisting user profile
	if err := database.SwitchActiveUserDB(resp.User.Email); err != nil {
		log.Warn().Err(err).Str("email", resp.User.Email).Msg("Failed to switch user SQLite database")
	}

	// If the server was reset (same email, different server user ID), wipe the stale local SQLite DB
	if s.userRepo != nil && resp.User.ID != "" {
		if existingUser, err := s.userRepo.GetUser(ctx, resp.User.Email); err == nil && existingUser != nil {
			if existingUser.ID != "" && existingUser.ID != resp.User.ID {
				log.Warn().
					Str("email", resp.User.Email).
					Str("old_user_id", existingUser.ID).
					Str("new_user_id", resp.User.ID).
					Msg("Server user ID changed (server reset detected); resetting local SQLite database")
				if resetErr := database.ResetActiveUserDB(); resetErr != nil {
					log.Warn().Err(resetErr).Str("email", resp.User.Email).Msg("Failed to reset stale local SQLite database")
				}
			}
		}
	}

	// Persist user profile to local SQLite so it survives app restarts
	if s.userRepo != nil {
		if err := s.userRepo.SaveUser(ctx, &resp.User); err != nil {
			log.Warn().Err(err).Msg("Failed to persist user profile to local SQLite")
		}
	}

	return resp, nil
}

func (s *auth) Register(ctx context.Context, req domain.RegisterRequest) (*domain.AuthResponse, error) {
	req.Email = strings.TrimSpace(req.Email)
	req.Name = strings.TrimSpace(req.Name)
	if req.Email == "" || req.Password == "" || req.Name == "" {
		return nil, errors.New("name, email, and password are required")
	}

	pubPEM, privPEM, err := s.keyManager.GenerateRSAKeyPair()
	if err != nil {
		return nil, errors.New("failed to generate RSA encryption key pair")
	}

	recoveryCode, err := s.keyManager.GenerateRecoveryCode()
	if err != nil {
		return nil, errors.New("failed to generate recovery code")
	}

	encryptedPrivKey, err := s.keyManager.EncryptPrivateKeyWithRecoveryCode(privPEM, recoveryCode)
	if err != nil {
		return nil, errors.New("failed to encrypt private key with recovery code")
	}

	req.PublicKey = pubPEM
	req.EncryptedPrivateKey = encryptedPrivKey

	resp, err := s.client.PostRegister(ctx, req)
	if err != nil {
		return nil, err
	}

	if err := s.keyManager.SaveKeyPair(req.Email, pubPEM, privPEM); err != nil {
		log.Warn().Err(err).Msg("Failed to save generated keys to OS Keychain")
	}
	if err := s.keyManager.SaveRecoveryCode(req.Email, recoveryCode); err != nil {
		log.Warn().Err(err).Msg("Failed to save recovery code to OS Keychain")
	}

	resp.User.PublicKey = pubPEM
	resp.KeyStatus = "unlocked"
	resp.RecoveryCode = recoveryCode
	return resp, nil
}

func (s *auth) VerifyOTP(ctx context.Context, email, otp string) error {
	email = strings.TrimSpace(email)
	otp = strings.TrimSpace(otp)
	if email == "" || otp == "" {
		return errors.New("email and otp are required")
	}
	return s.client.PostVerifyOTP(ctx, email, otp)
}

func (s *auth) ResendOTP(ctx context.Context, email string) error {
	email = strings.TrimSpace(email)
	if email == "" {
		return errors.New("email is required")
	}
	return s.client.PostResendOTP(ctx, email)
}

func (s *auth) ForgotPassword(ctx context.Context, email string) error {
	email = strings.TrimSpace(email)
	if email == "" {
		return errors.New("email is required")
	}
	return s.client.PostForgotPassword(ctx, email)
}

func (s *auth) ResetPassword(ctx context.Context, email, otp, newPassword, privateKeyPEM string) error {
	email = strings.TrimSpace(email)
	otp = strings.TrimSpace(otp)
	newPassword = strings.TrimSpace(newPassword)

	if email == "" || otp == "" || newPassword == "" {
		return errors.New("email, otp, and new password are required")
	}

	return s.client.PostResetPassword(ctx, email, otp, newPassword, "", "")
}

func (s *auth) GetLocalKeyPair(ctx context.Context, email string) (string, string, error) {
	email = strings.TrimSpace(email)
	if email == "" {
		return "", "", errors.New("email is required")
	}
	return s.keyManager.GetKeyPair(email)
}

func (s *auth) Logout(ctx context.Context) error {
	s.mu.Lock()
	token := s.accessToken
	isGuest := s.currentUser != nil && (s.currentUser.IsGuest || s.currentUser.Email == "guest@local" || s.currentUser.ID == "guest")
	s.currentUser = nil
	s.accessToken = ""
	s.refreshToken = ""
	s.mu.Unlock()

	s.StopAutoSync()

	_ = s.sessionStore.ClearSession()

	if s.syncLatestRepo != nil {
		_ = s.syncLatestRepo.ClearAllLastSync(ctx)
	}

	// Switch back to empty idle DB so logged-out state has no user data
	_ = database.SwitchActiveUserDB("")

	if !isGuest && token != "" {
		_ = s.client.PostLogout(ctx, token)
	}

	return nil
}

func isAuthExpiredErr(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "invalid or expired") ||
		strings.Contains(msg, "unauthenticated") ||
		strings.Contains(msg, "token expired") ||
		strings.Contains(msg, "token has expired") ||
		strings.Contains(msg, "token is expired") ||
		strings.Contains(msg, "token is invalid") ||
		strings.Contains(msg, "invalid token") ||
		strings.Contains(msg, "jwt expired") ||
		strings.Contains(msg, "session expired") ||
		strings.Contains(msg, "session has expired") ||
		strings.Contains(msg, "telah kadaluarsa") ||
		strings.Contains(msg, "signature is invalid") ||
		strings.Contains(msg, "code = unauthenticated")
}

func isNetworkErr(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "unable to connect") ||
		strings.Contains(msg, "connection refused") ||
		strings.Contains(msg, "actively refused") ||
		strings.Contains(msg, "dial tcp") ||
		strings.Contains(msg, "no such host") ||
		strings.Contains(msg, "error while dialing") ||
		strings.Contains(msg, "deadline exceeded") ||
		strings.Contains(msg, "context canceled") ||
		strings.Contains(msg, "unavailable") ||
		strings.Contains(msg, "timeout")
}

func (s *auth) forceLogoutExpired(ctx context.Context, reason string) {
	_ = s.Logout(ctx)
	emitEvent("auth:expired", map[string]string{"reason": reason})
}

func (s *auth) refreshTokenLocked(ctx context.Context) error {
	s.mu.RLock()
	rToken := s.refreshToken
	user := s.currentUser
	s.mu.RUnlock()

	if rToken == "" && s.sessionStore != nil {
		if storedUser, _, storedRefresh, err := s.sessionStore.GetSession(); err == nil && storedRefresh != "" {
			rToken = storedRefresh
			if user == nil {
				user = storedUser
			}
			s.mu.Lock()
			s.refreshToken = storedRefresh
			if s.currentUser == nil && storedUser != nil {
				s.currentUser = storedUser
			}
			s.mu.Unlock()
		}
	}

	if rToken == "" {
		s.forceLogoutExpired(ctx, "missing refresh token")
		return domain.ErrUnauthorized
	}

	newTokens, err := s.client.PostRefreshToken(ctx, rToken)
	if err != nil {
		if isNetworkErr(err) {
			log.Warn().Err(err).Msg("Refresh token request failed due to network error, keeping session")
			return err
		}
		log.Warn().Err(err).Msg("Refresh token failed, logging out session")
		s.forceLogoutExpired(ctx, err.Error())
		return err
	}
	if newTokens == nil || newTokens.AccessToken == "" {
		log.Warn().Msg("Refresh token returned empty access token, logging out session")
		s.forceLogoutExpired(ctx, "empty access token")
		return domain.ErrUnauthorized
	}

	s.mu.Lock()
	s.accessToken = newTokens.AccessToken
	if newTokens.RefreshToken != "" {
		s.refreshToken = newTokens.RefreshToken
	}
	s.mu.Unlock()

	if s.sessionStore != nil {
		s.mu.RLock()
		curRefToken := s.refreshToken
		curUser := s.currentUser
		s.mu.RUnlock()
		if curUser != nil {
			_ = s.sessionStore.SaveSession(curUser, newTokens.AccessToken, curRefToken)
		}
	}

	log.Info().Msg("Successfully refreshed access token using refresh token")
	return nil
}

func (s *auth) RefreshToken(ctx context.Context) error {
	s.refreshMu.Lock()
	defer s.refreshMu.Unlock()
	return s.refreshTokenLocked(ctx)
}

func (s *auth) withAuthRetry(ctx context.Context, op func(token string) error) error {
	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	if token == "" {
		return domain.ErrUnauthorized
	}

	err := op(token)
	if err != nil && isAuthExpiredErr(err) {
		log.Info().Err(err).Msg("Access token expired on remote call, attempting refresh token...")

		s.refreshMu.Lock()
		// Double check if another parallel goroutine already refreshed the access token
		s.mu.RLock()
		latestToken := s.accessToken
		s.mu.RUnlock()

		if latestToken != "" && latestToken != token {
			s.refreshMu.Unlock()
			if retryErr := op(latestToken); retryErr == nil || !isAuthExpiredErr(retryErr) {
				return retryErr
			}
			s.refreshMu.Lock()
		}

		refreshErr := s.refreshTokenLocked(ctx)
		s.refreshMu.Unlock()

		if refreshErr != nil {
			log.Warn().Err(refreshErr).Msg("Token refresh failed during authenticated call retry")
			return fmt.Errorf("%w (refresh failed: %v)", err, refreshErr)
		}

		s.mu.RLock()
		newToken := s.accessToken
		s.mu.RUnlock()

		if newToken == "" {
			s.forceLogoutExpired(ctx, "missing access token after refresh")
			return domain.ErrUnauthorized
		}

		err = op(newToken)
		if err != nil && isAuthExpiredErr(err) {
			s.forceLogoutExpired(ctx, err.Error())
		}
	}
	return err
}

func withAuthRetryVal[T any](s *auth, ctx context.Context, op func(token string) (T, error)) (T, error) {
	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	var zero T
	if token == "" {
		return zero, domain.ErrUnauthorized
	}

	res, err := op(token)
	if err != nil && isAuthExpiredErr(err) {
		log.Info().Err(err).Msg("Access token expired on remote call, attempting refresh token...")

		s.refreshMu.Lock()
		// Double check if another parallel goroutine already refreshed the access token
		s.mu.RLock()
		latestToken := s.accessToken
		s.mu.RUnlock()

		if latestToken != "" && latestToken != token {
			s.refreshMu.Unlock()
			if res2, retryErr := op(latestToken); retryErr == nil || !isAuthExpiredErr(retryErr) {
				return res2, retryErr
			}
			s.refreshMu.Lock()
		}

		refreshErr := s.refreshTokenLocked(ctx)
		s.refreshMu.Unlock()

		if refreshErr != nil {
			log.Warn().Err(refreshErr).Msg("Token refresh failed during authenticated call retry")
			return zero, fmt.Errorf("%w (refresh failed: %v)", err, refreshErr)
		}

		s.mu.RLock()
		newToken := s.accessToken
		s.mu.RUnlock()

		if newToken == "" {
			s.forceLogoutExpired(ctx, "missing access token after refresh")
			return zero, domain.ErrUnauthorized
		}

		res, err = op(newToken)
		if err != nil && isAuthExpiredErr(err) {
			s.forceLogoutExpired(ctx, err.Error())
		}
	}
	return res, err
}

func (s *auth) GetSessionToken() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.accessToken
}

func (s *auth) GetCurrentUser() *domain.User {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.currentUser
}

func (s *auth) getCachedDEK(workspaceID string) string {
	s.dekMu.RLock()
	defer s.dekMu.RUnlock()
	return s.dekCache[workspaceID]
}

func (s *auth) setCachedDEK(workspaceID, dek string) {
	workspaceID = strings.TrimSpace(workspaceID)
	dek = strings.TrimSpace(dek)
	if workspaceID == "" || dek == "" {
		return
	}
	s.dekMu.Lock()
	defer s.dekMu.Unlock()
	if s.dekCache == nil {
		s.dekCache = make(map[string]string)
	}
	s.dekCache[workspaceID] = dek
}

func (s *auth) getAllCandidatePrivateKeys(ctx context.Context) []string {
	var keys []string
	seen := make(map[string]bool)

	addKey := func(k string) {
		k = strings.TrimSpace(k)
		if k != "" && !seen[k] {
			seen[k] = true
			keys = append(keys, k)
		}
	}

	// 1. Current user's private key
	s.mu.RLock()
	user := s.currentUser
	s.mu.RUnlock()

	if user != nil && user.Email != "" && s.keyManager != nil {
		if _, priv, err := s.keyManager.GetKeyPair(user.Email); err == nil && priv != "" {
			addKey(priv)
		}
	}

	// 2. All private keys stored in the local keys directory
	if s.keyManager != nil {
		if diskKeys, err := s.keyManager.GetAllPrivateKeys(); err == nil {
			for _, k := range diskKeys {
				addKey(k)
			}
		}
	}

	// 3. All known users in SQLite users table
	if s.userRepo != nil && s.keyManager != nil {
		if localUsers, err := s.userRepo.ListUsers(ctx); err == nil {
			for _, u := range localUsers {
				if u != nil && u.Email != "" {
					if _, priv, err := s.keyManager.GetKeyPair(u.Email); err == nil && priv != "" {
						addKey(priv)
					}
				}
			}
		}
	}

	return keys
}

func (s *auth) getWorkspaceDEK(ctx context.Context, workspaceID string) (string, error) {
	workspaceID = strings.TrimSpace(workspaceID)
	if workspaceID == "" {
		return "", errors.New("workspace ID is required")
	}

	// 1. Check in-memory DEK cache first
	if cached := s.getCachedDEK(workspaceID); cached != "" {
		return cached, nil
	}

	s.mu.RLock()
	user := s.currentUser
	s.mu.RUnlock()

	if user == nil || user.Email == "" || s.keyManager == nil || s.workspaceRepo == nil {
		return "", errors.New("user not logged in or dependencies unavailable")
	}

	workspaces, err := s.workspaceRepo.GetLocalWorkspaces(ctx)
	if err != nil {
		return "", err
	}

	var targetWS *domain.Workspace
	for _, ws := range workspaces {
		if ws.ID == workspaceID {
			targetWS = ws
			break
		}
	}

	if targetWS == nil || targetWS.DEKEncrypted == "" {
		return "", errors.New("workspace DEK not found")
	}

	// If DEK is raw plaintext / base64 (e.g. 32 bytes base64 = 44 chars)
	if len(targetWS.DEKEncrypted) <= 64 {
		s.setCachedDEK(workspaceID, targetWS.DEKEncrypted)
		return targetWS.DEKEncrypted, nil
	}

	// Attempt decryption with all candidate local private keys
	candidateKeys := s.getAllCandidatePrivateKeys(ctx)
	for _, priv := range candidateKeys {
		if dekBytes, err := security.DecryptWithPrivateKey(targetWS.DEKEncrypted, priv); err == nil && len(dekBytes) > 0 {
			dekStr := string(dekBytes)
			s.setCachedDEK(workspaceID, dekStr)
			return dekStr, nil
		}
	}

	return "", errors.New("failed to decrypt workspace DEK with any available local private key")
}

func (s *auth) getWorkspaceDEKByProject(ctx context.Context, projectID string) (string, string, error) {
	var workspaceID string
	if s.projectRepo != nil {
		if p, err := s.projectRepo.GetProjectByID(ctx, projectID); err == nil && p != nil {
			workspaceID = p.WorkspaceID
		}
	}

	if workspaceID == "" && s.workspaceRepo != nil {
		if wsList, err := s.workspaceRepo.GetLocalWorkspaces(ctx); err == nil {
			for _, ws := range wsList {
				if s.projectRepo != nil {
					if projs, err := s.projectRepo.GetLocalProjectsByWorkspace(ctx, ws.ID); err == nil {
						for _, proj := range projs {
							if proj.ID == projectID {
								workspaceID = ws.ID
								break
							}
						}
					}
				}
				if workspaceID != "" {
					break
				}
			}
		}
	}

	if workspaceID == "" && s.GetSessionToken() != "" {
		if pulled, err := s.PullWorkspaces(ctx); err == nil {
			for _, ws := range pulled {
				if projs, err := s.PullProjects(ctx, ws.ID); err == nil {
					for _, proj := range projs {
						if proj.ID == projectID {
							workspaceID = ws.ID
							break
						}
					}
				}
				if workspaceID != "" {
					break
				}
			}
		}
	}

	if workspaceID == "" {
		return "", "", fmt.Errorf("workspace not found for project: %s", projectID)
	}

	dek, err := s.getWorkspaceDEK(ctx, workspaceID)
	return dek, workspaceID, err
}

const maxSyncBatchSize = 500

type pendingProjectUpserts struct {
	envs          []*domain.Environment
	envPendingIDs []string

	folders          []*domain.Folder
	folderPendingIDs []string

	requests          []*domain.Request
	requestPendingIDs []string

	testSuites          []*domain.TestSuite
	testSuitePendingIDs []string
}

type pendingUpsertSegment struct {
	projectOrder []string
	byProject    map[string]*pendingProjectUpserts
}

func newPendingUpsertSegment() *pendingUpsertSegment {
	return &pendingUpsertSegment{
		byProject: make(map[string]*pendingProjectUpserts),
	}
}

func (seg *pendingUpsertSegment) project(projectID string) *pendingProjectUpserts {
	p, ok := seg.byProject[projectID]
	if !ok {
		p = &pendingProjectUpserts{}
		seg.byProject[projectID] = p
		seg.projectOrder = append(seg.projectOrder, projectID)
	}
	return p
}

func (seg *pendingUpsertSegment) isEmpty() bool {
	return len(seg.projectOrder) == 0
}

func normalizeFolderForSync(f *domain.Folder) {
	fID := strings.TrimPrefix(f.ID, "folder-")
	if _, err := uuid.Parse(fID); err == nil {
		f.ID = fID
	}
	if f.ParentID != "" {
		pID := strings.TrimPrefix(f.ParentID, "folder-")
		if _, err := uuid.Parse(pID); err == nil {
			f.ParentID = pID
		} else {
			f.ParentID = ""
		}
	}
}

func normalizeRequestForSync(r *domain.Request) {
	rID := strings.TrimPrefix(r.ID, "req-")
	if _, err := uuid.Parse(rID); err == nil {
		r.ID = rID
	}
	if r.FolderID != "" {
		fID := strings.TrimPrefix(r.FolderID, "folder-")
		if _, err := uuid.Parse(fID); err == nil {
			r.FolderID = fID
		} else {
			r.FolderID = ""
		}
	}
}

func (s *auth) markPendingsSent(ctx context.Context, ids []string) {
	for _, id := range ids {
		_ = s.syncPendingRepo.MarkPendingSent(ctx, id)
	}
}

func (s *auth) flushPendingUpsertSegment(ctx context.Context, seg *pendingUpsertSegment) {
	if seg.isEmpty() {
		return
	}

	for _, projectID := range seg.projectOrder {
		p := seg.byProject[projectID]

		for start := 0; start < len(p.envs); start += maxSyncBatchSize {
			end := min(start+maxSyncBatchSize, len(p.envs))
			batch := p.envs[start:end]
			pendingIDs := p.envPendingIDs[start:end]
			if _, err := withAuthRetryVal(s, ctx, func(tok string) ([]*domain.Environment, error) {
				return s.client.SyncEnvironments(ctx, tok, projectID, batch)
			}); err == nil {
				s.markPendingsSent(ctx, pendingIDs)
				log.Info().Int("count", len(batch)).Str("project_id", projectID).Msg("Successfully synced pending environments batch to server")
			}
		}

		for start := 0; start < len(p.folders); start += maxSyncBatchSize {
			end := min(start+maxSyncBatchSize, len(p.folders))
			batch := p.folders[start:end]
			pendingIDs := p.folderPendingIDs[start:end]
			if _, err := withAuthRetryVal(s, ctx, func(tok string) ([]*domain.Folder, error) {
				return s.client.SyncFolders(ctx, tok, projectID, batch)
			}); err == nil {
				s.markPendingsSent(ctx, pendingIDs)
				log.Info().Int("count", len(batch)).Str("project_id", projectID).Msg("Successfully synced pending folders batch to server")
			}
		}

		for start := 0; start < len(p.requests); start += maxSyncBatchSize {
			end := min(start+maxSyncBatchSize, len(p.requests))
			batch := p.requests[start:end]
			pendingIDs := p.requestPendingIDs[start:end]
			if _, err := withAuthRetryVal(s, ctx, func(tok string) ([]*domain.Request, error) {
				return s.client.SyncRequests(ctx, tok, projectID, batch)
			}); err == nil {
				s.markPendingsSent(ctx, pendingIDs)
				log.Info().Int("count", len(batch)).Str("project_id", projectID).Msg("Successfully synced pending requests batch to server")
			}
		}

		for start := 0; start < len(p.testSuites); start += maxSyncBatchSize {
			end := min(start+maxSyncBatchSize, len(p.testSuites))
			batch := p.testSuites[start:end]
			pendingIDs := p.testSuitePendingIDs[start:end]
			if _, err := withAuthRetryVal(s, ctx, func(tok string) ([]*domain.TestSuite, error) {
				return s.client.SyncTestSuites(ctx, tok, projectID, batch)
			}); err == nil {
				s.markPendingsSent(ctx, pendingIDs)
				log.Info().Int("count", len(batch)).Str("project_id", projectID).Msg("Successfully synced pending test suites batch to server")
			}
		}
	}
}

func (s *auth) syncPendingMutations(ctx context.Context, _ string) {
	if s.isGuest() || s.syncPendingRepo == nil || !s.isUserProActive() {
		return
	}
	if !s.syncPendingMu.TryLock() {
		return
	}
	defer s.syncPendingMu.Unlock()

	unsent, err := s.syncPendingRepo.GetUnsentPendings(ctx)
	if err != nil || len(unsent) == 0 {
		return
	}

	log.Info().Int("count", len(unsent)).Msg("Replaying pending mutations from sync_pendings table")

	seg := newPendingUpsertSegment()
	for _, p := range unsent {
		switch p.Type {
		case "environment_upsert":
			var payload domain.EnvironmentSyncPayload
			if err := json.Unmarshal([]byte(p.Data), &payload); err == nil && payload.Environment != nil {
				proj := seg.project(payload.ProjectID)
				proj.envs = append(proj.envs, payload.Environment)
				proj.envPendingIDs = append(proj.envPendingIDs, p.ID)
			}
		case "folder_upsert":
			var payload domain.FolderSyncPayload
			if err := json.Unmarshal([]byte(p.Data), &payload); err == nil && payload.Folder != nil {
				normalizeFolderForSync(payload.Folder)
				proj := seg.project(payload.ProjectID)
				proj.folders = append(proj.folders, payload.Folder)
				proj.folderPendingIDs = append(proj.folderPendingIDs, p.ID)
			}
		case "request_upsert":
			var payload domain.RequestSyncPayload
			if err := json.Unmarshal([]byte(p.Data), &payload); err == nil && payload.Request != nil {
				normalizeRequestForSync(payload.Request)
				proj := seg.project(payload.ProjectID)
				proj.requests = append(proj.requests, payload.Request)
				proj.requestPendingIDs = append(proj.requestPendingIDs, p.ID)
			}
		case "test_suite_upsert":
			var payload domain.TestSuiteSyncPayload
			if err := json.Unmarshal([]byte(p.Data), &payload); err == nil && payload.TestSuite != nil {
				sID := strings.TrimPrefix(payload.TestSuite.ID, "suite-")
				if _, err := uuid.Parse(sID); err == nil {
					payload.TestSuite.ID = sID
				}
				proj := seg.project(payload.ProjectID)
				proj.testSuites = append(proj.testSuites, payload.TestSuite)
				proj.testSuitePendingIDs = append(proj.testSuitePendingIDs, p.ID)
			}
		default:
			// Flush accumulated upserts before executing non-batchable mutations (creates/updates/deletes)
			// so causal ordering is preserved.
			s.flushPendingUpsertSegment(ctx, seg)
			seg = newPendingUpsertSegment()
			s.syncSingleMutation(ctx, p)
		}
	}
	s.flushPendingUpsertSegment(ctx, seg)
}

func (s *auth) syncSingleMutation(ctx context.Context, p *domain.SyncPending) {
	switch p.Type {
	case "workspace_create":
		var payload domain.WorkspaceCreateSyncPayload
		if err := json.Unmarshal([]byte(p.Data), &payload); err == nil {
			seatsCount := payload.Seats
			if seatsCount <= 0 {
				seatsCount = 5
			}
			err := s.withAuthRetry(ctx, func(tok string) error {
				_, err := s.client.PostCreateWorkspace(ctx, tok, payload.Name, payload.DEKEncrypted, seatsCount)
				return err
			})
			if err == nil {
				_ = s.syncPendingRepo.MarkPendingSent(ctx, p.ID)
				log.Info().Str("pending_id", p.ID).Msg("Successfully synced pending workspace creation to server")
			}
		}
	case "workspace_delete":
		var payload domain.WorkspaceDeleteSyncPayload
		if err := json.Unmarshal([]byte(p.Data), &payload); err == nil {
			err := s.withAuthRetry(ctx, func(tok string) error {
				return s.client.DeleteWorkspace(ctx, tok, payload.WorkspaceID, payload.Password)
			})
			if err == nil {
				_ = s.syncPendingRepo.MarkPendingSent(ctx, p.ID)
				log.Info().Str("pending_id", p.ID).Str("workspace_id", payload.WorkspaceID).Msg("Successfully synced pending workspace deletion to server")
			}
		}
	case "workspace_leave":
		var payload domain.WorkspaceLeaveSyncPayload
		if err := json.Unmarshal([]byte(p.Data), &payload); err == nil {
			err := s.withAuthRetry(ctx, func(tok string) error {
				return s.client.PostLeaveWorkspace(ctx, tok, payload.WorkspaceID, payload.Password)
			})
			if err == nil {
				_ = s.syncPendingRepo.MarkPendingSent(ctx, p.ID)
				log.Info().Str("pending_id", p.ID).Str("workspace_id", payload.WorkspaceID).Msg("Successfully synced pending workspace leave to server")
			}
		}
	case "workspace_update":
		var payload domain.WorkspaceUpdateSyncPayload
		if err := json.Unmarshal([]byte(p.Data), &payload); err == nil {
			err := s.withAuthRetry(ctx, func(tok string) error {
				return s.client.PutUpdateWorkspace(ctx, tok, payload.WorkspaceID, payload.Name)
			})
			if err == nil {
				_ = s.syncPendingRepo.MarkPendingSent(ctx, p.ID)
				log.Info().Str("pending_id", p.ID).Str("workspace_id", payload.WorkspaceID).Msg("Successfully synced pending workspace update to server")
			}
		}
	case "project_create":
		var payload domain.ProjectCreateSyncPayload
		if err := json.Unmarshal([]byte(p.Data), &payload); err == nil {
			err := s.withAuthRetry(ctx, func(tok string) error {
				_, err := s.client.PostCreateProject(ctx, tok, payload.WorkspaceID, payload.Name, payload.Description)
				return err
			})
			if err == nil {
				_ = s.syncPendingRepo.MarkPendingSent(ctx, p.ID)
				log.Info().Str("pending_id", p.ID).Str("project_id", payload.ID).Msg("Successfully synced pending project creation to server")
			}
		}
	case "project_update":
		var payload domain.ProjectUpdateSyncPayload
		if err := json.Unmarshal([]byte(p.Data), &payload); err == nil {
			err := s.withAuthRetry(ctx, func(tok string) error {
				return s.client.PutUpdateProject(ctx, tok, payload.ProjectID, payload.Name, payload.Description)
			})
			if err == nil {
				_ = s.syncPendingRepo.MarkPendingSent(ctx, p.ID)
				log.Info().Str("pending_id", p.ID).Str("project_id", payload.ProjectID).Msg("Successfully synced pending project update to server")
			}
		}
	case "project_delete":
		var payload domain.ProjectDeleteSyncPayload
		if err := json.Unmarshal([]byte(p.Data), &payload); err == nil {
			err := s.withAuthRetry(ctx, func(tok string) error {
				return s.client.DeleteProject(ctx, tok, payload.ProjectID)
			})
			if err == nil {
				_ = s.syncPendingRepo.MarkPendingSent(ctx, p.ID)
				log.Info().Str("pending_id", p.ID).Str("project_id", payload.ProjectID).Msg("Successfully synced pending project deletion to server")
			}
		}
	case "environment_delete":
		var payload domain.EnvironmentDeleteSyncPayload
		if err := json.Unmarshal([]byte(p.Data), &payload); err == nil {
			err := s.withAuthRetry(ctx, func(tok string) error {
				return s.client.DeleteEnvironment(ctx, tok, payload.ProjectID, payload.EnvironmentID)
			})
			if err == nil {
				_ = s.syncPendingRepo.MarkPendingSent(ctx, p.ID)
				log.Info().Str("pending_id", p.ID).Str("env_id", payload.EnvironmentID).Msg("Successfully synced pending environment delete to server")
			}
		}
	case "folder_delete":
		var payload domain.FolderDeleteSyncPayload
		if err := json.Unmarshal([]byte(p.Data), &payload); err == nil {
			fID := strings.TrimPrefix(payload.FolderID, "folder-")
			err := s.withAuthRetry(ctx, func(tok string) error {
				return s.client.DeleteFolder(ctx, tok, payload.ProjectID, fID)
			})
			if err == nil {
				_ = s.syncPendingRepo.MarkPendingSent(ctx, p.ID)
				log.Info().Str("pending_id", p.ID).Str("folder_id", payload.FolderID).Msg("Successfully synced pending folder delete to server")
			}
		}
	case "request_delete":
		var payload domain.RequestDeleteSyncPayload
		if err := json.Unmarshal([]byte(p.Data), &payload); err == nil {
			rID := strings.TrimPrefix(payload.RequestID, "req-")
			err := s.withAuthRetry(ctx, func(tok string) error {
				return s.client.DeleteRequest(ctx, tok, payload.ProjectID, rID)
			})
			if err == nil {
				_ = s.syncPendingRepo.MarkPendingSent(ctx, p.ID)
				log.Info().Str("pending_id", p.ID).Str("request_id", payload.RequestID).Msg("Successfully synced pending request delete to server")
			}
		}
	case "test_suite_delete":
		var payload domain.TestSuiteDeleteSyncPayload
		if err := json.Unmarshal([]byte(p.Data), &payload); err == nil {
			sID := strings.TrimPrefix(payload.TestSuiteID, "suite-")
			err := s.withAuthRetry(ctx, func(tok string) error {
				return s.client.DeleteTestSuite(ctx, tok, payload.ProjectID, sID)
			})
			if err == nil {
				_ = s.syncPendingRepo.MarkPendingSent(ctx, p.ID)
				log.Info().Str("pending_id", p.ID).Str("test_suite_id", payload.TestSuiteID).Msg("Successfully synced pending test suite delete to server")
			}
		}
	}
}



func (s *auth) isUserProActive() bool {
	s.mu.RLock()
	u := s.currentUser
	s.mu.RUnlock()
	if u == nil || u.IsGuest {
		return false
	}
	return strings.EqualFold(u.Plan, "pro") && !IsUserSubscriptionExpired(u, time.Now())
}

func (s *auth) isUserFree() bool {
	s.mu.RLock()
	u := s.currentUser
	s.mu.RUnlock()
	if u == nil || u.IsGuest {
		return false
	}
	return !strings.EqualFold(u.Plan, "pro")
}

func (s *auth) ensureLocalDefaultWorkspace(ctx context.Context) {
	if s.workspaceRepo == nil || s.isGuest() {
		return
	}
	list, err := s.workspaceRepo.GetLocalWorkspaces(ctx)
	if err != nil || len(list) > 0 {
		return
	}

	s.mu.RLock()
	user := s.currentUser
	s.mu.RUnlock()
	if user == nil || user.Email == "" {
		return
	}

	firstName := "My"
	if parts := strings.Fields(strings.TrimSpace(user.Name)); len(parts) > 0 {
		firstName = parts[0]
	}
	plainName := fmt.Sprintf("%s's Workspace", firstName)

	dekBytes, err := security.GenerateRandomKey(32)
	if err != nil {
		return
	}
	rawDEK := base64.StdEncoding.EncodeToString(dekBytes)
	encryptedName, err := security.EncryptAES(plainName, rawDEK)
	if err != nil {
		encryptedName = plainName
	}

	var encryptedDEK string
	if s.keyManager != nil {
		if pubKeyPEM, _, kErr := s.keyManager.GetKeyPair(user.Email); kErr == nil && strings.TrimSpace(pubKeyPEM) != "" {
			encryptedDEK, _ = security.EncryptWithPublicKey([]byte(rawDEK), pubKeyPEM)
		}
	}

	id, err := uuid.NewV7()
	if err != nil {
		id = uuid.Must(uuid.NewRandom())
	}
	now := time.Now().UTC().Format(time.RFC3339)
	defaultWS := &domain.Workspace{
		ID:           id.String(),
		Name:         encryptedName,
		Type:         "free",
		Seats:        1,
		Status:       "active",
		Role:         "owner",
		DEKEncrypted: encryptedDEK,
		CreatedAt:    now,
		UpdatedAt:    now,
	}
	s.setCachedDEK(defaultWS.ID, rawDEK)
	_ = s.workspaceRepo.UpsertWorkspaces(ctx, []*domain.Workspace{defaultWS})
}

func (s *auth) PullWorkspaces(ctx context.Context) ([]*domain.Workspace, error) {
	if s.isGuest() {
		return s.GetLocalWorkspaces(ctx)
	}
	if s.GetSessionToken() == "" {
		return nil, domain.ErrUnauthorized
	}
	if !s.isUserProActive() {
		return s.GetLocalWorkspaces(ctx)
	}

	s.syncPendingMutations(ctx, s.GetSessionToken())

	var lastSync string
	if s.syncLatestRepo != nil {
		lastSync, _ = s.syncLatestRepo.GetLastSync(ctx, "pull_workspaces")
	}

	workspaces, err := withAuthRetryVal(s, ctx, func(token string) ([]*domain.Workspace, error) {
		return s.client.PullWorkspaces(ctx, token, lastSync)
	})
	if err != nil {
		return nil, err
	}

	// 1. Save raw encrypted workspaces into local SQLite
	if s.workspaceRepo != nil {
		if err := s.workspaceRepo.UpsertWorkspaces(ctx, workspaces); err != nil {
			log.Warn().Err(err).Msg("Failed to upsert pulled workspaces to local SQLite")
		}
	}

	if s.syncLatestRepo != nil {
		_ = s.syncLatestRepo.UpsertLastSync(ctx, "pull_workspaces", time.Now().UTC().Format(time.RFC3339))
	}

	// A downgrade shortens the activity retention window: apply it right away.
	s.purgeExpiredActivities(ctx)

	// Return complete decrypted list of local active workspaces
	return s.GetLocalWorkspaces(ctx)
}

func (s *auth) GetLocalWorkspaces(ctx context.Context) ([]*domain.Workspace, error) {
	if s.workspaceRepo == nil {
		return []*domain.Workspace{}, nil
	}
	if s.isUserFree() {
		s.ensureLocalDefaultWorkspace(ctx)
	}
	workspaces, err := s.workspaceRepo.GetLocalWorkspaces(ctx)
	if err != nil {
		return nil, err
	}

	var result []*domain.Workspace
	for _, ws := range workspaces {
		if ws.Status != "" && ws.Status != "active" && !(ws.Status == "inactive" && ws.Role == "owner") {
			continue
		}
		wsCopy := *ws
		if dek, err := s.getWorkspaceDEK(ctx, wsCopy.ID); err == nil && dek != "" {
			if decryptedName, err := security.DecryptAES(wsCopy.Name, dek); err == nil && decryptedName != "" {
				wsCopy.Name = decryptedName
			} else if wsCopy.DEKEncrypted != "" {
				if decFallback, err := security.DecryptAES(wsCopy.Name, wsCopy.DEKEncrypted); err == nil && decFallback != "" {
					wsCopy.Name = decFallback
				}
			}
		} else if wsCopy.DEKEncrypted != "" {
			if decryptedName, err := security.DecryptAES(wsCopy.Name, wsCopy.DEKEncrypted); err == nil && decryptedName != "" {
				wsCopy.Name = decryptedName
			}
		}
		result = append(result, &wsCopy)
	}

	return result, nil
}

// workspaceHasEncryptedDEK reports whether workspaceID has a stored DEK that must be decrypted before encrypting mutations.
func (s *auth) workspaceHasEncryptedDEK(ctx context.Context, workspaceID string) bool {
	if s.workspaceRepo == nil || strings.TrimSpace(workspaceID) == "" {
		return false
	}
	workspaces, err := s.workspaceRepo.GetLocalWorkspaces(ctx)
	if err != nil {
		return false
	}
	for _, ws := range workspaces {
		if ws != nil && ws.ID == workspaceID && strings.TrimSpace(ws.DEKEncrypted) != "" {
			return true
		}
	}
	return false
}

// resolveMutationDEK resolves the workspace DEK for encrypting local/remote mutations.
// Guest users and legacy workspaces without a DEK return an empty DEK without error;
// authenticated users whose workspace has an encrypted DEK fail closed if decryption fails.
func (s *auth) resolveMutationDEK(ctx context.Context, workspaceID string) (string, error) {
	dek, err := s.getWorkspaceDEK(ctx, workspaceID)
	if err == nil && dek != "" {
		return dek, nil
	}
	if !s.isGuest() && s.workspaceHasEncryptedDEK(ctx, workspaceID) {
		if err != nil {
			return "", fmt.Errorf("failed to decrypt workspace encryption key: %w", err)
		}
		return "", errors.New("workspace encryption key is unavailable")
	}
	return "", nil
}

// resolveMutationDEKByProject resolves the workspace ID and DEK for a project mutation,
// failing closed for authenticated users when the workspace's encrypted DEK cannot be decrypted.
func (s *auth) resolveMutationDEKByProject(ctx context.Context, projectID string) (string, string, error) {
	dek, wid, err := s.getWorkspaceDEKByProject(ctx, projectID)
	if err == nil && dek != "" {
		return dek, wid, nil
	}
	if !s.isGuest() && wid != "" && s.workspaceHasEncryptedDEK(ctx, wid) {
		if err != nil {
			return "", wid, fmt.Errorf("failed to decrypt workspace encryption key: %w", err)
		}
		return "", wid, errors.New("workspace encryption key is unavailable")
	}
	return "", wid, nil
}

// encryptIfDEKAvailable encrypts plaintext when dek is non-empty, failing closed on encryption error.
func encryptIfDEKAvailable(plaintext, dek string) (string, error) {
	if plaintext == "" || dek == "" {
		return plaintext, nil
	}
	enc, err := security.EncryptAES(plaintext, dek)
	if err != nil || enc == "" {
		if err == nil {
			err = errors.New("empty ciphertext")
		}
		return "", fmt.Errorf("failed to encrypt data with workspace DEK: %w", err)
	}
	return enc, nil
}

func (s *auth) UpdateWorkspaceName(ctx context.Context, workspaceID, name string) error {
	if err := s.ensureWorkspaceWritable(ctx, workspaceID); err != nil {
		return err
	}
	workspaceID = strings.TrimSpace(workspaceID)
	name = strings.TrimSpace(name)
	if workspaceID == "" || name == "" {
		return errors.New("workspace ID and name are required")
	}

	if s.syncPendingRepo != nil {
		_ = s.syncPendingRepo.MarkWorkspacePendingSent(ctx, workspaceID)
	}

	// Encrypt name with workspace DEK for SQLite and server
	dek, err := s.resolveMutationDEK(ctx, workspaceID)
	if err != nil {
		return err
	}
	encryptedName, err := encryptIfDEKAvailable(name, dek)
	if err != nil {
		return err
	}

	if s.workspaceRepo != nil {
		if err := s.workspaceRepo.UpdateWorkspaceName(ctx, workspaceID, encryptedName); err != nil {
			log.Warn().Err(err).Str("workspace_id", workspaceID).Msg("Failed to update workspace name in local SQLite")
		}
	}

	if s.isGuest() {
		return nil
	}

	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	pushedToServer := false
	if token != "" {
		if err := s.withAuthRetry(ctx, func(tok string) error {
			return s.client.PutUpdateWorkspace(ctx, tok, workspaceID, encryptedName)
		}); err == nil {
			pushedToServer = true
		} else {
			log.Warn().Err(err).Str("workspace_id", workspaceID).Msg("Push to server failed, queuing to sync_pendings table")
		}
	}

	if !pushedToServer && s.syncPendingRepo != nil {
		payload := domain.WorkspaceUpdateSyncPayload{
			WorkspaceID: workspaceID,
			Name:        encryptedName,
		}
		payloadBytes, _ := json.Marshal(payload)
		_ = s.syncPendingRepo.CreateSyncPending(ctx, &domain.SyncPending{
			Type: "workspace_update",
			Data: string(payloadBytes),
		})
	}

	log.Info().Str("workspace_id", workspaceID).Str("name", name).Bool("pushed", pushedToServer).Msg("Workspace rename processed")
	return nil
}

func (s *auth) CreateWorkspace(ctx context.Context, name string, seats ...int) (*domain.Workspace, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, errors.New("workspace name is required")
	}

	seatsCount := 5
	if len(seats) > 0 && seats[0] > 0 {
		seatsCount = seats[0]
	}

	s.mu.RLock()
	user := s.currentUser
	token := s.accessToken
	s.mu.RUnlock()

	if user == nil || user.Email == "" {
		return nil, domain.ErrUnauthorized
	}

	// 1. Generate 32-byte DEK for this new workspace
	dekBytes, err := security.GenerateRandomKey(32)
	if err != nil {
		return nil, fmt.Errorf("failed to generate workspace DEK: %w", err)
	}
	rawDEK := base64.StdEncoding.EncodeToString(dekBytes)

	// 2. Encrypt workspace name with DEK for SQLite & server
	encryptedName, err := security.EncryptAES(name, rawDEK)
	if err != nil {
		return nil, fmt.Errorf("failed to encrypt workspace name: %w", err)
	}

	// 3. Encrypt DEK with user's RSA Public Key (fail closed; never store/send plaintext DEK)
	pubKeyPEM, _, err := s.keyManager.GetKeyPair(user.Email)
	if err != nil || strings.TrimSpace(pubKeyPEM) == "" {
		return nil, errors.New("encryption keypair not available for user")
	}
	encryptedDEK, err := security.EncryptWithPublicKey([]byte(rawDEK), pubKeyPEM)
	if err != nil || encryptedDEK == "" {
		return nil, fmt.Errorf("failed to encrypt workspace DEK: %w", err)
	}

	id, err := uuid.NewV7()
	if err != nil {
		id = uuid.Must(uuid.NewRandom())
	}
	now := time.Now().UTC().Format(time.RFC3339)
	localWS := &domain.Workspace{
		ID:           id.String(),
		Name:         encryptedName, // Stored encrypted in SQLite
		Seats:        seatsCount,
		Status:       "active",
		Role:         "owner",
		DEKEncrypted: encryptedDEK,
		CreatedAt:    now,
		UpdatedAt:    now,
	}

	s.setCachedDEK(localWS.ID, rawDEK)

	if s.isGuest() {
		if s.workspaceRepo != nil {
			_ = s.workspaceRepo.UpsertWorkspaces(ctx, []*domain.Workspace{localWS})
		}
		return &domain.Workspace{
			ID:           localWS.ID,
			Name:         name,
			Seats:        localWS.Seats,
			Status:       localWS.Status,
			Role:         localWS.Role,
			DEKEncrypted: localWS.DEKEncrypted,
			CreatedAt:    localWS.CreatedAt,
			UpdatedAt:    localWS.UpdatedAt,
		}, nil
	}

	if !s.isGuest() {
		if IsUserSubscriptionExpired(user, time.Now()) {
			return nil, domain.ErrWorkspaceReadOnly
		}
		if !strings.EqualFold(user.Plan, "pro") {
			return nil, domain.ErrProSubscriptionRequired
		}
	}

	// 4. Push to server if online
	var serverWS *domain.Workspace
	pushed := false
	if token != "" {
		serverWS, err = withAuthRetryVal(s, ctx, func(tok string) (*domain.Workspace, error) {
			return s.client.PostCreateWorkspace(ctx, tok, encryptedName, encryptedDEK, seatsCount)
		})
		if err != nil {
			return nil, err
		}
		pushed = true
		localWS.ID = serverWS.ID
		localWS.Status = serverWS.Status
		localWS.Type = serverWS.Type
		localWS.Seats = serverWS.Seats
		localWS.CurrentPeriodStart = serverWS.CurrentPeriodStart
		localWS.SubscriptionEndAt = serverWS.SubscriptionEndAt
		localWS.CreatedAt = serverWS.CreatedAt
		localWS.UpdatedAt = serverWS.UpdatedAt
	}

	// 5. Save encrypted workspace to local SQLite
	if s.workspaceRepo != nil {
		_ = s.workspaceRepo.UpsertWorkspaces(ctx, []*domain.Workspace{localWS})
	}

	// 6. Queue mutation if offline
	if !pushed && s.syncPendingRepo != nil {
		payload := domain.WorkspaceCreateSyncPayload{
			ID:           localWS.ID,
			Name:         encryptedName,
			DEKEncrypted: encryptedDEK,
			Seats:        seatsCount,
		}
		b, _ := json.Marshal(payload)
		_ = s.syncPendingRepo.CreateSyncPending(ctx, &domain.SyncPending{
			Type: "workspace_create",
			Data: string(b),
		})
	}

	// Return plaintext struct for UI display
	return &domain.Workspace{
		ID:           localWS.ID,
		Name:         name,
		Status:       localWS.Status,
		Role:         localWS.Role,
		DEKEncrypted: localWS.DEKEncrypted,
		CreatedAt:    localWS.CreatedAt,
		UpdatedAt:    localWS.UpdatedAt,
	}, nil
}

func (s *auth) DeleteWorkspace(ctx context.Context, workspaceID, password string) error {
	workspaceID = strings.TrimSpace(workspaceID)
	if workspaceID == "" {
		return errors.New("workspace ID is required")
	}

	if s.workspaceRepo != nil {
		if activeList, err := s.workspaceRepo.GetLocalWorkspaces(ctx); err == nil && len(activeList) <= 1 {
			return errors.New("cannot delete your last remaining workspace")
		}
	}

	if s.isGuest() {
		if s.workspaceRepo != nil {
			_ = s.workspaceRepo.SoftDeleteWorkspace(ctx, workspaceID, time.Now().UTC())
		}
		return nil
	}

	s.mu.RLock()
	user := s.currentUser
	s.mu.RUnlock()
	if IsUserSubscriptionExpired(user, time.Now()) {
		return domain.ErrWorkspaceReadOnly
	}

	password = strings.TrimSpace(password)
	if password == "" {
		return errors.New("password is required")
	}

	// 1. Soft-delete in local SQLite (moves to Trash for 30 days)
	if s.workspaceRepo != nil {
		_ = s.workspaceRepo.SoftDeleteWorkspace(ctx, workspaceID, time.Now().UTC())
	}

	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	pushed := false
	if token != "" {
		if err := s.withAuthRetry(ctx, func(tok string) error {
			return s.client.DeleteWorkspace(ctx, tok, workspaceID, password)
		}); err == nil {
			pushed = true
		} else {
			if s.workspaceRepo != nil {
				_ = s.workspaceRepo.RestoreWorkspace(ctx, workspaceID)
			}
			log.Warn().Err(err).Str("workspace_id", workspaceID).Msg("Failed to push delete workspace to server")
			return err
		}
	}

	if !pushed && s.syncPendingRepo != nil {
		payload := domain.WorkspaceDeleteSyncPayload{WorkspaceID: workspaceID, Password: password}
		b, _ := json.Marshal(payload)
		_ = s.syncPendingRepo.CreateSyncPending(ctx, &domain.SyncPending{
			Type: "workspace_delete",
			Data: string(b),
		})
	}

	return nil
}

func (s *auth) ListTrashedWorkspaces(ctx context.Context) ([]*domain.Workspace, error) {
	cutoff := time.Now().UTC().AddDate(0, 0, -30)
	var list []*domain.Workspace

	if !s.isGuest() && s.client != nil {
		s.mu.RLock()
		token := s.accessToken
		s.mu.RUnlock()
		if token != "" {
			if remoteList, err := withAuthRetryVal(s, ctx, func(tok string) ([]*domain.Workspace, error) {
				return s.client.ListTrashedWorkspaces(ctx, tok)
			}); err == nil {
				if s.workspaceRepo != nil && len(remoteList) > 0 {
					_ = s.workspaceRepo.UpsertWorkspaces(ctx, remoteList)
				}
				list = remoteList
			} else {
				log.Debug().Err(err).Msg("Failed to fetch trashed workspaces from server, falling back to local")
			}
		}
	}

	if s.workspaceRepo != nil {
		localList, err := s.workspaceRepo.ListTrashedWorkspaces(ctx, cutoff)
		if err == nil && len(list) == 0 {
			list = localList
		}
	}

	for _, ws := range list {
		if ws == nil {
			continue
		}
		if dek, err := s.getWorkspaceDEK(ctx, ws.ID); err == nil && dek != "" {
			if dec, err := security.DecryptAES(ws.Name, dek); err == nil && dec != "" {
				ws.Name = dec
			}
		}
	}

	return list, nil
}

func (s *auth) RestoreWorkspace(ctx context.Context, workspaceID string) (*domain.Workspace, error) {
	workspaceID = strings.TrimSpace(workspaceID)
	if workspaceID == "" {
		return nil, errors.New("workspace ID is required")
	}

	var restored *domain.Workspace
	if !s.isGuest() && s.client != nil {
		s.mu.RLock()
		token := s.accessToken
		s.mu.RUnlock()
		if token != "" {
			res, err := withAuthRetryVal(s, ctx, func(tok string) (*domain.Workspace, error) {
				return s.client.RestoreWorkspace(ctx, tok, workspaceID)
			})
			if err != nil {
				return nil, err
			}
			restored = res
		}
	}

	if s.workspaceRepo != nil {
		if restored != nil {
			_ = s.workspaceRepo.UpsertWorkspaces(ctx, []*domain.Workspace{restored})
		} else {
			_ = s.workspaceRepo.RestoreWorkspace(ctx, workspaceID)
		}
	}

	if restored != nil {
		if dek, err := s.getWorkspaceDEK(ctx, restored.ID); err == nil && dek != "" {
			if dec, err := security.DecryptAES(restored.Name, dek); err == nil && dec != "" {
				restored.Name = dec
			}
		}
	}

	emitEvent("workspaces:updated", workspaceID)
	return restored, nil
}

func (s *auth) LeaveWorkspace(ctx context.Context, workspaceID, password string) error {
	workspaceID = strings.TrimSpace(workspaceID)
	if workspaceID == "" {
		return errors.New("workspace ID is required")
	}

	if s.isGuest() {
		if s.workspaceRepo != nil {
			_ = s.workspaceRepo.DeleteWorkspace(ctx, workspaceID)
		}
		return nil
	}

	password = strings.TrimSpace(password)
	if password == "" {
		return errors.New("password is required")
	}

	// 1. Delete from local SQLite
	if s.workspaceRepo != nil {
		_ = s.workspaceRepo.DeleteWorkspace(ctx, workspaceID)
	}

	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	pushed := false
	if token != "" {
		if err := s.withAuthRetry(ctx, func(tok string) error {
			return s.client.PostLeaveWorkspace(ctx, tok, workspaceID, password)
		}); err == nil {
			pushed = true
		} else {
			log.Warn().Err(err).Str("workspace_id", workspaceID).Msg("Failed to push leave workspace to server, queuing")
			return err
		}
	}

	if !pushed && s.syncPendingRepo != nil {
		payload := domain.WorkspaceLeaveSyncPayload{WorkspaceID: workspaceID, Password: password}
		b, _ := json.Marshal(payload)
		_ = s.syncPendingRepo.CreateSyncPending(ctx, &domain.SyncPending{
			Type: "workspace_leave",
			Data: string(b),
		})
	}

	return nil
}

func (s *auth) DowngradeWorkspace(ctx context.Context, workspaceID string) (*domain.Workspace, error) {
	workspaceID = strings.TrimSpace(workspaceID)
	if workspaceID == "" {
		return nil, errors.New("workspace ID is required")
	}

	ws, err := withAuthRetryVal(s, ctx, func(tok string) (*domain.Workspace, error) {
		return s.client.PostDowngradeWorkspace(ctx, tok, workspaceID)
	})
	if err != nil {
		return nil, err
	}

	if s.workspaceRepo != nil {
		_ = s.workspaceRepo.UpsertWorkspaces(ctx, []*domain.Workspace{ws})
	}

	return ws, nil
}

func (s *auth) UpgradeWorkspace(ctx context.Context, workspaceID string, seats int) (*domain.Workspace, error) {
	workspaceID = strings.TrimSpace(workspaceID)
	if workspaceID == "" {
		return nil, errors.New("workspace ID is required")
	}

	if seats < 3 {
		seats = 3
	}

	ws, err := withAuthRetryVal(s, ctx, func(tok string) (*domain.Workspace, error) {
		return s.client.PostUpgradeWorkspace(ctx, tok, workspaceID, seats)
	})
	if err != nil {
		return nil, err
	}

	if s.workspaceRepo != nil {
		_ = s.workspaceRepo.UpsertWorkspaces(ctx, []*domain.Workspace{ws})
	}

	return ws, nil
}

func (s *auth) RemoveWorkspaceUser(ctx context.Context, workspaceID, targetUserID string) error {
	workspaceID = strings.TrimSpace(workspaceID)
	targetUserID = strings.TrimSpace(targetUserID)
	if workspaceID == "" || targetUserID == "" {
		return errors.New("workspace ID and target user ID are required")
	}

	return s.withAuthRetry(ctx, func(tok string) error {
		return s.client.PostRemoveWorkspaceUser(ctx, tok, workspaceID, targetUserID)
	})
}

func (s *auth) TriggerSync(ctx context.Context) error {
	if s.isGuest() {
		return nil
	}

	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	if token == "" {
		return nil
	}

	// Check latest user status/plan from server on every sync
	if _, err := s.RefreshCurrentUser(ctx); err != nil {
		log.Debug().Err(err).Msg("Failed to refresh user status during sync, using cached user state")
	}

	if !s.isUserProActive() {
		return nil
	}

	// 1. Flush pending mutations
	s.syncPendingMutations(ctx, token)
	// Activity history entries are queued separately from sync_pendings; flush them on every full sync.
	s.pushPendingActivities(ctx)

	// 2. Pull workspaces silently
	workspaces, err := s.PullWorkspaces(ctx)
	if err != nil {
		return err
	}

	// 3. Pull projects gradually for all local workspaces (paced to avoid bursting server after long offline/free periods)
	for i, ws := range workspaces {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		_, _ = s.PullProjects(ctx, ws.ID)
		if i+1 < len(workspaces) {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(150 * time.Millisecond):
			}
		}
	}

	return nil
}

func (s *auth) syncWorkspace(ctx context.Context, workspaceID string) {
	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	if token == "" {
		return
	}

	s.syncPendingMutations(ctx, token)
	if workspaceID != "" {
		_, _ = s.PullProjects(ctx, workspaceID)
	} else {
		_ = s.TriggerSync(ctx)
	}
}


func (s *auth) StartAutoSync(ctx context.Context) {
	if s.isGuest() {
		return
	}

	s.mu.Lock()
	if s.syncStopCh != nil {
		s.mu.Unlock()
		return
	}
	stopCh := make(chan struct{})
	s.syncStopCh = stopCh
	s.mu.Unlock()

	go func() {
		log.Info().Msg("gRPC real-time event streaming sync worker initialized")

		// 1. Initial catch-up sync on startup
		initCtx, initCancel := context.WithTimeout(ctx, 15*time.Second)
		_ = s.TriggerSync(initCtx)
		initCancel()

		// Heartbeat safety net (5 minutes) in a dedicated goroutine so it runs even while stream.Recv() blocks
		go func() {
			heartbeat := time.NewTicker(5 * time.Minute)
			defer heartbeat.Stop()
			for {
				select {
				case <-stopCh:
					return
				case <-ctx.Done():
					return
				case <-heartbeat.C:
					bgCtx, bgCancel := context.WithTimeout(ctx, 15*time.Second)
					_ = s.TriggerSync(bgCtx)
					bgCancel()
				}
			}
		}()

		for {
			select {
			case <-stopCh:
				log.Info().Msg("gRPC streaming sync worker stopped")
				return
			case <-ctx.Done():
				log.Info().Msg("gRPC streaming sync worker context cancelled")
				return
			default:
			}

			s.mu.RLock()
			token := s.accessToken
			s.mu.RUnlock()

			if token == "" {
				select {
				case <-stopCh:
					return
				case <-ctx.Done():
					return
				case <-time.After(2 * time.Second):
					continue
				}
			}

			// Open gRPC live event stream
			streamCtx, streamCancel := context.WithCancel(ctx)
			go func() {
				select {
				case <-stopCh:
					streamCancel()
				case <-ctx.Done():
					streamCancel()
				case <-streamCtx.Done():
				}
			}()

			stream, err := withAuthRetryVal(s, streamCtx, func(tok string) (pb.EventService_StreamEventsClient, error) {
				return s.client.StreamEvents(streamCtx, tok, nil)
			})
			if err != nil {
				streamCancel()
				log.Debug().Err(err).Msg("gRPC event stream connect failed, retrying in 3s...")
				select {
				case <-stopCh:
					return
				case <-ctx.Done():
					return
				case <-time.After(3 * time.Second):
					continue
				}
			}

			log.Info().Msg("Connected to gRPC live event stream for real-time synchronization")

			// Re-sync catch up on stream connection/reconnection
			catchUpCtx, catchUpCancel := context.WithTimeout(ctx, 10*time.Second)
			_ = s.TriggerSync(catchUpCtx)
			catchUpCancel()

			// Event receiving loop
			for {
				select {
				case <-stopCh:
					streamCancel()
					return
				case <-ctx.Done():
					streamCancel()
					return
				default:
				}

				event, recvErr := stream.Recv()
				if recvErr != nil {
					log.Debug().Err(recvErr).Msg("gRPC live event stream closed or lost, reconnecting...")
					streamCancel()
					break
				}

				if event != nil {
					log.Info().Str("event_type", event.Type.String()).Str("workspace_id", event.WorkspaceId).Msg("Live workspace event received via gRPC, triggering instant targeted sync")
					// Small jitter (100-500ms) prevents thundering-herd Pull* bursts when hundreds of clients receive an event at once.
					jitter := time.Duration(100+rand.IntN(400)) * time.Millisecond
					select {
					case <-stopCh:
						streamCancel()
						return
					case <-ctx.Done():
						streamCancel()
						return
					case <-time.After(jitter):
					}
					syncCtx, syncCancel := context.WithTimeout(ctx, 10*time.Second)
					if event.Type == pb.EventType_EVENT_TYPE_PROJECT_ACTIVITY {
						// History entries only need a pull for that project, not a full workspace sync.
						s.handleProjectActivityEvent(syncCtx, event.PayloadJson)
						syncCancel()
						continue
					}
					switch event.Type {
					case pb.EventType_EVENT_TYPE_SUBSCRIPTION_CHANGED, pb.EventType_EVENT_TYPE_WORKSPACE_UPDATED:
						// Refresh user status/plan and workspace records on subscription/workspace events.
						if _, err := s.RefreshCurrentUser(syncCtx); err != nil {
							log.Debug().Err(err).Msg("Failed to refresh user after subscription event")
						}
						if _, err := s.PullWorkspaces(syncCtx); err != nil {
							log.Warn().Err(err).Msg("Failed to pull workspaces after subscription event")
						} else {
							emitEvent("workspaces:updated", event.WorkspaceId)
						}
					}
					if event.WorkspaceId != "" {
						s.syncWorkspace(syncCtx, event.WorkspaceId)
					} else {
						_ = s.TriggerSync(syncCtx)
					}
					syncCancel()
				}
			}

			// Small backoff before reconnecting to prevent busy-looping
			select {
			case <-stopCh:
				return
			case <-ctx.Done():
				return
			case <-time.After(1 * time.Second):
			}
		}
	}()
}

func (s *auth) StopAutoSync() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.syncStopCh != nil {
		close(s.syncStopCh)
		s.syncStopCh = nil
	}
	s.syncTicker = nil
	log.Info().Msg("Background auto-sync worker stopped")
}


func (s *auth) PullProjects(ctx context.Context, workspaceID string) ([]*domain.Project, error) {
	if s.isGuest() || !s.isUserProActive() {
		return s.GetLocalProjects(ctx, workspaceID)
	}

	workspaceID = strings.TrimSpace(workspaceID)
	if workspaceID == "" {
		return nil, domain.ErrInvalidInput
	}

	s.syncPendingMutations(ctx, s.GetSessionToken())

	syncType := "pull_projects:" + workspaceID
	var lastSync string
	if s.syncLatestRepo != nil {
		lastSync, _ = s.syncLatestRepo.GetLastSync(ctx, syncType)
	}

	projects, err := withAuthRetryVal(s, ctx, func(token string) ([]*domain.Project, error) {
		return s.client.PullProjects(ctx, token, workspaceID, lastSync)
	})
	if err != nil {
		return nil, err
	}

	// 1. Save raw encrypted projects into local SQLite
	if s.projectRepo != nil {
		if err := s.projectRepo.UpsertProjects(ctx, projects); err != nil {
			log.Warn().Err(err).Str("workspace_id", workspaceID).Msg("Failed to upsert pulled projects to local SQLite")
		}
	}

	if s.syncLatestRepo != nil {
		_ = s.syncLatestRepo.UpsertLastSync(ctx, syncType, time.Now().UTC().Format(time.RFC3339))
	}

	// 2. Decrypt project names and descriptions using workspace DEK for UI / caller
	dek, _ := s.getWorkspaceDEK(ctx, workspaceID)
	result := make([]*domain.Project, 0, len(projects))
	for _, p := range projects {
		if strings.EqualFold(p.Status, "deleted") {
			continue
		}
		pCopy := *p
		if dek != "" {
			if decName, err := security.DecryptAES(pCopy.Name, dek); err == nil && decName != "" {
				pCopy.Name = decName
			}
			if pCopy.Description != "" {
				if decDesc, err := security.DecryptAES(pCopy.Description, dek); err == nil && decDesc != "" {
					pCopy.Description = decDesc
				}
			}
		}
		result = append(result, &pCopy)
	}

	return result, nil
}

func (s *auth) GetLocalProjects(ctx context.Context, workspaceID string) ([]*domain.Project, error) {
	if s.projectRepo == nil {
		return []*domain.Project{}, nil
	}
	projects, err := s.projectRepo.GetLocalProjectsByWorkspace(ctx, workspaceID)
	if err != nil {
		return nil, err
	}

	dek, _ := s.getWorkspaceDEK(ctx, workspaceID)
	var targetWS *domain.Workspace
	if s.workspaceRepo != nil {
		if wsList, err := s.workspaceRepo.GetLocalWorkspaces(ctx); err == nil {
			for _, w := range wsList {
				if w.ID == workspaceID {
					targetWS = w
					break
				}
			}
		}
	}

	result := make([]*domain.Project, len(projects))
	for i, p := range projects {
		pCopy := *p
		var decName string
		if dek != "" {
			if d, err := security.DecryptAES(pCopy.Name, dek); err == nil && d != "" {
				decName = d
			}
		}
		if decName == "" && targetWS != nil && targetWS.DEKEncrypted != "" {
			if d, err := security.DecryptAES(pCopy.Name, targetWS.DEKEncrypted); err == nil && d != "" {
				decName = d
				if dek != "" {
					if reEnc, err := security.EncryptAES(decName, dek); err == nil && reEnc != "" {
						_ = s.projectRepo.UpdateProject(ctx, pCopy.ID, reEnc, pCopy.Description)
					}
				}
			}
		}
		if decName != "" {
			pCopy.Name = decName
		}

		var decDesc string
		if dek != "" && pCopy.Description != "" {
			if d, err := security.DecryptAES(pCopy.Description, dek); err == nil && d != "" {
				decDesc = d
			}
		}
		if decDesc == "" && pCopy.Description != "" && targetWS != nil && targetWS.DEKEncrypted != "" {
			if d, err := security.DecryptAES(pCopy.Description, targetWS.DEKEncrypted); err == nil && d != "" {
				decDesc = d
				if dek != "" {
					if reEnc, err := security.EncryptAES(decDesc, dek); err == nil && reEnc != "" {
						_ = s.projectRepo.UpdateProject(ctx, pCopy.ID, pCopy.Name, reEnc)
					}
				}
			}
		}
		if decDesc != "" {
			pCopy.Description = decDesc
		}
		result[i] = &pCopy
	}

	return result, nil
}

func (s *auth) CreateProject(ctx context.Context, workspaceID, name, description string) (*domain.Project, error) {
	if err := s.ensureWorkspaceWritable(ctx, workspaceID); err != nil {
		return nil, err
	}
	workspaceID = strings.TrimSpace(workspaceID)
	name = strings.TrimSpace(name)
	description = strings.TrimSpace(description)

	if workspaceID == "" || name == "" {
		return nil, errors.New("workspace ID and project name are required")
	}

	// 1. Encrypt name & description with DEK for SQLite & server
	dek, err := s.resolveMutationDEK(ctx, workspaceID)
	if err != nil {
		return nil, err
	}
	encryptedName, err := encryptIfDEKAvailable(name, dek)
	if err != nil {
		return nil, err
	}
	encryptedDesc, err := encryptIfDEKAvailable(description, dek)
	if err != nil {
		return nil, err
	}

	now := time.Now().UTC().Format(time.RFC3339)
	projUUID, _ := uuid.NewV7()
	localProject := &domain.Project{
		ID:          projUUID.String(),
		WorkspaceID: workspaceID,
		Name:        encryptedName, // Stored encrypted in SQLite
		Description: encryptedDesc,
		Role:        "owner",
		Status:      "active",
		CreatedAt:   now,
		UpdatedAt:   now,
	}

	// Verify workspace status
	if s.workspaceRepo != nil {
		wsList, err := s.workspaceRepo.GetLocalWorkspaces(ctx)
		if err == nil {
			for _, ws := range wsList {
				if ws.ID == workspaceID {
					if ws.Status == "inactive" || ws.Status == "expired" {
						return nil, errors.New("cannot create project: workspace is inactive or expired")
					}
					break
				}
			}
		}
	}

	// 2. Push to server if online
	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	pushedToServer := false
	if token != "" {
		created, err := withAuthRetryVal(s, ctx, func(tok string) (*domain.Project, error) {
			return s.client.PostCreateProject(ctx, tok, workspaceID, encryptedName, encryptedDesc)
		})
		if err == nil && created != nil {
			pushedToServer = true
			localProject.ID = created.ID
			localProject.CreatedAt = created.CreatedAt
			localProject.UpdatedAt = created.UpdatedAt
		} else {
			log.Warn().Err(err).Str("workspace_id", workspaceID).Msg("Failed to push project create to server, queueing mutation")
		}
	}

	// 3. Save encrypted project to local SQLite
	if s.projectRepo != nil {
		_ = s.projectRepo.UpsertProjects(ctx, []*domain.Project{localProject})
	}

	if s.isGuest() {
		return &domain.Project{
			ID:          localProject.ID,
			WorkspaceID: workspaceID,
			Name:        name,
			Description: description,
			Role:        localProject.Role,
			Status:      localProject.Status,
			CreatedAt:   localProject.CreatedAt,
			UpdatedAt:   localProject.UpdatedAt,
		}, nil
	}

	// 4. If push failed / offline, queue to sync_pendings
	if !pushedToServer && s.syncPendingRepo != nil {
		payload := domain.ProjectCreateSyncPayload{
			ID:          localProject.ID,
			WorkspaceID: workspaceID,
			Name:        encryptedName,
			Description: encryptedDesc,
		}
		payloadBytes, _ := json.Marshal(payload)
		_ = s.syncPendingRepo.CreateSyncPending(ctx, &domain.SyncPending{
			Type: "project_create",
			Data: string(payloadBytes),
		})
	}

	// Return plaintext struct for UI display
	return &domain.Project{
		ID:          localProject.ID,
		WorkspaceID: workspaceID,
		Name:        name,
		Description: description,
		Role:        localProject.Role,
		Status:      localProject.Status,
		CreatedAt:   localProject.CreatedAt,
		UpdatedAt:   localProject.UpdatedAt,
	}, nil
}

func (s *auth) UpdateProject(ctx context.Context, projectID, name, description string) error {
	if err := s.ensureProjectWritable(ctx, projectID); err != nil {
		return err
	}
	projectID = strings.TrimSpace(projectID)
	name = strings.TrimSpace(name)
	description = strings.TrimSpace(description)

	if projectID == "" || name == "" {
		return errors.New("project ID and name are required")
	}

	var workspaceID string
	if s.projectRepo != nil {
		if p, err := s.projectRepo.GetProjectByID(ctx, projectID); err == nil && p != nil {
			workspaceID = p.WorkspaceID
		}
	}

	// Verify workspace status
	if workspaceID != "" && s.workspaceRepo != nil {
		wsList, err := s.workspaceRepo.GetLocalWorkspaces(ctx)
		if err == nil {
			for _, ws := range wsList {
				if ws.ID == workspaceID {
					if ws.Status == "inactive" || ws.Status == "expired" {
						return errors.New("cannot update project: workspace is inactive or expired")
					}
					break
				}
			}
		}
	}

	// 1. Mark older pending syncs for this project as sent/superseded
	if s.syncPendingRepo != nil {
		_ = s.syncPendingRepo.MarkProjectPendingSent(ctx, projectID)
	}

	// 2. Encrypt name & description with workspace DEK for SQLite & server
	encryptedName := name
	encryptedDesc := description
	if workspaceID != "" {
		dek, err := s.resolveMutationDEK(ctx, workspaceID)
		if err != nil {
			return err
		}
		if encryptedName, err = encryptIfDEKAvailable(name, dek); err != nil {
			return err
		}
		if encryptedDesc, err = encryptIfDEKAvailable(description, dek); err != nil {
			return err
		}
	}

	// 3. Update local SQLite with encrypted data
	if s.projectRepo != nil {
		_ = s.projectRepo.UpdateProject(ctx, projectID, encryptedName, encryptedDesc)
	}

	if s.isGuest() {
		return nil
	}

	// 4. Push to server if online
	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	pushedToServer := false
	if token != "" {
		if err := s.withAuthRetry(ctx, func(tok string) error {
			return s.client.PutUpdateProject(ctx, tok, projectID, encryptedName, encryptedDesc)
		}); err == nil {
			pushedToServer = true
		} else {
			log.Warn().Err(err).Str("project_id", projectID).Msg("Failed to push project update to server, queueing to sync_pendings")
		}
	}

	// 5. If push failed / offline, queue to sync_pendings
	if !pushedToServer && s.syncPendingRepo != nil {
		payload := domain.ProjectUpdateSyncPayload{
			ProjectID:   projectID,
			WorkspaceID: workspaceID,
			Name:        encryptedName,
			Description: encryptedDesc,
		}
		payloadBytes, _ := json.Marshal(payload)
		_ = s.syncPendingRepo.CreateSyncPending(ctx, &domain.SyncPending{
			Type: "project_update",
			Data: string(payloadBytes),
		})
	}

	return nil
}

func (s *auth) DeleteProject(ctx context.Context, projectID string) error {
	if err := s.ensureProjectWritable(ctx, projectID); err != nil {
		return err
	}
	projectID = strings.TrimSpace(projectID)
	if projectID == "" {
		return domain.ErrInvalidInput
	}

	var workspaceID string
	if s.projectRepo != nil {
		if p, err := s.projectRepo.GetProjectByID(ctx, projectID); err == nil && p != nil {
			workspaceID = p.WorkspaceID
		}
	}

	// Verify workspace status
	if workspaceID != "" && s.workspaceRepo != nil {
		wsList, err := s.workspaceRepo.GetLocalWorkspaces(ctx)
		if err == nil {
			for _, ws := range wsList {
				if ws.ID == workspaceID {
					if ws.Status == "inactive" || ws.Status == "expired" {
						return errors.New("cannot delete project: workspace is inactive or expired")
					}
					break
				}
			}
		}
	}

	// 1. Mark older pending syncs for this project as superseded
	if s.syncPendingRepo != nil {
		_ = s.syncPendingRepo.MarkProjectPendingSent(ctx, projectID)
	}

	// 2. Delete locally from SQLite
	if s.projectRepo != nil {
		_ = s.projectRepo.DeleteProject(ctx, projectID)
	}

	if s.isGuest() {
		return nil
	}

	// 3. Push to server if online
	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	pushedToServer := false
	if token != "" {
		s.syncPendingMutations(ctx, token)
		if err := s.withAuthRetry(ctx, func(tok string) error {
			return s.client.DeleteProject(ctx, tok, projectID)
		}); err == nil {
			pushedToServer = true
		} else {
			log.Warn().Err(err).Str("project_id", projectID).Msg("Failed to push project delete to server, queuing to sync_pendings")
		}
	}

	// 4. If push failed / offline, queue to sync_pendings
	if !pushedToServer && s.syncPendingRepo != nil {
		payload := domain.ProjectDeleteSyncPayload{
			ProjectID:   projectID,
			WorkspaceID: workspaceID,
		}
		payloadBytes, _ := json.Marshal(payload)
		_ = s.syncPendingRepo.CreateSyncPending(ctx, &domain.SyncPending{
			Type: "project_delete",
			Data: string(payloadBytes),
		})
	}

	return nil
}

func (s *auth) backgroundSyncEnvironments(ctx context.Context, projectID, token string, localEnvs []*domain.Environment) {
	s.syncPendingMutations(ctx, token)

	syncType := "pull_environments:" + projectID
	var lastSync string
	if s.syncLatestRepo != nil {
		lastSync, _ = s.syncLatestRepo.GetLastSync(ctx, syncType)
	}

	pulled, err := withAuthRetryVal(s, ctx, func(tok string) ([]*domain.Environment, error) {
		return s.client.PullEnvironments(ctx, tok, projectID, lastSync)
	})
	if err != nil {
		log.Warn().Err(err).Str("project_id", projectID).Msg("Failed to pull environments from server in background")
		return
	}

	if s.projectRepo != nil && len(pulled) > 0 {
		_ = s.projectRepo.UpsertEnvironments(ctx, projectID, pulled)
		emitEvent("project:updated:"+projectID, "environments")
	}

	if s.syncLatestRepo != nil {
		_ = s.syncLatestRepo.UpsertLastSync(ctx, syncType, time.Now().UTC().Format(time.RFC3339))
	}

	if len(pulled) == 0 && len(localEnvs) > 0 && lastSync == "" {
		if synced, syncErr := withAuthRetryVal(s, ctx, func(tok string) ([]*domain.Environment, error) {
			return s.client.SyncEnvironments(ctx, tok, projectID, localEnvs)
		}); syncErr == nil && len(synced) > 0 {
			if s.projectRepo != nil {
				_ = s.projectRepo.UpsertEnvironments(ctx, projectID, synced)
			}
		}
	}
}

func (s *auth) GetEnvironments(ctx context.Context, projectID string) ([]*domain.Environment, error) {
	projectID = strings.TrimSpace(projectID)
	if projectID == "" {
		return []*domain.Environment{}, nil
	}

	var workspaceID string
	if s.projectRepo != nil {
		if p, err := s.projectRepo.GetProjectByID(ctx, projectID); err == nil && p != nil {
			workspaceID = p.WorkspaceID
		}
	}

	dek, resolvedWid, _ := s.getWorkspaceDEKByProject(ctx, projectID)
	if workspaceID == "" {
		workspaceID = resolvedWid
	}

	// 1. Read local SQLite first
	var localEnvs []*domain.Environment
	if s.projectRepo != nil {
		localEnvs, _ = s.projectRepo.GetLocalEnvironmentsByProject(ctx, projectID)
	}

	// Helper to decrypt environment slice and auto-encrypt plaintext in SQLite
	decryptEnvs := func(envs []*domain.Environment) []*domain.Environment {
		if dek == "" {
			return envs
		}
		result := make([]*domain.Environment, len(envs))
		var toUpdate []*domain.Environment
		for i, e := range envs {
			eCopy := *e
			var updatedEnc bool
			encEnv := eCopy
			if decName, err := security.DecryptAES(eCopy.Name, dek); err == nil && decName != "" {
				eCopy.Name = decName
			} else if eCopy.Name != "" {
				if enc, err := security.EncryptAES(eCopy.Name, dek); err == nil && enc != "" {
					encEnv.Name = enc
					updatedEnc = true
				}
			}
			var decVals []*domain.EnvironmentValue
			var encVals []*domain.EnvironmentValue
			for _, v := range e.Values {
				vCopy := *v
				encV := vCopy
				if decVName, err := security.DecryptAES(vCopy.Name, dek); err == nil && decVName != "" {
					vCopy.Name = decVName
				} else if vCopy.Name != "" {
					if enc, err := security.EncryptAES(vCopy.Name, dek); err == nil && enc != "" {
						encV.Name = enc
						updatedEnc = true
					}
				}
				if decVal, err := security.DecryptAES(vCopy.Value, dek); err == nil && decVal != "" {
					vCopy.Value = decVal
				} else if vCopy.Value != "" {
					if enc, err := security.EncryptAES(vCopy.Value, dek); err == nil && enc != "" {
						encV.Value = enc
						updatedEnc = true
					}
				}
				decVals = append(decVals, &vCopy)
				encVals = append(encVals, &encV)
			}
			if updatedEnc {
				encEnv.Values = encVals
				toUpdate = append(toUpdate, &encEnv)
			}
			eCopy.Values = decVals
			result[i] = &eCopy
		}
		if len(toUpdate) > 0 && s.projectRepo != nil {
			_ = s.projectRepo.UpsertEnvironments(ctx, projectID, toUpdate)
		}
		return result
	}

	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	// Local-first: if local data exists, return immediately and sync in background
	if len(localEnvs) > 0 {
		decrypted := decryptEnvs(localEnvs)
		if token != "" && !s.isGuest() {
			go func() {
				bgCtx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
				defer cancel()
				s.backgroundSyncEnvironments(bgCtx, projectID, token, localEnvs)
			}()
		}
		return decrypted, nil
	}

	if token == "" || s.isGuest() {
		return decryptEnvs(localEnvs), nil
	}

	s.syncPendingMutations(ctx, token)

	// Fallback when local is empty: pull from server synchronously
	syncType := "pull_environments:" + projectID
	var lastSync string
	if s.syncLatestRepo != nil {
		lastSync, _ = s.syncLatestRepo.GetLastSync(ctx, syncType)
	}

	pulled, err := withAuthRetryVal(s, ctx, func(tok string) ([]*domain.Environment, error) {
		return s.client.PullEnvironments(ctx, tok, projectID, lastSync)
	})
	if err != nil {
		log.Warn().Err(err).Str("project_id", projectID).Msg("Failed to pull environments from server, returning local")
		return decryptEnvs(localEnvs), nil
	}

	if s.projectRepo != nil && len(pulled) > 0 {
		_ = s.projectRepo.UpsertEnvironments(ctx, projectID, pulled)
	}

	if s.syncLatestRepo != nil {
		_ = s.syncLatestRepo.UpsertLastSync(ctx, syncType, time.Now().UTC().Format(time.RFC3339))
	}

	return decryptEnvs(pulled), nil
}


func (s *auth) SaveEnvironment(ctx context.Context, projectID string, env *domain.Environment) (*domain.Environment, error) {
	if err := s.ensureProjectWritable(ctx, projectID); err != nil {
		return nil, err
	}
	projectID = strings.TrimSpace(projectID)
	if projectID == "" || env == nil {
		return nil, domain.ErrInvalidInput
	}

	var workspaceID string
	if s.projectRepo != nil {
		if p, err := s.projectRepo.GetProjectByID(ctx, projectID); err == nil && p != nil {
			workspaceID = p.WorkspaceID
		}
	}

	if _, err := uuid.Parse(env.ID); err != nil {
		id, err := uuid.NewV7()
		if err != nil {
			id = uuid.Must(uuid.NewRandom())
		}
		env.ID = id.String()
	}
	env.ProjectID = projectID

	dek, resolvedWid, err := s.resolveMutationDEKByProject(ctx, projectID)
	if err != nil {
		return nil, err
	}
	if workspaceID == "" {
		workspaceID = resolvedWid
	}

	// Encrypt environment name and values with DEK
	encName, err := encryptIfDEKAvailable(env.Name, dek)
	if err != nil {
		return nil, err
	}

	var encVals []*domain.EnvironmentValue
	for _, v := range env.Values {
		if _, err := uuid.Parse(v.ID); err != nil {
			vid, err := uuid.NewV7()
			if err != nil {
				vid = uuid.Must(uuid.NewRandom())
			}
			v.ID = vid.String()
		}
		v.EnvID = env.ID

		valName, err := encryptIfDEKAvailable(v.Name, dek)
		if err != nil {
			return nil, err
		}
		valVal, err := encryptIfDEKAvailable(v.Value, dek)
		if err != nil {
			return nil, err
		}
		encVals = append(encVals, &domain.EnvironmentValue{
			ID:    v.ID,
			EnvID: v.EnvID,
			Name:  valName,
			Value: valVal,
		})
	}

	encryptedEnv := &domain.Environment{
		ID:        env.ID,
		ProjectID: projectID,
		Name:      encName,
		Color:     env.Color,
		Values:    encVals,
	}

	// 1. Save to local SQLite
	if s.projectRepo != nil {
		oldEnv, _ := s.projectRepo.GetEnvironmentByID(ctx, env.ID)
		if err := s.projectRepo.UpsertEnvironment(ctx, encryptedEnv); err != nil {
			log.Warn().Err(err).Str("env_id", env.ID).Msg("Failed to save environment to local SQLite")
		} else {
			s.recordEnvironmentSaved(ctx, projectID, workspaceID, dek, oldEnv, env)
		}
	}

	if s.isGuest() {
		return env, nil
	}

	// 2. Try push to server if online
	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	pushedToServer := false
	if token != "" {
		s.syncPendingMutations(ctx, token)
		if _, err := withAuthRetryVal(s, ctx, func(tok string) (*domain.Environment, error) {
			return s.client.UpsertEnvironment(ctx, tok, projectID, encryptedEnv)
		}); err == nil {
			pushedToServer = true
		} else {
			log.Warn().Err(err).Str("project_id", projectID).Str("env_id", env.ID).Msg("Failed to push environment to server, queuing to sync_pendings")
		}
	}

	if !pushedToServer && s.syncPendingRepo != nil {
		payload := domain.EnvironmentSyncPayload{
			ProjectID:   projectID,
			WorkspaceID: workspaceID,
			Environment: encryptedEnv,
		}
		payloadBytes, _ := json.Marshal(payload)
		_ = s.syncPendingRepo.CreateSyncPending(ctx, &domain.SyncPending{
			Type: "environment_upsert",
			Data: string(payloadBytes),
		})
	}

	return env, nil
}

func (s *auth) DeleteEnvironment(ctx context.Context, projectID, envID string) error {
	if err := s.ensureProjectWritable(ctx, projectID); err != nil {
		return err
	}
	projectID = strings.TrimSpace(projectID)
	envID = strings.TrimSpace(envID)
	if projectID == "" || envID == "" {
		return domain.ErrInvalidInput
	}

	var workspaceID string
	if s.projectRepo != nil {
		if p, err := s.projectRepo.GetProjectByID(ctx, projectID); err == nil && p != nil {
			workspaceID = p.WorkspaceID
		}
	}

	// 1. Delete from local SQLite
	if s.projectRepo != nil {
		oldEnv, _ := s.projectRepo.GetEnvironmentByID(ctx, envID)
		dek, _, _ := s.getWorkspaceDEKByProject(ctx, projectID)
		if err := s.projectRepo.DeleteEnvironment(ctx, envID); err != nil {
			log.Warn().Err(err).Str("env_id", envID).Msg("Failed to delete environment from local SQLite")
		} else {
			s.recordEnvironmentDeleted(ctx, projectID, workspaceID, dek, oldEnv)
		}
	}

	if s.isGuest() {
		return nil
	}

	// 2. Try push to server
	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	pushedToServer := false
	if token != "" {
		s.syncPendingMutations(ctx, token)
		if err := s.withAuthRetry(ctx, func(tok string) error {
			return s.client.DeleteEnvironment(ctx, tok, projectID, envID)
		}); err == nil {
			pushedToServer = true
		} else {
			log.Warn().Err(err).Str("project_id", projectID).Str("env_id", envID).Msg("Failed to push environment delete to server, queuing mutation")
		}
	}

	if !pushedToServer && s.syncPendingRepo != nil {
		payload := domain.EnvironmentDeleteSyncPayload{
			ProjectID:     projectID,
			WorkspaceID:   workspaceID,
			EnvironmentID: envID,
		}
		payloadBytes, _ := json.Marshal(payload)
		_ = s.syncPendingRepo.CreateSyncPending(ctx, &domain.SyncPending{
			Type: "environment_delete",
			Data: string(payloadBytes),
		})
	}

	return nil
}

func (s *auth) backgroundSyncFolders(ctx context.Context, projectID, token string, localFolders []*domain.Folder) {
	s.syncPendingMutations(ctx, token)

	syncType := "pull_folders:" + projectID
	var lastSync string
	if s.syncLatestRepo != nil {
		lastSync, _ = s.syncLatestRepo.GetLastSync(ctx, syncType)
	}

	pulled, err := withAuthRetryVal(s, ctx, func(tok string) ([]*domain.Folder, error) {
		return s.client.PullFolders(ctx, tok, projectID, lastSync)
	})
	if err != nil {
		log.Warn().Err(err).Str("project_id", projectID).Msg("Failed to pull folders from server in background")
		return
	}

	if s.projectRepo != nil && len(pulled) > 0 {
		_ = s.projectRepo.UpsertFolders(ctx, projectID, pulled)
		emitEvent("project:updated:"+projectID, "folders")
	}

	if s.syncLatestRepo != nil {
		_ = s.syncLatestRepo.UpsertLastSync(ctx, syncType, time.Now().UTC().Format(time.RFC3339))
	}

	if len(pulled) == 0 && len(localFolders) > 0 && lastSync == "" {
		if synced, syncErr := withAuthRetryVal(s, ctx, func(tok string) ([]*domain.Folder, error) {
			return s.client.SyncFolders(ctx, tok, projectID, localFolders)
		}); syncErr == nil && len(synced) > 0 {
			if s.projectRepo != nil {
				_ = s.projectRepo.UpsertFolders(ctx, projectID, synced)
			}
		}
	}
}

func (s *auth) GetFolders(ctx context.Context, projectID string) ([]*domain.Folder, error) {
	projectID = strings.TrimSpace(projectID)
	if projectID == "" {
		return []*domain.Folder{}, nil
	}

	var workspaceID string
	if s.projectRepo != nil {
		if p, err := s.projectRepo.GetProjectByID(ctx, projectID); err == nil && p != nil {
			workspaceID = p.WorkspaceID
		}
	}

	dek, resolvedWid, _ := s.getWorkspaceDEKByProject(ctx, projectID)
	if workspaceID == "" {
		workspaceID = resolvedWid
	}

	// 1. Read local SQLite first
	var localFolders []*domain.Folder
	if s.projectRepo != nil {
		localFolders, _ = s.projectRepo.GetLocalFoldersByProject(ctx, projectID)
	}

	// Helper to decrypt folder slice and auto-encrypt plaintext in SQLite
	decryptFolders := func(folders []*domain.Folder) []*domain.Folder {
		if dek == "" {
			return folders
		}
		result := make([]*domain.Folder, len(folders))
		var toUpdate []*domain.Folder
		for i, f := range folders {
			fCopy := *f
			if decName, err := security.DecryptAES(fCopy.Name, dek); err == nil && decName != "" {
				fCopy.Name = decName
			} else if fCopy.Name != "" {
				if enc, err := security.EncryptAES(fCopy.Name, dek); err == nil && enc != "" {
					encFolder := fCopy
					encFolder.Name = enc
					toUpdate = append(toUpdate, &encFolder)
				}
			}
			result[i] = &fCopy
		}
		if len(toUpdate) > 0 && s.projectRepo != nil {
			_ = s.projectRepo.UpsertFolders(ctx, projectID, toUpdate)
		}
		return result
	}

	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	// Local-first: if local data exists, return immediately and sync in background
	if len(localFolders) > 0 {
		decrypted := decryptFolders(localFolders)
		if token != "" && !s.isGuest() {
			go func() {
				bgCtx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
				defer cancel()
				s.backgroundSyncFolders(bgCtx, projectID, token, localFolders)
			}()
		}
		return decrypted, nil
	}

	if token == "" || s.isGuest() {
		return decryptFolders(localFolders), nil
	}

	s.syncPendingMutations(ctx, token)

	// Fallback when local is empty: pull from server synchronously
	syncType := "pull_folders:" + projectID
	var lastSync string
	if s.syncLatestRepo != nil {
		lastSync, _ = s.syncLatestRepo.GetLastSync(ctx, syncType)
	}

	pulled, err := withAuthRetryVal(s, ctx, func(tok string) ([]*domain.Folder, error) {
		return s.client.PullFolders(ctx, tok, projectID, lastSync)
	})
	if err != nil {
		log.Warn().Err(err).Str("project_id", projectID).Msg("Failed to pull folders from server, returning local")
		return decryptFolders(localFolders), nil
	}

	if s.projectRepo != nil && len(pulled) > 0 {
		_ = s.projectRepo.UpsertFolders(ctx, projectID, pulled)
	}

	if s.syncLatestRepo != nil {
		_ = s.syncLatestRepo.UpsertLastSync(ctx, syncType, time.Now().UTC().Format(time.RFC3339))
	}

	return decryptFolders(pulled), nil
}


func (s *auth) SaveFolder(ctx context.Context, projectID string, folder *domain.Folder) (*domain.Folder, error) {
	if err := s.ensureProjectWritable(ctx, projectID); err != nil {
		return nil, err
	}
	projectID = strings.TrimSpace(projectID)
	if projectID == "" || folder == nil {
		return nil, domain.ErrInvalidInput
	}

	var workspaceID string
	if s.projectRepo != nil {
		if p, err := s.projectRepo.GetProjectByID(ctx, projectID); err == nil && p != nil {
			workspaceID = p.WorkspaceID
		}
	}

	fID := strings.TrimPrefix(folder.ID, "folder-")
	if _, err := uuid.Parse(fID); err != nil {
		id, err := uuid.NewV7()
		if err != nil {
			id = uuid.Must(uuid.NewRandom())
		}
		folder.ID = id.String()
	} else {
		folder.ID = fID
	}
	if folder.ParentID != "" {
		pID := strings.TrimPrefix(folder.ParentID, "folder-")
		if _, err := uuid.Parse(pID); err != nil {
			folder.ParentID = ""
		} else {
			folder.ParentID = pID
		}
	}
	folder.ProjectID = projectID

	dek, resolvedWid, err := s.resolveMutationDEKByProject(ctx, projectID)
	if err != nil {
		return nil, err
	}
	if workspaceID == "" {
		workspaceID = resolvedWid
	}

	// Encrypt name with DEK
	encName, err := encryptIfDEKAvailable(folder.Name, dek)
	if err != nil {
		return nil, err
	}

	encryptedFolder := &domain.Folder{
		ID:        folder.ID,
		ParentID:  folder.ParentID,
		ProjectID: projectID,
		Name:      encName,
		Sort:      folder.Sort,
	}

	// 1. Save to local SQLite
	if s.projectRepo != nil {
		oldFolder, _ := s.projectRepo.GetFolderByID(ctx, folder.ID)
		if err := s.projectRepo.UpsertFolder(ctx, encryptedFolder); err != nil {
			log.Warn().Err(err).Str("folder_id", folder.ID).Msg("Failed to save folder to local SQLite")
		} else {
			s.recordFolderSaved(ctx, projectID, workspaceID, dek, oldFolder, folder)
		}
	}

	if s.isGuest() {
		return folder, nil
	}

	// 2. Push to server asynchronously in background
	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	if token != "" {
		go func(tok, pid, wid string, ef *domain.Folder) {
			bgCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			s.syncPendingMutations(bgCtx, tok)
			if _, err := withAuthRetryVal(s, bgCtx, func(t string) (*domain.Folder, error) {
				return s.client.UpsertFolder(bgCtx, t, pid, ef)
			}); err != nil {
				log.Warn().Err(err).Str("project_id", pid).Str("folder_id", ef.ID).Msg("Failed to push folder to server, queuing to sync_pendings")
				if s.syncPendingRepo != nil {
					payload := domain.FolderSyncPayload{
						ProjectID:   pid,
						WorkspaceID: wid,
						Folder:      ef,
					}
					payloadBytes, _ := json.Marshal(payload)
					_ = s.syncPendingRepo.CreateSyncPending(bgCtx, &domain.SyncPending{
						Type: "folder_upsert",
						Data: string(payloadBytes),
					})
				}
			}
		}(token, projectID, workspaceID, encryptedFolder)
	} else if s.syncPendingRepo != nil {
		payload := domain.FolderSyncPayload{
			ProjectID:   projectID,
			WorkspaceID: workspaceID,
			Folder:      encryptedFolder,
		}
		payloadBytes, _ := json.Marshal(payload)
		_ = s.syncPendingRepo.CreateSyncPending(ctx, &domain.SyncPending{
			Type: "folder_upsert",
			Data: string(payloadBytes),
		})
	}

	return folder, nil
}

func (s *auth) DeleteFolder(ctx context.Context, projectID, folderID string) error {
	if err := s.ensureProjectWritable(ctx, projectID); err != nil {
		return err
	}
	projectID = strings.TrimSpace(projectID)
	folderID = strings.TrimSpace(folderID)
	if projectID == "" || folderID == "" {
		return domain.ErrInvalidInput
	}

	var workspaceID string
	if s.projectRepo != nil {
		if p, err := s.projectRepo.GetProjectByID(ctx, projectID); err == nil && p != nil {
			workspaceID = p.WorkspaceID
		}
	}

	// 1. Delete from local SQLite
	if s.projectRepo != nil {
		oldFolder, _ := s.projectRepo.GetFolderByID(ctx, folderID)
		subFolders, requests, _ := s.projectRepo.CountFolderDescendants(ctx, folderID)
		dek, _, _ := s.getWorkspaceDEKByProject(ctx, projectID)
		if err := s.projectRepo.DeleteFolder(ctx, folderID); err != nil {
			log.Warn().Err(err).Str("folder_id", folderID).Msg("Failed to delete folder from local SQLite")
		} else {
			s.recordFolderDeleted(ctx, projectID, workspaceID, dek, oldFolder, subFolders, requests)
		}
	}

	if s.isGuest() {
		return nil
	}

	// 2. Push to server asynchronously in background
	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	if token != "" {
		go func(tok, pid, wid, fid string) {
			bgCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			s.syncPendingMutations(bgCtx, tok)
			if err := s.withAuthRetry(bgCtx, func(tok string) error {
				return s.client.DeleteFolder(bgCtx, tok, pid, fid)
			}); err != nil {
				log.Warn().Err(err).Str("project_id", pid).Str("folder_id", fid).Msg("Failed to push folder delete to server, queuing mutation")
				if s.syncPendingRepo != nil {
					payload := domain.FolderDeleteSyncPayload{
						ProjectID:   pid,
						WorkspaceID: wid,
						FolderID:    fid,
					}
					payloadBytes, _ := json.Marshal(payload)
					_ = s.syncPendingRepo.CreateSyncPending(bgCtx, &domain.SyncPending{
						Type: "folder_delete",
						Data: string(payloadBytes),
					})
				}
			}
		}(token, projectID, workspaceID, folderID)
	} else if s.syncPendingRepo != nil {
		payload := domain.FolderDeleteSyncPayload{
			ProjectID:   projectID,
			WorkspaceID: workspaceID,
			FolderID:    folderID,
		}
		payloadBytes, _ := json.Marshal(payload)
		_ = s.syncPendingRepo.CreateSyncPending(ctx, &domain.SyncPending{
			Type: "folder_delete",
			Data: string(payloadBytes),
		})
	}

	return nil
}

func (s *auth) backgroundSyncRequests(ctx context.Context, projectID, token string, localReqs []*domain.Request) {
	s.syncPendingMutations(ctx, token)

	syncType := "pull_requests:" + projectID
	var lastSync string
	if s.syncLatestRepo != nil {
		lastSync, _ = s.syncLatestRepo.GetLastSync(ctx, syncType)
	}

	pulled, err := withAuthRetryVal(s, ctx, func(tok string) ([]*domain.Request, error) {
		return s.client.PullRequests(ctx, tok, projectID, lastSync)
	})
	if err != nil {
		log.Warn().Err(err).Str("project_id", projectID).Msg("Failed to pull requests from server in background")
		return
	}

	if s.projectRepo != nil && len(pulled) > 0 {
		_ = s.projectRepo.UpsertRequests(ctx, projectID, pulled)
		emitEvent("project:updated:"+projectID, "requests")
	}

	if s.syncLatestRepo != nil {
		_ = s.syncLatestRepo.UpsertLastSync(ctx, syncType, time.Now().UTC().Format(time.RFC3339))
	}

	if len(pulled) == 0 && len(localReqs) > 0 && lastSync == "" {
		if synced, syncErr := withAuthRetryVal(s, ctx, func(tok string) ([]*domain.Request, error) {
			return s.client.SyncRequests(ctx, tok, projectID, localReqs)
		}); syncErr == nil && len(synced) > 0 {
			if s.projectRepo != nil {
				_ = s.projectRepo.UpsertRequests(ctx, projectID, synced)
			}
		}
	}
}

func (s *auth) GetRequests(ctx context.Context, projectID string) ([]*domain.Request, error) {
	projectID = strings.TrimSpace(projectID)
	if projectID == "" {
		return []*domain.Request{}, nil
	}

	var workspaceID string
	if s.projectRepo != nil {
		if p, err := s.projectRepo.GetProjectByID(ctx, projectID); err == nil && p != nil {
			workspaceID = p.WorkspaceID
		}
	}

	dek, resolvedWid, _ := s.getWorkspaceDEKByProject(ctx, projectID)
	if workspaceID == "" {
		workspaceID = resolvedWid
	}

	// 1. Read local SQLite first
	var localReqs []*domain.Request
	if s.projectRepo != nil {
		localReqs, _ = s.projectRepo.GetLocalRequestsByProject(ctx, projectID)
	}

	// Helper to decrypt request slice and auto-encrypt plaintext in SQLite
	decryptReqs := func(reqs []*domain.Request) []*domain.Request {
		if dek == "" {
			return reqs
		}
		result := make([]*domain.Request, len(reqs))
		var toUpdate []*domain.Request
		for i, r := range reqs {
			rCopy := *r
			var updatedEnc bool
			encReq := rCopy
			if decName, err := security.DecryptAES(rCopy.Name, dek); err == nil && decName != "" {
				rCopy.Name = decName
			} else if rCopy.Name != "" {
				if enc, err := security.EncryptAES(rCopy.Name, dek); err == nil && enc != "" {
					encReq.Name = enc
					updatedEnc = true
				}
			}
			if rCopy.Config != "" {
				if decConfig, err := security.DecryptAES(rCopy.Config, dek); err == nil && decConfig != "" {
					rCopy.Config = decConfig
				} else {
					if enc, err := security.EncryptAES(rCopy.Config, dek); err == nil && enc != "" {
						encReq.Config = enc
						updatedEnc = true
					}
				}
			}
			if updatedEnc {
				toUpdate = append(toUpdate, &encReq)
			}
			result[i] = &rCopy
		}
		if len(toUpdate) > 0 && s.projectRepo != nil {
			_ = s.projectRepo.UpsertRequests(ctx, projectID, toUpdate)
		}
		return result
	}

	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	// Local-first: if local data exists, return immediately and sync in background
	if len(localReqs) > 0 {
		decrypted := decryptReqs(localReqs)
		if token != "" && !s.isGuest() {
			go func() {
				bgCtx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
				defer cancel()
				s.backgroundSyncRequests(bgCtx, projectID, token, localReqs)
			}()
		}
		return decrypted, nil
	}

	if token == "" || s.isGuest() {
		return decryptReqs(localReqs), nil
	}

	s.syncPendingMutations(ctx, token)

	// Fallback when local is empty: pull from server synchronously
	syncType := "pull_requests:" + projectID
	var lastSync string
	if s.syncLatestRepo != nil {
		lastSync, _ = s.syncLatestRepo.GetLastSync(ctx, syncType)
	}

	pulled, err := withAuthRetryVal(s, ctx, func(tok string) ([]*domain.Request, error) {
		return s.client.PullRequests(ctx, tok, projectID, lastSync)
	})
	if err != nil {
		log.Warn().Err(err).Str("project_id", projectID).Msg("Failed to pull requests from server, returning local")
		return decryptReqs(localReqs), nil
	}

	if s.projectRepo != nil && len(pulled) > 0 {
		_ = s.projectRepo.UpsertRequests(ctx, projectID, pulled)
	}

	if s.syncLatestRepo != nil {
		_ = s.syncLatestRepo.UpsertLastSync(ctx, syncType, time.Now().UTC().Format(time.RFC3339))
	}

	return decryptReqs(pulled), nil
}


func (s *auth) SaveRequest(ctx context.Context, projectID string, req *domain.Request) (*domain.Request, error) {
	if err := s.ensureProjectWritable(ctx, projectID); err != nil {
		return nil, err
	}
	projectID = strings.TrimSpace(projectID)
	if projectID == "" || req == nil {
		return nil, domain.ErrInvalidInput
	}

	var workspaceID string
	if s.projectRepo != nil {
		if p, err := s.projectRepo.GetProjectByID(ctx, projectID); err == nil && p != nil {
			workspaceID = p.WorkspaceID
		}
	}

	rID := strings.TrimPrefix(req.ID, "req-")
	if _, err := uuid.Parse(rID); err != nil {
		id, err := uuid.NewV7()
		if err != nil {
			id = uuid.Must(uuid.NewRandom())
		}
		req.ID = id.String()
	} else {
		req.ID = rID
	}
	if req.FolderID != "" {
		fID := strings.TrimPrefix(req.FolderID, "folder-")
		if _, err := uuid.Parse(fID); err != nil {
			req.FolderID = ""
		} else {
			req.FolderID = fID
		}
	}
	req.ProjectID = projectID

	dek, resolvedWid, err := s.resolveMutationDEKByProject(ctx, projectID)
	if err != nil {
		return nil, err
	}
	if workspaceID == "" {
		workspaceID = resolvedWid
	}

	// Encrypt name and config with DEK
	encName, err := encryptIfDEKAvailable(req.Name, dek)
	if err != nil {
		return nil, err
	}

	encConfig, err := encryptIfDEKAvailable(req.Config, dek)
	if err != nil {
		return nil, err
	}

	reqType := strings.ToLower(strings.TrimSpace(req.Type))
	if reqType != "rest" && reqType != "graphql" && reqType != "grpc" && reqType != "websocket" {
		reqType = "rest"
	}

	encryptedReq := &domain.Request{
		ID:        req.ID,
		FolderID:  req.FolderID,
		ProjectID: projectID,
		Name:      encName,
		Type:      reqType,
		Config:    encConfig,
		Sort:      req.Sort,
	}

	// 1. Save to local SQLite
	if s.projectRepo != nil {
		oldReq, _ := s.projectRepo.GetRequestByID(ctx, req.ID)
		if err := s.projectRepo.UpsertRequest(ctx, encryptedReq); err != nil {
			log.Warn().Err(err).Str("request_id", req.ID).Msg("Failed to save request to local SQLite")
		} else {
			s.recordRequestSaved(ctx, projectID, workspaceID, dek, oldReq, &domain.Request{ID: req.ID, FolderID: req.FolderID, ProjectID: projectID, Name: req.Name, Type: reqType, Config: req.Config})
		}
	}

	if s.isGuest() {
		return req, nil
	}

	// 2. Push to server asynchronously in background
	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	if token != "" {
		go func(tok, pid, wid string, er *domain.Request) {
			bgCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			s.syncPendingMutations(bgCtx, tok)
			if _, err := withAuthRetryVal(s, bgCtx, func(t string) (*domain.Request, error) {
				return s.client.UpsertRequest(bgCtx, t, pid, er)
			}); err != nil {
				log.Warn().Err(err).Str("project_id", pid).Str("request_id", er.ID).Msg("Failed to push request to server, queuing to sync_pendings")
				if s.syncPendingRepo != nil {
					payload := domain.RequestSyncPayload{
						ProjectID:   pid,
						WorkspaceID: wid,
						Request:     er,
					}
					payloadBytes, _ := json.Marshal(payload)
					_ = s.syncPendingRepo.CreateSyncPending(bgCtx, &domain.SyncPending{
						Type: "request_upsert",
						Data: string(payloadBytes),
					})
				}
			}
		}(token, projectID, workspaceID, encryptedReq)
	} else if s.syncPendingRepo != nil {
		payload := domain.RequestSyncPayload{
			ProjectID:   projectID,
			WorkspaceID: workspaceID,
			Request:     encryptedReq,
		}
		payloadBytes, _ := json.Marshal(payload)
		_ = s.syncPendingRepo.CreateSyncPending(ctx, &domain.SyncPending{
			Type: "request_upsert",
			Data: string(payloadBytes),
		})
	}

	return req, nil
}

func (s *auth) DeleteRequest(ctx context.Context, projectID, requestID string) error {
	if err := s.ensureProjectWritable(ctx, projectID); err != nil {
		return err
	}
	projectID = strings.TrimSpace(projectID)
	requestID = strings.TrimSpace(requestID)
	if projectID == "" || requestID == "" {
		return domain.ErrInvalidInput
	}

	var workspaceID string
	if s.projectRepo != nil {
		if p, err := s.projectRepo.GetProjectByID(ctx, projectID); err == nil && p != nil {
			workspaceID = p.WorkspaceID
		}
	}

	// 1. Delete from local SQLite
	if s.projectRepo != nil {
		oldReq, _ := s.projectRepo.GetRequestByID(ctx, requestID)
		dek, _, _ := s.getWorkspaceDEKByProject(ctx, projectID)
		if err := s.projectRepo.DeleteRequest(ctx, requestID); err != nil {
			log.Warn().Err(err).Str("request_id", requestID).Msg("Failed to delete request from local SQLite")
		} else {
			s.recordRequestDeleted(ctx, projectID, workspaceID, dek, oldReq)
		}
	}

	if s.isGuest() {
		return nil
	}

	// 2. Push to server asynchronously in background
	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	if token != "" {
		go func(tok, pid, wid, rid string) {
			bgCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			s.syncPendingMutations(bgCtx, tok)
			if err := s.withAuthRetry(bgCtx, func(tok string) error {
				return s.client.DeleteRequest(bgCtx, tok, pid, rid)
			}); err != nil {
				log.Warn().Err(err).Str("project_id", pid).Str("request_id", rid).Msg("Failed to push request delete to server, queuing mutation")
				if s.syncPendingRepo != nil {
					payload := domain.RequestDeleteSyncPayload{
						ProjectID:   pid,
						WorkspaceID: wid,
						RequestID:   rid,
					}
					payloadBytes, _ := json.Marshal(payload)
					_ = s.syncPendingRepo.CreateSyncPending(bgCtx, &domain.SyncPending{
						Type: "request_delete",
						Data: string(payloadBytes),
					})
				}
			}
		}(token, projectID, workspaceID, requestID)
	} else if s.syncPendingRepo != nil {
		payload := domain.RequestDeleteSyncPayload{
			ProjectID:   projectID,
			WorkspaceID: workspaceID,
			RequestID:   requestID,
		}
		payloadBytes, _ := json.Marshal(payload)
		_ = s.syncPendingRepo.CreateSyncPending(ctx, &domain.SyncPending{
			Type: "request_delete",
			Data: string(payloadBytes),
		})
	}

	return nil
}

func (s *auth) backgroundSyncTestSuites(ctx context.Context, projectID, token string, localSuites []*domain.TestSuite) {
	if s.isGuest() || token == "" {
		return
	}
	s.syncPendingMutations(ctx, token)

	syncType := "pull_test_suites:" + projectID
	var lastSync string
	if s.syncLatestRepo != nil {
		lastSync, _ = s.syncLatestRepo.GetLastSync(ctx, syncType)
	}

	pulled, err := withAuthRetryVal(s, ctx, func(tok string) ([]*domain.TestSuite, error) {
		return s.client.PullTestSuites(ctx, tok, projectID, lastSync)
	})
	if err != nil {
		return
	}

	localMap := make(map[string]bool)
	for _, ls := range localSuites {
		localMap[ls.ID] = true
	}
	remoteMap := make(map[string]bool)
	for _, rs := range pulled {
		remoteMap[rs.ID] = true
		if s.projectRepo != nil {
			_ = s.projectRepo.UpsertTestSuite(ctx, rs)
		}
	}

	if lastSync == "" && len(localSuites) > 0 && len(pulled) == 0 {
		if _, err := withAuthRetryVal(s, ctx, func(tok string) ([]*domain.TestSuite, error) {
			return s.client.SyncTestSuites(ctx, tok, projectID, localSuites)
		}); err != nil {
			log.Warn().Err(err).Str("project_id", projectID).Msg("Background push of local test suites failed")
		}
	}

	if s.syncLatestRepo != nil {
		_ = s.syncLatestRepo.UpsertLastSync(ctx, syncType, time.Now().UTC().Format(time.RFC3339))
	}
}

func (s *auth) GetTestSuites(ctx context.Context, projectID string) ([]*domain.TestSuite, error) {
	projectID = strings.TrimSpace(projectID)
	if projectID == "" {
		return []*domain.TestSuite{}, nil
	}

	dek, _, _ := s.getWorkspaceDEKByProject(ctx, projectID)

	var localSuites []*domain.TestSuite
	if s.projectRepo != nil {
		localSuites, _ = s.projectRepo.GetLocalTestSuitesByProject(ctx, projectID)
	}

	decryptSuites := func(suites []*domain.TestSuite) []*domain.TestSuite {
		if dek == "" {
			return suites
		}
		result := make([]*domain.TestSuite, len(suites))
		for i, ts := range suites {
			tsCopy := *ts
			var updatedEnc bool
			encSuite := tsCopy
			if decName, err := security.DecryptAES(tsCopy.Name, dek); err == nil && decName != "" {
				tsCopy.Name = decName
			} else if tsCopy.Name != "" {
				if enc, err := security.EncryptAES(tsCopy.Name, dek); err == nil && enc != "" {
					encSuite.Name = enc
					updatedEnc = true
				}
			}
			if tsCopy.Config != "" {
				if decConfig, err := security.DecryptAES(tsCopy.Config, dek); err == nil && decConfig != "" {
					tsCopy.Config = decConfig
				} else {
					if enc, err := security.EncryptAES(tsCopy.Config, dek); err == nil && enc != "" {
						encSuite.Config = enc
						updatedEnc = true
					}
				}
			}
			if updatedEnc && s.projectRepo != nil {
				_ = s.projectRepo.UpsertTestSuite(ctx, &encSuite)
			}
			result[i] = &tsCopy
		}
		return result
	}

	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	if len(localSuites) > 0 {
		decrypted := decryptSuites(localSuites)
		if token != "" && !s.isGuest() {
			go func() {
				bgCtx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
				defer cancel()
				s.backgroundSyncTestSuites(bgCtx, projectID, token, localSuites)
			}()
		}
		return decrypted, nil
	}

	if token == "" || s.isGuest() {
		return decryptSuites(localSuites), nil
	}

	s.syncPendingMutations(ctx, token)

	syncType := "pull_test_suites:" + projectID
	var lastSync string
	if s.syncLatestRepo != nil {
		lastSync, _ = s.syncLatestRepo.GetLastSync(ctx, syncType)
	}

	pulled, err := withAuthRetryVal(s, ctx, func(tok string) ([]*domain.TestSuite, error) {
		return s.client.PullTestSuites(ctx, tok, projectID, lastSync)
	})
	if err != nil {
		log.Warn().Err(err).Str("project_id", projectID).Msg("Failed to pull test suites from server, returning local")
		return decryptSuites(localSuites), nil
	}

	if s.projectRepo != nil {
		for _, ts := range pulled {
			_ = s.projectRepo.UpsertTestSuite(ctx, ts)
		}
	}

	if s.syncLatestRepo != nil {
		_ = s.syncLatestRepo.UpsertLastSync(ctx, syncType, time.Now().UTC().Format(time.RFC3339))
	}

	return decryptSuites(pulled), nil
}

func (s *auth) SaveTestSuite(ctx context.Context, projectID string, suite *domain.TestSuite) (*domain.TestSuite, error) {
	if err := s.ensureProjectWritable(ctx, projectID); err != nil {
		return nil, err
	}
	projectID = strings.TrimSpace(projectID)
	if projectID == "" || suite == nil {
		return nil, domain.ErrInvalidInput
	}

	var workspaceID string
	if s.projectRepo != nil {
		if p, err := s.projectRepo.GetProjectByID(ctx, projectID); err == nil && p != nil {
			workspaceID = p.WorkspaceID
		}
	}

	sID := strings.TrimPrefix(suite.ID, "suite-")
	if _, err := uuid.Parse(sID); err != nil {
		id, err := uuid.NewV7()
		if err != nil {
			id = uuid.Must(uuid.NewRandom())
		}
		suite.ID = id.String()
	} else {
		suite.ID = sID
	}
	suite.ProjectID = projectID

	dek, resolvedWid, err := s.resolveMutationDEKByProject(ctx, projectID)
	if err != nil {
		return nil, err
	}
	if workspaceID == "" {
		workspaceID = resolvedWid
	}

	encSuiteName, err := encryptIfDEKAvailable(suite.Name, dek)
	if err != nil {
		return nil, err
	}
	encSuiteConfig, err := encryptIfDEKAvailable(suite.Config, dek)
	if err != nil {
		return nil, err
	}

	encryptedSuite := &domain.TestSuite{
		ID:        suite.ID,
		ProjectID: suite.ProjectID,
		Name:      encSuiteName,
		Config:    encSuiteConfig,
		Sort:      suite.Sort,
	}

	if s.projectRepo != nil {
		if err := s.projectRepo.UpsertTestSuite(ctx, encryptedSuite); err != nil {
			return nil, fmt.Errorf("failed to save test suite locally: %w", err)
		}
	}

	if s.isGuest() {
		return suite, nil
	}

	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	if token != "" {
		go func(tok, pid, wid string, es *domain.TestSuite) {
			bgCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			s.syncPendingMutations(bgCtx, tok)
			if _, err := withAuthRetryVal(s, bgCtx, func(t string) (*domain.TestSuite, error) {
				return s.client.UpsertTestSuite(bgCtx, t, pid, es)
			}); err != nil {
				log.Warn().Err(err).Str("test_suite_id", es.ID).Msg("Failed to sync test suite upsert to server, queuing pending")
				if s.syncPendingRepo != nil {
					payload := domain.TestSuiteSyncPayload{
						ProjectID:   pid,
						WorkspaceID: wid,
						TestSuite:   es,
					}
					payloadBytes, _ := json.Marshal(payload)
					_ = s.syncPendingRepo.CreateSyncPending(bgCtx, &domain.SyncPending{
						Type: "test_suite_upsert",
						Data: string(payloadBytes),
					})
				}
			}
		}(token, projectID, workspaceID, encryptedSuite)
	} else if s.syncPendingRepo != nil {
		payload := domain.TestSuiteSyncPayload{
			ProjectID:   projectID,
			WorkspaceID: workspaceID,
			TestSuite:   encryptedSuite,
		}
		payloadBytes, _ := json.Marshal(payload)
		_ = s.syncPendingRepo.CreateSyncPending(ctx, &domain.SyncPending{
			Type: "test_suite_upsert",
			Data: string(payloadBytes),
		})
	}

	return suite, nil
}

func (s *auth) DeleteTestSuite(ctx context.Context, projectID, testSuiteID string) error {
	if err := s.ensureProjectWritable(ctx, projectID); err != nil {
		return err
	}
	projectID = strings.TrimSpace(projectID)
	testSuiteID = strings.TrimSpace(testSuiteID)
	if projectID == "" || testSuiteID == "" {
		return domain.ErrInvalidInput
	}

	var workspaceID string
	if s.projectRepo != nil {
		if p, err := s.projectRepo.GetProjectByID(ctx, projectID); err == nil && p != nil {
			workspaceID = p.WorkspaceID
		}
	}

	if s.projectRepo != nil {
		if err := s.projectRepo.DeleteTestSuite(ctx, testSuiteID); err != nil {
			log.Warn().Err(err).Str("test_suite_id", testSuiteID).Msg("Failed to delete test suite from local SQLite")
		}
	}

	if s.isGuest() {
		return nil
	}

	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	if token != "" {
		go func(tok, pid, wid, sid string) {
			bgCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			s.syncPendingMutations(bgCtx, tok)
			if err := s.withAuthRetry(bgCtx, func(t string) error {
				return s.client.DeleteTestSuite(bgCtx, t, pid, strings.TrimPrefix(sid, "suite-"))
			}); err != nil {
				log.Warn().Err(err).Str("test_suite_id", sid).Msg("Failed to sync test suite delete to server, queuing pending")
				if s.syncPendingRepo != nil {
					payload := domain.TestSuiteDeleteSyncPayload{
						ProjectID:   pid,
						WorkspaceID: wid,
						TestSuiteID: sid,
					}
					payloadBytes, _ := json.Marshal(payload)
					_ = s.syncPendingRepo.CreateSyncPending(bgCtx, &domain.SyncPending{
						Type: "test_suite_delete",
						Data: string(payloadBytes),
					})
				}
			}
		}(token, projectID, workspaceID, testSuiteID)
	} else if s.syncPendingRepo != nil {
		payload := domain.TestSuiteDeleteSyncPayload{
			ProjectID:   projectID,
			WorkspaceID: workspaceID,
			TestSuiteID: testSuiteID,
		}
		payloadBytes, _ := json.Marshal(payload)
		_ = s.syncPendingRepo.CreateSyncPending(ctx, &domain.SyncPending{
			Type: "test_suite_delete",
			Data: string(payloadBytes),
		})
	}

	return nil
}

// BatchImportCollection persists imported folders and requests in bulk to local SQLite in 1 transaction
// and pushes to cloud server asynchronously in the background.
func (s *auth) BatchImportCollection(ctx context.Context, projectID string, folders []*domain.Folder, requests []*domain.Request) error {
	if err := s.ensureProjectWritable(ctx, projectID); err != nil {
		return err
	}
	projectID = strings.TrimSpace(projectID)
	if projectID == "" {
		return domain.ErrInvalidInput
	}
	if len(folders) == 0 && len(requests) == 0 {
		return nil
	}

	var workspaceID string
	if s.projectRepo != nil {
		if p, err := s.projectRepo.GetProjectByID(ctx, projectID); err == nil && p != nil {
			workspaceID = p.WorkspaceID
		}
	}

	dek, resolvedWid, err := s.resolveMutationDEKByProject(ctx, projectID)
	if err != nil {
		return err
	}
	if workspaceID == "" {
		workspaceID = resolvedWid
	}

	encryptedFolders := make([]*domain.Folder, 0, len(folders))
	for _, folder := range folders {
		if folder == nil {
			continue
		}
		fID := strings.TrimPrefix(folder.ID, "folder-")
		if _, err := uuid.Parse(fID); err != nil {
			id, err := uuid.NewV7()
			if err != nil {
				id = uuid.Must(uuid.NewRandom())
			}
			folder.ID = id.String()
		} else {
			folder.ID = fID
		}
		if folder.ParentID != "" {
			pID := strings.TrimPrefix(folder.ParentID, "folder-")
			if _, err := uuid.Parse(pID); err != nil {
				folder.ParentID = ""
			} else {
				folder.ParentID = pID
			}
		}
		folder.ProjectID = projectID

		encName, err := encryptIfDEKAvailable(folder.Name, dek)
		if err != nil {
			return err
		}

		encryptedFolders = append(encryptedFolders, &domain.Folder{
			ID:        folder.ID,
			ParentID:  folder.ParentID,
			ProjectID: projectID,
			Name:      encName,
			Sort:      folder.Sort,
		})
	}

	encryptedRequests := make([]*domain.Request, 0, len(requests))
	for _, req := range requests {
		if req == nil {
			continue
		}
		rID := strings.TrimPrefix(req.ID, "req-")
		if _, err := uuid.Parse(rID); err != nil {
			id, err := uuid.NewV7()
			if err != nil {
				id = uuid.Must(uuid.NewRandom())
			}
			req.ID = id.String()
		} else {
			req.ID = rID
		}
		if req.FolderID != "" {
			fID := strings.TrimPrefix(req.FolderID, "folder-")
			if _, err := uuid.Parse(fID); err != nil {
				req.FolderID = ""
			} else {
				req.FolderID = fID
			}
		}
		req.ProjectID = projectID

		encName, err := encryptIfDEKAvailable(req.Name, dek)
		if err != nil {
			return err
		}
		encConfig, err := encryptIfDEKAvailable(req.Config, dek)
		if err != nil {
			return err
		}

		reqType := strings.ToLower(strings.TrimSpace(req.Type))
		if reqType != "rest" && reqType != "graphql" && reqType != "grpc" && reqType != "websocket" {
			reqType = "rest"
		}

		encryptedRequests = append(encryptedRequests, &domain.Request{
			ID:        req.ID,
			FolderID:  req.FolderID,
			ProjectID: projectID,
			Name:      encName,
			Type:      reqType,
			Config:    encConfig,
			Sort:      req.Sort,
		})
	}

	// 1. Batch upsert to local SQLite in 1 transaction
	importedFolders, importedRequests := 0, 0
	if s.projectRepo != nil {
		if len(encryptedFolders) > 0 {
			if err := s.projectRepo.UpsertFolders(ctx, projectID, encryptedFolders); err != nil {
				log.Warn().Err(err).Str("project_id", projectID).Msg("Failed to batch upsert folders to local DB")
			} else {
				importedFolders = len(encryptedFolders)
			}
		}
		if len(encryptedRequests) > 0 {
			if err := s.projectRepo.UpsertRequests(ctx, projectID, encryptedRequests); err != nil {
				log.Warn().Err(err).Str("project_id", projectID).Msg("Failed to batch upsert requests to local DB")
			} else {
				importedRequests = len(encryptedRequests)
			}
		}
		s.recordCollectionImported(ctx, projectID, workspaceID, dek, importedFolders, importedRequests)
	}

	if s.isGuest() {
		return nil
	}

	// 2. Push to server asynchronously in background
	s.mu.RLock()
	token := s.accessToken
	s.mu.RUnlock()

	go func(tok, pid, wid string, eFolders []*domain.Folder, eReqs []*domain.Request) {
		bgCtx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()

		if tok != "" {
			s.syncPendingMutations(bgCtx, tok)
			for start := 0; start < len(eFolders); start += maxSyncBatchSize {
				end := min(start+maxSyncBatchSize, len(eFolders))
				batch := eFolders[start:end]
				if _, err := withAuthRetryVal(s, bgCtx, func(t string) ([]*domain.Folder, error) {
					return s.client.SyncFolders(bgCtx, t, pid, batch)
				}); err != nil && s.syncPendingRepo != nil {
					for _, f := range batch {
						payload := domain.FolderSyncPayload{
							ProjectID:   pid,
							WorkspaceID: wid,
							Folder:      f,
						}
						payloadBytes, _ := json.Marshal(payload)
						_ = s.syncPendingRepo.CreateSyncPending(bgCtx, &domain.SyncPending{
							Type: "folder_upsert",
							Data: string(payloadBytes),
						})
					}
				}
			}
			for start := 0; start < len(eReqs); start += maxSyncBatchSize {
				end := min(start+maxSyncBatchSize, len(eReqs))
				batch := eReqs[start:end]
				if _, err := withAuthRetryVal(s, bgCtx, func(t string) ([]*domain.Request, error) {
					return s.client.SyncRequests(bgCtx, t, pid, batch)
				}); err != nil && s.syncPendingRepo != nil {
					for _, r := range batch {
						payload := domain.RequestSyncPayload{
							ProjectID:   pid,
							WorkspaceID: wid,
							Request:     r,
						}
						payloadBytes, _ := json.Marshal(payload)
						_ = s.syncPendingRepo.CreateSyncPending(bgCtx, &domain.SyncPending{
							Type: "request_upsert",
							Data: string(payloadBytes),
						})
					}
				}
			}
		} else if s.syncPendingRepo != nil {
			for _, f := range eFolders {
				payload := domain.FolderSyncPayload{
					ProjectID:   pid,
					WorkspaceID: wid,
					Folder:      f,
				}
				payloadBytes, _ := json.Marshal(payload)
				_ = s.syncPendingRepo.CreateSyncPending(bgCtx, &domain.SyncPending{
					Type: "folder_upsert",
					Data: string(payloadBytes),
				})
			}
			for _, r := range eReqs {
				payload := domain.RequestSyncPayload{
					ProjectID:   pid,
					WorkspaceID: wid,
					Request:     r,
				}
				payloadBytes, _ := json.Marshal(payload)
				_ = s.syncPendingRepo.CreateSyncPending(bgCtx, &domain.SyncPending{
					Type: "request_upsert",
					Data: string(payloadBytes),
				})
			}
		}
	}(token, projectID, workspaceID, encryptedFolders, encryptedRequests)

	return nil
}

func (s *auth) SaveRequestHistory(ctx context.Context, projectID string, history *domain.RequestHistory) (*domain.RequestHistory, error) {
	projectID = strings.TrimSpace(projectID)
	if projectID == "" || history == nil {
		return nil, domain.ErrInvalidInput
	}

	var workspaceID string
	if s.projectRepo != nil {
		if p, err := s.projectRepo.GetProjectByID(ctx, projectID); err == nil && p != nil {
			workspaceID = p.WorkspaceID
		}
	}

	if _, err := uuid.Parse(history.ID); err != nil {
		id, err := uuid.NewV7()
		if err != nil {
			id = uuid.Must(uuid.NewRandom())
		}
		history.ID = id.String()
	}
	history.ProjectID = projectID
	history.WorkspaceID = workspaceID

	dek, resolvedWid, err := s.resolveMutationDEKByProject(ctx, projectID)
	if err != nil {
		return nil, err
	}
	if workspaceID == "" {
		workspaceID = resolvedWid
	}

	// Encrypt name, url, request_data, and response_data with DEK
	encName, err := encryptIfDEKAvailable(history.Name, dek)
	if err != nil {
		return nil, err
	}
	encURL, err := encryptIfDEKAvailable(history.URL, dek)
	if err != nil {
		return nil, err
	}
	encReqData, err := encryptIfDEKAvailable(history.RequestData, dek)
	if err != nil {
		return nil, err
	}
	encResData, err := encryptIfDEKAvailable(history.ResponseData, dek)
	if err != nil {
		return nil, err
	}

	encryptedHistory := &domain.RequestHistory{
		ID:           history.ID,
		ProjectID:    projectID,
		WorkspaceID:  workspaceID,
		RequestID:    history.RequestID,
		Name:         encName,
		Method:       history.Method,
		URL:          encURL,
		Status:       history.Status,
		StatusText:   history.StatusText,
		TimeMs:       history.TimeMs,
		SizeBytes:    history.SizeBytes,
		RequestData:  encReqData,
		ResponseData: encResData,
	}

	if s.projectRepo != nil {
		if err := s.projectRepo.SaveRequestHistory(ctx, encryptedHistory); err != nil {
			return nil, fmt.Errorf("failed to save request history: %w", err)
		}
	}

	return history, nil
}

func (s *auth) GetRequestHistories(ctx context.Context, projectID string, limit int) ([]*domain.RequestHistory, error) {
	projectID = strings.TrimSpace(projectID)
	if projectID == "" {
		return nil, domain.ErrInvalidInput
	}

	if s.projectRepo == nil {
		return []*domain.RequestHistory{}, nil
	}

	histories, err := s.projectRepo.GetRequestHistoriesByProject(ctx, projectID, limit)
	if err != nil {
		return nil, err
	}

	var workspaceID string
	if p, err := s.projectRepo.GetProjectByID(ctx, projectID); err == nil && p != nil {
		workspaceID = p.WorkspaceID
	}

	dek, _ := s.getWorkspaceDEK(ctx, workspaceID)

	for _, h := range histories {
		if dek != "" {
			if h.Name != "" {
				if dec, err := security.DecryptAES(h.Name, dek); err == nil {
					h.Name = dec
				}
			}
			if h.URL != "" {
				if dec, err := security.DecryptAES(h.URL, dek); err == nil {
					h.URL = dec
				}
			}
			if h.RequestData != "" {
				if dec, err := security.DecryptAES(h.RequestData, dek); err == nil {
					h.RequestData = dec
				}
			}
			if h.ResponseData != "" {
				if dec, err := security.DecryptAES(h.ResponseData, dek); err == nil {
					h.ResponseData = dec
				}
			}
		}
	}

	return histories, nil
}

func (s *auth) ClearRequestHistories(ctx context.Context, projectID string) error {
	projectID = strings.TrimSpace(projectID)
	if projectID == "" {
		return domain.ErrInvalidInput
	}
	if s.projectRepo != nil {
		return s.projectRepo.ClearRequestHistoriesByProject(ctx, projectID)
	}
	return nil
}

func (s *auth) DeleteRequestHistory(ctx context.Context, id string) error {
	id = strings.TrimSpace(id)
	if id == "" {
		return domain.ErrInvalidInput
	}
	if s.projectRepo != nil {
		return s.projectRepo.DeleteRequestHistory(ctx, id)
	}
	return nil
}


func (s *auth) localTeamsResponse(
	ctx context.Context,
	workspaceID, wsType, defaultWsName, defaultUserName, defaultEmail, defaultUID string,
	projects []string,
) *domain.WorkspaceTeamsResponse {
	s.mu.RLock()
	u := s.currentUser
	s.mu.RUnlock()

	name := defaultUserName
	email := defaultEmail
	uid := defaultUID
	if u != nil {
		if u.Name != "" {
			name = u.Name
		}
		if u.Email != "" {
			email = u.Email
		}
		if u.ID != "" {
			uid = u.ID
		}
	}

	wsName := defaultWsName
	if ws := s.findLocalWorkspace(ctx, workspaceID); ws != nil {
		decryptedName := ws.Name
		if dek, err := s.getWorkspaceDEK(ctx, ws.ID); err == nil && dek != "" {
			if dec, err := security.DecryptAES(ws.Name, dek); err == nil && dec != "" {
				decryptedName = dec
			}
		}
		if strings.TrimSpace(decryptedName) != "" {
			wsName = decryptedName
		}
	}

	return &domain.WorkspaceTeamsResponse{
		WorkspaceID:   workspaceID,
		WorkspaceName: wsName,
		Type:          wsType,
		SeatsLimit:    1,
		SeatsUsed:     1,
		IsExpired:     false,
		Members: []*domain.TeamMember{
			{
				UserID:   uid,
				Name:     name,
				Email:    email,
				Role:     "owner",
				Status:   "active",
				Projects: projects,
			},
		},
	}
}

func (s *auth) GetTeams(ctx context.Context, workspaceID string) (*domain.WorkspaceTeamsResponse, error) {
	if s.isGuest() {
		return s.localTeamsResponse(ctx, workspaceID, "offline", "Local Workspace", "Guest", "guest@local", "guest", []string{}), nil
	}

	workspaceID = strings.TrimSpace(workspaceID)
	if workspaceID == "" {
		return nil, domain.ErrInvalidInput
	}

	if s.isUserFree() {
		return s.localTeamsResponse(ctx, workspaceID, "free", "My Workspace", "Owner", "", "", []string{"*"}), nil
	}

	res, err := withAuthRetryVal(s, ctx, func(token string) (*domain.WorkspaceTeamsResponse, error) {
		return s.client.GetTeams(ctx, token, workspaceID)
	})
	if err != nil {
		msg := strings.ToLower(err.Error())
		if strings.Contains(msg, "unauthorized") || strings.Contains(msg, "not found") {
			if ws := s.findLocalWorkspace(ctx, workspaceID); ws != nil {
				// Push any pending workspace creation first and retry once
				s.mu.RLock()
				tok := s.accessToken
				s.mu.RUnlock()
				if tok != "" {
					s.syncPendingMutations(ctx, tok)
					if retryRes, retryErr := withAuthRetryVal(s, ctx, func(token string) (*domain.WorkspaceTeamsResponse, error) {
						return s.client.GetTeams(ctx, token, workspaceID)
					}); retryErr == nil {
						return retryRes, nil
					}
				}
				wsType := ws.Type
				if wsType == "" {
					wsType = "pro"
				}
				return s.localTeamsResponse(ctx, workspaceID, wsType, "My Workspace", "Owner", "", "", []string{"*"}), nil
			}
		}
		return nil, err
	}
	return res, nil
}

func (s *auth) LookupUserByEmail(ctx context.Context, email string) (*domain.UserLookupResponse, error) {
	email = strings.TrimSpace(strings.ToLower(email))
	if email == "" {
		return nil, domain.ErrInvalidInput
	}

	return withAuthRetryVal(s, ctx, func(tok string) (*domain.UserLookupResponse, error) {
		return s.client.LookupUserByEmail(ctx, tok, email)
	})
}

func (s *auth) InviteMember(
	ctx context.Context,
	workspaceID, name, email, role string,
	projects []string,
) (*domain.TeamMember, error) {
	if err := s.ensureWorkspaceWritable(ctx, workspaceID); err != nil {
		return nil, err
	}
	workspaceID = strings.TrimSpace(workspaceID)
	email = strings.TrimSpace(strings.ToLower(email))
	name = strings.TrimSpace(name)
	role = strings.TrimSpace(role)

	if workspaceID == "" || email == "" {
		return nil, domain.ErrInvalidInput
	}
	if role == "" {
		role = "member"
	}

	// 1. Get raw workspace DEK
	rawDEK, err := s.getWorkspaceDEK(ctx, workspaceID)
	if err != nil || rawDEK == "" {
		return nil, fmt.Errorf("failed to retrieve workspace DEK: %w", err)
	}

	// 2. Lookup invitee user by email
	lookup, err := s.LookupUserByEmail(ctx, email)
	var dekEncrypted string
	var inviteKey string

	if err == nil && lookup != nil && lookup.IsRegistered && lookup.PublicKey != "" {
		// Existing registered user with RSA public key: encrypt DEK with RSA-OAEP
		encDEK, err := security.EncryptWithPublicKey([]byte(rawDEK), lookup.PublicKey)
		if err != nil {
			return nil, fmt.Errorf("failed to encrypt DEK with user public key: %w", err)
		}
		dekEncrypted = encDEK
		inviteKey = ""
	} else {
		// Unregistered user / user without public key: generate invite_key and encrypt DEK with AES-GCM
		inviteKeyBytes, err := security.GenerateRandomKey(16)
		if err != nil {
			return nil, fmt.Errorf("failed to generate invite key: %w", err)
		}
		inviteKey = hex.EncodeToString(inviteKeyBytes)
		encDEK, err := security.EncryptAES(rawDEK, inviteKey)
		if err != nil {
			return nil, fmt.Errorf("failed to encrypt DEK with invite key: %w", err)
		}
		dekEncrypted = encDEK
	}

	// 3. Call server to invite member
	member, err := withAuthRetryVal(s, ctx, func(tok string) (*domain.TeamMember, error) {
		return s.client.InviteMember(ctx, tok, workspaceID, name, email, role, projects, dekEncrypted, inviteKey)
	})
	if err != nil {
		return nil, err
	}

	return member, nil
}

func (s *auth) ListInvitations(ctx context.Context) ([]*domain.WorkspaceInvitation, error) {
	if s.isGuest() {
		return []*domain.WorkspaceInvitation{}, nil
	}

	s.mu.RLock()
	user := s.currentUser
	s.mu.RUnlock()

	invitations, err := withAuthRetryVal(s, ctx, func(tok string) ([]*domain.WorkspaceInvitation, error) {
		return s.client.ListInvitations(ctx, tok)
	})
	if err != nil {
		return nil, err
	}

	// Decrypt workspace name if encrypted
	var privKeyPEM string
	if s.keyManager != nil && user != nil && user.Email != "" {
		_, priv, _ := s.keyManager.GetKeyPair(user.Email)
		privKeyPEM = priv
	}

	for _, inv := range invitations {
		if inv.DEKEncrypted == "" {
			continue
		}
		var dek string
		if inv.InviteKey != "" {
			if decDEK, err := security.DecryptAES(inv.DEKEncrypted, inv.InviteKey); err == nil && decDEK != "" {
				dek = decDEK
			}
		}
		if dek == "" && privKeyPEM != "" {
			if dekBytes, err := security.DecryptWithPrivateKey(inv.DEKEncrypted, privKeyPEM); err == nil && len(dekBytes) > 0 {
				dek = string(dekBytes)
			}
		}
		if dek == "" {
			dek = inv.DEKEncrypted
		}

		if dek != "" && inv.WorkspaceName != "" {
			if decName, err := security.DecryptAES(inv.WorkspaceName, dek); err == nil && decName != "" {
				inv.WorkspaceName = decName
			}
		}
	}

	return invitations, nil
}

func (s *auth) AcceptInvitation(ctx context.Context, invitationID string) (*domain.Workspace, error) {
	invitationID = strings.TrimSpace(invitationID)
	if invitationID == "" {
		return nil, domain.ErrInvalidInput
	}

	s.mu.RLock()
	user := s.currentUser
	s.mu.RUnlock()

	if user == nil {
		return nil, domain.ErrUnauthorized
	}

	// 1. Fetch current invitations to find this invitation
	invs, err := s.ListInvitations(ctx)
	if err != nil {
		return nil, fmt.Errorf("failed to fetch invitations: %w", err)
	}

	var targetInv *domain.WorkspaceInvitation
	for _, inv := range invs {
		if inv.ID == invitationID {
			targetInv = inv
			break
		}
	}
	if targetInv == nil {
		return nil, errors.New("invitation not found")
	}

	// 2. Get user's RSA key pair
	var pubKeyPEM, privKeyPEM string
	if s.keyManager != nil && user.Email != "" {
		pubKeyPEM, privKeyPEM, _ = s.keyManager.GetKeyPair(user.Email)
	}
	if pubKeyPEM == "" {
		pubKeyPEM = user.PublicKey
	}

	// 3. Recover raw DEK
	var rawDEK string
	if targetInv.InviteKey != "" {
		decDEK, err := security.DecryptAES(targetInv.DEKEncrypted, targetInv.InviteKey)
		if err == nil && decDEK != "" {
			rawDEK = decDEK
		}
	}
	if rawDEK == "" && targetInv.DEKEncrypted != "" && privKeyPEM != "" {
		dekBytes, err := security.DecryptWithPrivateKey(targetInv.DEKEncrypted, privKeyPEM)
		if err == nil && len(dekBytes) > 0 {
			rawDEK = string(dekBytes)
		}
	}
	if rawDEK == "" {
		rawDEK = targetInv.DEKEncrypted
	}

	// 4. Re-encrypt DEK with user's RSA Public Key (fail closed; never store/send plaintext DEK)
	var reEncryptedDEK string
	if rawDEK != "" {
		if strings.TrimSpace(pubKeyPEM) == "" {
			return nil, errors.New("encryption keypair not available for user")
		}
		encBytes, err := security.EncryptWithPublicKey([]byte(rawDEK), pubKeyPEM)
		if err != nil || encBytes == "" {
			return nil, fmt.Errorf("failed to encrypt workspace DEK: %w", err)
		}
		reEncryptedDEK = encBytes
	}

	// 5. Accept on server
	ws, err := withAuthRetryVal(s, ctx, func(tok string) (*domain.Workspace, error) {
		return s.client.AcceptInvitation(ctx, tok, invitationID, reEncryptedDEK)
	})
	if err != nil {
		return nil, err
	}

	// Reset sync latest for pull_workspaces to force full sync
	if s.syncLatestRepo != nil {
		_ = s.syncLatestRepo.UpsertLastSync(ctx, "pull_workspaces", "")
	}

	// 6. Pull fresh workspaces to update local SQLite
	_, _ = s.PullWorkspaces(ctx)

	// Decrypt workspace name for caller return value
	if ws != nil && rawDEK != "" {
		if decName, err := security.DecryptAES(ws.Name, rawDEK); err == nil && decName != "" {
			ws.Name = decName
		}
	}

	return ws, nil
}

func (s *auth) RejectInvitation(ctx context.Context, invitationID string) error {
	invitationID = strings.TrimSpace(invitationID)
	if invitationID == "" {
		return domain.ErrInvalidInput
	}

	return s.withAuthRetry(ctx, func(tok string) error {
		return s.client.RejectInvitation(ctx, tok, invitationID)
	})
}

func (s *auth) CreateInvoice(ctx context.Context, workspaceID string, invType string, seats int, price float64, paymentMethod string) (*domain.Invoice, error) {
	workspaceID = strings.TrimSpace(workspaceID)
	if workspaceID == "" {
		return nil, domain.ErrInvalidInput
	}
	if seats < 3 {
		seats = 3
	}
	if invType == "" {
		invType = "subscription"
	}
	if paymentMethod == "" {
		paymentMethod = "BC"
	}

	return withAuthRetryVal(s, ctx, func(tok string) (*domain.Invoice, error) {
		return s.client.CreateInvoice(ctx, tok, workspaceID, invType, seats, price, paymentMethod)
	})
}

func (s *auth) CreateSubscriptionInvoice(ctx context.Context, planID, invType, paymentMethod, voucherCode string) (*domain.Invoice, error) {
	if s.isGuest() {
		return nil, domain.ErrUnauthorized
	}
	planID = strings.TrimSpace(planID)
	invType = strings.TrimSpace(invType)
	if invType == "" {
		invType = "subscription"
	}
	paymentMethod = strings.TrimSpace(paymentMethod)
	voucherCode = strings.TrimSpace(voucherCode)
	return withAuthRetryVal(s, ctx, func(tok string) (*domain.Invoice, error) {
		return s.client.CreateSubscriptionInvoice(ctx, tok, planID, invType, paymentMethod, voucherCode)
	})
}

func (s *auth) ValidateVoucher(ctx context.Context, planID, code string) (*domain.VoucherValidation, error) {
	if s.isGuest() {
		return nil, domain.ErrUnauthorized
	}
	planID = strings.TrimSpace(planID)
	code = strings.TrimSpace(code)
	return withAuthRetryVal(s, ctx, func(tok string) (*domain.VoucherValidation, error) {
		return s.client.ValidateVoucher(ctx, tok, planID, code)
	})
}

func (s *auth) ListInvoices(ctx context.Context, workspaceID string, page, limit int, statuses []string, search string) (*domain.InvoiceListResponse, error) {
	if s.isGuest() {
		return &domain.InvoiceListResponse{
			Invoices: []*domain.Invoice{},
			Total:    0,
			Page:     page,
			Limit:    limit,
		}, nil
	}

	workspaceID = strings.TrimSpace(workspaceID)

	return withAuthRetryVal(s, ctx, func(tok string) (*domain.InvoiceListResponse, error) {
		return s.client.ListInvoices(ctx, tok, workspaceID, page, limit, statuses, search)
	})
}

func (s *auth) GetPlans(ctx context.Context) ([]*domain.Plan, error) {
	if s.isGuest() {
		return []*domain.Plan{}, nil
	}

	return withAuthRetryVal(s, ctx, func(tok string) ([]*domain.Plan, error) {
		return s.client.GetPlans(ctx, tok)
	})
}

func (s *auth) CreateWorkspaceWithBilling(ctx context.Context, name string, seats int, paymentMethod string, price float64) (*domain.CreateWorkspaceWithBillingResult, error) {
	name = strings.TrimSpace(name)
	paymentMethod = strings.TrimSpace(paymentMethod)
	if name == "" || paymentMethod == "" {
		return nil, domain.ErrInvalidInput
	}
	if seats < 1 {
		seats = 5
	}

	// 1. Create Workspace
	ws, err := s.CreateWorkspace(ctx, name, seats)
	if err != nil {
		return nil, fmt.Errorf("failed to create workspace: %w", err)
	}

	// 2. Create Invoice (passing 0 lets server apply its default monthly plan pricing)
	inv, err := withAuthRetryVal(s, ctx, func(tok string) (*domain.Invoice, error) {
		return s.client.CreateInvoice(ctx, tok, ws.ID, "subscription", seats, price, paymentMethod)
	})
	if err != nil {
		return nil, fmt.Errorf("failed to create subscription invoice: %w", err)
	}

	// 3. Initiate Payment Transaction with Duitku
	payTx, err := withAuthRetryVal(s, ctx, func(tok string) (*domain.PaymentTransactionResponse, error) {
		return s.client.CreatePaymentTransaction(ctx, tok, inv.ID, paymentMethod)
	})
	if err != nil {
		return nil, fmt.Errorf("failed to initiate payment transaction: %w", err)
	}

	return &domain.CreateWorkspaceWithBillingResult{
		Workspace: ws,
		Invoice:   inv,
		Payment:   payTx,
	}, nil
}

func (s *auth) GetPaymentMethods(ctx context.Context, amount int64) (*domain.PaymentMethodResponse, error) {
	if amount <= 0 {
		amount = 10000
	}

	return withAuthRetryVal(s, ctx, func(tok string) (*domain.PaymentMethodResponse, error) {
		return s.client.GetPaymentMethods(ctx, tok, amount)
	})
}

func (s *auth) CreatePaymentTransaction(ctx context.Context, invoiceID, paymentMethod string) (*domain.PaymentTransactionResponse, error) {
	invoiceID = strings.TrimSpace(invoiceID)
	if invoiceID == "" {
		return nil, domain.ErrInvalidInput
	}
	if paymentMethod == "" {
		paymentMethod = "BC"
	}

	return withAuthRetryVal(s, ctx, func(tok string) (*domain.PaymentTransactionResponse, error) {
		return s.client.CreatePaymentTransaction(ctx, tok, invoiceID, paymentMethod)
	})
}

func (s *auth) CancelInvoice(ctx context.Context, invoiceID string) (*domain.Invoice, error) {
	if s.isGuest() {
		return nil, domain.ErrUnauthorized
	}
	invoiceID = strings.TrimSpace(invoiceID)
	if invoiceID == "" {
		return nil, domain.ErrInvalidInput
	}

	return withAuthRetryVal(s, ctx, func(tok string) (*domain.Invoice, error) {
		return s.client.CancelInvoice(ctx, tok, invoiceID)
	})
}

func (s *auth) CheckPaymentStatus(ctx context.Context, invoiceID string) (*domain.PaymentStatusResponse, error) {
	invoiceID = strings.TrimSpace(invoiceID)
	if invoiceID == "" {
		return nil, domain.ErrInvalidInput
	}

	resp, err := withAuthRetryVal(s, ctx, func(tok string) (*domain.PaymentStatusResponse, error) {
		return s.client.CheckPaymentStatus(ctx, tok, invoiceID)
	})
	if err != nil {
		return nil, err
	}

	if resp != nil && resp.IsPaid {
		if _, rErr := s.RefreshCurrentUser(ctx); rErr != nil {
			log.Warn().Err(rErr).Msg("Failed to refresh user after payment")
		}
		// Trigger background sync to push local default workspace & pull remote workspaces
		go func() {
			bgCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			_ = s.TriggerSync(bgCtx)
		}()
	}

	return resp, nil
}

func (s *auth) RefreshCurrentUser(ctx context.Context) (*domain.User, error) {
	if s.isGuest() {
		s.mu.RLock()
		u := s.currentUser
		s.mu.RUnlock()
		return u, nil
	}

	s.mu.RLock()
	prev := s.currentUser
	s.mu.RUnlock()

	u, err := withAuthRetryVal(s, ctx, func(tok string) (*domain.User, error) {
		return s.client.GetCurrentUser(ctx, tok)
	})
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	s.currentUser = u
	s.mu.Unlock()
	if s.userRepo != nil {
		_ = s.userRepo.SaveUser(ctx, u)
	}
	if s.sessionStore != nil {
		_ = s.sessionStore.SaveSession(u, s.GetSessionToken(), s.refreshToken)
	}

	if hasUserStatusChanged(prev, u) {
		log.Info().
			Str("plan", u.Plan).
			Msg("Detected user plan/subscription change during refresh")
		emitEvent("user:updated", u)
	}
	return u, nil
}

func hasUserStatusChanged(prev, next *domain.User) bool {
	if next == nil {
		return false
	}
	if prev == nil {
		return true
	}
	if !strings.EqualFold(prev.Plan, next.Plan) {
		return true
	}
	if prev.SubscriptionEndAt == nil && next.SubscriptionEndAt == nil {
		return false
	}
	if prev.SubscriptionEndAt == nil || next.SubscriptionEndAt == nil {
		return true
	}
	return *prev.SubscriptionEndAt != *next.SubscriptionEndAt
}

func (s *auth) DowngradeToFree(ctx context.Context) (*domain.User, error) {
	if s.isGuest() {
		return nil, domain.ErrUnauthorized
	}
	u, err := withAuthRetryVal(s, ctx, func(tok string) (*domain.User, error) {
		return s.client.PostDowngradeToFree(ctx, tok)
	})
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	s.currentUser = u
	s.mu.Unlock()
	if s.userRepo != nil {
		_ = s.userRepo.SaveUser(ctx, u)
	}
	if s.sessionStore != nil {
		_ = s.sessionStore.SaveSession(u, s.GetSessionToken(), s.refreshToken)
	}
	s.ensureLocalDefaultWorkspace(ctx)
	return u, nil
}

func (s *auth) CheckServerStatus(ctx context.Context) bool {
	if s.client == nil {
		return false
	}
	return s.client.Ping(ctx)
}

func (s *auth) UpdateProfile(ctx context.Context, name, timezone, language, theme string) (*domain.User, error) {
	name = strings.TrimSpace(name)
	timezone = strings.TrimSpace(timezone)
	language = strings.TrimSpace(strings.ToLower(language))
	theme = strings.TrimSpace(strings.ToLower(theme))
	if name == "" && timezone == "" && language == "" && theme == "" {
		return nil, domain.ErrInvalidInput
	}

	if s.isGuest() {
		s.mu.Lock()
		if s.currentUser != nil {
			if name != "" {
				s.currentUser.Name = name
			}
			if timezone != "" {
				s.currentUser.Timezone = timezone
			}
			if language != "" {
				s.currentUser.Language = language
			}
			if theme != "" {
				s.currentUser.Theme = theme
			}
		}
		updatedUser := *s.currentUser
		if s.sessionStore != nil {
			_ = s.sessionStore.SaveSession(&updatedUser, s.accessToken, s.refreshToken)
		}
		s.mu.Unlock()

		if s.userRepo != nil {
			if err := s.userRepo.SaveUser(ctx, &updatedUser); err != nil {
				log.Warn().Err(err).Msg("Failed to update user profile in local SQLite")
			}
		}

		return &updatedUser, nil
	}

	user, err := withAuthRetryVal(s, ctx, func(tok string) (*domain.User, error) {
		return s.client.UpdateProfile(ctx, tok, name, timezone, language, theme)
	})
	if err != nil {
		return nil, err
	}

	s.mu.Lock()
	s.currentUser = user
	if s.sessionStore != nil {
		_ = s.sessionStore.SaveSession(user, s.accessToken, s.refreshToken)
	}
	s.mu.Unlock()

	// Persist updated profile to local SQLite
	if s.userRepo != nil {
		if err := s.userRepo.SaveUser(ctx, user); err != nil {
			log.Warn().Err(err).Msg("Failed to update user profile in local SQLite")
		}
	}

	return user, nil
}

func (s *auth) RequestChangeEmail(ctx context.Context, newEmail string) error {
	newEmail = strings.TrimSpace(strings.ToLower(newEmail))
	if newEmail == "" {
		return domain.ErrInvalidInput
	}

	return s.withAuthRetry(ctx, func(tok string) error {
		return s.client.RequestChangeEmail(ctx, tok, newEmail)
	})
}

func (s *auth) VerifyChangeEmail(ctx context.Context, newEmail, otp string) (*domain.User, error) {
	newEmail = strings.TrimSpace(strings.ToLower(newEmail))
	otp = strings.TrimSpace(otp)
	if newEmail == "" || otp == "" {
		return nil, domain.ErrInvalidInput
	}

	user, err := withAuthRetryVal(s, ctx, func(tok string) (*domain.User, error) {
		return s.client.VerifyChangeEmail(ctx, tok, newEmail, otp)
	})
	if err != nil {
		return nil, err
	}

	s.mu.Lock()
	s.currentUser = user
	if s.sessionStore != nil {
		_ = s.sessionStore.SaveSession(user, s.accessToken, s.refreshToken)
	}
	s.mu.Unlock()

	return user, nil
}

func (s *auth) ChangePassword(ctx context.Context, oldPassword, newPassword string) error {
	if oldPassword == "" || newPassword == "" {
		return domain.ErrInvalidInput
	}

	return s.withAuthRetry(ctx, func(tok string) error {
		return s.client.ChangePassword(ctx, tok, oldPassword, newPassword)
	})
}

func (s *auth) GetUserProjectAccess(ctx context.Context, workspaceID, targetUserID string) (*domain.UserProjectAccessResult, error) {
	return withAuthRetryVal(s, ctx, func(tok string) (*domain.UserProjectAccessResult, error) {
		res, err := s.client.GetUserProjectAccess(ctx, tok, workspaceID, targetUserID)
		if err != nil {
			return nil, err
		}
		if res != nil {
			dek, _ := s.getWorkspaceDEK(ctx, workspaceID)
			if dek != "" {
				for _, p := range res.Projects {
					if decName, err := security.DecryptAES(p.ProjectName, dek); err == nil && decName != "" {
						p.ProjectName = decName
					} else if p.ProjectName != "" {
						// Plaintext detected on server! Auto-encrypt to protect data at rest
						if encName, err := security.EncryptAES(p.ProjectName, dek); err == nil && encName != "" {
							encDesc := p.ProjectDescription
							if p.ProjectDescription != "" {
								if ed, err := security.EncryptAES(p.ProjectDescription, dek); err == nil && ed != "" {
									encDesc = ed
								}
							}
							_ = s.client.PutUpdateProject(ctx, tok, p.ProjectID, encName, encDesc)
							if s.projectRepo != nil {
								_ = s.projectRepo.UpdateProject(ctx, p.ProjectID, encName, encDesc)
							}
						}
					}
					if p.ProjectDescription != "" {
						if decDesc, err := security.DecryptAES(p.ProjectDescription, dek); err == nil && decDesc != "" {
							p.ProjectDescription = decDesc
						}
					}
				}
			}
		}
		return res, nil
	})
}

func (s *auth) SetUserProjectAccess(ctx context.Context, workspaceID, targetUserID string, assignments []domain.ProjectAccessAssignment) ([]*domain.MemberProjectAccess, error) {
	if err := s.ensureWorkspaceWritable(ctx, workspaceID); err != nil {
		return nil, err
	}
	return withAuthRetryVal(s, ctx, func(tok string) ([]*domain.MemberProjectAccess, error) {
		return s.client.SetUserProjectAccess(ctx, tok, workspaceID, targetUserID, assignments)
	})
}

func (s *auth) ResendInvitation(ctx context.Context, workspaceID, targetUserID string) (int64, error) {
	if err := s.ensureWorkspaceWritable(ctx, workspaceID); err != nil {
		return 0, err
	}
	workspaceID = strings.TrimSpace(workspaceID)
	targetUserID = strings.TrimSpace(targetUserID)
	if workspaceID == "" || targetUserID == "" {
		return 0, domain.ErrInvalidInput
	}

	return withAuthRetryVal(s, ctx, func(tok string) (int64, error) {
		return s.client.ResendInvitation(ctx, tok, workspaceID, targetUserID)
	})
}

func (s *auth) RevokeInvitation(ctx context.Context, workspaceID, targetUserID string) error {
	workspaceID = strings.TrimSpace(workspaceID)
	targetUserID = strings.TrimSpace(targetUserID)
	if workspaceID == "" || targetUserID == "" {
		return domain.ErrInvalidInput
	}

	return s.withAuthRetry(ctx, func(tok string) error {
		return s.client.RevokeInvitation(ctx, tok, workspaceID, targetUserID)
	})
}

func (s *auth) GetProjectMembers(ctx context.Context, workspaceID, projectID string) (*domain.ProjectMembersResult, error) {
	workspaceID = strings.TrimSpace(workspaceID)
	projectID = strings.TrimSpace(projectID)
	if workspaceID == "" || projectID == "" {
		return nil, domain.ErrInvalidInput
	}

	return withAuthRetryVal(s, ctx, func(tok string) (*domain.ProjectMembersResult, error) {
		return s.client.GetProjectMembers(ctx, tok, workspaceID, projectID)
	})
}

func (s *auth) SetProjectMembers(ctx context.Context, workspaceID, projectID string, assignments []domain.ProjectMemberAssignment) ([]*domain.ProjectMemberDetail, error) {
	if err := s.ensureWorkspaceWritable(ctx, workspaceID); err != nil {
		return nil, err
	}
	workspaceID = strings.TrimSpace(workspaceID)
	projectID = strings.TrimSpace(projectID)
	if workspaceID == "" || projectID == "" {
		return nil, domain.ErrInvalidInput
	}

	return withAuthRetryVal(s, ctx, func(tok string) ([]*domain.ProjectMemberDetail, error) {
		return s.client.SetProjectMembers(ctx, tok, workspaceID, projectID, assignments)
	})
}

func (s *auth) ListSessions(ctx context.Context) ([]*domain.UserSession, error) {
	if s.isGuest() {
		return []*domain.UserSession{
			{
				ID:         "guest-session",
				DeviceName: "Local Device (Offline Guest)",
				IPAddress:  "127.0.0.1",
				IsCurrent:  true,
				CreatedAt:  time.Now().UTC().Format(time.RFC3339),
			},
		}, nil
	}

	return withAuthRetryVal(s, ctx, func(tok string) ([]*domain.UserSession, error) {
		return s.client.ListSessions(ctx, tok)
	})
}

func (s *auth) RevokeSession(ctx context.Context, sessionID string) error {
	sessionID = strings.TrimSpace(sessionID)
	if sessionID == "" {
		return domain.ErrInvalidInput
	}

	return s.withAuthRetry(ctx, func(tok string) error {
		return s.client.RevokeSession(ctx, tok, sessionID)
	})
}

func (s *auth) RevokeAllOtherSessions(ctx context.Context) error {
	return s.withAuthRetry(ctx, func(tok string) error {
		return s.client.RevokeAllOtherSessions(ctx, tok)
	})
}

func (s *auth) SendChatMessage(ctx context.Context, projectID, content string, mentions []domain.ChatMention) error {
	if err := s.ensureProjectWritable(ctx, projectID); err != nil {
		return err
	}
	if s.isGuest() {
		return errors.New("chat is disabled in offline guest mode")
	}

	projectID = strings.TrimSpace(projectID)
	content = strings.TrimSpace(content)
	if projectID == "" || content == "" {
		return domain.ErrInvalidInput
	}

	tok := s.GetSessionToken()
	if tok == "" {
		return domain.ErrUnauthorized
	}

	p, err := s.projectRepo.GetProjectByID(ctx, projectID)
	if err != nil || p == nil {
		return errors.New("project not found")
	}

	rawDEK, err := s.getWorkspaceDEK(ctx, p.WorkspaceID)
	if err != nil || rawDEK == "" {
		return fmt.Errorf("failed to retrieve encryption key: %w", err)
	}

	encryptedContent, err := security.EncryptAES(content, rawDEK)
	if err != nil {
		return fmt.Errorf("failed to encrypt chat message: %w", err)
	}

	return s.withAuthRetry(ctx, func(token string) error {
		_, err := s.client.SendChatMessage(ctx, token, projectID, encryptedContent, mentions)
		return err
	})
}

func (s *auth) GetChatMessages(ctx context.Context, projectID, cursor string, limit int) (*domain.ChatMessagesPage, error) {
	if s.isGuest() {
		return &domain.ChatMessagesPage{Messages: []*domain.ChatMessage{}}, nil
	}

	projectID = strings.TrimSpace(projectID)
	if projectID == "" {
		return nil, domain.ErrInvalidInput
	}

	tok := s.GetSessionToken()
	if tok == "" {
		return nil, domain.ErrUnauthorized
	}

	var page *domain.ChatMessagesPage
	err := s.withAuthRetry(ctx, func(token string) error {
		var err error
		page, err = s.client.GetChatMessages(ctx, token, projectID, cursor, limit)
		return err
	})
	if err != nil {
		return nil, err
	}

	var rawDEK string
	if p, err := s.projectRepo.GetProjectByID(ctx, projectID); err == nil && p != nil {
		rawDEK, _ = s.getWorkspaceDEK(ctx, p.WorkspaceID)
	}

	if rawDEK != "" && page != nil {
		for _, msg := range page.Messages {
			if msg.Content != "" {
				if decrypted, err := security.DecryptAES(msg.Content, rawDEK); err == nil {
					msg.Content = decrypted
				}
			}
		}
	}

	return page, nil
}

func (s *auth) StartChatStream(ctx context.Context, projectID string) error {
	if s.isGuest() {
		return nil
	}

	projectID = strings.TrimSpace(projectID)
	if projectID == "" {
		return domain.ErrInvalidInput
	}

	s.StopChatStream(projectID)

	tok := s.GetSessionToken()
	if tok == "" {
		return domain.ErrUnauthorized
	}

	streamCtx, cancel := context.WithCancel(ctx)
	s.chatStreamMu.Lock()
	s.chatStreams[projectID] = cancel
	s.chatStreamMu.Unlock()

	streamClient, err := s.client.StreamChatMessages(streamCtx, tok, projectID)
	if err != nil {
		cancel()
		s.chatStreamMu.Lock()
		delete(s.chatStreams, projectID)
		s.chatStreamMu.Unlock()
		return err
	}

	go func() {
		defer func() {
			s.chatStreamMu.Lock()
			delete(s.chatStreams, projectID)
			s.chatStreamMu.Unlock()
		}()

		for {
			select {
			case <-streamCtx.Done():
				return
			default:
			}

			pbMsg, err := streamClient.Recv()
			if err != nil {
				return
			}

			var rawDEK string
			if p, err := s.projectRepo.GetProjectByID(streamCtx, projectID); err == nil && p != nil {
				rawDEK, _ = s.getWorkspaceDEK(streamCtx, p.WorkspaceID)
			}

			content := pbMsg.GetEncryptedContent()
			if rawDEK != "" && content != "" {
				if dec, err := security.DecryptAES(content, rawDEK); err == nil {
					content = dec
				}
			}

			mentions := make([]*domain.ChatMention, len(pbMsg.GetMentions()))
			for i, m := range pbMsg.GetMentions() {
				mentions[i] = &domain.ChatMention{
					ID:         m.GetId(),
					Type:       m.GetType(),
					TargetID:   m.GetTargetId(),
					TargetName: m.GetTargetName(),
					Display:    m.GetDisplay(),
				}
			}

			chatMsg := &domain.ChatMessage{
				ID:         pbMsg.GetId(),
				ProjectID:  pbMsg.GetProjectId(),
				SenderID:   pbMsg.GetSenderId(),
				SenderName: pbMsg.GetSenderName(),
				Content:    content,
				Mentions:   mentions,
				CreatedAt:  pbMsg.GetCreatedAt(),
			}

			emitEvent("chat:message:"+projectID, chatMsg)
		}
	}()

	return nil
}

func (s *auth) StopChatStream(projectID string) {
	projectID = strings.TrimSpace(projectID)
	s.chatStreamMu.Lock()
	defer s.chatStreamMu.Unlock()
	if cancel, exists := s.chatStreams[projectID]; exists && cancel != nil {
		cancel()
		delete(s.chatStreams, projectID)
	}
}




