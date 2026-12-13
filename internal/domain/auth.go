package domain

import "errors"

var (
	ErrInvalidCredentials = errors.New("invalid email or password")
	ErrUserAlreadyExists  = errors.New("user already exists")
	ErrUnauthorized       = errors.New("unauthorized request")
	ErrInvalidInput       = errors.New("invalid input")
	ErrInternalServer     = errors.New("internal server error")
	// ErrWorkspaceReadOnly is returned for write operations on a workspace whose subscription has expired.
	ErrWorkspaceReadOnly = errors.New("workspace subscription has expired; the workspace is read-only until it is renewed")
	ErrProSubscriptionRequired = errors.New("Pro subscription is required for this action")
	ErrCannotDeleteDefaultWS   = errors.New("default workspace cannot be deleted")
)

// User represents the authenticated user entity
type User struct {
	ID                  string `json:"id"`
	Email               string `json:"email"`
	Name                string `json:"name"`
	PublicKey           string `json:"public_key,omitempty"`
	EncryptedPrivateKey string `json:"encrypted_private_key,omitempty"`
	EmailVerified       bool   `json:"email_verified,omitempty"`
	IsGuest             bool   `json:"is_guest,omitempty"`
	Timezone            string  `json:"timezone,omitempty"`
	Language            string  `json:"language,omitempty"`
	Theme               string  `json:"theme,omitempty"`
	Plan                string  `json:"plan,omitempty"`
	CurrentPeriodStart  *string `json:"current_period_start,omitempty"`
	SubscriptionEndAt   *string `json:"subscription_end_at,omitempty"`
	CreatedAt           string  `json:"created_at,omitempty"`
	HasPassword         bool    `json:"has_password,omitempty"`
}

// LoginRequest holds credentials for logging in
type LoginRequest struct {
	Email      string `json:"email"`
	Password   string `json:"password"`
	PublicKey  string `json:"public_key,omitempty"`
	DeviceName string `json:"device_name,omitempty"`
}

// RegisterRequest holds data for registering a new account
type RegisterRequest struct {
	Name                string `json:"name"`
	Email               string `json:"email"`
	Password            string `json:"password"`
	PublicKey           string `json:"public_key,omitempty"`
	EncryptedPrivateKey string `json:"encrypted_private_key,omitempty"`
}

// AuthTokens holds session tokens
type AuthTokens struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token,omitempty"`
	ExpiresIn    int64  `json:"expires_in,omitempty"`
}

// AuthResponse is returned upon successful authentication
type AuthResponse struct {
	User         User       `json:"user"`
	Tokens       AuthTokens `json:"tokens"`
	KeyStatus    string     `json:"key_status,omitempty"`    // "unlocked", "needs_unlock", "needs_setup"
	RecoveryCode string     `json:"recovery_code,omitempty"` // Populated once on register / initial key setup
	IsNewUser    bool       `json:"is_new_user,omitempty"`
}

// OAuthIdentity represents a linked external OAuth identity.
type OAuthIdentity struct {
	Provider         string `json:"provider"`
	ProviderEmail    string `json:"provider_email"`
	ProviderUsername string `json:"provider_username"`
	CreatedAt        string `json:"created_at"`
}

// LinkedIdentitiesResult holds linked OAuth providers and whether password is set.
type LinkedIdentitiesResult struct {
	Identities  []OAuthIdentity `json:"identities"`
	HasPassword bool            `json:"has_password"`
}

// OAuthProviderConfig holds server-provided OAuth parameters.
type OAuthProviderConfig struct {
	Provider string `json:"provider"`
	ClientID string `json:"client_id"`
	AuthURL  string `json:"auth_url"`
	Scopes   string `json:"scopes"`
}

// DeviceApprovalInfo describes a device-to-device key transfer request.
type DeviceApprovalInfo struct {
	ID               string `json:"id"`
	DeviceName       string `json:"device_name"`
	TempPublicKey    string `json:"temp_public_key"`
	VerificationCode string `json:"verification_code"`
	Status           string `json:"status"`
	EncryptedPayload string `json:"encrypted_payload,omitempty"`
	CreatedAt        string `json:"created_at"`
	ExpiresAt        string `json:"expires_at"`
}
