package oauthclient

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/kodahq-cloud/api/internal/domain"
)

// BrowserOpener opens a URL in the user's system browser.
type BrowserOpener func(rawURL string) error

// Manager coordinates interactive OAuth 2.0 flows via an ephemeral localhost callback server.
type Manager struct {
	mu       sync.Mutex
	cancel   context.CancelFunc
	openURL  BrowserOpener
}

// NewManager creates a new OAuth 2.0 flow manager.
func NewManager(openURL BrowserOpener) *Manager {
	return &Manager{openURL: openURL}
}

func generateRandomToken(numBytes int) (string, error) {
	b := make([]byte, numBytes)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

func pkceS256(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

// Cancel aborts any active OAuth 2.0 flow.
func (m *Manager) Cancel() {
	m.mu.Lock()
	cancel := m.cancel
	m.cancel = nil
	m.mu.Unlock()
	if cancel != nil {
		cancel()
	}
}

// successCallbackHTML renders a styled HTML page for OAuth callback completion.
func successCallbackHTML(title, message string) string {
	return fmt.Sprintf(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>%s - Koda API</title>
<style>
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #0b1120; color: #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  .card { max-width: 420px; width: 90%%; background: #111827; border: 1px solid #1e293b; border-radius: 16px; padding: 32px 28px; text-align: center; box-shadow: 0 20px 50px rgba(0,0,0,0.45); }
  .badge { width: 52px; height: 52px; margin: 0 auto 18px; border-radius: 9999px; background: rgba(16,185,129,0.14); border: 1px solid rgba(16,185,129,0.35); color: #34d399; display: flex; align-items: center; justify-content: center; font-size: 26px; font-weight: 700; }
  h1 { margin: 0 0 10px; font-size: 20px; font-weight: 700; color: #f8fafc; }
  p { margin: 0; font-size: 14px; line-height: 1.6; color: #94a3b8; }
  .hint { margin-top: 14px; padding: 10px 14px; border-radius: 10px; background: rgba(59,130,246,0.1); border: 1px solid rgba(59,130,246,0.25); color: #93c5fd; font-size: 13px; font-weight: 500; }
  .btn { display: inline-block; margin-top: 18px; padding: 11px 22px; border: 0; border-radius: 10px; background: #3b82f6; color: #fff; text-decoration: none; font-size: 13px; font-weight: 600; cursor: pointer; transition: background 0.15s ease; }
  .btn:hover { background: #2563eb; }
  .fallback { display: none; margin-top: 12px; font-size: 12px; color: #94a3b8; }
</style>
</head>
<body>
  <div class="card">
    <div class="badge">&#10003;</div>
    <h1>%s</h1>
    <p>%s</p>
    <button type="button" class="btn" onclick="closeAndOpen()">Close &amp; Open Koda API</button>
    <div id="fallback" class="fallback">You can close this tab manually and return to the Koda API app.</div>
  </div>
  <script>
    function closeAndOpen() {
      window.open('', '_self');
      window.close();
      setTimeout(function () {
        var el = document.getElementById('fallback');
        if (el) el.style.display = 'block';
      }, 250);
    }
  </script>
</body>
</html>`, html.EscapeString(title), html.EscapeString(title), html.EscapeString(message))
}

// RunFlow starts a local HTTP callback server, opens the authorization URL, and exchanges the code for a token.
func (m *Manager) RunFlow(req domain.OAuthFlowRequest) (*domain.OAuthFlowResponse, error) {
	if strings.TrimSpace(req.AuthURL) == "" {
		return nil, errors.New("auth_url is required")
	}
	if req.GrantType == "authorization_code" && strings.TrimSpace(req.TokenURL) == "" {
		return nil, errors.New("token_url is required for authorization_code flow")
	}

	m.Cancel()

	addr := "127.0.0.1:0"
	if req.CallbackPort > 0 {
		addr = fmt.Sprintf("127.0.0.1:%d", req.CallbackPort)
	}
	lis, err := net.Listen("tcp", addr)
	if err != nil {
		return nil, fmt.Errorf("failed to bind local OAuth callback listener: %w", err)
	}

	redirectURI := strings.TrimSpace(req.RedirectURI)
	if redirectURI == "" {
		redirectURI = fmt.Sprintf("http://%s/callback", lis.Addr().String())
	}

	state, err := generateRandomToken(16)
	if err != nil {
		_ = lis.Close()
		return nil, err
	}
	verifier, err := generateRandomToken(32)
	if err != nil {
		_ = lis.Close()
		return nil, err
	}
	challenge := pkceS256(verifier)

	parsedAuth, err := url.Parse(strings.TrimSpace(req.AuthURL))
	if err != nil {
		_ = lis.Close()
		return nil, fmt.Errorf("invalid auth_url: %w", err)
	}
	authScheme := strings.ToLower(parsedAuth.Scheme)
	if (authScheme != "http" && authScheme != "https") || parsedAuth.Host == "" {
		_ = lis.Close()
		return nil, errors.New("auth_url must use http or https scheme with a valid host")
	}
	q := parsedAuth.Query()
	if req.GrantType == "implicit" {
		q.Set("response_type", "token")
	} else {
		q.Set("response_type", "code")
		q.Set("code_challenge", challenge)
		q.Set("code_challenge_method", "S256")
	}
	if req.ClientID != "" {
		q.Set("client_id", req.ClientID)
	}
	if req.Scope != "" {
		q.Set("scope", req.Scope)
	}
	q.Set("redirect_uri", redirectURI)
	q.Set("state", state)
	parsedAuth.RawQuery = q.Encode()
	fullAuthURL := parsedAuth.String()

	type callbackResult struct {
		code        string
		accessToken string
		tokenType   string
		expiresIn   int
		err         error
	}
	resCh := make(chan callbackResult, 1)

	mux := http.NewServeMux()
	mux.HandleFunc("/callback", func(w http.ResponseWriter, r *http.Request) {
		rq := r.URL.Query()
		if errMsg := rq.Get("error"); errMsg != "" {
			desc := rq.Get("error_description")
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			fmt.Fprintf(w, "<html><body><h3>Authorization failed: %s</h3><p>%s</p></body></html>", html.EscapeString(errMsg), html.EscapeString(desc))
			select {
			case resCh <- callbackResult{err: fmt.Errorf("oauth error: %s %s", errMsg, desc)}:
			default:
			}
			return
		}

		if req.GrantType == "implicit" {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			fmt.Fprint(w, `<html><body><h3>Completing authorization...</h3><script>
const p = new URLSearchParams(window.location.hash.slice(1));
fetch('/callback/fragment', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({
    access_token: p.get('access_token') || '',
    token_type: p.get('token_type') || 'Bearer',
    expires_in: parseInt(p.get('expires_in') || '0', 10) || 0,
    state: p.get('state') || ''
  })
}).then(() => { document.body.innerHTML = '<div style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b1120;color:#e2e8f0;font-family:sans-serif"><div style="max-width:420px;background:#111827;border:1px solid #1e293b;border-radius:16px;padding:32px 28px;text-align:center"><h3 style="margin:0 0 10px;color:#f8fafc">Authorization successful!</h3><p style="margin:0;color:#94a3b8;font-size:14px">You can close this tab and open the Koda API app directly.</p></div></div>'; });
</script></body></html>`)
			return
		}

		code := rq.Get("code")
		if code == "" {
			http.Error(w, "Missing authorization code", http.StatusBadRequest)
			return
		}
		if gotState := rq.Get("state"); gotState != state {
			http.Error(w, "State mismatch", http.StatusBadRequest)
			select {
			case resCh <- callbackResult{err: errors.New("oauth state mismatch")}:
			default:
			}
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		fmt.Fprint(w, successCallbackHTML("Authorization successful!", "Your authorization is complete. You can close this tab and open the Koda API app."))
		select {
		case resCh <- callbackResult{code: code}:
		default:
		}
	})

	mux.HandleFunc("/callback/fragment", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
		var body struct {
			AccessToken string `json:"access_token"`
			TokenType   string `json:"token_type"`
			ExpiresIn   int    `json:"expires_in"`
			State       string `json:"state"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		if body.State != state {
			http.Error(w, "State mismatch", http.StatusBadRequest)
			select {
			case resCh <- callbackResult{err: errors.New("oauth state mismatch")}:
			default:
			}
			return
		}
		w.WriteHeader(http.StatusOK)
		select {
		case resCh <- callbackResult{
			accessToken: body.AccessToken,
			tokenType:   body.TokenType,
			expiresIn:   body.ExpiresIn,
		}:
		default:
		}
	})

	srv := &http.Server{
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
	}
	go func() {
		_ = srv.Serve(lis)
	}()

	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	m.mu.Lock()
	m.cancel = cancel
	m.mu.Unlock()

	defer func() {
		cancel()
		shutCtx, shutCancel := context.WithTimeout(context.Background(), time.Second)
		defer shutCancel()
		_ = srv.Shutdown(shutCtx)
		m.mu.Lock()
		m.cancel = nil
		m.mu.Unlock()
	}()

	if m.openURL != nil {
		if err := m.openURL(fullAuthURL); err != nil {
			return nil, fmt.Errorf("failed to open browser: %w", err)
		}
	}

	var cb callbackResult
	select {
	case cb = <-resCh:
	case <-ctx.Done():
		return nil, errors.New("OAuth authorization timed out or was cancelled")
	}

	if cb.err != nil {
		return nil, cb.err
	}

	if req.GrantType == "implicit" {
		if cb.accessToken == "" {
			return nil, errors.New("no access_token returned in implicit callback")
		}
		tokType := cb.tokenType
		if tokType == "" {
			tokType = "Bearer"
		}
		return &domain.OAuthFlowResponse{
			AccessToken: cb.accessToken,
			TokenType:   tokType,
			ExpiresIn:   cb.expiresIn,
			RedirectURI: redirectURI,
		}, nil
	}

	// Exchange authorization code for access token
	form := url.Values{}
	form.Set("grant_type", "authorization_code")
	form.Set("code", cb.code)
	form.Set("redirect_uri", redirectURI)
	form.Set("code_verifier", verifier)
	if req.ClientID != "" {
		form.Set("client_id", req.ClientID)
	}
	if req.ClientSecret != "" {
		form.Set("client_secret", req.ClientSecret)
	}

	tokenReq, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimSpace(req.TokenURL), strings.NewReader(form.Encode()))
	if err != nil {
		return nil, err
	}
	tokenReq.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	tokenReq.Header.Set("Accept", "application/json")

	tokenResp, err := http.DefaultClient.Do(tokenReq)
	if err != nil {
		return nil, fmt.Errorf("token exchange failed: %w", err)
	}
	defer tokenResp.Body.Close()

	rawBytes, _ := io.ReadAll(io.LimitReader(tokenResp.Body, 1<<20))
	if tokenResp.StatusCode < 200 || tokenResp.StatusCode >= 300 {
		return nil, fmt.Errorf("token endpoint returned HTTP %d: %s", tokenResp.StatusCode, strings.TrimSpace(string(rawBytes)))
	}

	var parsed struct {
		AccessToken  string `json:"access_token"`
		TokenType    string `json:"token_type"`
		RefreshToken string `json:"refresh_token"`
		ExpiresIn    int    `json:"expires_in"`
		Error        string `json:"error"`
		ErrorDesc    string `json:"error_description"`
	}
	if err := json.Unmarshal(rawBytes, &parsed); err != nil {
		return nil, fmt.Errorf("failed to parse token response: %w", err)
	}
	if parsed.Error != "" {
		return nil, fmt.Errorf("%s: %s", parsed.Error, parsed.ErrorDesc)
	}
	if parsed.AccessToken == "" {
		return nil, errors.New("token response did not contain access_token")
	}
	tokType := parsed.TokenType
	if tokType == "" {
		tokType = "Bearer"
	}

	return &domain.OAuthFlowResponse{
		AccessToken:  parsed.AccessToken,
		TokenType:    tokType,
		RefreshToken: parsed.RefreshToken,
		ExpiresIn:    parsed.ExpiresIn,
		RedirectURI:  redirectURI,
	}, nil
}

// AuthCodeResult holds the authorization code, PKCE verifier, and redirect URI captured from the OAuth callback.
type AuthCodeResult struct {
	Code         string
	CodeVerifier string
	RedirectURI  string
}

// RunAuthCodeFlow opens the system browser for OAuth PKCE authorization and returns the authorization code without exchanging it.
func (m *Manager) RunAuthCodeFlow(authURL, clientID, scope string) (*AuthCodeResult, error) {
	if strings.TrimSpace(authURL) == "" || strings.TrimSpace(clientID) == "" {
		return nil, errors.New("auth_url and client_id are required")
	}

	m.Cancel()

	lis, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, fmt.Errorf("failed to bind local OAuth callback listener: %w", err)
	}
	redirectURI := fmt.Sprintf("http://%s/callback", lis.Addr().String())

	state, err := generateRandomToken(16)
	if err != nil {
		_ = lis.Close()
		return nil, err
	}
	verifier, err := generateRandomToken(32)
	if err != nil {
		_ = lis.Close()
		return nil, err
	}
	challenge := pkceS256(verifier)

	parsedAuth, err := url.Parse(strings.TrimSpace(authURL))
	if err != nil {
		_ = lis.Close()
		return nil, fmt.Errorf("invalid auth_url: %w", err)
	}
	q := parsedAuth.Query()
	q.Set("response_type", "code")
	q.Set("client_id", clientID)
	q.Set("redirect_uri", redirectURI)
	q.Set("state", state)
	q.Set("code_challenge", challenge)
	q.Set("code_challenge_method", "S256")
	if strings.TrimSpace(scope) != "" {
		q.Set("scope", scope)
	}
	parsedAuth.RawQuery = q.Encode()

	type cbRes struct {
		code string
		err  error
	}
	resCh := make(chan cbRes, 1)

	mux := http.NewServeMux()
	mux.HandleFunc("/callback", func(w http.ResponseWriter, r *http.Request) {
		rq := r.URL.Query()
		if errMsg := rq.Get("error"); errMsg != "" {
			desc := rq.Get("error_description")
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			fmt.Fprintf(w, "<html><body><h3>Authorization failed: %s</h3><p>%s</p></body></html>", html.EscapeString(errMsg), html.EscapeString(desc))
			select {
			case resCh <- cbRes{err: fmt.Errorf("oauth error: %s %s", errMsg, desc)}:
			default:
			}
			return
		}
		code := rq.Get("code")
		if code == "" || rq.Get("state") != state {
			http.Error(w, "Invalid OAuth callback", http.StatusBadRequest)
			select {
			case resCh <- cbRes{err: errors.New("invalid OAuth callback or state mismatch")}:
			default:
			}
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		fmt.Fprint(w, successCallbackHTML("Login successful!", "Your account has been authenticated. You can close this tab and open the Koda API app directly."))
		select {
		case resCh <- cbRes{code: code}:
		default:
		}
	})

	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	go func() { _ = srv.Serve(lis) }()

	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	m.mu.Lock()
	m.cancel = cancel
	m.mu.Unlock()

	defer func() {
		cancel()
		shutCtx, shutCancel := context.WithTimeout(context.Background(), time.Second)
		defer shutCancel()
		_ = srv.Shutdown(shutCtx)
		m.mu.Lock()
		m.cancel = nil
		m.mu.Unlock()
	}()

	if m.openURL != nil {
		if err := m.openURL(parsedAuth.String()); err != nil {
			return nil, fmt.Errorf("failed to open browser: %w", err)
		}
	}

	select {
	case res := <-resCh:
		if res.err != nil {
			return nil, res.err
		}
		return &AuthCodeResult{
			Code:         res.code,
			CodeVerifier: verifier,
			RedirectURI:  redirectURI,
		}, nil
	case <-ctx.Done():
		return nil, errors.New("OAuth login timed out or was cancelled")
	}
}
