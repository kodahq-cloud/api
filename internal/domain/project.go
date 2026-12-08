package domain

// Project represents the local and remote project entity
type Project struct {
	ID          string `json:"id"`
	WorkspaceID string `json:"workspace_id"`
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	Role        string `json:"role,omitempty"`
	Status      string `json:"status"`
	CreatedAt   string `json:"created_at,omitempty"`
	UpdatedAt   string `json:"updated_at,omitempty"`
}

// MemberProjectAccess represents project access configuration for a team member
type MemberProjectAccess struct {
	ProjectID          string `json:"project_id"`
	ProjectName        string `json:"project_name"`
	ProjectDescription string `json:"project_description"`
	HasAccess          bool   `json:"has_access"`
	Role               string `json:"role"`
	CanManage          bool   `json:"can_manage"`
}

// ProjectAccessAssignment input payload
type ProjectAccessAssignment struct {
	ProjectID string `json:"project_id"`
	HasAccess bool   `json:"has_access"`
	Role      string `json:"role"`
}

// UserProjectAccessResult response
type UserProjectAccessResult struct {
	TargetUserID   string                 `json:"target_user_id"`
	TargetUserName string                 `json:"target_user_name"`
	TargetUserRole string                 `json:"target_user_role"`
	Projects       []*MemberProjectAccess `json:"projects"`
	CanManage      bool                   `json:"can_manage"`
}

// ProjectMemberDetail represents a team member's access state in a project
type ProjectMemberDetail struct {
	UserID        string `json:"user_id"`
	Name          string `json:"name"`
	Email         string `json:"email"`
	WorkspaceRole string `json:"workspace_role"`
	HasAccess     bool   `json:"has_access"`
	ProjectRole   string `json:"project_role"`
	CanManage     bool   `json:"can_manage"`
}

// ProjectMemberAssignment represents a change payload for a project member
type ProjectMemberAssignment struct {
	UserID    string `json:"user_id"`
	HasAccess bool   `json:"has_access"`
	Role      string `json:"role"`
}

// ProjectMembersResult response
type ProjectMembersResult struct {
	ProjectID   string                 `json:"project_id"`
	ProjectName string                 `json:"project_name"`
	CanManage   bool                   `json:"can_manage"`
	Members     []*ProjectMemberDetail `json:"members"`
}

// Environment represents an API testing environment
type Environment struct {
	ID        string              `json:"id"`
	ProjectID string              `json:"project_id"`
	Name      string              `json:"name"`
	Color     string              `json:"color"`
	Values    []*EnvironmentValue `json:"values"`
	CreatedAt string              `json:"created_at,omitempty"`
	UpdatedAt string              `json:"updated_at,omitempty"`
}

// EnvironmentValue represents an individual variable in an environment
type EnvironmentValue struct {
	ID        string `json:"id"`
	EnvID     string `json:"env_id"`
	Name      string `json:"name"` // variable key/name (encrypted)
	Value     string `json:"value"` // variable value (encrypted)
	CreatedAt string `json:"created_at,omitempty"`
	UpdatedAt string `json:"updated_at,omitempty"`
}

// EnvironmentSyncPayload for offline mutation replay
type EnvironmentSyncPayload struct {
	ProjectID   string       `json:"project_id"`
	WorkspaceID string       `json:"workspace_id"`
	Environment *Environment `json:"environment"`
}

// EnvironmentDeleteSyncPayload for offline deletion replay
type EnvironmentDeleteSyncPayload struct {
	ProjectID     string `json:"project_id"`
	WorkspaceID   string `json:"workspace_id"`
	EnvironmentID string `json:"environment_id"`
}

// Folder represents an API collection folder (offline-first, local domain)
type Folder struct {
	ID        string `json:"id"`
	ParentID  string `json:"parent_id,omitempty"`
	ProjectID string `json:"project_id"`
	Name      string `json:"name"` // encrypted
	Sort      int    `json:"sort"`
	CreatedAt string `json:"created_at,omitempty"`
	UpdatedAt string `json:"updated_at,omitempty"`
}

// FolderSyncPayload for offline mutation replay
type FolderSyncPayload struct {
	ProjectID   string  `json:"project_id"`
	WorkspaceID string  `json:"workspace_id"`
	Folder      *Folder `json:"folder"`
}

// FolderDeleteSyncPayload for offline deletion replay
type FolderDeleteSyncPayload struct {
	ProjectID   string `json:"project_id"`
	WorkspaceID string `json:"workspace_id"`
	FolderID    string `json:"folder_id"`
}

// Request represents an API request (offline-first, local domain)
type Request struct {
	ID        string `json:"id"`
	FolderID  string `json:"folder_id,omitempty"`
	ProjectID string `json:"project_id"`
	Name      string `json:"name"`   // encrypted
	Type      string `json:"type"`   // rest, graphql, grpc, websocket
	Config    string `json:"config"` // encrypted JSON string
	Sort      int    `json:"sort"`
	CreatedAt string `json:"created_at,omitempty"`
	UpdatedAt string `json:"updated_at,omitempty"`
}

// RequestSyncPayload for offline mutation replay
type RequestSyncPayload struct {
	ProjectID   string   `json:"project_id"`
	WorkspaceID string   `json:"workspace_id"`
	Request     *Request `json:"request"`
}

// RequestDeleteSyncPayload for offline deletion replay
type RequestDeleteSyncPayload struct {
	ProjectID   string `json:"project_id"`
	WorkspaceID string `json:"workspace_id"`
	RequestID   string `json:"request_id"`
}

// TestSuite represents a saved test suite / multi-request flow (offline-first, local domain)
type TestSuite struct {
	ID        string `json:"id"`
	ProjectID string `json:"project_id"`
	Name      string `json:"name"`   // encrypted
	Config    string `json:"config"` // encrypted JSON string
	Sort      int    `json:"sort"`
	CreatedAt string `json:"created_at,omitempty"`
	UpdatedAt string `json:"updated_at,omitempty"`
}

// TestSuiteSyncPayload for offline mutation replay
type TestSuiteSyncPayload struct {
	ProjectID   string     `json:"project_id"`
	WorkspaceID string     `json:"workspace_id"`
	TestSuite   *TestSuite `json:"test_suite"`
}

// TestSuiteDeleteSyncPayload for offline deletion replay
type TestSuiteDeleteSyncPayload struct {
	ProjectID   string `json:"project_id"`
	WorkspaceID string `json:"workspace_id"`
	TestSuiteID string `json:"test_suite_id"`
}



