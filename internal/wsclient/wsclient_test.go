package wsclient

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/kodahq-cloud/api/internal/domain"
)

func TestManagerConnectSendReceiveAndHeaders(t *testing.T) {
	var gotAuth string
	var gotProto string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
			Subprotocols: []string{"koda-v1"},
		})
		if err != nil {
			t.Errorf("accept websocket: %v", err)
			return
		}
		defer conn.CloseNow()
		gotProto = conn.Subprotocol()

		for {
			typ, data, err := conn.Read(r.Context())
			if err != nil {
				return
			}
			if err := conn.Write(r.Context(), typ, []byte("echo:"+string(data))); err != nil {
				return
			}
		}
	}))
	defer srv.Close()

	var mu sync.Mutex
	var events []string
	var received []string

	mgr := NewManager(func(name string, data any) {
		mu.Lock()
		defer mu.Unlock()
		events = append(events, name)
		if payload, ok := data.(domain.WsEventPayload); ok && name == "ws:message:conn-1" {
			received = append(received, payload.Data)
		}
	})
	defer mgr.DisconnectAll()

	wsURL := "ws" + strings.TrimPrefix(srv.URL, "http")
	err := mgr.Connect(domain.WsConnectRequest{
		ConnectionID: "conn-1",
		URL:          wsURL,
		Headers:      map[string]string{"Authorization": "Bearer secret-123"},
		Subprotocols: []string{"koda-v1"},
	})
	if err != nil {
		t.Fatalf("Connect failed: %v", err)
	}

	if gotAuth != "Bearer secret-123" {
		t.Fatalf("expected Authorization header, got %q", gotAuth)
	}
	if gotProto != "koda-v1" {
		t.Fatalf("expected subprotocol koda-v1, got %q", gotProto)
	}

	if err := mgr.Send("conn-1", "hello world", false); err != nil {
		t.Fatalf("Send failed: %v", err)
	}

	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		mu.Lock()
		n := len(received)
		mu.Unlock()
		if n > 0 {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}

	mu.Lock()
	defer mu.Unlock()
	if len(received) != 1 || received[0] != "echo:hello world" {
		t.Fatalf("unexpected received messages: %+v", received)
	}

	if err := mgr.Disconnect("conn-1"); err != nil {
		t.Fatalf("Disconnect failed: %v", err)
	}
}
