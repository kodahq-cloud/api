package sseclient

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/tlsconfig"
)

// Emitter pushes SSE events to the frontend.
type Emitter func(eventName string, data any)

type session struct {
	id     string
	cancel context.CancelFunc
}

// Manager manages active SSE connections keyed by connection ID.
type Manager struct {
	mu       sync.Mutex
	sessions map[string]*session
	emit     Emitter
}

// NewManager creates a new SSE connection manager.
func NewManager(emit Emitter) *Manager {
	return &Manager{
		sessions: make(map[string]*session),
		emit:     emit,
	}
}

func (m *Manager) emitEvent(name string, payload domain.SseEventPayload) {
	if m.emit != nil {
		m.emit(name, payload)
	}
}

// Connect opens an SSE stream (GET or POST) and emits parsed events until closed.
func (m *Manager) Connect(req domain.SseConnectRequest) error {
	connID := strings.TrimSpace(req.ConnectionID)
	if connID == "" {
		return errors.New("connection_id is required")
	}
	targetURL := strings.TrimSpace(req.URL)
	if targetURL == "" {
		return errors.New("url is required")
	}

	_ = m.Disconnect(connID)

	method := strings.ToUpper(strings.TrimSpace(req.Method))
	if method == "" {
		method = http.MethodGet
	}

	var bodyReader io.Reader
	if method != http.MethodGet && method != http.MethodHead && req.Body != "" {
		bodyReader = strings.NewReader(req.Body)
	}

	ctx, cancel := context.WithCancel(context.Background())
	httpReq, err := http.NewRequestWithContext(ctx, method, targetURL, bodyReader)
	if err != nil {
		cancel()
		return err
	}

	httpReq.Header.Set("Accept", "text/event-stream")
	httpReq.Header.Set("Cache-Control", "no-cache")
	for k, v := range req.Headers {
		if strings.TrimSpace(k) != "" {
			httpReq.Header.Set(k, v)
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
		cancel()
		return err
	}
	tr := &http.Transport{
		TLSClientConfig: tlsCfg,
	}
	if strings.TrimSpace(req.ProxyURL) != "" {
		if parsedProxy, err := url.Parse(strings.TrimSpace(req.ProxyURL)); err == nil {
			tr.Proxy = http.ProxyURL(parsedProxy)
		}
	}

	client := &http.Client{Transport: tr}
	resp, err := client.Do(httpReq)
	if err != nil {
		cancel()
		m.emitEvent("sse:error:"+connID, domain.SseEventPayload{
			ConnectionID: connID,
			Error:        err.Error(),
			Timestamp:    time.Now().Format("15:04:05.000"),
		})
		return err
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		errBody, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		_ = resp.Body.Close()
		cancel()
		msg := fmt.Sprintf("HTTP %d %s: %s", resp.StatusCode, resp.Status, strings.TrimSpace(string(errBody)))
		m.emitEvent("sse:error:"+connID, domain.SseEventPayload{
			ConnectionID: connID,
			Status:       resp.StatusCode,
			Error:        msg,
			Timestamp:    time.Now().Format("15:04:05.000"),
		})
		return errors.New(msg)
	}

	sess := &session{id: connID, cancel: cancel}
	m.mu.Lock()
	m.sessions[connID] = sess
	m.mu.Unlock()

	m.emitEvent("sse:open:"+connID, domain.SseEventPayload{
		ConnectionID: connID,
		Status:       resp.StatusCode,
		Timestamp:    time.Now().Format("15:04:05.000"),
	})

	go m.readLoop(ctx, sess, resp.Body)
	return nil
}

func (m *Manager) readLoop(ctx context.Context, sess *session, body io.ReadCloser) {
	defer func() {
		_ = body.Close()
		m.mu.Lock()
		if cur, ok := m.sessions[sess.id]; ok && cur == sess {
			delete(m.sessions, sess.id)
		}
		m.mu.Unlock()
		sess.cancel()
	}()

	scanner := bufio.NewScanner(body)
	scanner.Buffer(make([]byte, 64*1024), 4*1024*1024)

	var eventType, eventID string
	var dataLines []string

	flushEvent := func() {
		if len(dataLines) == 0 {
			eventType = ""
			return
		}
		data := strings.Join(dataLines, "\n")
		evName := eventType
		if evName == "" {
			evName = "message"
		}
		m.emitEvent("sse:event:"+sess.id, domain.SseEventPayload{
			ConnectionID: sess.id,
			ID:           eventID,
			Event:        evName,
			Data:         data,
			SizeBytes:    len(data),
			Timestamp:    time.Now().Format("15:04:05.000"),
		})
		eventType = ""
		dataLines = nil
	}

	for scanner.Scan() {
		line := strings.TrimSuffix(scanner.Text(), "\r")
		if line == "" {
			flushEvent()
			continue
		}
		if strings.HasPrefix(line, ":") {
			// SSE comment / keep-alive
			continue
		}
		field, val, hasColon := strings.Cut(line, ":")
		if hasColon && strings.HasPrefix(val, " ") {
			val = val[1:]
		}
		switch field {
		case "event":
			eventType = val
		case "data":
			dataLines = append(dataLines, val)
		case "id":
			eventID = val
		}
	}

	flushEvent()

	if err := scanner.Err(); err != nil && ctx.Err() == nil {
		m.emitEvent("sse:error:"+sess.id, domain.SseEventPayload{
			ConnectionID: sess.id,
			Error:        err.Error(),
			Timestamp:    time.Now().Format("15:04:05.000"),
		})
	}

	reason := "Stream ended"
	if ctx.Err() != nil {
		reason = "Disconnected by user"
	}
	m.emitEvent("sse:close:"+sess.id, domain.SseEventPayload{
		ConnectionID: sess.id,
		Reason:       reason,
		Timestamp:    time.Now().Format("15:04:05.000"),
	})
}

// Disconnect closes an active SSE stream.
func (m *Manager) Disconnect(connectionID string) error {
	m.mu.Lock()
	sess, ok := m.sessions[connectionID]
	if ok {
		delete(m.sessions, connectionID)
	}
	m.mu.Unlock()

	if ok {
		sess.cancel()
	}
	return nil
}

// DisconnectAll closes all active SSE streams.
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
