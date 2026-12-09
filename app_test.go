package main

import (
	"context"
	"errors"
	"net"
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

func TestExecuteHttpRequest_ConnectionRefused(t *testing.T) {
	// Bind and immediately close a listener to get an unused port that refuses connections
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("failed to listen: %v", err)
	}
	addr := ln.Addr().String()
	ln.Close()

	app := &App{ctx: context.Background()}
	resp, err := app.ExecuteHttpRequest(domain.HttpRequestPayload{
		Method: "POST",
		URL:    "http://" + addr + "/v1/test",
	})
	if err != nil {
		t.Fatalf("expected nil error, got %v", err)
	}
	if resp.Status != 0 {
		t.Errorf("expected status 0, got %d", resp.Status)
	}
	want := "Server not found or unable to connect. Please verify the URL and ensure the server is running."
	if resp.Body != want {
		t.Errorf("expected body %q, got %q", want, resp.Body)
	}
}

func TestFormatHttpRequestError(t *testing.T) {
	cases := []struct {
		name string
		err  error
		want string
	}{
		{
			name: "windows connectex actively refused",
			err:  errors.New(`Post "http://localhost:5000/v1/manufacture-spec/168/plant": dial tcp [::1]:5000: connectex: No connection could be made because the target machine actively refused it.`),
			want: "Server not found or unable to connect. Please verify the URL and ensure the server is running.",
		},
		{
			name: "dns no such host",
			err:  errors.New(`Get "http://nonexistent.invalid": dial tcp: lookup nonexistent.invalid: no such host`),
			want: "Server not found or unable to connect. Please verify the URL and ensure the server is running.",
		},
		{
			name: "timeout",
			err:  errors.New(`Get "http://localhost:5000": context deadline exceeded`),
			want: "Request timed out. The server took too long to respond.",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := formatHttpRequestError(tc.err); got != tc.want {
				t.Errorf("formatHttpRequestError() = %q, want %q", got, tc.want)
			}
		})
	}
}
