package domain

// UserSession represents an active user session in the desktop app
type UserSession struct {
	ID           string `json:"id"`
	DeviceName   string `json:"device_name"`
	IPAddress    string `json:"ip_address"`
	UserAgent    string `json:"user_agent"`
	IsCurrent    bool   `json:"is_current"`
	CreatedAt    string `json:"created_at"`
	LastActiveAt string `json:"last_active_at"`
}
