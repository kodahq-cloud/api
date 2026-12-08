package mqttclient

import (
	"bufio"
	"net"
	"testing"
	"time"
)

func TestMQTTConnectSubscribePublish(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	defer ln.Close()

	pubReceived := make(chan string, 1)
	go func() {
		conn, err := ln.Accept()
		if err != nil {
			return
		}
		defer conn.Close()
		r := bufio.NewReader(conn)
		for {
			hdr, payload, err := readPacket(r)
			if err != nil {
				return
			}
			switch hdr >> 4 {
			case 1: // CONNECT -> CONNACK
				_ = writePacket(conn, 0x20, []byte{0x00, 0x00})
			case 8: // SUBSCRIBE -> SUBACK
				_ = writePacket(conn, 0x90, []byte{payload[0], payload[1], 0x00})
			case 3: // PUBLISH
				pubReceived <- string(payload)
			}
		}
	}()

	mgr := NewManager(nil)
	if err := mgr.Connect(ConnectRequest{
		ConnectionID: "m1",
		BrokerURL:    "mqtt://" + ln.Addr().String(),
		ClientID:     "test-client",
	}); err != nil {
		t.Fatalf("Connect failed: %v", err)
	}
	defer mgr.Disconnect("m1")

	if err := mgr.Subscribe("m1", "sensors/temp", 0); err != nil {
		t.Fatalf("Subscribe failed: %v", err)
	}
	if err := mgr.Publish("m1", "sensors/temp", `{"c":25}`, 0, false); err != nil {
		t.Fatalf("Publish failed: %v", err)
	}

	select {
	case p := <-pubReceived:
		if len(p) == 0 {
			t.Fatal("empty publish payload")
		}
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for MQTT PUBLISH")
	}
}
