package authscheme

import (
	"encoding/base64"
	"encoding/binary"
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestSignAWSSigV4(t *testing.T) {
	req, _ := http.NewRequest("GET", "https://example.execute-api.us-east-1.amazonaws.com/prod/items?b=2&a=1", nil)
	now := time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)

	err := SignAWSSigV4(req, nil, AWSSigV4Config{
		AccessKeyID:     "AKIAIOSFODNN7EXAMPLE",
		SecretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
		Region:          "us-east-1",
		Service:         "execute-api",
		SessionToken:    "tok123",
	}, now)
	if err != nil {
		t.Fatalf("SignAWSSigV4 failed: %v", err)
	}

	auth := req.Header.Get("Authorization")
	if !strings.HasPrefix(auth, "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20261208/us-east-1/execute-api/aws4_request") {
		t.Fatalf("unexpected Authorization header: %s", auth)
	}
	if req.Header.Get("X-Amz-Date") != "20261208T120000Z" {
		t.Fatalf("unexpected X-Amz-Date: %s", req.Header.Get("X-Amz-Date"))
	}
	if req.Header.Get("X-Amz-Security-Token") != "tok123" {
		t.Fatalf("missing X-Amz-Security-Token")
	}
}

func TestSignOAuth1(t *testing.T) {
	req, _ := http.NewRequest("POST", "https://api.example.com/1.1/statuses/update.json?include_entities=true", nil)
	now := time.Unix(1700000000, 0)

	err := SignOAuth1(req, nil, OAuth1Config{
		ConsumerKey:     "ckey",
		ConsumerSecret:  "csecret",
		Token:           "tok",
		TokenSecret:     "tsecret",
		SignatureMethod: "HMAC-SHA1",
	}, now, "nonce123")
	if err != nil {
		t.Fatalf("SignOAuth1 failed: %v", err)
	}
	auth := req.Header.Get("Authorization")
	if !strings.HasPrefix(auth, "OAuth ") || !strings.Contains(auth, `oauth_signature="`) {
		t.Fatalf("unexpected OAuth1 header: %s", auth)
	}
}

func TestSignHawk(t *testing.T) {
	req, _ := http.NewRequest("POST", "https://example.com:8443/resource/1?b=1", nil)
	req.Header.Set("Content-Type", "application/json")
	now := time.Unix(1700000000, 0)

	err := SignHawk(req, []byte(`{"ok":true}`), HawkConfig{
		AuthID:    "dh37fgj492je",
		AuthKey:   "werxhqb98rpaxn39848xrunpaw3489ruxnpa98w4rxn",
		Algorithm: "sha256",
		Ext:       "some-app-ext-data",
	}, now, "j4h3g2")
	if err != nil {
		t.Fatalf("SignHawk failed: %v", err)
	}
	auth := req.Header.Get("Authorization")
	if !strings.HasPrefix(auth, `Hawk id="dh37fgj492je"`) || !strings.Contains(auth, `mac="`) || !strings.Contains(auth, `hash="`) {
		t.Fatalf("unexpected Hawk header: %s", auth)
	}
}

func TestBuildDigestAuthHeader(t *testing.T) {
	challenge := `Digest realm="testrealm@host.com", qop="auth,auth-int", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093", opaque="5ccc069c403ebaf9f0171e9517f40e41"`
	hdr, err := BuildDigestAuthHeader("GET", "/dir/index.html", challenge, "Mufasa", "Circle Of Life", "0a4f113b", 1)
	if err != nil {
		t.Fatalf("BuildDigestAuthHeader failed: %v", err)
	}
	if !strings.HasPrefix(hdr, "Digest ") || !strings.Contains(hdr, `response="`) || !strings.Contains(hdr, `nc=00000001`) {
		t.Fatalf("unexpected Digest header: %s", hdr)
	}
}

func TestNTLMNegotiateAndAuthenticate(t *testing.T) {
	neg := BuildNTLMNegotiateMessage("CORP", "WS1")
	if !strings.HasPrefix(neg, "NTLM TlRMTVNTUA") {
		t.Fatalf("unexpected NTLM Type 1: %s", neg)
	}

	// Construct minimal Type 2 challenge
	type2 := make([]byte, 32)
	copy(type2[0:8], "NTLMSSP\x00")
	binary.LittleEndian.PutUint32(type2[8:12], 2)
	binary.LittleEndian.PutUint32(type2[20:24], 0x00088205)
	copy(type2[24:32], []byte{1, 2, 3, 4, 5, 6, 7, 8})
	challengeHdr := "NTLM " + base64.StdEncoding.EncodeToString(type2)

	authHdr, err := BuildNTLMAuthenticateMessage(challengeHdr, "alice", "Secret123", "CORP", "WS1", []byte{9, 8, 7, 6, 5, 4, 3, 2})
	if err != nil {
		t.Fatalf("BuildNTLMAuthenticateMessage failed: %v", err)
	}
	if !strings.HasPrefix(authHdr, "NTLM TlRMTVNTUA") {
		t.Fatalf("unexpected NTLM Type 3: %s", authHdr)
	}
}
