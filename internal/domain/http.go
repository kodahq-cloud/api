package domain

// HttpRequestPayload represents the incoming HTTP request configuration from the UI
type HttpRequestPayload struct {
	RequestID       string            `json:"request_id,omitempty"`
	ProjectID       string            `json:"project_id,omitempty"` // optional: used to block runs when the project's workspace is read-only
	Method          string            `json:"method"`
	URL             string            `json:"url"`
	Headers         map[string]string `json:"headers"`
	Body            string            `json:"body"`
	IsBase64Body    bool              `json:"is_base64_body,omitempty"`
	TimeoutMs       int               `json:"timeout_ms,omitempty"`
	VerifySSL       *bool             `json:"verify_ssl,omitempty"`
	FollowRedirects *bool             `json:"follow_redirects,omitempty"`
	ProxyURL        string            `json:"proxy_url,omitempty"`
}

// HttpResponsePayload represents the executed HTTP response returned to the UI
type HttpResponsePayload struct {
	Status     int               `json:"status"`
	StatusText string            `json:"status_text"`
	TimeMs     int64             `json:"time_ms"`
	SizeBytes  int64             `json:"size_bytes"`
	Headers    map[string]string `json:"headers"`
	Cookies    map[string]string `json:"cookies"`
	Body       string            `json:"body"`
}
