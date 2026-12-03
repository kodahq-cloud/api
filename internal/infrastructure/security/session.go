package security

import (
	"encoding/json"
	"errors"
	"fmt"

	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/rs/zerolog/log"
	"github.com/zalando/go-keyring"
)

const ServiceName = "koda-api"
const CurrentUserKey = "session:current_user"

var ErrNoSession = errors.New("no active session found in keychain")

type SessionStore interface {
	SaveSession(user *domain.User, accessToken, refreshToken string) error
	GetSession() (*domain.User, string, string, error)
	ClearSession() error
}

type keyringSessionStore struct {
	serviceName string
}

func NewSessionStore() SessionStore {
	return &keyringSessionStore{
		serviceName: ServiceName,
	}
}

// sessionProfile is a lightweight JSON representation stored in OS Keyring to avoid credential size limits on Windows
type sessionProfile struct {
	ID        string `json:"id"`
	Email     string `json:"email"`
	Name      string `json:"name"`
	Timezone  string `json:"timezone,omitempty"`
	Language  string `json:"language,omitempty"`
	Theme     string `json:"theme,omitempty"`
	PublicKey string `json:"public_key,omitempty"`
	CreatedAt string `json:"created_at,omitempty"`
}

func (s *keyringSessionStore) SaveSession(user *domain.User, accessToken, refreshToken string) error {
	if user == nil || user.Email == "" {
		return errors.New("cannot save session for nil user")
	}

	profile := sessionProfile{
		ID:        user.ID,
		Email:     user.Email,
		Name:      user.Name,
		Timezone:  user.Timezone,
		Language:  user.Language,
		Theme:     user.Theme,
		PublicKey: user.PublicKey,
		CreatedAt: user.CreatedAt,
	}

	userBytes, err := json.Marshal(profile)
	if err != nil {
		return fmt.Errorf("failed to marshal user session: %w", err)
	}

	// 1. Save Current User Email
	if err := keyring.Set(s.serviceName, CurrentUserKey, user.Email); err != nil {
		log.Warn().Err(err).Msg("Failed to write current_user to OS keychain")
		return err
	}

	// 2. Save Access Token
	if accessToken != "" {
		_ = keyring.Set(s.serviceName, user.Email+":access_token", accessToken)
	}

	// 3. Save Refresh Token
	if refreshToken != "" {
		_ = keyring.Set(s.serviceName, user.Email+":refresh_token", refreshToken)
	}

	// 4. Save User JSON Data
	_ = keyring.Set(s.serviceName, user.Email+":user_data", string(userBytes))

	log.Info().Str("email", user.Email).Msg("Session saved to OS Keychain successfully")
	return nil
}

func (s *keyringSessionStore) GetSession() (*domain.User, string, string, error) {
	email, err := keyring.Get(s.serviceName, CurrentUserKey)
	if err != nil || email == "" {
		return nil, "", "", ErrNoSession
	}

	accessToken, _ := keyring.Get(s.serviceName, email+":access_token")
	refreshToken, _ := keyring.Get(s.serviceName, email+":refresh_token")
	userJSON, _ := keyring.Get(s.serviceName, email+":user_data")

	var user domain.User
	if userJSON != "" {
		var profile sessionProfile
		if err := json.Unmarshal([]byte(userJSON), &profile); err == nil {
			user = domain.User{
				ID:        profile.ID,
				Email:     profile.Email,
				Name:      profile.Name,
				Timezone:  profile.Timezone,
				Language:  profile.Language,
				Theme:     profile.Theme,
				PublicKey: profile.PublicKey,
				CreatedAt: profile.CreatedAt,
			}
		}
	}
	if user.Email == "" {
		user.Email = email
	}

	return &user, accessToken, refreshToken, nil
}

func (s *keyringSessionStore) ClearSession() error {
	email, err := keyring.Get(s.serviceName, CurrentUserKey)
	if err == nil && email != "" {
		_ = keyring.Delete(s.serviceName, email+":access_token")
		_ = keyring.Delete(s.serviceName, email+":refresh_token")
		_ = keyring.Delete(s.serviceName, email+":user_data")
	}
	_ = keyring.Delete(s.serviceName, CurrentUserKey)

	log.Info().Msg("Session cleared from OS Keychain")
	return nil
}
