package oauthclient

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"

	"github.com/kodahq-cloud/api/internal/domain"
)

func TestRunFlowAuthorizationCodePKCE(t *testing.T) {
	var gotCodeVerifier string
	tokenSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := r.ParseForm(); err != nil {
			t.Fatalf("parse form: %v", err)
		}
		if r.Form.Get("code") != "auth-code-123" {
			t.Fatalf("unexpected code: %q", r.Form.Get("code"))
		}
		gotCodeVerifier = r.Form.Get("code_verifier")
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"access_token":  "tok_pkce_999",
			"token_type":    "Bearer",
			"refresh_token": "ref_111",
			"expires_in":    3600,
		})
	}))
	defer tokenSrv.Close()

	mgr := NewManager(func(rawURL string) error {
		u, err := url.Parse(rawURL)
		if err != nil {
			return err
		}
		redirectURI := u.Query().Get("redirect_uri")
		state := u.Query().Get("state")
		if u.Query().Get("code_challenge_method") != "S256" {
			t.Errorf("expected S256 code_challenge_method")
		}
		go func() {
			cbURL := redirectURI + "?code=auth-code-123&state=" + url.QueryEscape(state)
			resp, err := http.Get(cbURL)
			if err == nil {
				_ = resp.Body.Close()
			}
		}()
		return nil
	})

	res, err := mgr.RunFlow(domain.OAuthFlowRequest{
		GrantType: "authorization_code",
		AuthURL:   "https://auth.example.com/authorize",
		TokenURL:  tokenSrv.URL,
		ClientID:  "client-abc",
		Scope:     "read write",
	})
	if err != nil {
		t.Fatalf("RunFlow failed: %v", err)
	}
	if res.AccessToken != "tok_pkce_999" || res.RefreshToken != "ref_111" {
		t.Fatalf("unexpected OAuth response: %+v", res)
	}
	if gotCodeVerifier == "" {
		t.Fatal("expected code_verifier to be sent to token endpoint")
	}
}
