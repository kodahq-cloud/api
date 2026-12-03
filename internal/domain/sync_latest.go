package domain

// SyncLatest represents the last synchronization timestamp for a specific resource type
type SyncLatest struct {
	ID       string `json:"id"`
	Type     string `json:"type"`
	LastSync string `json:"last_sync"`
}
