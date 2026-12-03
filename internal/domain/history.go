package domain

// RequestHistory represents an executed request and its response stored locally
type RequestHistory struct {
	ID           string `json:"id"`
	ProjectID    string `json:"project_id"`
	WorkspaceID  string `json:"workspace_id"`
	RequestID    string `json:"request_id,omitempty"`
	Name         string `json:"name"`
	Method       string `json:"method"`
	URL          string `json:"url"`
	Status       int    `json:"status"`
	StatusText   string `json:"status_text"`
	TimeMs       int64  `json:"time_ms"`
	SizeBytes    int64  `json:"size_bytes"`
	RequestData  string `json:"request_data"`  // Encrypted JSON string of request config
	ResponseData string `json:"response_data"` // Encrypted JSON string of response payload
	CreatedAt    string `json:"created_at,omitempty"`
}
