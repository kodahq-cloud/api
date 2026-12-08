package socketioclient

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/kodahq-cloud/api/internal/tlsconfig"
)

type Emitter func(event string, data any)

type ConnectRequest struct {
	ConnectionID         string            `json:"connection_id"`
	URL                  string            `json:"url"`
	Namespace            string            `json:"namespace,omitempty"`
	Path                 string            `json:"path,omitempty"`
	AuthJSON             string            `json:"auth_json,omitempty"`
	Headers              map[string]string `json:"headers,omitempty"`
	VerifySSL            *bool             `json:"verify_ssl,omitempty"`
	CACertPEM            string            `json:"ca_cert_pem,omitempty"`
	ClientCertPEM        string            `json:"client_cert_pem,omitempty"`
	ClientKeyPEM         string            `json:"client_key_pem,omitempty"`
	ClientCertPassphrase string            `json:"client_cert_passphrase,omitempty"`
}

type EventPayload struct {
	ConnectionID string `json:"connection_id"`
	Event        string `json:"event,omitempty"`
	Data         string `json:"data,omitempty"`
	Direction    string `json:"direction,omitempty"`
	Timestamp    string `json:"timestamp,omitempty"`
	Error        string `json:"error,omitempty"`
	Reason       string `json:"reason,omitempty"`
}

type connEntry struct {
	conn      *websocket.Conn
	cancel    context.CancelFunc
	namespace string
}

type Manager struct {
	emit  Emitter
	mu    sync.RWMutex
	conns map[string]*connEntry
}

func NewManager(emit Emitter) *Manager {
	return &Manager{
		emit:  emit,
		conns: make(map[string]*connEntry),
	}
}

func buildSocketIOWsURL(rawURL, sioPath string) (string, error) {
	u, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil {
		return "", err
	}
	switch strings.ToLower(u.Scheme) {
	case "http":
		u.Scheme = "ws"
	case "https":
		u.Scheme = "wss"
	case "ws", "wss":
	default:
		return "", fmt.Errorf("unsupported scheme %q", u.Scheme)
	}
	if sioPath == "" {
		sioPath = "/socket.io/"
	}
	if !strings.HasPrefix(sioPath, "/") {
		sioPath = "/" + sioPath
	}
	if !strings.HasSuffix(sioPath, "/") {
		sioPath += "/"
	}
	u.Path = sioPath
	q := u.Query()
	q.Set("EIO", "4")
	q.Set("transport", "websocket")
	u.RawQuery = q.Encode()
	return u.String(), nil
}

func (m *Manager) Connect(req ConnectRequest) error {
	if strings.TrimSpace(req.ConnectionID) == "" {
		return errors.New("connection_id is required")
	}
	wsURL, err := buildSocketIOWsURL(req.URL, req.Path)
	if err != nil {
		return err
	}
	_ = m.Disconnect(req.ConnectionID)

	ns := strings.TrimSpace(req.Namespace)
	if ns == "" {
		ns = "/"
	}
	if !strings.HasPrefix(ns, "/") {
		ns = "/" + ns
	}

	tlsCfg, err := tlsconfig.Build(tlsconfig.Options{
		VerifySSL:            req.VerifySSL,
		CACertPEM:            req.CACertPEM,
		ClientCertPEM:        req.ClientCertPEM,
		ClientKeyPEM:         req.ClientKeyPEM,
		ClientCertPassphrase: req.ClientCertPassphrase,
	})
	if err != nil {
		return err
	}
	hdr := make(http.Header)
	for k, v := range req.Headers {
		hdr.Set(k, v)
	}

	ctx, cancel := context.WithCancel(context.Background())
	dialCtx, dialCancel := context.WithTimeout(ctx, 15*time.Second)
	defer dialCancel()

	conn, _, err := websocket.Dial(dialCtx, wsURL, &websocket.DialOptions{
		HTTPHeader: hdr,
		HTTPClient: &http.Client{
			Transport: &http.Transport{
				TLSClientConfig: tlsCfg,
			},
		},
	})
	if err != nil {
		cancel()
		return err
	}

	m.mu.Lock()
	m.conns[req.ConnectionID] = &connEntry{conn: conn, cancel: cancel, namespace: ns}
	m.mu.Unlock()

	go m.readLoop(ctx, req.ConnectionID, conn, ns, req.AuthJSON)
	return nil
}

func (m *Manager) readLoop(ctx context.Context, id string, conn *websocket.Conn, ns, authJSON string) {
	defer func() {
		m.mu.Lock()
		if cur, ok := m.conns[id]; ok && cur.conn == conn {
			delete(m.conns, id)
		}
		m.mu.Unlock()
		conn.Close(websocket.StatusNormalClosure, "closed")
	}()

	connectSent := false
	for {
		_, data, err := conn.Read(ctx)
		if err != nil {
			if ctx.Err() == nil && m.emit != nil {
				m.emit("socketio:disconnected", EventPayload{
					ConnectionID: id,
					Reason:       err.Error(),
					Timestamp:    time.Now().Format(time.RFC3339),
				})
			}
			return
		}
		msg := string(data)
		if msg == "2" {
			// Engine.IO ping -> pong
			_ = conn.Write(ctx, websocket.MessageText, []byte("3"))
			continue
		}
		if strings.HasPrefix(msg, "0") && !connectSent {
			// Engine.IO open -> send Socket.IO CONNECT (40)
			connectPkt := "40"
			if ns != "/" {
				connectPkt += ns + ","
			}
			if strings.TrimSpace(authJSON) != "" {
				connectPkt += strings.TrimSpace(authJSON)
			}
			_ = conn.Write(ctx, websocket.MessageText, []byte(connectPkt))
			connectSent = true
			continue
		}
		if strings.HasPrefix(msg, "40") {
			if m.emit != nil {
				m.emit("socketio:connected", EventPayload{
					ConnectionID: id,
					Data:         msg,
					Timestamp:    time.Now().Format(time.RFC3339),
				})
			}
			continue
		}
		if strings.HasPrefix(msg, "42") {
			payload := strings.TrimPrefix(msg, "42")
			if idx := strings.Index(payload, "["); idx > 0 {
				payload = payload[idx:]
			}
			var arr []any
			eventName := "message"
			dataStr := payload
			if err := json.Unmarshal([]byte(payload), &arr); err == nil && len(arr) > 0 {
				if name, ok := arr[0].(string); ok {
					eventName = name
				}
				if len(arr) > 1 {
					if b, err := json.Marshal(arr[1]); err == nil {
						dataStr = string(b)
					}
				} else {
					dataStr = ""
				}
			}
			if m.emit != nil {
				m.emit("socketio:message", EventPayload{
					ConnectionID: id,
					Event:        eventName,
					Data:         dataStr,
					Direction:    "in",
					Timestamp:    time.Now().Format(time.RFC3339),
				})
			}
		}
	}
}

func (m *Manager) EmitEvent(connectionID, eventName, dataJSON string) error {
	m.mu.RLock()
	entry, ok := m.conns[connectionID]
	m.mu.RUnlock()
	if !ok {
		return errors.New("socket.io connection not found")
	}

	var arg any = dataJSON
	if strings.TrimSpace(dataJSON) != "" {
		var parsed any
		if err := json.Unmarshal([]byte(dataJSON), &parsed); err == nil {
			arg = parsed
		}
	} else {
		arg = map[string]any{}
	}

	arrBytes, err := json.Marshal([]any{eventName, arg})
	if err != nil {
		return err
	}
	pkt := "42"
	if entry.namespace != "/" {
		pkt += entry.namespace + ","
	}
	pkt += string(arrBytes)

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := entry.conn.Write(ctx, websocket.MessageText, []byte(pkt)); err != nil {
		return err
	}
	if m.emit != nil {
		m.emit("socketio:message", EventPayload{
			ConnectionID: connectionID,
			Event:        eventName,
			Data:         dataJSON,
			Direction:    "out",
			Timestamp:    time.Now().Format(time.RFC3339),
		})
	}
	return nil
}

func (m *Manager) Disconnect(connectionID string) error {
	m.mu.Lock()
	entry, ok := m.conns[connectionID]
	if ok {
		delete(m.conns, connectionID)
	}
	m.mu.Unlock()
	if ok {
		entry.cancel()
		_ = entry.conn.Close(websocket.StatusNormalClosure, "client disconnect")
		if m.emit != nil {
			m.emit("socketio:disconnected", EventPayload{
				ConnectionID: connectionID,
				Reason:       "Disconnected by user",
				Timestamp:    time.Now().Format(time.RFC3339),
			})
		}
	}
	return nil
}
