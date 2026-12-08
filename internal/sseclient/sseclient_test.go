package sseclient

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/kodahq-cloud/api/internal/domain"
)

func TestManagerSSEStream(t *testing.T) {
	var gotAuth string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		w.Header().Set("Content-Type", "text/event-stream")
		flusher, ok := w.(http.Flusher)
		if !ok {
			t.Fatal("expected http.Flusher")
		}
		fmt.Fprintf(w, "id: 1\nevent: token\ndata: {\"chunk\":\"hello\"}\n\n")
		flusher.Flush()
		fmt.Fprintf(w, "data: plain line\n\n")
		flusher.Flush()
	}))
	defer srv.Close()

	var mu sync.Mutex
	var events []domain.SseEventPayload
	closed := false

	mgr := NewManager(func(name string, data any) {
		mu.Lock()
		defer mu.Unlock()
		if payload, ok := data.(domain.SseEventPayload); ok {
			if name == "sse:event:sse-1" {
				events = append(events, payload)
			}
			if name == "sse:close:sse-1" {
				closed = true
			}
		}
	})
	defer mgr.DisconnectAll()

	err := mgr.Connect(domain.SseConnectRequest{
		ConnectionID: "sse-1",
		Method:       "GET",
		URL:          srv.URL,
		Headers:      map[string]string{"Authorization": "Bearer sse-token"},
	})
	if err != nil {
		t.Fatalf("Connect failed: %v", err)
	}

	if gotAuth != "Bearer sse-token" {
		t.Fatalf("expected Authorization header, got %q", gotAuth)
	}

	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		mu.Lock()
		done := closed && len(events) == 2
		mu.Unlock()
		if done {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}

	mu.Lock()
	defer mu.Unlock()
	if len(events) != 2 {
		t.Fatalf("expected 2 SSE events, got %d (%+v)", len(events), events)
	}
	if events[0].Event != "token" || events[0].ID != "1" || events[0].Data != `{"chunk":"hello"}` {
		t.Fatalf("unexpected first event: %+v", events[0])
	}
	if events[1].Event != "message" || events[1].Data != "plain line" {
		t.Fatalf("unexpected second event: %+v", events[1])
	}
}
