package mqttclient

import (
	"bufio"
	"bytes"
	"context"
	"crypto/tls"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"math"
	"net"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/kodahq-cloud/api/internal/tlsconfig"
)

type Emitter func(event string, data any)

type ConnectRequest struct {
	ConnectionID         string `json:"connection_id"`
	BrokerURL            string `json:"broker_url"`
	ClientID             string `json:"client_id,omitempty"`
	Username             string `json:"username,omitempty"`
	Password             string `json:"password,omitempty"`
	KeepAliveSec         int    `json:"keep_alive_sec,omitempty"`
	CleanSession         *bool  `json:"clean_session,omitempty"`
	VerifySSL            *bool  `json:"verify_ssl,omitempty"`
	CACertPEM            string `json:"ca_cert_pem,omitempty"`
	ClientCertPEM        string `json:"client_cert_pem,omitempty"`
	ClientKeyPEM         string `json:"client_key_pem,omitempty"`
	ClientCertPassphrase string `json:"client_cert_passphrase,omitempty"`
}

type EventPayload struct {
	ConnectionID string `json:"connection_id"`
	Topic        string `json:"topic,omitempty"`
	Payload      string `json:"payload,omitempty"`
	QoS          int    `json:"qos,omitempty"`
	Retain       bool   `json:"retain,omitempty"`
	Direction    string `json:"direction,omitempty"`
	Timestamp    string `json:"timestamp,omitempty"`
	Error        string `json:"error,omitempty"`
	Reason       string `json:"reason,omitempty"`
}

type connEntry struct {
	conn   net.Conn
	writeM sync.Mutex
	cancel context.CancelFunc
	nextID atomic.Uint32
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

const maxPacketPayloadBytes = 16 << 20 // 16 MiB cap to prevent broker-induced OOM

func encodeString(buf *bytes.Buffer, s string) error {
	if len(s) > math.MaxUint16 {
		return fmt.Errorf("MQTT string exceeds maximum length (%d > %d)", len(s), math.MaxUint16)
	}
	var lenBuf [2]byte
	binary.BigEndian.PutUint16(lenBuf[:], uint16(len(s)))
	buf.Write(lenBuf[:])
	buf.WriteString(s)
	return nil
}

func encodeRemainingLength(buf *bytes.Buffer, n int) {
	for {
		encodedByte := byte(n % 128)
		n /= 128
		if n > 0 {
			encodedByte |= 128
		}
		buf.WriteByte(encodedByte)
		if n == 0 {
			break
		}
	}
}

func writePacket(w io.Writer, headerByte byte, payload []byte) error {
	var pkt bytes.Buffer
	pkt.WriteByte(headerByte)
	encodeRemainingLength(&pkt, len(payload))
	pkt.Write(payload)
	_, err := w.Write(pkt.Bytes())
	return err
}

func readPacket(r *bufio.Reader) (byte, []byte, error) {
	hdr, err := r.ReadByte()
	if err != nil {
		return 0, nil, err
	}
	multiplier := 1
	remainingLen := 0
	for {
		b, err := r.ReadByte()
		if err != nil {
			return 0, nil, err
		}
		remainingLen += int(b&127) * multiplier
		if b&128 == 0 {
			break
		}
		multiplier *= 128
		if multiplier > 128*128*128 {
			return 0, nil, errors.New("malformed remaining length")
		}
	}
	if remainingLen < 0 || remainingLen > maxPacketPayloadBytes {
		return 0, nil, fmt.Errorf("MQTT packet size %d exceeds maximum allowed %d bytes", remainingLen, maxPacketPayloadBytes)
	}
	payload := make([]byte, remainingLen)
	if _, err := io.ReadFull(r, payload); err != nil {
		return 0, nil, err
	}
	return hdr, payload, nil
}

func (m *Manager) Connect(req ConnectRequest) error {
	if strings.TrimSpace(req.ConnectionID) == "" {
		return errors.New("connection_id is required")
	}
	raw := strings.TrimSpace(req.BrokerURL)
	if !strings.Contains(raw, "://") {
		raw = "mqtt://" + raw
	}
	u, err := url.Parse(raw)
	if err != nil {
		return err
	}
	scheme := strings.ToLower(u.Scheme)
	host := u.Host
	if !strings.Contains(host, ":") {
		if scheme == "mqtts" || scheme == "ssl" || scheme == "tls" {
			host += ":8883"
		} else {
			host += ":1883"
		}
	}

	_ = m.Disconnect(req.ConnectionID)

	var conn net.Conn
	dialer := &net.Dialer{Timeout: 10 * time.Second}
	if scheme == "mqtts" || scheme == "ssl" || scheme == "tls" {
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
		conn, err = tls.DialWithDialer(dialer, "tcp", host, tlsCfg)
	} else {
		conn, err = dialer.Dial("tcp", host)
	}
	if err != nil {
		return err
	}

	clientID := strings.TrimSpace(req.ClientID)
	if clientID == "" {
		clientID = fmt.Sprintf("koda-api-%d", time.Now().UnixNano()%100000)
	}
	keepAlive := req.KeepAliveSec
	if keepAlive <= 0 {
		keepAlive = 30
	}
	cleanSession := true
	if req.CleanSession != nil {
		cleanSession = *req.CleanSession
	}

	var payload bytes.Buffer
	if err := encodeString(&payload, "MQTT"); err != nil {
		conn.Close()
		return err
	}
	payload.WriteByte(0x04) // MQTT 3.1.1
	var flags byte
	if cleanSession {
		flags |= 0x02
	}
	if req.Username != "" {
		flags |= 0x80
	}
	if req.Password != "" {
		flags |= 0x40
	}
	payload.WriteByte(flags)
	var ka [2]byte
	binary.BigEndian.PutUint16(ka[:], uint16(keepAlive))
	payload.Write(ka[:])
	if err := encodeString(&payload, clientID); err != nil {
		conn.Close()
		return err
	}
	if req.Username != "" {
		if err := encodeString(&payload, req.Username); err != nil {
			conn.Close()
			return err
		}
	}
	if req.Password != "" {
		if err := encodeString(&payload, req.Password); err != nil {
			conn.Close()
			return err
		}
	}

	if err := writePacket(conn, 0x10, payload.Bytes()); err != nil {
		conn.Close()
		return err
	}

	reader := bufio.NewReader(conn)
	conn.SetReadDeadline(time.Now().Add(10 * time.Second))
	hdr, ack, err := readPacket(reader)
	conn.SetReadDeadline(time.Time{})
	if err != nil {
		conn.Close()
		return err
	}
	if hdr>>4 != 2 || len(ack) < 2 || ack[1] != 0 {
		conn.Close()
		code := byte(255)
		if len(ack) >= 2 {
			code = ack[1]
		}
		return fmt.Errorf("MQTT CONNACK rejected with code %d", code)
	}

	ctx, cancel := context.WithCancel(context.Background())
	entry := &connEntry{conn: conn, cancel: cancel}
	m.mu.Lock()
	m.conns[req.ConnectionID] = entry
	m.mu.Unlock()

	if m.emit != nil {
		m.emit("mqtt:connected", EventPayload{
			ConnectionID: req.ConnectionID,
			Timestamp:    time.Now().Format(time.RFC3339),
		})
	}

	go m.keepAliveLoop(ctx, entry, time.Duration(keepAlive)*time.Second)
	go m.readLoop(ctx, req.ConnectionID, entry, reader)
	return nil
}

func (m *Manager) keepAliveLoop(ctx context.Context, entry *connEntry, interval time.Duration) {
	ticker := time.NewTicker(interval / 2)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			entry.writeM.Lock()
			_ = writePacket(entry.conn, 0xC0, nil) // PINGREQ
			entry.writeM.Unlock()
		}
	}
}

func (m *Manager) readLoop(ctx context.Context, id string, entry *connEntry, reader *bufio.Reader) {
	defer func() {
		m.mu.Lock()
		if cur, ok := m.conns[id]; ok && cur == entry {
			delete(m.conns, id)
		}
		m.mu.Unlock()
		entry.conn.Close()
	}()

	for {
		hdr, payload, err := readPacket(reader)
		if err != nil {
			if ctx.Err() == nil && m.emit != nil {
				m.emit("mqtt:disconnected", EventPayload{
					ConnectionID: id,
					Reason:       err.Error(),
					Timestamp:    time.Now().Format(time.RFC3339),
				})
			}
			return
		}
		pktType := hdr >> 4
		if pktType == 3 && len(payload) >= 2 { // PUBLISH
			qos := int((hdr >> 1) & 0x03)
			retain := (hdr & 0x01) != 0
			topicLen := int(binary.BigEndian.Uint16(payload[0:2]))
			if 2+topicLen > len(payload) {
				continue
			}
			topic := string(payload[2 : 2+topicLen])
			pos := 2 + topicLen
			if qos > 0 && pos+2 <= len(payload) {
				pktID := payload[pos : pos+2]
				pos += 2
				if qos == 1 {
					entry.writeM.Lock()
					_ = writePacket(entry.conn, 0x40, pktID) // PUBACK
					entry.writeM.Unlock()
				}
			}
			body := string(payload[pos:])
			if m.emit != nil {
				m.emit("mqtt:message", EventPayload{
					ConnectionID: id,
					Topic:        topic,
					Payload:      body,
					QoS:          qos,
					Retain:       retain,
					Direction:    "in",
					Timestamp:    time.Now().Format(time.RFC3339),
				})
			}
		}
	}
}

func (m *Manager) Subscribe(connectionID, topic string, qos int) error {
	m.mu.RLock()
	entry, ok := m.conns[connectionID]
	m.mu.RUnlock()
	if !ok {
		return errors.New("MQTT connection not found")
	}
	if qos < 0 || qos > 1 {
		qos = 0
	}
	pktID := uint16(entry.nextID.Add(1))
	var buf bytes.Buffer
	var idBytes [2]byte
	binary.BigEndian.PutUint16(idBytes[:], pktID)
	buf.Write(idBytes[:])
	if err := encodeString(&buf, topic); err != nil {
		return err
	}
	buf.WriteByte(byte(qos))

	entry.writeM.Lock()
	err := writePacket(entry.conn, 0x82, buf.Bytes())
	entry.writeM.Unlock()
	return err
}

func (m *Manager) Unsubscribe(connectionID, topic string) error {
	m.mu.RLock()
	entry, ok := m.conns[connectionID]
	m.mu.RUnlock()
	if !ok {
		return errors.New("MQTT connection not found")
	}
	pktID := uint16(entry.nextID.Add(1))
	var buf bytes.Buffer
	var idBytes [2]byte
	binary.BigEndian.PutUint16(idBytes[:], pktID)
	buf.Write(idBytes[:])
	if err := encodeString(&buf, topic); err != nil {
		return err
	}

	entry.writeM.Lock()
	err := writePacket(entry.conn, 0xA2, buf.Bytes())
	entry.writeM.Unlock()
	return err
}

func (m *Manager) Publish(connectionID, topic, payload string, qos int, retain bool) error {
	m.mu.RLock()
	entry, ok := m.conns[connectionID]
	m.mu.RUnlock()
	if !ok {
		return errors.New("MQTT connection not found")
	}
	if qos < 0 || qos > 1 {
		qos = 0
	}
	var hdr byte = 0x30
	hdr |= byte(qos) << 1
	if retain {
		hdr |= 0x01
	}
	var buf bytes.Buffer
	if err := encodeString(&buf, topic); err != nil {
		return err
	}
	if qos > 0 {
		pktID := uint16(entry.nextID.Add(1))
		var idBytes [2]byte
		binary.BigEndian.PutUint16(idBytes[:], pktID)
		buf.Write(idBytes[:])
	}
	buf.WriteString(payload)

	entry.writeM.Lock()
	err := writePacket(entry.conn, hdr, buf.Bytes())
	entry.writeM.Unlock()
	if err == nil && m.emit != nil {
		m.emit("mqtt:message", EventPayload{
			ConnectionID: connectionID,
			Topic:        topic,
			Payload:      payload,
			QoS:          qos,
			Retain:       retain,
			Direction:    "out",
			Timestamp:    time.Now().Format(time.RFC3339),
		})
	}
	return err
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
		entry.writeM.Lock()
		_ = writePacket(entry.conn, 0xE0, nil) // DISCONNECT
		entry.writeM.Unlock()
		_ = entry.conn.Close()
		if m.emit != nil {
			m.emit("mqtt:disconnected", EventPayload{
				ConnectionID: connectionID,
				Reason:       "Disconnected by user",
				Timestamp:    time.Now().Format(time.RFC3339),
			})
		}
	}
	return nil
}
