package socketioclient

import (
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func TestSocketIOHandshakeAndEmit(t *testing.T) {
	received := make(chan string, 2)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer c.CloseNow()

		// Send Engine.IO v4 open packet
		_ = c.Write(r.Context(), websocket.MessageText, []byte(`0{"sid":"abc","pingInterval":25000,"pingTimeout":20000}`))
		for {
			_, data, err := c.Read(r.Context())
			if err != nil {
				return
			}
			msg := string(data)
			if msg == "40" {
				_ = c.Write(r.Context(), websocket.MessageText, []byte(`40{"sid":"sio-1"}`))
			} else {
				received <- msg
				_ = c.Write(r.Context(), websocket.MessageText, []byte(`42["pong",{"ok":true}]`))
			}
		}
	}))
	defer srv.Close()

	var mu sync.Mutex
	var events []string
	mgr := NewManager(func(ev string, data any) {
		mu.Lock()
		events = append(events, ev)
		mu.Unlock()
	})

	if err := mgr.Connect(ConnectRequest{ConnectionID: "c1", URL: srv.URL}); err != nil {
		t.Fatalf("Connect failed: %v", err)
	}
	defer mgr.Disconnect("c1")

	time.Sleep(100 * time.Millisecond)
	if err := mgr.EmitEvent("c1", "ping", `{"hello":"world"}`); err != nil {
		t.Fatalf("EmitEvent failed: %v", err)
	}

	select {
	case msg := <-received:
		if msg != `42["ping",{"hello":"world"}]` {
			t.Fatalf("unexpected emitted frame: %s", msg)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for emitted Socket.IO event")
	}
}
