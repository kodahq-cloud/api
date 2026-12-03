package domain

import "time"

// SyncPending represents a queued mutation to be synced to the server
type SyncPending struct {
	ID        string     `json:"id"`
	Type      string     `json:"type"`
	Data      string     `json:"data"`
	CreatedAt time.Time  `json:"created_at"`
	SentAt    *time.Time `json:"sent_at,omitempty"`
}

// WorkspaceUpdateSyncPayload represents the payload data for a "workspace_update" sync pending
type WorkspaceUpdateSyncPayload struct {
	WorkspaceID string `json:"workspace_id"`
	Name        string `json:"name"`
}

// ProjectCreateSyncPayload represents the payload data for a "project_create" sync pending
type ProjectCreateSyncPayload struct {
	ID          string `json:"id"`
	WorkspaceID string `json:"workspace_id"`
	Name        string `json:"name"`
	Description string `json:"description"`
}

// ProjectUpdateSyncPayload represents the payload data for a "project_update" sync pending
type ProjectUpdateSyncPayload struct {
	ProjectID   string `json:"project_id"`
	WorkspaceID string `json:"workspace_id"`
	Name        string `json:"name"`
	Description string `json:"description"`
}

// ProjectDeleteSyncPayload represents the payload data for a "project_delete" sync pending
type ProjectDeleteSyncPayload struct {
	ProjectID   string `json:"project_id"`
	WorkspaceID string `json:"workspace_id"`
}

// WorkspaceCreateSyncPayload represents the payload data for a "workspace_create" sync pending
type WorkspaceCreateSyncPayload struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	DEKEncrypted string `json:"dek_encrypted"`
	Seats        int    `json:"seats"`
}

// WorkspaceDeleteSyncPayload represents the payload data for a "workspace_delete" sync pending
type WorkspaceDeleteSyncPayload struct {
	WorkspaceID string `json:"workspace_id"`
	Password    string `json:"password"`
}

// WorkspaceLeaveSyncPayload represents the payload data for a "workspace_leave" sync pending
type WorkspaceLeaveSyncPayload struct {
	WorkspaceID string `json:"workspace_id"`
	Password    string `json:"password"`
}
