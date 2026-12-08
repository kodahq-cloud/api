// Package mockserver serves user-defined mock responses for the requests of a project.
//
// Each request may store a list of mock responses in its config (field "mockResponses").
// The list order is the priority: the first enabled response is returned. Clients can pick
// a specific response with the X-Koda-Mock-Status or X-Koda-Mock-Name request header.
package mockserver

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/kodahq-cloud/api/internal/domain"
)

// MaxDelay caps the configured response delay.
const MaxDelay = 60 * time.Second

// Header names clients can send to choose a mock response, and headers set on replies.
const (
	HeaderSelectStatus = "X-Koda-Mock-Status"
	HeaderSelectName   = "X-Koda-Mock-Name"
	HeaderMock         = "X-Koda-API-Mock"
	HeaderEndpoint     = "X-Koda-API-Endpoint"
	HeaderResponse     = "X-Koda-API-Mock-Response"
)

// Header is one response header of a mock.
type Header struct {
	Key     string `json:"key"`
	Value   string `json:"value"`
	Enabled *bool  `json:"enabled,omitempty"`
}

// Response is one mock response configured for a request.
type Response struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Enabled *bool    `json:"enabled,omitempty"`
	Status  int      `json:"status"`
	Headers []Header `json:"headers"`
	Body    string   `json:"body"`
	DelayMs int      `json:"delayMs"`
}

func (r Response) isEnabled() bool { return r.Enabled == nil || *r.Enabled }
func (h Header) isEnabled() bool   { return h.Enabled == nil || *h.Enabled }

// Endpoint is a request that has at least one mock response.
type Endpoint struct {
	Name      string
	Method    string
	Path      string
	segments  []string
	Responses []Response
}

type requestConfig struct {
	Method        string     `json:"method"`
	URL           string     `json:"url"`
	MockResponses []Response `json:"mockResponses"`
}

// BuildEndpoints turns stored requests into mock endpoints. Requests without mock
// responses, or whose config cannot be parsed, are skipped.
func BuildEndpoints(reqs []*domain.Request) []Endpoint {
	endpoints := make([]Endpoint, 0, len(reqs))
	for _, req := range reqs {
		if req == nil || req.Config == "" {
			continue
		}
		var cfg requestConfig
		if err := json.Unmarshal([]byte(req.Config), &cfg); err != nil {
			continue
		}
		if len(cfg.MockResponses) == 0 {
			continue
		}
		path := ExtractPath(cfg.URL)
		endpoints = append(endpoints, Endpoint{
			Name:      req.Name,
			Method:    strings.ToUpper(strings.TrimSpace(cfg.Method)),
			Path:      path,
			segments:  splitPath(path),
			Responses: cfg.MockResponses,
		})
	}
	return endpoints
}

// ExtractPath returns the path part of a stored request URL. It drops the scheme, host,
// query and fragment, and a leading {{variable}} such as {{base_url}}.
func ExtractPath(raw string) string {
	s := strings.TrimSpace(raw)
	if i := strings.IndexAny(s, "?#"); i != -1 {
		s = s[:i]
	}
	if i := strings.Index(s, "://"); i != -1 {
		s = s[i+3:]
		if j := strings.Index(s, "/"); j != -1 {
			s = s[j:]
		} else {
			s = "/"
		}
	}
	// A leading variable stands for scheme + host (+ optional base path).
	for strings.HasPrefix(s, "{{") {
		end := strings.Index(s, "}}")
		if end == -1 {
			break
		}
		s = s[end+2:]
	}
	if !strings.HasPrefix(s, "/") {
		first, rest, hasRest := strings.Cut(s, "/")
		switch {
		case looksLikeHost(first) && hasRest:
			// Host without scheme, e.g. "localhost:8080/users".
			s = "/" + rest
		case looksLikeHost(first):
			s = "/"
		default:
			s = "/" + s
		}
	}
	if len(s) > 1 {
		s = strings.TrimSuffix(s, "/")
	}
	return s
}

func looksLikeHost(seg string) bool {
	return seg == "localhost" || strings.HasPrefix(seg, "localhost:") ||
		(!strings.Contains(seg, "{{") && (strings.Contains(seg, ".") || strings.Contains(seg, ":")))
}

func splitPath(p string) []string {
	p = strings.Trim(p, "/")
	if p == "" {
		return nil
	}
	return strings.Split(p, "/")
}

func isParam(seg string) bool {
	return strings.HasPrefix(seg, ":") || (strings.HasPrefix(seg, "{{") && strings.HasSuffix(seg, "}}")) ||
		(strings.HasPrefix(seg, "{") && strings.HasSuffix(seg, "}"))
}

// matchScore returns how well a request path matches the endpoint, or -1 for no match.
// Literal segments score higher than parameters so /users/me wins over /users/:id.
func (e Endpoint) matchScore(segments []string) int {
	if len(segments) != len(e.segments) {
		return -1
	}
	score := 0
	for i, seg := range e.segments {
		if isParam(seg) {
			if segments[i] == "" {
				return -1
			}
			continue
		}
		decoded, err := url.PathUnescape(segments[i])
		if err != nil {
			decoded = segments[i]
		}
		if seg != segments[i] && seg != decoded {
			return -1
		}
		score++
	}
	return score
}

// Match returns the best endpoint for a method and path.
func Match(endpoints []Endpoint, method, path string) (*Endpoint, bool) {
	segments := splitPath(path)
	best, bestScore := -1, -1
	for i := range endpoints {
		e := endpoints[i]
		if e.Method != "" && e.Method != method {
			continue
		}
		if s := e.matchScore(segments); s > bestScore {
			best, bestScore = i, s
		}
	}
	if best == -1 {
		return nil, false
	}
	return &endpoints[best], true
}

// SelectResponse picks the response to send: one chosen by header if given, otherwise the
// first enabled response in priority order.
func SelectResponse(responses []Response, wantStatus, wantName string) (*Response, error) {
	wantStatus = strings.TrimSpace(wantStatus)
	wantName = strings.TrimSpace(wantName)
	if wantName != "" {
		for i := range responses {
			if responses[i].isEnabled() && strings.EqualFold(responses[i].Name, wantName) {
				return &responses[i], nil
			}
		}
		return nil, fmt.Errorf("no enabled mock response named %q", wantName)
	}
	if wantStatus != "" {
		code, err := strconv.Atoi(wantStatus)
		if err != nil {
			return nil, fmt.Errorf("invalid %s header %q", HeaderSelectStatus, wantStatus)
		}
		for i := range responses {
			if responses[i].isEnabled() && statusOf(responses[i]) == code {
				return &responses[i], nil
			}
		}
		return nil, fmt.Errorf("no enabled mock response with status %d", code)
	}
	for i := range responses {
		if responses[i].isEnabled() {
			return &responses[i], nil
		}
	}
	return nil, fmt.Errorf("all mock responses for this endpoint are disabled")
}

func statusOf(r Response) int {
	if r.Status < 100 || r.Status > 599 {
		return http.StatusOK
	}
	return r.Status
}

// Loader returns the current requests of the mocked project.
type Loader func() ([]*domain.Request, error)

// NewHandler returns an HTTP handler that reloads requests on every call, so mock edits
// apply without restarting the server.
func NewHandler(load Loader) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD, QUERY")
		w.Header().Set("Access-Control-Allow-Headers", "*")
		w.Header().Set("Access-Control-Expose-Headers", "*")

		reqs, err := load()
		if err != nil {
			writeJSONError(w, http.StatusInternalServerError, "Mock Server Error", "failed to load project requests: "+err.Error())
			return
		}
		endpoints := BuildEndpoints(reqs)
		path := r.URL.Path
		if path == "" {
			path = "/"
		}

		endpoint, ok := Match(endpoints, r.Method, path)
		if !ok {
			if r.Method == http.MethodOptions {
				// CORS preflight for a configured endpoint with another method.
				if _, any := matchAnyMethod(endpoints, path); any {
					w.WriteHeader(http.StatusNoContent)
					return
				}
			}
			w.Header().Set(HeaderMock, "fallback")
			writeJSONError(w, http.StatusNotFound, "Not Found",
				fmt.Sprintf("No mock response configured for %s %s", r.Method, path))
			return
		}

		resp, err := SelectResponse(endpoint.Responses, r.Header.Get(HeaderSelectStatus), r.Header.Get(HeaderSelectName))
		if err != nil {
			w.Header().Set(HeaderMock, "fallback")
			w.Header().Set(HeaderEndpoint, endpoint.Name)
			writeJSONError(w, http.StatusNotFound, "Mock Not Found", err.Error())
			return
		}

		if resp.DelayMs > 0 {
			delay := time.Duration(resp.DelayMs) * time.Millisecond
			if delay > MaxDelay {
				delay = MaxDelay
			}
			timer := time.NewTimer(delay)
			select {
			case <-timer.C:
			case <-r.Context().Done():
				timer.Stop()
				return
			}
		}

		hasContentType := false
		for _, h := range resp.Headers {
			key := strings.TrimSpace(h.Key)
			if key == "" || !h.isEnabled() {
				continue
			}
			if strings.EqualFold(key, "Content-Type") {
				hasContentType = true
			}
			w.Header().Set(key, h.Value)
		}
		if !hasContentType && resp.Body != "" {
			if json.Valid([]byte(resp.Body)) {
				w.Header().Set("Content-Type", "application/json")
			} else {
				w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			}
		}
		w.Header().Set(HeaderMock, "true")
		w.Header().Set(HeaderEndpoint, endpoint.Name)
		if resp.Name != "" {
			w.Header().Set(HeaderResponse, resp.Name)
		}
		w.WriteHeader(statusOf(*resp))
		if r.Method != http.MethodHead {
			_, _ = w.Write([]byte(resp.Body))
		}
	})
}

func matchAnyMethod(endpoints []Endpoint, path string) (*Endpoint, bool) {
	segments := splitPath(path)
	for i := range endpoints {
		if endpoints[i].matchScore(segments) >= 0 {
			return &endpoints[i], true
		}
	}
	return nil, false
}

func writeJSONError(w http.ResponseWriter, status int, title, message string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": title, "message": message})
}
