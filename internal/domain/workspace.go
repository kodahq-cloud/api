package domain

// Workspace represents the local and remote workspace entity
type Workspace struct {
	ID                 string  `json:"id"`
	Name               string  `json:"name"`
	Type               string  `json:"type,omitempty"`
	Seats              int     `json:"seats,omitempty"`
	CurrentPeriodStart *string `json:"current_period_start,omitempty"`
	SubscriptionEndAt  *string `json:"subscription_end_at,omitempty"`
	Status             string  `json:"status"`
	Role               string  `json:"role,omitempty"`
	DEKEncrypted       string  `json:"dek_encrypted,omitempty"`
	InviteKey          string  `json:"invite_key,omitempty"`
	DeletedAt          *string `json:"deleted_at,omitempty"`
	CreatedAt          string  `json:"created_at,omitempty"`
	UpdatedAt          string  `json:"updated_at,omitempty"`
}

// TeamMember represents a workspace team member received directly from server API
type TeamMember struct {
	ID            string   `json:"id"`
	UserID        string   `json:"user_id"`
	Name          string   `json:"name"`
	Email         string   `json:"email"`
	Role          string   `json:"role"`
	Status        string   `json:"status"`
	Projects      []string `json:"projects"`
	ExpiresAtUnix int64    `json:"expires_at_unix,omitempty"`
	IsExpired     bool     `json:"is_expired,omitempty"`
}

// WorkspaceTeamsResponse represents the enriched team response from the server API
type WorkspaceTeamsResponse struct {
	WorkspaceID        string        `json:"workspace_id"`
	WorkspaceName      string        `json:"workspace_name"`
	Type               string        `json:"type"`
	SeatsLimit         int           `json:"seats_limit"`
	SeatsUsed          int           `json:"seats_used"`
	CurrentPeriodStart *string       `json:"current_period_start,omitempty"`
	SubscriptionEndAt  *string       `json:"subscription_end_at,omitempty"`
	IsExpired          bool          `json:"is_expired"`
	Members            []*TeamMember `json:"members"`
}

// WorkspaceInvitation represents an incoming workspace invitation for the current user
type WorkspaceInvitation struct {
	ID            string `json:"id"`
	WorkspaceID   string `json:"workspace_id"`
	WorkspaceName string `json:"workspace_name"`
	InviterName   string `json:"inviter_name"`
	Role          string `json:"role"`
	DEKEncrypted  string `json:"dek_encrypted"`
	InviteKey     string `json:"invite_key"`
	CreatedAt     string `json:"created_at"`
	ExpiresAtUnix int64  `json:"expires_at_unix,omitempty"`
	IsExpired     bool   `json:"is_expired,omitempty"`
}

// UserLookupResponse represents the public lookup information for a user
type UserLookupResponse struct {
	UserID       string `json:"user_id"`
	Name         string `json:"name"`
	Email        string `json:"email"`
	PublicKey    string `json:"public_key"`
	Status       string `json:"status"`
	IsRegistered bool   `json:"is_registered"`
}
