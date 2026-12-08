// Package mockserver serves user-defined mock responses for the requests of a project.
//
// Each request may store a list of mock responses in its config (field "mockResponses").
// The list order is the priority: the first enabled response is returned. Clients can pick
// a specific response with the X-Koda-Mock-Status or X-Koda-Mock-Name request header.
package mockserver

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/kodahq-cloud/api/internal/domain"
)

// MaxDelay caps the configured response delay.
const MaxDelay = 60 * time.Second

// maxRequestBodyBytes caps how much of an incoming request body is read for rule matching.
const maxRequestBodyBytes = 10 << 20 // 10 MiB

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

// MatchRule defines a single condition an incoming request must satisfy for a response to match.
type MatchRule struct {
	ID       string `json:"id,omitempty"`
	Enabled  *bool  `json:"enabled,omitempty"`
	Target   string `json:"target"`             // query | header | path | body_json | body_text
	Key      string `json:"key,omitempty"`      // param/header/path name or dot-separated JSON path
	Operator string `json:"operator"`           // equals | not_equals | contains | not_contains | regex | exists | not_exists
	Value    string `json:"value,omitempty"`    // comparison value (unused for exists/not_exists)
}

func (m MatchRule) isEnabled() bool { return m.Enabled == nil || *m.Enabled }

// Response is one mock response configured for a request.
type Response struct {
	ID         string      `json:"id"`
	Name       string      `json:"name"`
	Enabled    *bool       `json:"enabled,omitempty"`
	Status     int         `json:"status"`
	Headers    []Header    `json:"headers"`
	Body       string      `json:"body"`
	DelayMs    int         `json:"delayMs"`
	MatchMode  string      `json:"matchMode,omitempty"` // all (default) | any
	MatchRules []MatchRule `json:"matchRules,omitempty"`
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

func paramName(seg string) (string, bool) {
	switch {
	case strings.HasPrefix(seg, ":"):
		return strings.TrimPrefix(seg, ":"), true
	case strings.HasPrefix(seg, "{{") && strings.HasSuffix(seg, "}}"):
		return strings.TrimSpace(seg[2 : len(seg)-2]), true
	case strings.HasPrefix(seg, "{") && strings.HasSuffix(seg, "}"):
		return strings.TrimSpace(seg[1 : len(seg)-1]), true
	default:
		return "", false
	}
}

func isParam(seg string) bool {
	_, ok := paramName(seg)
	return ok
}

// matchScore returns how well a request path matches the endpoint, or -1 for no match.
// Literal segments score higher than parameters so /users/me wins over /users/:id.
func (e Endpoint) matchScore(segments []string) int {
	score, _ := e.matchScoreWithParams(segments)
	return score
}

func (e Endpoint) matchScoreWithParams(segments []string) (int, map[string]string) {
	if len(segments) != len(e.segments) {
		return -1, nil
	}
	score := 0
	var params map[string]string
	for i, seg := range e.segments {
		decoded, err := url.PathUnescape(segments[i])
		if err != nil {
			decoded = segments[i]
		}
		if name, ok := paramName(seg); ok {
			if segments[i] == "" {
				return -1, nil
			}
			if name != "" {
				if params == nil {
					params = make(map[string]string)
				}
				params[name] = decoded
			}
			continue
		}
		if seg != segments[i] && seg != decoded {
			return -1, nil
		}
		score++
	}
	return score, params
}

// Match returns the best endpoint for a method and path.
func Match(endpoints []Endpoint, method, path string) (*Endpoint, bool) {
	ep, _, ok := MatchWithParams(endpoints, method, path)
	return ep, ok
}

// MatchWithParams returns the best endpoint for a method and path along with extracted path parameters.
func MatchWithParams(endpoints []Endpoint, method, path string) (*Endpoint, map[string]string, bool) {
	segments := splitPath(path)
	best, bestScore := -1, -1
	var bestParams map[string]string
	for i := range endpoints {
		e := endpoints[i]
		if e.Method != "" && e.Method != method {
			continue
		}
		if s, params := e.matchScoreWithParams(segments); s > bestScore {
			best, bestScore, bestParams = i, s, params
		}
	}
	if best == -1 {
		return nil, nil, false
	}
	return &endpoints[best], bestParams, true
}

// SelectResponse picks the response to send: one chosen by header if given, otherwise the
// first enabled response in priority order (ignoring request match rules).
func SelectResponse(responses []Response, wantStatus, wantName string) (*Response, error) {
	return selectByHeaderOrCondition(responses, wantStatus, wantName, nil)
}

// SelectResponseForRequest picks the response to send for an incoming HTTP request.
// Explicit X-Koda-Mock-Name / X-Koda-Mock-Status headers override rule matching; otherwise
// the first enabled response whose matchRules are satisfied (or has no active rules) is returned.
func SelectResponseForRequest(responses []Response, r *http.Request, pathParams map[string]string) (*Response, error) {
	var wantStatus, wantName string
	var ctx *requestMatchContext
	if r != nil {
		wantStatus = r.Header.Get(HeaderSelectStatus)
		wantName = r.Header.Get(HeaderSelectName)
		ctx = &requestMatchContext{
			req:        r,
			pathParams: pathParams,
		}
	}
	return selectByHeaderOrCondition(responses, wantStatus, wantName, ctx)
}

func selectByHeaderOrCondition(responses []Response, wantStatus, wantName string, ctx *requestMatchContext) (*Response, error) {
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
	hasEnabled := false
	for i := range responses {
		if !responses[i].isEnabled() {
			continue
		}
		hasEnabled = true
		if ctx == nil || matchesResponse(responses[i], ctx) {
			return &responses[i], nil
		}
	}
	if !hasEnabled {
		return nil, fmt.Errorf("all mock responses for this endpoint are disabled")
	}
	return nil, fmt.Errorf("no enabled mock response matched the request conditions")
}

type requestMatchContext struct {
	req        *http.Request
	pathParams map[string]string
	query      url.Values
	queryRead  bool
	body       string
	bodyRead   bool
	jsonData   any
	jsonOK     bool
	jsonParsed bool
}

func (c *requestMatchContext) getQuery() url.Values {
	if !c.queryRead && c.req != nil && c.req.URL != nil {
		c.query = c.req.URL.Query()
		c.queryRead = true
	}
	return c.query
}

func (c *requestMatchContext) getBody() string {
	if !c.bodyRead {
		c.bodyRead = true
		if c.req != nil && c.req.Body != nil {
			raw, _ := io.ReadAll(io.LimitReader(c.req.Body, maxRequestBodyBytes))
			c.body = string(raw)
			// Restore body in case anything downstream inspects it.
			c.req.Body = io.NopCloser(bytes.NewReader(raw))
		}
	}
	return c.body
}

func (c *requestMatchContext) getJSON() (any, bool) {
	if !c.jsonParsed {
		c.jsonParsed = true
		raw := strings.TrimSpace(c.getBody())
		if raw != "" {
			var v any
			if err := json.Unmarshal([]byte(raw), &v); err == nil {
				c.jsonData = v
				c.jsonOK = true
			}
		}
	}
	return c.jsonData, c.jsonOK
}

func matchesResponse(resp Response, ctx *requestMatchContext) bool {
	active := make([]MatchRule, 0, len(resp.MatchRules))
	for _, rule := range resp.MatchRules {
		if rule.isEnabled() {
			active = append(active, rule)
		}
	}
	if len(active) == 0 {
		return true
	}
	isAny := strings.EqualFold(strings.TrimSpace(resp.MatchMode), "any")
	for _, rule := range active {
		ok := evalRule(rule, ctx)
		if isAny && ok {
			return true
		}
		if !isAny && !ok {
			return false
		}
	}
	return !isAny
}

func evalRule(rule MatchRule, ctx *requestMatchContext) bool {
	vals, found := extractTargetValues(rule.Target, rule.Key, ctx)
	op := strings.ToLower(strings.TrimSpace(rule.Operator))
	switch op {
	case "exists":
		return found
	case "not_exists":
		return !found
	case "equals", "":
		if !found {
			return false
		}
		for _, v := range vals {
			if v == rule.Value {
				return true
			}
		}
		return false
	case "not_equals":
		if !found {
			return true
		}
		for _, v := range vals {
			if v == rule.Value {
				return false
			}
		}
		return true
	case "contains":
		if !found {
			return false
		}
		for _, v := range vals {
			if strings.Contains(v, rule.Value) {
				return true
			}
		}
		return false
	case "not_contains":
		if !found {
			return true
		}
		for _, v := range vals {
			if strings.Contains(v, rule.Value) {
				return false
			}
		}
		return true
	case "regex":
		if !found {
			return false
		}
		re, err := regexp.Compile(rule.Value)
		if err != nil {
			return false
		}
		for _, v := range vals {
			if re.MatchString(v) {
				return true
			}
		}
		return false
	default:
		return false
	}
}

func extractTargetValues(target, key string, ctx *requestMatchContext) ([]string, bool) {
	switch strings.ToLower(strings.TrimSpace(target)) {
	case "query":
		q := ctx.getQuery()
		vals, ok := q[key]
		return vals, ok
	case "header":
		if ctx.req == nil {
			return nil, false
		}
		vals := ctx.req.Header.Values(key)
		return vals, len(vals) > 0
	case "path":
		val, ok := ctx.pathParams[key]
		if !ok {
			return nil, false
		}
		return []string{val}, true
	case "body_text":
		body := ctx.getBody()
		if body == "" {
			return nil, false
		}
		return []string{body}, true
	case "body_json":
		root, ok := ctx.getJSON()
		if !ok {
			return nil, false
		}
		val, found := lookupJSONPath(root, key)
		if !found {
			return nil, false
		}
		return []string{formatJSONScalar(val)}, true
	default:
		return nil, false
	}
}

func lookupJSONPath(root any, path string) (any, bool) {
	path = strings.TrimSpace(path)
	if path == "" {
		return root, true
	}
	cur := root
	for _, part := range strings.Split(path, ".") {
		switch node := cur.(type) {
		case map[string]any:
			next, ok := node[part]
			if !ok {
				return nil, false
			}
			cur = next
		case []any:
			idx, err := strconv.Atoi(part)
			if err != nil || idx < 0 || idx >= len(node) {
				return nil, false
			}
			cur = node[idx]
		default:
			return nil, false
		}
	}
	return cur, true
}

func formatJSONScalar(v any) string {
	switch x := v.(type) {
	case nil:
		return "null"
	case string:
		return x
	case bool:
		return strconv.FormatBool(x)
	case float64:
		return strconv.FormatFloat(x, 'f', -1, 64)
	default:
		b, err := json.Marshal(x)
		if err != nil {
			return fmt.Sprintf("%v", x)
		}
		return string(b)
	}
}

func statusOf(r Response) int {
	if r.Status < 100 || r.Status > 599 {
		return http.StatusOK
	}
	return r.Status
}

// Loader returns the current requests of the mocked project.
type Loader func() ([]*domain.Request, error)

// isAllowedCORSOrigin permits only local loopback and Wails desktop origins so arbitrary
// external web pages cannot read local mock responses via cross-origin requests.
func isAllowedCORSOrigin(origin string) bool {
	if origin == "" {
		return false
	}
	u, err := url.Parse(origin)
	if err != nil {
		return false
	}
	scheme := strings.ToLower(u.Scheme)
	host := strings.ToLower(u.Hostname())
	if scheme == "wails" && (host == "wails.localhost" || host == "") {
		return true
	}
	if scheme != "http" && scheme != "https" {
		return false
	}
	return host == "localhost" || host == "127.0.0.1" || host == "::1"
}

// NewHandler returns an HTTP handler that reloads requests on every call, so mock edits
// apply without restarting the server.
func NewHandler(load Loader) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if origin := r.Header.Get("Origin"); isAllowedCORSOrigin(origin) {
			w.Header().Set("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD, QUERY")
			w.Header().Set("Access-Control-Allow-Headers", "*")
			w.Header().Set("Access-Control-Expose-Headers", "*")
		}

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

		endpoint, pathParams, ok := MatchWithParams(endpoints, r.Method, path)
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

		resp, err := SelectResponseForRequest(endpoint.Responses, r, pathParams)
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
