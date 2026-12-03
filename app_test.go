package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/kodahq-cloud/api/internal/domain"
)

func TestExecuteHttpRequest_Success(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Custom-Header") != "test-value" {
			t.Errorf("expected X-Custom-Header: test-value, got %s", r.Header.Get("X-Custom-Header"))
		}
		http.SetCookie(w, &http.Cookie{
			Name:  "session_token",
			Value: "abc123xyz",
		})
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		w.Write([]byte(`{"status":"success","message":"ok"}`))
	}))
	defer server.Close()

	app := &App{ctx: context.Background()}

	req := domain.HttpRequestPayload{
		Method: "GET",
		URL:    server.URL + "/api/test",
		Headers: map[string]string{
			"X-Custom-Header": "test-value",
		},
	}

	resp, err := app.ExecuteHttpRequest(req)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if resp.Status != 200 {
		t.Errorf("expected status 200, got %d", resp.Status)
	}
	if resp.Cookies["session_token"] != "abc123xyz" {
		t.Errorf("expected cookie session_token=abc123xyz, got %s", resp.Cookies["session_token"])
	}
	if resp.Body != `{"status":"success","message":"ok"}` {
		t.Errorf("unexpected body: %s", resp.Body)
	}
}

func TestExecuteHttpRequest_InvalidURL(t *testing.T) {
	app := &App{ctx: context.Background()}

	req := domain.HttpRequestPayload{
		Method: "INVALID METHOD WITH SPACES",
		URL:    "://invalid-url",
	}

	resp, err := app.ExecuteHttpRequest(req)
	if err != nil {
		t.Fatalf("expected nil error (handled in response payload), got %v", err)
	}
	if resp.Status != 0 {
		t.Errorf("expected status 0 for invalid url, got %d", resp.Status)
	}
}
