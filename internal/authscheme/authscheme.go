package authscheme

import (
	"crypto/hmac"
	"crypto/md5"
	"crypto/rand"
	"crypto/sha1"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"hash"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf16"
)

type AWSSigV4Config struct {
	AccessKeyID     string `json:"access_key_id"`
	SecretAccessKey string `json:"secret_access_key"`
	Region          string `json:"region"`
	Service         string `json:"service"`
	SessionToken    string `json:"session_token,omitempty"`
}

type DigestConfig struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type NTLMConfig struct {
	Username    string `json:"username"`
	Password    string `json:"password"`
	Domain      string `json:"domain,omitempty"`
	Workstation string `json:"workstation,omitempty"`
}

type HawkConfig struct {
	AuthID    string `json:"auth_id"`
	AuthKey   string `json:"auth_key"`
	Algorithm string `json:"algorithm,omitempty"` // sha256 (default) | sha1
	Ext       string `json:"ext,omitempty"`
	App       string `json:"app,omitempty"`
	Dlg       string `json:"dlg,omitempty"`
}

type OAuth1Config struct {
	ConsumerKey     string `json:"consumer_key"`
	ConsumerSecret  string `json:"consumer_secret"`
	Token           string `json:"token,omitempty"`
	TokenSecret     string `json:"token_secret,omitempty"`
	SignatureMethod string `json:"signature_method,omitempty"` // HMAC-SHA1 (default) | HMAC-SHA256 | PLAINTEXT
	Realm           string `json:"realm,omitempty"`
}

func randomHex(nBytes int) string {
	b := make([]byte, nBytes)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// --- AWS Signature v4 ---

func SignAWSSigV4(req *http.Request, body []byte, cfg AWSSigV4Config, now time.Time) error {
	if cfg.AccessKeyID == "" || cfg.SecretAccessKey == "" {
		return errors.New("AWS access key ID and secret access key are required")
	}
	region := cfg.Region
	if region == "" {
		region = "us-east-1"
	}
	service := cfg.Service
	if service == "" {
		service = "execute-api"
	}

	utcNow := now.UTC()
	amzDate := utcNow.Format("20060102T150405Z")
	dateStamp := utcNow.Format("20060102")

	host := req.Host
	if host == "" {
		host = req.URL.Host
	}
	req.Header.Set("X-Amz-Date", amzDate)
	if cfg.SessionToken != "" {
		req.Header.Set("X-Amz-Security-Token", cfg.SessionToken)
	}

	payloadHashBytes := sha256.Sum256(body)
	payloadHash := hex.EncodeToString(payloadHashBytes[:])
	req.Header.Set("X-Amz-Content-Sha256", payloadHash)

	canonicalURI := req.URL.EscapedPath()
	if canonicalURI == "" {
		canonicalURI = "/"
	}

	// Canonical query string sorted by param name, then value
	q := req.URL.Query()
	var qKeys []string
	for k := range q {
		qKeys = append(qKeys, k)
	}
	sort.Strings(qKeys)
	var qParts []string
	for _, k := range qKeys {
		vals := append([]string(nil), q[k]...)
		sort.Strings(vals)
		for _, v := range vals {
			qParts = append(qParts, awsURIEncode(k)+"="+awsURIEncode(v))
		}
	}
	canonicalQuery := strings.Join(qParts, "&")

	// Canonical headers
	headerMap := map[string]string{
		"host": host,
	}
	for k, vals := range req.Header {
		lk := strings.ToLower(k)
		if lk == "host" || lk == "x-amz-date" || lk == "x-amz-security-token" || lk == "x-amz-content-sha256" || lk == "content-type" {
			headerMap[lk] = strings.TrimSpace(strings.Join(vals, ","))
		}
	}
	var signedKeys []string
	for k := range headerMap {
		signedKeys = append(signedKeys, k)
	}
	sort.Strings(signedKeys)

	var canonicalHeaders strings.Builder
	for _, k := range signedKeys {
		canonicalHeaders.WriteString(k)
		canonicalHeaders.WriteByte(':')
		canonicalHeaders.WriteString(headerMap[k])
		canonicalHeaders.WriteByte('\n')
	}
	signedHeaders := strings.Join(signedKeys, ";")

	canonicalReq := strings.Join([]string{
		req.Method,
		canonicalURI,
		canonicalQuery,
		canonicalHeaders.String(),
		signedHeaders,
		payloadHash,
	}, "\n")

	crHash := sha256.Sum256([]byte(canonicalReq))
	scope := fmt.Sprintf("%s/%s/%s/aws4_request", dateStamp, region, service)
	stringToSign := strings.Join([]string{
		"AWS4-HMAC-SHA256",
		amzDate,
		scope,
		hex.EncodeToString(crHash[:]),
	}, "\n")

	kDate := hmacSHA256([]byte("AWS4"+cfg.SecretAccessKey), []byte(dateStamp))
	kRegion := hmacSHA256(kDate, []byte(region))
	kService := hmacSHA256(kRegion, []byte(service))
	kSigning := hmacSHA256(kService, []byte("aws4_request"))
	signature := hex.EncodeToString(hmacSHA256(kSigning, []byte(stringToSign)))

	authHeader := fmt.Sprintf(
		"AWS4-HMAC-SHA256 Credential=%s/%s, SignedHeaders=%s, Signature=%s",
		cfg.AccessKeyID, scope, signedHeaders, signature,
	)
	req.Header.Set("Authorization", authHeader)
	return nil
}

func awsURIEncode(s string) string {
	escaped := url.QueryEscape(s)
	escaped = strings.ReplaceAll(escaped, "+", "%20")
	escaped = strings.ReplaceAll(escaped, "*", "%2A")
	escaped = strings.ReplaceAll(escaped, "%7E", "~")
	return escaped
}

func hmacSHA256(key, data []byte) []byte {
	m := hmac.New(sha256.New, key)
	m.Write(data)
	return m.Sum(nil)
}

// --- OAuth 1.0 ---

func SignOAuth1(req *http.Request, body []byte, cfg OAuth1Config, now time.Time, nonce string) error {
	if cfg.ConsumerKey == "" || cfg.ConsumerSecret == "" {
		return errors.New("OAuth 1.0 consumer key and consumer secret are required")
	}
	if nonce == "" {
		nonce = randomHex(12)
	}
	sigMethod := cfg.SignatureMethod
	if sigMethod == "" {
		sigMethod = "HMAC-SHA1"
	}

	params := map[string]string{
		"oauth_consumer_key":     cfg.ConsumerKey,
		"oauth_nonce":            nonce,
		"oauth_signature_method": sigMethod,
		"oauth_timestamp":        strconv.FormatInt(now.Unix(), 10),
		"oauth_version":          "1.0",
	}
	if cfg.Token != "" {
		params["oauth_token"] = cfg.Token
	}

	signingKey := oauthEncode(cfg.ConsumerSecret) + "&" + oauthEncode(cfg.TokenSecret)
	var signature string
	if sigMethod == "PLAINTEXT" {
		signature = signingKey
	} else {
		// Collect query params + oauth params (and form params if urlencoded)
		allParams := make(map[string][]string)
		for k, v := range params {
			allParams[k] = append(allParams[k], v)
		}
		for k, vals := range req.URL.Query() {
			allParams[k] = append(allParams[k], vals...)
		}
		if strings.Contains(strings.ToLower(req.Header.Get("Content-Type")), "application/x-www-form-urlencoded") && len(body) > 0 {
			if formVals, err := url.ParseQuery(string(body)); err == nil {
				for k, vals := range formVals {
					allParams[k] = append(allParams[k], vals...)
				}
			}
		}

		type kv struct{ k, v string }
		var encoded []kv
		for k, vals := range allParams {
			ek := oauthEncode(k)
			for _, v := range vals {
				encoded = append(encoded, kv{ek, oauthEncode(v)})
			}
		}
		sort.Slice(encoded, func(i, j int) bool {
			if encoded[i].k == encoded[j].k {
				return encoded[i].v < encoded[j].v
			}
			return encoded[i].k < encoded[j].k
		})
		var paramPairs []string
		for _, p := range encoded {
			paramPairs = append(paramPairs, p.k+"="+p.v)
		}

		scheme := strings.ToLower(req.URL.Scheme)
		host := strings.ToLower(req.URL.Host)
		path := req.URL.EscapedPath()
		if path == "" {
			path = "/"
		}
		baseURL := scheme + "://" + host + path
		baseString := strings.ToUpper(req.Method) + "&" + oauthEncode(baseURL) + "&" + oauthEncode(strings.Join(paramPairs, "&"))

		var h func() hash.Hash
		if sigMethod == "HMAC-SHA256" {
			h = sha256.New
		} else {
			h = sha1.New
		}
		mac := hmac.New(h, []byte(signingKey))
		mac.Write([]byte(baseString))
		signature = base64.StdEncoding.EncodeToString(mac.Sum(nil))
	}

	params["oauth_signature"] = signature

	var headerKeys []string
	for k := range params {
		headerKeys = append(headerKeys, k)
	}
	sort.Strings(headerKeys)

	var headerParts []string
	if cfg.Realm != "" {
		headerParts = append(headerParts, fmt.Sprintf(`realm="%s"`, oauthEncode(cfg.Realm)))
	}
	for _, k := range headerKeys {
		headerParts = append(headerParts, fmt.Sprintf(`%s="%s"`, oauthEncode(k), oauthEncode(params[k])))
	}
	req.Header.Set("Authorization", "OAuth "+strings.Join(headerParts, ", "))
	return nil
}

func oauthEncode(s string) string {
	// RFC 5849 percent-encoding
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		if (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-' || c == '.' || c == '_' || c == '~' {
			b.WriteByte(c)
		} else {
			fmt.Fprintf(&b, "%%%02X", c)
		}
	}
	return b.String()
}

// --- Hawk Authentication ---

func SignHawk(req *http.Request, body []byte, cfg HawkConfig, now time.Time, nonce string) error {
	if cfg.AuthID == "" || cfg.AuthKey == "" {
		return errors.New("Hawk auth ID and auth key are required")
	}
	if nonce == "" {
		nonce = randomHex(6)
	}
	ts := strconv.FormatInt(now.Unix(), 10)

	port := req.URL.Port()
	if port == "" {
		if strings.EqualFold(req.URL.Scheme, "https") {
			port = "443"
		} else {
			port = "80"
		}
	}
	host := req.URL.Hostname()
	if host == "" && req.Host != "" {
		host = strings.Split(req.Host, ":")[0]
	}

	requestURI := req.URL.RequestURI()
	if requestURI == "" {
		requestURI = "/"
	}

	var hFn func() hash.Hash
	if strings.EqualFold(cfg.Algorithm, "sha1") {
		hFn = sha1.New
	} else {
		hFn = sha256.New
	}

	payloadHash := ""
	if len(body) > 0 {
		ct := strings.Split(req.Header.Get("Content-Type"), ";")[0]
		ct = strings.ToLower(strings.TrimSpace(ct))
		normPayload := fmt.Sprintf("hawk.1.payload\n%s\n%s\n", ct, string(body))
		ph := hFn()
		ph.Write([]byte(normPayload))
		payloadHash = base64.StdEncoding.EncodeToString(ph.Sum(nil))
	}

	norm := strings.Join([]string{
		"hawk.1.header",
		ts,
		nonce,
		strings.ToUpper(req.Method),
		requestURI,
		strings.ToLower(host),
		port,
		payloadHash,
		cfg.Ext,
		"",
	}, "\n")
	if cfg.App != "" {
		norm += cfg.App + "\n" + cfg.Dlg + "\n"
	}

	mac := hmac.New(hFn, []byte(cfg.AuthKey))
	mac.Write([]byte(norm))
	sig := base64.StdEncoding.EncodeToString(mac.Sum(nil))

	parts := []string{
		fmt.Sprintf(`id="%s"`, cfg.AuthID),
		fmt.Sprintf(`ts="%s"`, ts),
		fmt.Sprintf(`nonce="%s"`, nonce),
	}
	if payloadHash != "" {
		parts = append(parts, fmt.Sprintf(`hash="%s"`, payloadHash))
	}
	if cfg.Ext != "" {
		parts = append(parts, fmt.Sprintf(`ext="%s"`, cfg.Ext))
	}
	parts = append(parts, fmt.Sprintf(`mac="%s"`, sig))
	if cfg.App != "" {
		parts = append(parts, fmt.Sprintf(`app="%s"`, cfg.App))
		if cfg.Dlg != "" {
			parts = append(parts, fmt.Sprintf(`dlg="%s"`, cfg.Dlg))
		}
	}

	req.Header.Set("Authorization", "Hawk "+strings.Join(parts, ", "))
	return nil
}

// --- HTTP Digest Authentication (RFC 7616 / RFC 2617) ---

func BuildDigestAuthHeader(method, uri, wwwAuthHeader, username, password, cnonce string, nc int) (string, error) {
	trimmed := strings.TrimSpace(wwwAuthHeader)
	if !strings.HasPrefix(strings.ToLower(trimmed), "digest ") {
		return "", errors.New("server did not return a Digest WWW-Authenticate challenge")
	}
	params := parseAuthParams(trimmed[7:])
	realm := params["realm"]
	nonce := params["nonce"]
	qop := params["qop"]
	opaque := params["opaque"]
	alg := strings.ToUpper(params["algorithm"])
	if alg == "" {
		alg = "MD5"
	}
	if nonce == "" {
		return "", errors.New("digest challenge missing nonce")
	}
	if cnonce == "" {
		cnonce = randomHex(8)
	}
	if nc <= 0 {
		nc = 1
	}

	hashHex := func(data string) string {
		if strings.HasPrefix(alg, "SHA-256") {
			sum := sha256.Sum256([]byte(data))
			return hex.EncodeToString(sum[:])
		}
		sum := md5.Sum([]byte(data))
		return hex.EncodeToString(sum[:])
	}

	ha1 := hashHex(username + ":" + realm + ":" + password)
	if strings.HasSuffix(alg, "-SESS") {
		ha1 = hashHex(ha1 + ":" + nonce + ":" + cnonce)
	}
	ha2 := hashHex(strings.ToUpper(method) + ":" + uri)

	ncStr := fmt.Sprintf("%08x", nc)
	selectedQop := ""
	var response string
	if qop != "" {
		for _, candidate := range strings.Split(qop, ",") {
			if strings.TrimSpace(candidate) == "auth" {
				selectedQop = "auth"
				break
			}
		}
		if selectedQop == "" {
			selectedQop = strings.TrimSpace(strings.Split(qop, ",")[0])
		}
		response = hashHex(ha1 + ":" + nonce + ":" + ncStr + ":" + cnonce + ":" + selectedQop + ":" + ha2)
	} else {
		response = hashHex(ha1 + ":" + nonce + ":" + ha2)
	}

	parts := []string{
		fmt.Sprintf(`username="%s"`, username),
		fmt.Sprintf(`realm="%s"`, realm),
		fmt.Sprintf(`nonce="%s"`, nonce),
		fmt.Sprintf(`uri="%s"`, uri),
		fmt.Sprintf(`algorithm=%s`, alg),
		fmt.Sprintf(`response="%s"`, response),
	}
	if selectedQop != "" {
		parts = append(parts, fmt.Sprintf(`qop=%s`, selectedQop))
		parts = append(parts, fmt.Sprintf(`nc=%s`, ncStr))
		parts = append(parts, fmt.Sprintf(`cnonce="%s"`, cnonce))
	}
	if opaque != "" {
		parts = append(parts, fmt.Sprintf(`opaque="%s"`, opaque))
	}

	return "Digest " + strings.Join(parts, ", "), nil
}

func parseAuthParams(s string) map[string]string {
	res := make(map[string]string)
	var key strings.Builder
	var val strings.Builder
	inQuote := false
	readingKey := true

	flush := func() {
		k := strings.ToLower(strings.TrimSpace(key.String()))
		v := strings.TrimSpace(val.String())
		if k != "" {
			res[k] = v
		}
		key.Reset()
		val.Reset()
		readingKey = true
	}

	for i := 0; i < len(s); i++ {
		c := s[i]
		if c == '"' {
			inQuote = !inQuote
			continue
		}
		if !inQuote && c == '=' && readingKey {
			readingKey = false
			continue
		}
		if !inQuote && c == ',' {
			flush()
			continue
		}
		if readingKey {
			key.WriteByte(c)
		} else {
			val.WriteByte(c)
		}
	}
	flush()
	return res
}

// --- NTLMv2 Authentication ---

const ntlmSignature = "NTLMSSP\x00"

func BuildNTLMNegotiateMessage(domain, workstation string) string {
	// Type 1 flags: Unicode + OEM + RequestTarget + NTLM + AlwaysSign + ExtendedSessionSecurity
	flags := uint32(0x00000001 | 0x00000002 | 0x00000004 | 0x00000200 | 0x00008000 | 0x00080000)
	msg := make([]byte, 32)
	copy(msg[0:8], ntlmSignature)
	binary.LittleEndian.PutUint32(msg[8:12], 1)
	binary.LittleEndian.PutUint32(msg[12:16], flags)
	// Domain & Workstation security buffers left empty (offset 32)
	return "NTLM " + base64.StdEncoding.EncodeToString(msg)
}

func BuildNTLMAuthenticateMessage(wwwAuthHeader, username, password, domain, workstation string, clientChallenge []byte) (string, error) {
	trimmed := strings.TrimSpace(wwwAuthHeader)
	if !strings.HasPrefix(strings.ToLower(trimmed), "ntlm ") {
		return "", errors.New("server did not return an NTLM challenge")
	}
	type2, err := base64.StdEncoding.DecodeString(strings.TrimSpace(trimmed[5:]))
	if err != nil || len(type2) < 32 || string(type2[0:8]) != ntlmSignature {
		return "", errors.New("invalid NTLM Type 2 challenge message")
	}
	msgType := binary.LittleEndian.Uint32(type2[8:12])
	if msgType != 2 {
		return "", fmt.Errorf("expected NTLM Type 2 message, got %d", msgType)
	}

	serverChallenge := type2[24:32]
	flags := binary.LittleEndian.Uint32(type2[20:24])

	var targetInfo []byte
	if len(type2) >= 48 {
		tiLen := binary.LittleEndian.Uint16(type2[40:42])
		tiOff := binary.LittleEndian.Uint32(type2[44:48])
		if int(tiOff)+int(tiLen) <= len(type2) && tiLen > 0 {
			targetInfo = type2[tiOff : tiOff+uint32(tiLen)]
		}
	}

	if len(clientChallenge) != 8 {
		clientChallenge = make([]byte, 8)
		_, _ = rand.Read(clientChallenge)
	}

	// NTLMv2 Key Derivation
	ntHash := md4Sum(utf16LE(password))
	upperUserDomain := strings.ToUpper(username) + domain
	mac := hmac.New(md5.New, ntHash)
	mac.Write(utf16LE(upperUserDomain))
	ntv2Hash := mac.Sum(nil)

	// NTLMv2 Client Blob
	// 8 bytes: 0x01010000 + 0x00000000
	// 8 bytes: Windows FILETIME (100ns intervals since Jan 1, 1601)
	// 8 bytes: clientChallenge
	// 4 bytes: 0x00000000
	// N bytes: targetInfo
	// 4 bytes: 0x00000000
	blobLen := 28 + len(targetInfo) + 4
	blob := make([]byte, blobLen)
	binary.LittleEndian.PutUint32(blob[0:4], 0x00000101)
	ft := uint64(time.Now().UnixNano()/100) + 116444736000000000
	binary.LittleEndian.PutUint64(blob[8:16], ft)
	copy(blob[16:24], clientChallenge)
	copy(blob[28:28+len(targetInfo)], targetInfo)

	ntMac := hmac.New(md5.New, ntv2Hash)
	ntMac.Write(serverChallenge)
	ntMac.Write(blob)
	ntProofStr := ntMac.Sum(nil)
	ntResponse := append(ntProofStr, blob...)

	lmMac := hmac.New(md5.New, ntv2Hash)
	lmMac.Write(serverChallenge)
	lmMac.Write(clientChallenge)
	lmResponse := append(lmMac.Sum(nil), clientChallenge...)

	domainBytes := utf16LE(domain)
	userBytes := utf16LE(username)
	wsBytes := utf16LE(workstation)

	headerLen := 64
	offset := headerLen

	putSecBuf := func(buf []byte, off int, data []byte) int {
		binary.LittleEndian.PutUint16(buf[off:off+2], uint16(len(data)))
		binary.LittleEndian.PutUint16(buf[off+2:off+4], uint16(len(data)))
		binary.LittleEndian.PutUint32(buf[off+4:off+8], uint32(offset))
		return offset + len(data)
	}

	totalLen := headerLen + len(lmResponse) + len(ntResponse) + len(domainBytes) + len(userBytes) + len(wsBytes)
	out := make([]byte, totalLen)
	copy(out[0:8], ntlmSignature)
	binary.LittleEndian.PutUint32(out[8:12], 3)

	lmOff := offset
	offset = putSecBuf(out, 12, lmResponse)
	ntOff := offset
	offset = putSecBuf(out, 20, ntResponse)
	domOff := offset
	offset = putSecBuf(out, 28, domainBytes)
	usrOff := offset
	offset = putSecBuf(out, 36, userBytes)
	wsOff := offset
	offset = putSecBuf(out, 44, wsBytes)
	// Encrypted random session key (empty)
	binary.LittleEndian.PutUint32(out[56:60], uint32(offset))
	binary.LittleEndian.PutUint32(out[60:64], flags&0x00088205|0x00000001)

	copy(out[lmOff:], lmResponse)
	copy(out[ntOff:], ntResponse)
	copy(out[domOff:], domainBytes)
	copy(out[usrOff:], userBytes)
	copy(out[wsOff:], wsBytes)

	return "NTLM " + base64.StdEncoding.EncodeToString(out), nil
}

func utf16LE(s string) []byte {
	runes := utf16.Encode([]rune(s))
	b := make([]byte, len(runes)*2)
	for i, r := range runes {
		binary.LittleEndian.PutUint16(b[i*2:i*2+2], r)
	}
	return b
}

// Pure Go RFC 1320 MD4 for NTLMv2 NT Hash
func md4Sum(data []byte) []byte {
	var s [4]uint32 = [4]uint32{0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476}
	origLen := uint64(len(data)) * 8
	padded := append([]byte(nil), data...)
	padded = append(padded, 0x80)
	for len(padded)%64 != 56 {
		padded = append(padded, 0)
	}
	var lenBuf [8]byte
	binary.LittleEndian.PutUint64(lenBuf[:], origLen)
	padded = append(padded, lenBuf[:]...)

	rotl := func(x uint32, n uint) uint32 { return (x << n) | (x >> (32 - n)) }
	f := func(x, y, z uint32) uint32 { return (x & y) | (^x & z) }
	g := func(x, y, z uint32) uint32 { return (x & y) | (x & z) | (y & z) }
	h := func(x, y, z uint32) uint32 { return x ^ y ^ z }

	for i := 0; i < len(padded); i += 64 {
		var x [16]uint32
		for j := 0; j < 16; j++ {
			x[j] = binary.LittleEndian.Uint32(padded[i+j*4 : i+j*4+4])
		}
		a, b, c, d := s[0], s[1], s[2], s[3]

		// Round 1
		r1 := [4]uint{3, 7, 11, 19}
		for k := 0; k < 16; k++ {
			switch k % 4 {
			case 0:
				a = rotl(a+f(b, c, d)+x[k], r1[0])
			case 1:
				d = rotl(d+f(a, b, c)+x[k], r1[1])
			case 2:
				c = rotl(c+f(d, a, b)+x[k], r1[2])
			case 3:
				b = rotl(b+f(c, d, a)+x[k], r1[3])
			}
		}
		// Round 2
		r2 := [4]uint{3, 5, 9, 13}
		for k := 0; k < 16; k++ {
			idx := (k%4)*4 + k/4
			switch k % 4 {
			case 0:
				a = rotl(a+g(b, c, d)+x[idx]+0x5a827999, r2[0])
			case 1:
				d = rotl(d+g(a, b, c)+x[idx]+0x5a827999, r2[1])
			case 2:
				c = rotl(c+g(d, a, b)+x[idx]+0x5a827999, r2[2])
			case 3:
				b = rotl(b+g(c, d, a)+x[idx]+0x5a827999, r2[3])
			}
		}
		// Round 3
		r3 := [4]uint{3, 9, 11, 15}
		ord := [16]int{0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15}
		for k := 0; k < 16; k++ {
			idx := ord[k]
			switch k % 4 {
			case 0:
				a = rotl(a+h(b, c, d)+x[idx]+0x6ed9eba1, r3[0])
			case 1:
				d = rotl(d+h(a, b, c)+x[idx]+0x6ed9eba1, r3[1])
			case 2:
				c = rotl(c+h(d, a, b)+x[idx]+0x6ed9eba1, r3[2])
			case 3:
				b = rotl(b+h(c, d, a)+x[idx]+0x6ed9eba1, r3[3])
			}
		}
		s[0] += a
		s[1] += b
		s[2] += c
		s[3] += d
	}

	out := make([]byte, 16)
	for i := 0; i < 4; i++ {
		binary.LittleEndian.PutUint32(out[i*4:i*4+4], s[i])
	}
	return out
}
