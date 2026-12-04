package service

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/kodahq-cloud/api/internal/domain"
)

func ptrStr(c *string) string {
	if c == nil {
		return "<nil>"
	}
	return *c
}

func findChange(t *testing.T, changes []domain.ActivityChange, field string) domain.ActivityChange {
	t.Helper()
	for _, c := range changes {
		if c.Field == field {
			return c
		}
	}
	t.Fatalf("no change for field %q in %+v", field, changes)
	return domain.ActivityChange{}
}

func hasChange(changes []domain.ActivityChange, field string) bool {
	for _, c := range changes {
		if c.Field == field {
			return true
		}
	}
	return false
}

func fields(changes []domain.ActivityChange) []string {
	out := make([]string, len(changes))
	for i, c := range changes {
		out[i] = c.Field
	}
	return out
}

// ---------- masking ----------

func TestIsSensitiveKey(t *testing.T) {
	sensitive := []string{"Authorization", "authorization", "Proxy-Authorization", "Cookie", "Set-Cookie", "X-Api-Key", "api_key", "apikey",
		"access_token", "refresh-token", "client_secret", "Password", "passwd", "sessionid", "X-Auth-Token"}
	for _, k := range sensitive {
		if !isSensitiveKey(k) {
			t.Errorf("%q should be sensitive", k)
		}
	}
	plain := []string{"", "Accept", "Content-Type", "page", "limit", "X-Trace-Id", "User-Agent"}
	for _, k := range plain {
		if isSensitiveKey(k) {
			t.Errorf("%q should not be sensitive", k)
		}
	}
}

func TestMaskSecret(t *testing.T) {
	cases := []struct{ in, want string }{
		{"", ""},
		{"Bearer eyJhbGciOiJIUzI1NiJ9.payload.Qk", "Bearer ey…Qk"},
		{"bearer abcdefghij", "bearer ab…ij"},
		{"Basic dXNlcjpwYXNzd29yZA==", "Basic dX…=="},
		{"supersecretvalue", "su…ue"},
		{"12345678", "12…78"}, // exactly 8 characters is masked as prefix/suffix
		{"1234567", "••••"},
		{"short", "••••"},
		{"Bearer short", "Bearer ••••"},
		{"{{token}}", "{{token}}"},
		{"Bearer {{token}}", "Bearer {{token}}"},
		{"  {{token}}  ", "  {{token}}  "},
		{"prefix-{{token}}-suffix", "pr…ix"},
		{"Bearer ", "Bearer "},
		{"héllo-wörld-secret", "hé…et"}, // multi-byte characters are never cut in half
	}
	for _, c := range cases {
		if got := maskSecret(c.in); got != c.want {
			t.Errorf("maskSecret(%q) = %q, want %q", c.in, got, c.want)
		}
	}
}

func TestMaskSecret_NeverContainsTheOriginal(t *testing.T) {
	secrets := []string{"correct-horse-battery-staple", "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9", "ghp_abcdefghijklmnop1234567890"}
	for _, s := range secrets {
		got := maskSecret(s)
		core := strings.TrimPrefix(s, "Bearer ")
		if strings.Contains(got, core[2:len(core)-2]) {
			t.Errorf("masked value %q still contains the secret body of %q", got, s)
		}
	}
}

func TestMaskURL(t *testing.T) {
	cases := []struct{ in, want string }{
		{"https://api.example.com/users", "https://api.example.com/users"},
		{"https://api.example.com/users?page=2&limit=10", "https://api.example.com/users?page=2&limit=10"},
		{"https://api.example.com/x?api_key=abcdefghijkl&page=1", "https://api.example.com/x?api_key=ab…kl&page=1"},
		{"https://api.example.com/x?token=short&q=hello", "https://api.example.com/x?token=••••&q=hello"},
		{"{{base}}/x?access_token={{token}}", "{{base}}/x?access_token={{token}}"},
		{"https://h/x?token=abcdefghijkl#frag", "https://h/x?token=ab…kl#frag"},
		{"https://h/x?flag&token=abcdefghijkl", "https://h/x?flag&token=ab…kl"},
		{"https://h/x?token=", "https://h/x?token="},
	}
	for _, c := range cases {
		if got := maskURL(c.in); got != c.want {
			t.Errorf("maskURL(%q) = %q, want %q", c.in, got, c.want)
		}
	}
}

// ---------- line diff ----------

func TestLineDiff_ReportsOnlyChangedLinesWithContext(t *testing.T) {
	var oldLines, newLines []string
	for i := 1; i <= 20; i++ {
		oldLines = append(oldLines, fmt.Sprintf("line %d", i))
		newLines = append(newLines, fmt.Sprintf("line %d", i))
	}
	newLines[9] = "line 10 CHANGED"

	diff, ok := lineDiff(strings.Join(oldLines, "\n"), strings.Join(newLines, "\n"))
	if !ok {
		t.Fatal("diff should be possible")
	}
	want := strings.Join([]string{
		"@@ -7,7 +7,7 @@",
		" line 7", " line 8", " line 9",
		"-line 10", "+line 10 CHANGED",
		" line 11", " line 12", " line 13",
	}, "\n")
	if diff != want {
		t.Fatalf("unexpected diff:\n%s\n--- want ---\n%s", diff, want)
	}
}

func TestLineDiff_AddedAndRemovedLines(t *testing.T) {
	diff, _ := lineDiff("a\nb\nc", "a\nb\nc\nd")
	if !strings.Contains(diff, "+d") || strings.Contains(diff, "-") && !strings.HasPrefix(diff, "@@") {
		t.Fatalf("unexpected diff: %s", diff)
	}
	if diff, _ = lineDiff("a\nb\nc", "a\nc"); !strings.Contains(diff, "-b") {
		t.Fatalf("expected removal of b: %s", diff)
	}
	if diff, _ = lineDiff("", "x\ny"); !strings.Contains(diff, "+x") || !strings.Contains(diff, "+y") || !strings.HasPrefix(diff, "@@ -0,0 +1,2 @@") {
		t.Fatalf("unexpected diff for a new text: %s", diff)
	}
	if diff, _ = lineDiff("x\ny", ""); !strings.Contains(diff, "-x") || !strings.HasPrefix(diff, "@@ -1,2 +0,0 @@") {
		t.Fatalf("unexpected diff for a cleared text: %s", diff)
	}
}

func TestLineDiff_SplitsDistantChangesIntoHunks(t *testing.T) {
	var a, b []string
	for i := 0; i < 40; i++ {
		a = append(a, fmt.Sprintf("l%d", i))
		b = append(b, fmt.Sprintf("l%d", i))
	}
	b[2], b[35] = "changed-early", "changed-late"
	diff, _ := lineDiff(strings.Join(a, "\n"), strings.Join(b, "\n"))
	if got := strings.Count(diff, "@@ -"); got != 2 {
		t.Fatalf("expected 2 hunks, got %d:\n%s", got, diff)
	}
}

func TestLineDiff_NormalizesLineEndingsAndHandlesIdentical(t *testing.T) {
	if diff, ok := lineDiff("a\r\nb", "a\nb"); !ok || diff != "" {
		t.Fatalf("CRLF vs LF must not count as a change, got %q ok=%v", diff, ok)
	}
}

func TestLineDiff_GivesUpOnHugeInputs(t *testing.T) {
	var a, b strings.Builder
	for i := 0; i < 3000; i++ {
		fmt.Fprintf(&a, "old line %d\n", i)
		fmt.Fprintf(&b, "new line %d\n", i)
	}
	if _, ok := lineDiff(a.String(), b.String()); ok {
		t.Fatal("a quadratic diff of this size must be refused")
	}
}

// ---------- text and value changes ----------

func TestTextChange_ShortTextKeepsOldAndNew(t *testing.T) {
	c := textChange("body", "old", "new", nil)
	if c == nil || ptrStr(c.Old) != "old" || ptrStr(c.New) != "new" || c.Diff != "" || c.Truncated {
		t.Fatalf("unexpected change: %+v", c)
	}
	if textChange("body", "same", "same", nil) != nil {
		t.Fatal("identical text is not a change")
	}
}

func TestTextChange_LargeTextIsStoredAsDiff(t *testing.T) {
	big := strings.Repeat("a line of the body\n", 200) // > 2 KB
	changed := strings.Replace(big, "a line of the body", "a CHANGED line", 1)

	c := textChange("body", big, changed, nil)
	if c == nil {
		t.Fatal("expected a change")
	}
	if c.Old != nil || c.New != nil {
		t.Fatalf("large text must not store both full copies: %+v", c)
	}
	if !strings.Contains(c.Diff, "-a line of the body") || !strings.Contains(c.Diff, "+a CHANGED line") {
		t.Fatalf("unexpected diff: %s", c.Diff)
	}
	if len(c.Diff) > len(big)/4 {
		t.Fatalf("the diff of a one-line change must be small, got %d bytes", len(c.Diff))
	}
}

func TestTextChange_AppliesMaskToStoredValuesOnly(t *testing.T) {
	c := textChange("url", "https://h/x?token=abcdefghij", "https://h/x?token=klmnopqrst", maskURL)
	if c == nil || ptrStr(c.Old) != "https://h/x?token=ab…ij" || ptrStr(c.New) != "https://h/x?token=kl…st" {
		t.Fatalf("unexpected change: %+v", c)
	}
	// Different secrets that mask to the same text are still a change.
	c = textChange("url", "https://h/x?token=abXXXXXXij", "https://h/x?token=abYYYYYYij", maskURL)
	if c == nil || ptrStr(c.Old) != ptrStr(c.New) {
		t.Fatalf("a changed secret must be recorded even if both mask equally: %+v", c)
	}
}

// ---------- item lists ----------

func kv(key, value string) kvItem    { return kvItem{Key: key, Value: value, Enabled: true} }
func kvOff(key, value string) kvItem { return kvItem{Key: key, Value: value, Enabled: false} }
func ops(items []domain.ActivityItemChange) string {
	parts := make([]string, len(items))
	for i, it := range items {
		parts[i] = it.Op + ":" + it.Key
	}
	return strings.Join(parts, ",")
}

func TestDiffItems_AddedRemovedChanged(t *testing.T) {
	oldItems := []kvItem{kv("Accept", "json"), kv("X-Old", "a"), kv("Page", "1")}
	newItems := []kvItem{kv("Accept", "xml"), kv("Page", "1"), kv("X-New", "z")}

	items := diffItems(oldItems, newItems, itemOptions{})
	if got := ops(items); got != "changed:Accept,removed:X-Old,added:X-New" {
		t.Fatalf("unexpected changes: %s", got)
	}
	if ptrStr(items[0].Old) != "json" || ptrStr(items[0].New) != "xml" {
		t.Fatalf("changed item lost its values: %+v", items[0])
	}
	if ptrStr(items[1].Old) != "a" || items[1].New != nil {
		t.Fatalf("removed item must carry the old value: %+v", items[1])
	}
	if ptrStr(items[2].New) != "z" || items[2].Old != nil {
		t.Fatalf("added item must carry the new value: %+v", items[2])
	}
}

func TestDiffItems_EnabledToggle(t *testing.T) {
	items := diffItems([]kvItem{kv("Accept", "json")}, []kvItem{kvOff("Accept", "json")}, itemOptions{})
	if len(items) != 1 || items[0].Op != "changed" {
		t.Fatalf("unexpected: %+v", items)
	}
	if items[0].Old != nil || items[0].New != nil {
		t.Fatalf("the value did not change: %+v", items[0])
	}
	if items[0].OldEnabled == nil || !*items[0].OldEnabled || items[0].NewEnabled == nil || *items[0].NewEnabled {
		t.Fatalf("expected enabled true -> false: %+v", items[0])
	}

	both := diffItems([]kvItem{kv("A", "1")}, []kvItem{kvOff("A", "2")}, itemOptions{})
	if len(both) != 1 || both[0].Old == nil || both[0].OldEnabled == nil {
		t.Fatalf("a value and enabled change must both be recorded: %+v", both)
	}
}

func TestDiffItems_IgnoresBlankPlaceholderRows(t *testing.T) {
	oldItems := []kvItem{kv("A", "1"), kv("", "")}
	newItems := []kvItem{kv("A", "1"), kv("", ""), kv("", "")}
	if items := diffItems(oldItems, newItems, itemOptions{}); len(items) != 0 {
		t.Fatalf("blank rows are UI placeholders, got %+v", items)
	}
}

func TestDiffItems_DuplicateKeysMatchByOrder(t *testing.T) {
	oldItems := []kvItem{kv("tag", "a"), kv("tag", "b")}
	newItems := []kvItem{kv("tag", "a"), kv("tag", "c"), kv("tag", "d")}
	items := diffItems(oldItems, newItems, itemOptions{})
	if got := ops(items); got != "changed:tag,added:tag" {
		t.Fatalf("unexpected changes: %s", got)
	}
	if ptrStr(items[0].Old) != "b" || ptrStr(items[0].New) != "c" || ptrStr(items[1].New) != "d" {
		t.Fatalf("unexpected values: %+v", items)
	}

	removed := diffItems([]kvItem{kv("tag", "a"), kv("tag", "b")}, []kvItem{kv("tag", "a")}, itemOptions{})
	if len(removed) != 1 || removed[0].Op != "removed" || ptrStr(removed[0].Old) != "b" {
		t.Fatalf("expected the second duplicate to be removed: %+v", removed)
	}
}

func TestDiffItems_HeaderKeysMatchCaseInsensitively(t *testing.T) {
	items := diffItems([]kvItem{kv("content-type", "a")}, []kvItem{kv("Content-Type", "b")}, headerItemOptions)
	if len(items) != 1 || items[0].Op != "changed" || items[0].Key != "Content-Type" {
		t.Fatalf("a header renamed only in case is the same header: %+v", items)
	}
	// Params are case-sensitive.
	if got := ops(diffItems([]kvItem{kv("Page", "1")}, []kvItem{kv("page", "1")}, paramItemOptions)); got != "removed:Page,added:page" {
		t.Fatalf("unexpected: %s", got)
	}
}

func TestDiffItems_MasksSensitiveHeadersButNotOthers(t *testing.T) {
	items := diffItems(
		[]kvItem{kv("Authorization", "Bearer abcdefghijklmnop"), kv("Accept", "application/json")},
		[]kvItem{kv("Authorization", "Bearer qrstuvwxyz123456"), kv("Accept", "text/plain")},
		headerItemOptions,
	)
	byKey := map[string]domain.ActivityItemChange{}
	for _, it := range items {
		byKey[it.Key] = it
	}
	if ptrStr(byKey["Authorization"].Old) != "Bearer ab…op" || ptrStr(byKey["Authorization"].New) != "Bearer qr…56" {
		t.Fatalf("authorization must be masked: %+v", byKey["Authorization"])
	}
	if ptrStr(byKey["Accept"].Old) != "application/json" || ptrStr(byKey["Accept"].New) != "text/plain" {
		t.Fatalf("ordinary headers stay readable: %+v", byKey["Accept"])
	}
}

// ---------- request diff ----------

func reqView(name, folder, typ, cfg string) requestView {
	return buildRequestView(name, folder, typ, cfg)
}

func cfgJSON(t *testing.T, m map[string]any) string {
	t.Helper()
	b, err := json.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func baseConfig() map[string]any {
	return map[string]any{
		"protocol": "rest", "method": "GET", "url": "https://api.example.com/users",
		"params":           []any{map[string]any{"key": "page", "value": "1", "enabled": true}},
		"headers":          []any{map[string]any{"key": "Accept", "value": "application/json", "enabled": true}},
		"authType":         "none",
		"bodyType":         "none",
		"body":             map[string]any{"type": "none"},
		"preRequestScript": "", "testScript": "",
	}
}

func TestDiffRequest_NoChangeProducesNoActivity(t *testing.T) {
	cfg := cfgJSON(t, baseConfig())
	if changes := diffRequest(reqView("Users", "API", "rest", cfg), reqView("Users", "API", "rest", cfg)); len(changes) != 0 {
		t.Fatalf("saving without edits must not create history, got %v", fields(changes))
	}
}

func TestDiffRequest_ReportsEachChangedFieldWithValues(t *testing.T) {
	oldCfg := baseConfig()
	newCfg := baseConfig()
	newCfg["method"] = "POST"
	newCfg["url"] = "https://api.example.com/v2/users"
	newCfg["params"] = []any{map[string]any{"key": "page", "value": "2", "enabled": true}, map[string]any{"key": "limit", "value": "50", "enabled": true}}
	newCfg["testScript"] = "pm.test('ok')"
	newCfg["preRequestScript"] = "console.log(1)"

	changes := diffRequest(
		reqView("Users", "API", "rest", cfgJSON(t, oldCfg)),
		reqView("List users", "Public API", "rest", cfgJSON(t, newCfg)),
	)
	if got := strings.Join(fields(changes), ","); got != "name,folder,method,url,params,pre_request_script,test_script" {
		t.Fatalf("unexpected fields/order: %s", got)
	}
	if c := findChange(t, changes, "name"); ptrStr(c.Old) != "Users" || ptrStr(c.New) != "List users" {
		t.Fatalf("name: %+v", c)
	}
	if c := findChange(t, changes, "folder"); ptrStr(c.Old) != "API" || ptrStr(c.New) != "Public API" {
		t.Fatalf("folder: %+v", c)
	}
	if c := findChange(t, changes, "method"); ptrStr(c.Old) != "GET" || ptrStr(c.New) != "POST" {
		t.Fatalf("method: %+v", c)
	}
	if c := findChange(t, changes, "url"); ptrStr(c.Old) != "https://api.example.com/users" || ptrStr(c.New) != "https://api.example.com/v2/users" {
		t.Fatalf("url: %+v", c)
	}
	if c := findChange(t, changes, "params"); ops(c.Items) != "changed:page,added:limit" {
		t.Fatalf("params: %+v", c.Items)
	}
	if c := findChange(t, changes, "test_script"); ptrStr(c.Old) != "" || ptrStr(c.New) != "pm.test('ok')" {
		t.Fatalf("test_script: %+v", c)
	}
}

func TestDiffRequest_ProtocolFromConfigOverridesType(t *testing.T) {
	oldCfg, newCfg := baseConfig(), baseConfig()
	newCfg["protocol"] = "graphql"
	changes := diffRequest(reqView("R", "", "rest", cfgJSON(t, oldCfg)), reqView("R", "", "graphql", cfgJSON(t, newCfg)))
	if c := findChange(t, changes, "protocol"); ptrStr(c.Old) != "rest" || ptrStr(c.New) != "graphql" {
		t.Fatalf("protocol: %+v", c)
	}
}

func TestDiffRequest_MovingBetweenFoldersIsReported(t *testing.T) {
	cfg := cfgJSON(t, baseConfig())
	changes := diffRequest(reqView("R", "Auth", "rest", cfg), reqView("R", "", "rest", cfg))
	if len(changes) != 1 || changes[0].Field != "folder" || ptrStr(changes[0].Old) != "Auth" || ptrStr(changes[0].New) != "" {
		t.Fatalf("unexpected: %+v", changes)
	}
}

func TestDiffRequest_MasksSecretsInURLAndHeaders(t *testing.T) {
	oldCfg, newCfg := baseConfig(), baseConfig()
	oldCfg["url"] = "https://api.example.com/x?api_key=oldsecretvalue"
	newCfg["url"] = "https://api.example.com/x?api_key=newsecretvalue"
	oldCfg["headers"] = []any{map[string]any{"key": "Authorization", "value": "Bearer oldtokenoldtoken", "enabled": true}}
	newCfg["headers"] = []any{map[string]any{"key": "Authorization", "value": "Bearer newtokennewtoken", "enabled": true}}

	changes := diffRequest(reqView("R", "", "rest", cfgJSON(t, oldCfg)), reqView("R", "", "rest", cfgJSON(t, newCfg)))
	encoded, _ := json.Marshal(changes)
	for _, secret := range []string{"oldsecretvalue", "newsecretvalue", "oldtokenoldtoken", "newtokennewtoken"} {
		if strings.Contains(string(encoded), secret) {
			t.Fatalf("secret %q leaked into the stored details: %s", secret, encoded)
		}
	}
	if c := findChange(t, changes, "url"); ptrStr(c.Old) != "https://api.example.com/x?api_key=ol…ue" {
		t.Fatalf("url: %+v", c)
	}
}

func TestDiffRequest_AuthTypeAndFields(t *testing.T) {
	oldCfg, newCfg := baseConfig(), baseConfig()
	oldCfg["auth"] = map[string]any{"type": "bearer", "bearer": map[string]any{"token": "old-bearer-token-12345"}}
	newCfg["auth"] = map[string]any{"type": "bearer", "bearer": map[string]any{"token": "new-bearer-token-67890"}}
	changes := diffRequest(reqView("R", "", "rest", cfgJSON(t, oldCfg)), reqView("R", "", "rest", cfgJSON(t, newCfg)))
	c := findChange(t, changes, "auth")
	if c.OldType != "" || c.NewType != "" {
		t.Fatalf("the auth type did not change: %+v", c)
	}
	if len(c.Items) != 1 || c.Items[0].Key != "token" || ptrStr(c.Items[0].Old) != "ol…45" || ptrStr(c.Items[0].New) != "ne…90" {
		t.Fatalf("token must be masked: %+v", c.Items)
	}

	// Switching type is reported with the old and new type, public fields stay readable, secrets masked.
	oldCfg["auth"] = map[string]any{"type": "none"}
	newCfg["auth"] = map[string]any{"type": "basic", "basic": map[string]any{"username": "alice", "password": "hunter2hunter2"}}
	changes = diffRequest(reqView("R", "", "rest", cfgJSON(t, oldCfg)), reqView("R", "", "rest", cfgJSON(t, newCfg)))
	c = findChange(t, changes, "auth")
	if c.OldType != "none" || c.NewType != "basic" {
		t.Fatalf("expected none -> basic, got %q -> %q", c.OldType, c.NewType)
	}
	byKey := map[string]domain.ActivityItemChange{}
	for _, it := range c.Items {
		byKey[it.Key] = it
	}
	if ptrStr(byKey["username"].New) != "alice" {
		t.Fatalf("the username is not a secret: %+v", byKey["username"])
	}
	if ptrStr(byKey["password"].New) != "hu…r2" {
		t.Fatalf("the password must be masked: %+v", byKey["password"])
	}
}

func TestDiffRequest_AuthLegacyAuthDataEqualsAuthObject(t *testing.T) {
	// The UI stores the same credential twice (authData and auth). That must not look like a change.
	a, b := baseConfig(), baseConfig()
	a["authType"] = "bearer"
	a["authData"] = map[string]any{"bearerToken": "token-value-12345"}
	b["authType"] = "bearer"
	b["auth"] = map[string]any{"type": "bearer", "bearer": map[string]any{"token": "token-value-12345"}}
	if changes := diffRequest(reqView("R", "", "rest", cfgJSON(t, a)), reqView("R", "", "rest", cfgJSON(t, b))); len(changes) != 0 {
		t.Fatalf("equivalent auth shapes must not differ: %v", fields(changes))
	}
}

func TestDiffRequest_BodyTextAndType(t *testing.T) {
	oldCfg, newCfg := baseConfig(), baseConfig()
	oldCfg["body"] = map[string]any{"type": "json", "json": `{"a":1}`}
	newCfg["body"] = map[string]any{"type": "json", "json": `{"a":2}`}
	changes := diffRequest(reqView("R", "", "rest", cfgJSON(t, oldCfg)), reqView("R", "", "rest", cfgJSON(t, newCfg)))
	c := findChange(t, changes, "body")
	if c.OldType != "json" || c.NewType != "json" || ptrStr(c.Old) != `{"a":1}` || ptrStr(c.New) != `{"a":2}` {
		t.Fatalf("unexpected body change: %+v", c)
	}

	// Only the type changed.
	newCfg["body"] = map[string]any{"type": "raw", "raw": `{"a":1}`}
	oldCfg["body"] = map[string]any{"type": "json", "json": `{"a":1}`}
	c = findChange(t, diffRequest(reqView("R", "", "rest", cfgJSON(t, oldCfg)), reqView("R", "", "rest", cfgJSON(t, newCfg))), "body")
	if c.OldType != "json" || c.NewType != "raw" || c.Old != nil || c.New != nil || c.Diff != "" {
		t.Fatalf("a type-only change carries no text: %+v", c)
	}
}

func TestDiffRequest_BodyLegacyFieldsStillCompare(t *testing.T) {
	oldCfg, newCfg := baseConfig(), baseConfig()
	oldCfg["bodyType"], oldCfg["bodyContent"], oldCfg["body"] = "json", `{"v":1}`, nil
	newCfg["bodyType"], newCfg["bodyContent"], newCfg["body"] = "json", `{"v":2}`, nil
	c := findChange(t, diffRequest(reqView("R", "", "rest", cfgJSON(t, oldCfg)), reqView("R", "", "rest", cfgJSON(t, newCfg))), "body")
	if ptrStr(c.Old) != `{"v":1}` || ptrStr(c.New) != `{"v":2}` {
		t.Fatalf("legacy body fields must be compared: %+v", c)
	}
}

func TestDiffRequest_BodyFormFieldsAreItems(t *testing.T) {
	oldCfg, newCfg := baseConfig(), baseConfig()
	oldCfg["body"] = map[string]any{"type": "form-data", "formData": []any{map[string]any{"key": "name", "value": "a", "enabled": true}}}
	newCfg["body"] = map[string]any{"type": "form-data", "formData": []any{
		map[string]any{"key": "name", "value": "b", "enabled": true},
		map[string]any{"key": "password", "value": "hunter2hunter2", "enabled": true},
	}}
	c := findChange(t, diffRequest(reqView("R", "", "rest", cfgJSON(t, oldCfg)), reqView("R", "", "rest", cfgJSON(t, newCfg))), "body")
	if ops(c.Items) != "changed:name,added:password" {
		t.Fatalf("unexpected body items: %+v", c.Items)
	}
	if ptrStr(c.Items[1].New) != "hu…r2" {
		t.Fatalf("a sensitive form field must be masked: %+v", c.Items[1])
	}
}

func TestDiffRequest_GraphQLBody(t *testing.T) {
	oldCfg, newCfg := baseConfig(), baseConfig()
	oldCfg["body"] = map[string]any{"type": "graphql", "graphql": map[string]any{"query": "{ me { id } }", "variables": ""}}
	newCfg["body"] = map[string]any{"type": "graphql", "graphql": map[string]any{"query": "{ me { id name } }", "variables": `{"x":1}`}}
	c := findChange(t, diffRequest(reqView("R", "", "graphql", cfgJSON(t, oldCfg)), reqView("R", "", "graphql", cfgJSON(t, newCfg))), "body")
	if !strings.Contains(ptrStr(c.New), "{ me { id name } }") || !strings.Contains(ptrStr(c.New), `{"x":1}`) {
		t.Fatalf("query and variables must both be part of the new body: %+v", c)
	}
}

func TestDiffRequest_LargeBodyUsesDiff(t *testing.T) {
	line := `  "field": "some reasonably long value to push the body over the threshold",` + "\n"
	big := "{\n" + strings.Repeat(line, 80) + "}"
	oldCfg, newCfg := baseConfig(), baseConfig()
	oldCfg["body"] = map[string]any{"type": "json", "json": big}
	newCfg["body"] = map[string]any{"type": "json", "json": strings.Replace(big, "some reasonably", "an UPDATED", 1)}

	c := findChange(t, diffRequest(reqView("R", "", "rest", cfgJSON(t, oldCfg)), reqView("R", "", "rest", cfgJSON(t, newCfg))), "body")
	if c.Old != nil || c.New != nil || !strings.Contains(c.Diff, "+") || !strings.Contains(c.Diff, "UPDATED") {
		t.Fatalf("expected a line diff for a large body: %+v", c)
	}
}

func TestDiffRequest_InvalidOrEmptyConfigIsTreatedAsEmpty(t *testing.T) {
	changes := diffRequest(reqView("R", "", "rest", ""), reqView("R", "", "rest", "not json"))
	if len(changes) != 0 {
		t.Fatalf("both sides are empty configs: %v", fields(changes))
	}
	changes = diffRequest(reqView("R", "", "rest", ""), reqView("R", "", "rest", cfgJSON(t, map[string]any{"method": "POST"})))
	if !hasChange(changes, "method") {
		t.Fatalf("expected a method change: %v", fields(changes))
	}
}

// ---------- folder and environment ----------

func TestDiffFolder(t *testing.T) {
	if got := diffFolder("A", "Root", "A", "Root"); len(got) != 0 {
		t.Fatalf("no change expected: %v", got)
	}
	changes := diffFolder("Old", "Root", "New", "Other")
	if len(changes) != 2 || changes[0].Field != "name" || changes[1].Field != "folder" {
		t.Fatalf("unexpected: %+v", changes)
	}
	if ptrStr(changes[1].Old) != "Root" || ptrStr(changes[1].New) != "Other" {
		t.Fatalf("folder change lost its parents: %+v", changes[1])
	}
}

func TestDiffEnvironment_VariablesAreAlwaysMasked(t *testing.T) {
	oldEnv := envView{Name: "Prod", Color: "#fff", Variables: []kvItem{kv("base_url", "https://prod.example.com"), kv("api_key", "old-key-1234567"), kv("flag", "on")}}
	newEnv := envView{Name: "Production", Color: "#000", Variables: []kvItem{kv("base_url", "https://prod2.example.com"), kv("flag", "on"), kv("db_pass", "p@ssw0rd-long-enough")}}

	changes := diffEnvironment(oldEnv, newEnv)
	if got := strings.Join(fields(changes), ","); got != "name,color,variables" {
		t.Fatalf("unexpected fields: %s", got)
	}
	vars := findChange(t, changes, "variables")
	if ops(vars.Items) != "changed:base_url,removed:api_key,added:db_pass" {
		t.Fatalf("unexpected variable changes: %s", ops(vars.Items))
	}
	encoded, _ := json.Marshal(changes)
	for _, secret := range []string{"https://prod.example.com", "https://prod2.example.com", "old-key-1234567", "p@ssw0rd-long-enough"} {
		if strings.Contains(string(encoded), secret) {
			t.Fatalf("variable value %q leaked: %s", secret, encoded)
		}
	}
	if ptrStr(vars.Items[0].Old) != "ht…om" {
		t.Fatalf("masked value expected, got %+v", vars.Items[0])
	}
}

func TestDiffEnvironment_UnchangedProducesNothing(t *testing.T) {
	env := envView{Name: "Prod", Color: "#fff", Variables: []kvItem{kv("a", "1"), kv("b", "2")}}
	if got := diffEnvironment(env, env); len(got) != 0 {
		t.Fatalf("unexpected: %+v", got)
	}
}

// ---------- size cap ----------

func TestEncodeDetails_NilAndSmallPassThrough(t *testing.T) {
	if encodeDetails(nil, 1000) != "" {
		t.Fatal("nil details encode to an empty string")
	}
	d := &domain.ActivityDetails{Changes: []domain.ActivityChange{*valueChange("name", "a", "b")}}
	out := encodeDetails(d, 1000)
	var back domain.ActivityDetails
	if err := json.Unmarshal([]byte(out), &back); err != nil || len(back.Changes) != 1 || ptrStr(back.Changes[0].New) != "b" {
		t.Fatalf("round trip failed: %q err=%v", out, err)
	}
}

func TestEncodeDetails_TruncatesLargestChangesFirstUntilItFits(t *testing.T) {
	huge := strings.Repeat("x", 3000)
	d := &domain.ActivityDetails{Changes: []domain.ActivityChange{
		{Field: "name", Old: strPtr("a"), New: strPtr("b")},
		{Field: "body", OldType: "json", NewType: "json", Old: strPtr(huge), New: strPtr(huge + "y")},
		{Field: "pre_request_script", Old: strPtr(huge[:1500]), New: strPtr(huge[:1500] + "z")},
	}}
	out := encodeDetails(d, 2000)
	if len(out) > 2000 {
		t.Fatalf("output must fit the cap, got %d bytes", len(out))
	}
	var back domain.ActivityDetails
	if err := json.Unmarshal([]byte(out), &back); err != nil {
		t.Fatalf("output must stay valid JSON: %v", err)
	}
	byField := map[string]domain.ActivityChange{}
	for _, c := range back.Changes {
		byField[c.Field] = c
	}
	if !byField["body"].Truncated || byField["body"].Old != nil || byField["body"].NewType != "json" {
		t.Fatalf("the largest change must be replaced by a truncated marker that keeps its types: %+v", byField["body"])
	}
	if byField["name"].Truncated || ptrStr(byField["name"].New) != "b" {
		t.Fatalf("small changes must survive: %+v", byField["name"])
	}
	if len(d.Changes[1].Items) != 0 || d.Changes[1].Old == nil {
		t.Fatal("the caller's details must not be modified")
	}
}

func TestEncodeDetails_FitsEncryptedUnderServerLimit(t *testing.T) {
	// Encrypted details are base64, so the plain cap must leave room under the server's 64 KB limit.
	if domain.MaxActivityDetailsPlainBytes*4/3+64 >= domain.MaxActivityDetailsBytes {
		t.Fatalf("plain cap %d is too large for the %d byte server limit", domain.MaxActivityDetailsPlainBytes, domain.MaxActivityDetailsBytes)
	}
}
