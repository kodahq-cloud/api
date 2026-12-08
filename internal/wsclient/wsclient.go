package wsclient

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/tlsconfig"
)

// Emitter pushes WebSocket events to the frontend.
type Emitter func(eventName string, data any)

type session struct {
	id     string
	conn   *websocket.Conn
	cancel context.CancelFunc
}

// Manager manages active WebSocket connections keyed by connection ID.
type Manager struct {
	mu       sync.Mutex
	sessions map[string]*session
	emit     Emitter
}

// NewManager creates a new WebSocket connection manager.
func NewManager(emit Emitter) *Manager {
	return &Manager{
		sessions: make(map[string]*session),
		emit:     emit,
	}
}

func (m *Manager) emitEvent(name string, payload domain.WsEventPayload) {
	if m.emit != nil {
		m.emit(name, payload)
	}
}

// Connect opens a WebSocket connection with custom headers and subprotocols, then streams events.
func (m *Manager) Connect(req domain.WsConnectRequest) error {
	connID := strings.TrimSpace(req.ConnectionID)
	if connID == "" {
		return errors.New("connection_id is required")
	}
	targetURL := strings.TrimSpace(req.URL)
	if targetURL == "" {
		return errors.New("url is required")
	}

	// Close any existing session with the same connection ID before reconnecting.
	_ = m.Disconnect(connID)

	httpHeader := make(http.Header)
	for k, v := range req.Headers {
		if strings.TrimSpace(k) != "" {
			httpHeader.Set(k, v)
		}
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
	httpClient := &http.Client{
		Transport: &http.Transport{
			TLSClientConfig: tlsCfg,
		},
	}

	dialCtx, dialCancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer dialCancel()

	opts := &websocket.DialOptions{
		HTTPHeader:   httpHeader,
		Subprotocols: req.Subprotocols,
		HTTPClient:   httpClient,
	}

	conn, _, err := websocket.Dial(dialCtx, targetURL, opts)
	if err != nil {
		m.emitEvent("ws:error:"+connID, domain.WsEventPayload{
			ConnectionID: connID,
			Error:        err.Error(),
		})
		return err
	}

	// Allow larger messages (up to 16 MiB) for API payloads.
	conn.SetReadLimit(16 << 20)

	readCtx, readCancel := context.WithCancel(context.Background())
	sess := &session{
		id:     connID,
		conn:   conn,
		cancel: readCancel,
	}

	m.mu.Lock()
	m.sessions[connID] = sess
	m.mu.Unlock()

	m.emitEvent("ws:open:"+connID, domain.WsEventPayload{
		ConnectionID: connID,
		Subprotocol:  conn.Subprotocol(),
		Timestamp:    time.Now().Format("15:04:05.000"),
	})

	go m.readLoop(readCtx, sess)
	return nil
}

func (m *Manager) readLoop(ctx context.Context, sess *session) {
	defer func() {
		m.mu.Lock()
		if cur, ok := m.sessions[sess.id]; ok && cur == sess {
			delete(m.sessions, sess.id)
		}
		m.mu.Unlock()
		sess.cancel()
		_ = sess.conn.CloseNow()
	}()

	for {
		msgType, data, err := sess.conn.Read(ctx)
		if err != nil {
			var closeErr websocket.CloseError
			if errors.As(err, &closeErr) {
				m.emitEvent("ws:close:"+sess.id, domain.WsEventPayload{
					ConnectionID: sess.id,
					Code:         int(closeErr.Code),
					Reason:       closeErr.Reason,
					Timestamp:    time.Now().Format("15:04:05.000"),
				})
				return
			}
			if ctx.Err() != nil {
				m.emitEvent("ws:close:"+sess.id, domain.WsEventPayload{
					ConnectionID: sess.id,
					Code:         int(websocket.StatusNormalClosure),
					Reason:       "Disconnected",
					Timestamp:    time.Now().Format("15:04:05.000"),
				})
				return
			}
			m.emitEvent("ws:error:"+sess.id, domain.WsEventPayload{
				ConnectionID: sess.id,
				Error:        err.Error(),
				Timestamp:    time.Now().Format("15:04:05.000"),
			})
			m.emitEvent("ws:close:"+sess.id, domain.WsEventPayload{
				ConnectionID: sess.id,
				Code:         int(websocket.StatusAbnormalClosure),
				Reason:       err.Error(),
				Timestamp:    time.Now().Format("15:04:05.000"),
			})
			return
		}

		kind := "text"
		if msgType == websocket.MessageBinary {
			kind = "binary"
		}
		m.emitEvent("ws:message:"+sess.id, domain.WsEventPayload{
			ConnectionID: sess.id,
			Direction:    "received",
			Data:         string(data),
			MessageType:  kind,
			SizeBytes:    len(data),
			Timestamp:    time.Now().Format("15:04:05.000"),
		})
	}
}

// Send writes a text or binary message to an active WebSocket connection.
func (m *Manager) Send(connectionID, message string, isBinary bool) error {
	m.mu.Lock()
	sess, ok := m.sessions[connectionID]
	m.mu.Unlock()
	if !ok {
		return fmt.Errorf("websocket %q is not connected", connectionID)
	}

	msgType := websocket.MessageText
	if isBinary {
		msgType = websocket.MessageBinary
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return sess.conn.Write(ctx, msgType, []byte(message))
}

// Disconnect closes an active WebSocket connection.
func (m *Manager) Disconnect(connectionID string) error {
	m.mu.Lock()
	sess, ok := m.sessions[connectionID]
	if ok {
		delete(m.sessions, connectionID)
	}
	m.mu.Unlock()

	if !ok {
		return nil
	}

	sess.cancel()
	err := sess.conn.Close(websocket.StatusNormalClosure, "Client closed connection")
	if err != nil {
		_ = sess.conn.CloseNow()
	}
	return nil
}

// DisconnectAll closes all active WebSocket connections.
func (m *Manager) DisconnectAll() {
	m.mu.Lock()
	ids := make([]string, 0, len(m.sessions))
	for id := range m.sessions {
		ids = append(ids, id)
	}
	m.mu.Unlock()

	for _, id := range ids {
		_ = m.Disconnect(id)
	}
}
