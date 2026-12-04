package domain

import "time"

// Activity retention windows. History older than the window is hidden and purged, locally and on the server.
const (
	ActivityRetentionPro  = 60 * 24 * time.Hour
	ActivityRetentionFree = 7 * 24 * time.Hour
)

// Limits shared with the server: entries beyond them are rejected there.
const (
	MaxActivitiesPerPush    = 100
	MaxActivityPushBytes    = 2 * 1024 * 1024
	MaxActivityDetailsBytes = 64 * 1024
	// MaxActivityDetailsPlainBytes keeps the encrypted (base64) details under MaxActivityDetailsBytes.
	MaxActivityDetailsPlainBytes = 45 * 1024
	MaxActivityNameChars         = 1000
	// LargeTextThreshold is the size above which text changes are stored as a line diff instead of old/new values.
	LargeTextThreshold = 2 * 1024
)

// ActivityRetention returns how long activity history is kept for a workspace type ("pro" keeps 60 days, everything else 7).
func ActivityRetention(workspaceType string) time.Duration {
	if workspaceType == "pro" {
		return ActivityRetentionPro
	}
	return ActivityRetentionFree
}

const (
	ActivityEntityRequest     = "request"
	ActivityEntityFolder      = "folder"
	ActivityEntityEnvironment = "environment"
	ActivityEntityCollection  = "collection"

	ActivityActionCreated  = "created"
	ActivityActionUpdated  = "updated"
	ActivityActionDeleted  = "deleted"
	ActivityActionImported = "imported"
)

// ProjectActivity is one entry of a project's activity history.
// In SQLite and on the server EntityName and Details are encrypted with the workspace DEK;
// entries returned to the UI are decrypted, and Details is the JSON of ActivityDetails.
type ProjectActivity struct {
	ID          string `json:"id"`
	ProjectID   string `json:"project_id"`
	WorkspaceID string `json:"workspace_id"`
	EntityType  string `json:"entity_type"`
	EntityID    string `json:"entity_id,omitempty"`
	Action      string `json:"action"`
	EntityName  string `json:"entity_name,omitempty"`
	Details     string `json:"details,omitempty"`
	ActorID     string `json:"actor_id,omitempty"`
	ActorName   string `json:"actor_name,omitempty"`
	OccurredAt  string `json:"occurred_at"`
	SyncedAt    string `json:"synced_at,omitempty"`
}

// ProjectActivityPage is one page of activity history, newest first.
type ProjectActivityPage struct {
	Items      []*ProjectActivity `json:"items"`
	NextCursor string             `json:"next_cursor,omitempty"`
}

// ActivityItemChange describes one added, removed or changed list item (header, param, variable, auth field...).
type ActivityItemChange struct {
	Op         string  `json:"op"` // added | removed | changed
	Key        string  `json:"key"`
	Old        *string `json:"old,omitempty"`
	New        *string `json:"new,omitempty"`
	OldEnabled *bool   `json:"old_enabled,omitempty"`
	NewEnabled *bool   `json:"new_enabled,omitempty"`
}

// ActivityChange describes the change of a single field. Secret values are masked before they are stored.
type ActivityChange struct {
	Field     string               `json:"field"`
	Old       *string              `json:"old,omitempty"`
	New       *string              `json:"new,omitempty"`
	OldType   string               `json:"old_type,omitempty"`
	NewType   string               `json:"new_type,omitempty"`
	Items     []ActivityItemChange `json:"items,omitempty"`
	Diff      string               `json:"diff,omitempty"`
	Truncated bool                 `json:"truncated,omitempty"`
}

// ActivityDetails is the JSON payload stored (encrypted) in ProjectActivity.Details.
type ActivityDetails struct {
	Changes         []ActivityChange `json:"changes,omitempty"`
	DeletedFolders  int              `json:"deleted_folders,omitempty"`
	DeletedRequests int              `json:"deleted_requests,omitempty"`
	Folders         int              `json:"folders,omitempty"`
	Requests        int              `json:"requests,omitempty"`
}
