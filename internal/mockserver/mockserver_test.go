package mockserver

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/kodahq-cloud/api/internal/domain"
)

func TestExtractPath(t *testing.T) {
	tests := []struct {
		name string
		in   string
		want string
	}{
		{"variable prefix", "{{url}}/manufacture-spec/config/master-template", "/manufacture-spec/config/master-template"},
		{"variable prefix with query", "{{url}}/manufacture-spec?page=5&limit=10&search=", "/manufacture-spec"},
		{"full url", "https://api.example.com/v1/users?x=1", "/v1/users"},
		{"url without path", "https://api.example.com", "/"},
		{"host without scheme", "localhost:8080/users/", "/users"},
		{"relative path", "users/list", "/users/list"},
		{"absolute path", "/login", "/login"},
		{"variable only", "{{base_url}}", "/"},
		{"two variables", "{{host}}{{prefix}}/items", "/items"},
		{"fragment", "/docs#top", "/docs"},
		{"empty", "", "/"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := ExtractPath(tt.in); got != tt.want {
				t.Errorf("ExtractPath(%q) = %q; want %q", tt.in, got, tt.want)
			}
		})
	}
}

func mockReq(t *testing.T, name, method, url string, responses ...Response) *domain.Request {
	t.Helper()
	cfg, err := json.Marshal(map[string]any{"method": method, "url": url, "mockResponses": responses})
	if err != nil {
		t.Fatalf("marshal config: %v", err)
	}
	return &domain.Request{ID: name, Name: name, Config: string(cfg)}
}

func boolPtr(b bool) *bool { return &b }

func TestMatch(t *testing.T) {
	ok := Response{Status: 200, Body: "{}"}
	reqs := []*domain.Request{
		mockReq(t, "by-id", "GET", "{{url}}/users/:id", ok),
		mockReq(t, "me", "GET", "{{url}}/users/me", ok),
		mockReq(t, "create", "POST", "{{url}}/users", ok),
		mockReq(t, "activity", "GET", "{{url}}/manufacture-spec/:manufacture_id/activity?limit=20", ok),
		mockReq(t, "no-mocks", "GET", "{{url}}/health"),
		{ID: "bad", Name: "bad", Config: "{not json"},
	}
	endpoints := BuildEndpoints(reqs)
	if len(endpoints) != 4 {
		t.Fatalf("got %d endpoints; want 4 (requests without mocks are skipped)", len(endpoints))
	}

	tests := []struct {
		method, path, want string
	}{
		{"GET", "/users/123", "by-id"},
		{"GET", "/users/me", "me"},
		{"GET", "/users/me/", "me"},
		{"POST", "/users", "create"},
		{"GET", "/manufacture-spec/abc-1/activity", "activity"},
		{"GET", "/users", ""},
		{"DELETE", "/users/1", ""},
		{"GET", "/health", ""},
	}
	for _, tt := range tests {
		t.Run(tt.method+" "+tt.path, func(t *testing.T) {
			e, found := Match(endpoints, tt.method, tt.path)
			if tt.want == "" {
				if found {
					t.Fatalf("matched %q; want no match", e.Name)
				}
				return
			}
			if !found || e.Name != tt.want {
				t.Fatalf("got %v (found=%v); want %q", e, found, tt.want)
			}
		})
	}
}

func TestSelectResponse(t *testing.T) {
	responses := []Response{
		{Name: "Disabled", Status: 500, Enabled: boolPtr(false)},
		{Name: "Success", Status: 200},
		{Name: "Bad Request", Status: 400},
	}
	tests := []struct {
		name, status, respName, want string
		wantErr                      bool
	}{
		{name: "first enabled by priority", want: "Success"},
		{name: "by status header", status: "400", want: "Bad Request"},
		{name: "by name header, case-insensitive", respName: "bad request", want: "Bad Request"},
		{name: "disabled is not selectable", status: "500", wantErr: true},
		{name: "unknown name", respName: "nope", wantErr: true},
		{name: "invalid status", status: "abc", wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := SelectResponse(responses, tt.status, tt.respName)
			if tt.wantErr {
				if err == nil {
					t.Fatalf("got %q; want error", got.Name)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if got.Name != tt.want {
				t.Errorf("got %q; want %q", got.Name, tt.want)
			}
		})
	}

	if _, err := SelectResponse([]Response{{Enabled: boolPtr(false)}}, "", ""); err == nil {
		t.Error("want error when all responses are disabled")
	}
}

func TestHandler(t *testing.T) {
	reqs := []*domain.Request{
		mockReq(t, "Login", "POST", "{{url}}/login",
			Response{Name: "Success", Status: 200, Body: `{"token":"abc"}`,
				Headers: []Header{{Key: "X-Trace", Value: "1"}, {Key: "X-Off", Value: "1", Enabled: boolPtr(false)}}},
			Response{Name: "Unauthorized", Status: 401, Body: "invalid credentials"},
		),
	}
	h := NewHandler(func() ([]*domain.Request, error) { return reqs, nil })

	t.Run("returns the highest priority response", func(t *testing.T) {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/login", nil))
		if w.Code != 200 || w.Body.String() != `{"token":"abc"}` {
			t.Fatalf("got %d %q", w.Code, w.Body.String())
		}
		if ct := w.Header().Get("Content-Type"); ct != "application/json" {
			t.Errorf("Content-Type = %q; want application/json", ct)
		}
		if w.Header().Get("X-Trace") != "1" || w.Header().Get("X-Off") != "" {
			t.Errorf("headers = %v; want X-Trace only", w.Header())
		}
		if w.Header().Get(HeaderResponse) != "Success" || w.Header().Get(HeaderEndpoint) != "Login" {
			t.Errorf("mock headers = %v", w.Header())
		}
	})

	t.Run("selects by status header", func(t *testing.T) {
		r := httptest.NewRequest(http.MethodPost, "/login", nil)
		r.Header.Set(HeaderSelectStatus, "401")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != 401 || w.Body.String() != "invalid credentials" {
			t.Fatalf("got %d %q", w.Code, w.Body.String())
		}
		if ct := w.Header().Get("Content-Type"); ct != "text/plain; charset=utf-8" {
			t.Errorf("Content-Type = %q; want text/plain", ct)
		}
	})

	t.Run("unknown endpoint is 404", func(t *testing.T) {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/missing", nil))
		if w.Code != 404 || w.Header().Get(HeaderMock) != "fallback" {
			t.Fatalf("got %d, %s=%q", w.Code, HeaderMock, w.Header().Get(HeaderMock))
		}
	})

	t.Run("answers CORS preflight for configured paths", func(t *testing.T) {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(http.MethodOptions, "/login", nil))
		if w.Code != http.StatusNoContent {
			t.Fatalf("got %d; want 204", w.Code)
		}
	})

	t.Run("allows CORS only for loopback and wails origins", func(t *testing.T) {
		wLocal := httptest.NewRecorder()
		reqLocal := httptest.NewRequest(http.MethodOptions, "/login", nil)
		reqLocal.Header.Set("Origin", "http://localhost:5173")
		h.ServeHTTP(wLocal, reqLocal)
		if got := wLocal.Header().Get("Access-Control-Allow-Origin"); got != "http://localhost:5173" {
			t.Fatalf("expected loopback origin to be allowed, got %q", got)
		}

		wEvil := httptest.NewRecorder()
		reqEvil := httptest.NewRequest(http.MethodGet, "/login", nil)
		reqEvil.Header.Set("Origin", "https://evil.example")
		h.ServeHTTP(wEvil, reqEvil)
		if got := wEvil.Header().Get("Access-Control-Allow-Origin"); got != "" {
			t.Fatalf("expected external origin to be rejected from CORS, got %q", got)
		}
	})

	t.Run("HEAD sends no body", func(t *testing.T) {
		headReqs := []*domain.Request{mockReq(t, "Ping", "HEAD", "/ping", Response{Status: 200, Body: "pong"})}
		w := httptest.NewRecorder()
		NewHandler(func() ([]*domain.Request, error) { return headReqs, nil }).
			ServeHTTP(w, httptest.NewRequest(http.MethodHead, "/ping", nil))
		if w.Code != 200 || w.Body.Len() != 0 {
			t.Fatalf("got %d %q", w.Code, w.Body.String())
		}
	})

	t.Run("loader error is 500", func(t *testing.T) {
		w := httptest.NewRecorder()
		NewHandler(func() ([]*domain.Request, error) { return nil, errors.New("db closed") }).
			ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/x", nil))
		if w.Code != 500 {
			t.Fatalf("got %d; want 500", w.Code)
		}
	})

	t.Run("applies delay", func(t *testing.T) {
		slow := []*domain.Request{mockReq(t, "Slow", "GET", "/slow", Response{Status: 200, DelayMs: 50})}
		start := time.Now()
		w := httptest.NewRecorder()
		NewHandler(func() ([]*domain.Request, error) { return slow, nil }).
			ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/slow", nil))
		if elapsed := time.Since(start); elapsed < 50*time.Millisecond {
			t.Errorf("responded after %v; want at least 50ms", elapsed)
		}
	})
}

func TestConditionalMatching(t *testing.T) {
	reqs := []*domain.Request{
		mockReq(t, "Users", "POST", "{{url}}/users/:id",
			Response{
				Name:   "Admin Override",
				Status: 200,
				Body:   `{"role":"admin"}`,
				MatchMode: "all",
				MatchRules: []MatchRule{
					{Target: "path", Key: "id", Operator: "equals", Value: "1"},
					{Target: "header", Key: "X-Role", Operator: "equals", Value: "admin"},
				},
			},
			Response{
				Name:      "Any Flag",
				Status:    202,
				Body:      `{"accepted":true}`,
				MatchMode: "any",
				MatchRules: []MatchRule{
					{Target: "query", Key: "dryRun", Operator: "equals", Value: "true"},
					{Target: "body_json", Key: "meta.mode", Operator: "contains", Value: "async"},
				},
			},
			Response{
				Name:   "Text Match",
				Status: 418,
				Body:   `{"teapot":true}`,
				MatchRules: []MatchRule{
					{Target: "body_text", Operator: "regex", Value: `^teapot-\d+$`},
				},
			},
			Response{
				Name:   "Disabled Rule Ignored",
				Status: 403,
				Body:   `{"forbidden":true}`,
				MatchRules: []MatchRule{
					{Target: "query", Key: "block", Operator: "exists", Enabled: boolPtr(false)},
					{Target: "query", Key: "secret", Operator: "equals", Value: "yes"},
				},
			},
			Response{
				Name:   "Default Fallback",
				Status: 200,
				Body:   `{"role":"guest"}`,
			},
		),
	}
	h := NewHandler(func() ([]*domain.Request, error) { return reqs, nil })

	t.Run("matches ALL (path + header)", func(t *testing.T) {
		r := httptest.NewRequest(http.MethodPost, "/users/1", nil)
		r.Header.Set("x-role", "admin")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != 200 || w.Header().Get(HeaderResponse) != "Admin Override" {
			t.Fatalf("got %d (%s); want Admin Override", w.Code, w.Header().Get(HeaderResponse))
		}
	})

	t.Run("partial ALL falls through to fallback", func(t *testing.T) {
		r := httptest.NewRequest(http.MethodPost, "/users/1", nil)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != 200 || w.Header().Get(HeaderResponse) != "Default Fallback" {
			t.Fatalf("got %d (%s); want Default Fallback", w.Code, w.Header().Get(HeaderResponse))
		}
	})

	t.Run("matches ANY via body_json nested path", func(t *testing.T) {
		r := httptest.NewRequest(http.MethodPost, "/users/2", strings.NewReader(`{"meta":{"mode":"fast-async"}}`))
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != 202 || w.Header().Get(HeaderResponse) != "Any Flag" {
			t.Fatalf("got %d (%s); want Any Flag", w.Code, w.Header().Get(HeaderResponse))
		}
	})

	t.Run("matches body_text regex", func(t *testing.T) {
		r := httptest.NewRequest(http.MethodPost, "/users/2", strings.NewReader("teapot-42"))
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != 418 || w.Header().Get(HeaderResponse) != "Text Match" {
			t.Fatalf("got %d (%s); want Text Match", w.Code, w.Header().Get(HeaderResponse))
		}
	})

	t.Run("disabled rule is skipped", func(t *testing.T) {
		r := httptest.NewRequest(http.MethodPost, "/users/2?secret=yes", nil)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != 403 || w.Header().Get(HeaderResponse) != "Disabled Rule Ignored" {
			t.Fatalf("got %d (%s); want Disabled Rule Ignored", w.Code, w.Header().Get(HeaderResponse))
		}
	})

	t.Run("header override still wins over rules", func(t *testing.T) {
		r := httptest.NewRequest(http.MethodPost, "/users/1", nil)
		r.Header.Set("X-Role", "admin")
		r.Header.Set(HeaderSelectName, "Text Match")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != 418 || w.Header().Get(HeaderResponse) != "Text Match" {
			t.Fatalf("got %d (%s); want Text Match", w.Code, w.Header().Get(HeaderResponse))
		}
	})

	t.Run("returns 404 when no conditional response matches and no fallback exists", func(t *testing.T) {
		noFallback := []*domain.Request{
			mockReq(t, "Strict", "GET", "/strict", Response{
				Name:       "OnlyAdmin",
				Status:     200,
				MatchRules: []MatchRule{{Target: "query", Key: "role", Operator: "equals", Value: "admin"}},
			}),
		}
		sh := NewHandler(func() ([]*domain.Request, error) { return noFallback, nil })
		w := httptest.NewRecorder()
		sh.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/strict?role=user", nil))
		if w.Code != 404 || w.Header().Get(HeaderMock) != "fallback" {
			t.Fatalf("got %d (%s); want 404 fallback", w.Code, w.Header().Get(HeaderMock))
		}
	})
}
