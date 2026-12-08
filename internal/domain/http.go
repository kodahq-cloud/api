package domain

import "github.com/kodahq-cloud/api/internal/authscheme"

// HttpAuthConfig configures backend-executed authentication schemes (AWS SigV4, Digest, NTLM, Hawk, OAuth 1.0).
type HttpAuthConfig struct {
	Type   string                     `json:"type"`
	AWSV4  *authscheme.AWSSigV4Config `json:"awsv4,omitempty"`
	Digest *authscheme.DigestConfig   `json:"digest,omitempty"`
	NTLM   *authscheme.NTLMConfig     `json:"ntlm,omitempty"`
	Hawk   *authscheme.HawkConfig     `json:"hawk,omitempty"`
	OAuth1 *authscheme.OAuth1Config   `json:"oauth1,omitempty"`
}

// HttpRequestPayload represents the incoming HTTP request configuration from the UI
type HttpRequestPayload struct {
	RequestID       string            `json:"request_id,omitempty"`
	ProjectID       string            `json:"project_id,omitempty"` // optional: used to block runs when the project's workspace is read-only
	Method          string            `json:"method"`
	URL             string            `json:"url"`
	Headers         map[string]string `json:"headers"`
	Body            string            `json:"body"`
	IsBase64Body    bool              `json:"is_base64_body,omitempty"`
	TimeoutMs            int               `json:"timeout_ms,omitempty"`
	VerifySSL            *bool             `json:"verify_ssl,omitempty"`
	CACertPEM            string            `json:"ca_cert_pem,omitempty"`
	ClientCertPEM        string            `json:"client_cert_pem,omitempty"`
	ClientKeyPEM         string            `json:"client_key_pem,omitempty"`
	ClientCertPassphrase string            `json:"client_cert_passphrase,omitempty"`
	FollowRedirects      *bool             `json:"follow_redirects,omitempty"`
	ProxyURL             string            `json:"proxy_url,omitempty"`
	Auth                 *HttpAuthConfig   `json:"auth,omitempty"`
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

// WsConnectRequest represents a WebSocket connection request from the UI.
type WsConnectRequest struct {
	ConnectionID         string            `json:"connection_id"`
	ProjectID            string            `json:"project_id,omitempty"`
	URL                  string            `json:"url"`
	Headers              map[string]string `json:"headers,omitempty"`
	Subprotocols         []string          `json:"subprotocols,omitempty"`
	VerifySSL            *bool             `json:"verify_ssl,omitempty"`
	CACertPEM            string            `json:"ca_cert_pem,omitempty"`
	ClientCertPEM        string            `json:"client_cert_pem,omitempty"`
	ClientKeyPEM         string            `json:"client_key_pem,omitempty"`
	ClientCertPassphrase string            `json:"client_cert_passphrase,omitempty"`
}

// WsEventPayload represents a WebSocket lifecycle or message event pushed to the UI.
type WsEventPayload struct {
	ConnectionID string `json:"connection_id"`
	Direction    string `json:"direction,omitempty"`
	Data         string `json:"data,omitempty"`
	MessageType  string `json:"message_type,omitempty"`
	SizeBytes    int    `json:"size_bytes,omitempty"`
	Timestamp    string `json:"timestamp,omitempty"`
	Subprotocol  string `json:"subprotocol,omitempty"`
	Code         int    `json:"code,omitempty"`
	Reason       string `json:"reason,omitempty"`
	Error        string `json:"error,omitempty"`
}

// GrpcMethodInfo describes a discovered gRPC method.
type GrpcMethodInfo struct {
	Name            string `json:"name"`
	FullMethod      string `json:"full_method"`
	InputType       string `json:"input_type"`
	OutputType      string `json:"output_type"`
	ClientStreaming bool   `json:"client_streaming"`
	ServerStreaming bool   `json:"server_streaming"`
	SampleInput     string `json:"sample_input"`
}

// GrpcServiceInfo describes a discovered gRPC service.
type GrpcServiceInfo struct {
	Name    string           `json:"name"`
	Methods []GrpcMethodInfo `json:"methods"`
}

// GrpcReflectRequest configures a gRPC server reflection call.
type GrpcReflectRequest struct {
	Target               string            `json:"target"`
	UseTLS               bool              `json:"use_tls"`
	VerifySSL            *bool             `json:"verify_ssl,omitempty"`
	CACertPEM            string            `json:"ca_cert_pem,omitempty"`
	ClientCertPEM        string            `json:"client_cert_pem,omitempty"`
	ClientKeyPEM         string            `json:"client_key_pem,omitempty"`
	ClientCertPassphrase string            `json:"client_cert_passphrase,omitempty"`
	Metadata             map[string]string `json:"metadata,omitempty"`
}

// GrpcReflectResponse returns discovered gRPC services and methods.
type GrpcReflectResponse struct {
	Services []GrpcServiceInfo `json:"services"`
}

// GrpcInvokeRequest configures a native gRPC invocation.
type GrpcInvokeRequest struct {
	RequestID            string            `json:"request_id,omitempty"`
	ProjectID            string            `json:"project_id,omitempty"`
	Target               string            `json:"target"`
	Service              string            `json:"service"`
	Method               string            `json:"method"`
	FullMethod           string            `json:"full_method"`
	Body                 string            `json:"body"`
	Metadata             map[string]string `json:"metadata,omitempty"`
	UseTLS               bool              `json:"use_tls"`
	VerifySSL            *bool             `json:"verify_ssl,omitempty"`
	CACertPEM            string            `json:"ca_cert_pem,omitempty"`
	ClientCertPEM        string            `json:"client_cert_pem,omitempty"`
	ClientKeyPEM         string            `json:"client_key_pem,omitempty"`
	ClientCertPassphrase string            `json:"client_cert_passphrase,omitempty"`
	TimeoutMs            int               `json:"timeout_ms,omitempty"`
	ProtoContent         string            `json:"proto_content,omitempty"`
}

// GrpcInvokeResponse returns the native gRPC response, status, headers, and trailers.
type GrpcInvokeResponse struct {
	GrpcCode   int               `json:"grpc_code"`
	StatusText string            `json:"status_text"`
	Body       string            `json:"body"`
	Headers    map[string]string `json:"headers"`
	Trailers   map[string]string `json:"trailers"`
	TimeMs     int64             `json:"time_ms"`
	SizeBytes  int64             `json:"size_bytes"`
	Error      string            `json:"error,omitempty"`
}

// SseConnectRequest configures a Server-Sent Events (SSE) stream connection.
type SseConnectRequest struct {
	ConnectionID         string            `json:"connection_id"`
	ProjectID            string            `json:"project_id,omitempty"`
	Method               string            `json:"method,omitempty"`
	URL                  string            `json:"url"`
	Headers              map[string]string `json:"headers,omitempty"`
	Body                 string            `json:"body,omitempty"`
	VerifySSL            *bool             `json:"verify_ssl,omitempty"`
	CACertPEM            string            `json:"ca_cert_pem,omitempty"`
	ClientCertPEM        string            `json:"client_cert_pem,omitempty"`
	ClientKeyPEM         string            `json:"client_key_pem,omitempty"`
	ClientCertPassphrase string            `json:"client_cert_passphrase,omitempty"`
	ProxyURL             string            `json:"proxy_url,omitempty"`
}

// SseEventPayload represents a parsed SSE event or lifecycle notification.
type SseEventPayload struct {
	ConnectionID string `json:"connection_id"`
	ID           string `json:"id,omitempty"`
	Event        string `json:"event,omitempty"`
	Data         string `json:"data,omitempty"`
	Status       int    `json:"status,omitempty"`
	Timestamp    string `json:"timestamp,omitempty"`
	SizeBytes    int    `json:"size_bytes,omitempty"`
	Error        string `json:"error,omitempty"`
	Reason       string `json:"reason,omitempty"`
}

// OAuthFlowRequest configures an OAuth 2.0 browser authorization flow with a local callback listener.
type OAuthFlowRequest struct {
	GrantType    string `json:"grant_type"` // authorization_code | implicit
	AuthURL      string `json:"auth_url"`
	TokenURL     string `json:"token_url,omitempty"`
	ClientID     string `json:"client_id"`
	ClientSecret string `json:"client_secret,omitempty"`
	Scope        string `json:"scope,omitempty"`
	RedirectURI  string `json:"redirect_uri,omitempty"`
	CallbackPort int    `json:"callback_port,omitempty"`
}

// OAuthFlowResponse returns the exchanged OAuth 2.0 access token and metadata.
type OAuthFlowResponse struct {
	AccessToken  string `json:"access_token"`
	TokenType    string `json:"token_type"`
	RefreshToken string `json:"refresh_token,omitempty"`
	ExpiresIn    int    `json:"expires_in,omitempty"`
	RedirectURI  string `json:"redirect_uri,omitempty"`
}
