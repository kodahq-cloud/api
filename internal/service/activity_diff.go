package service

import (
	"encoding/json"
	"fmt"
	"regexp"
	"sort"
	"strings"

	"github.com/kodahq-cloud/api/internal/domain"
)

// This file turns "what was saved" into "what changed". Everything here is pure (no I/O, no encryption)
// so it can be tested exhaustively. Secret values are masked here, before anything is stored.

// ---------- masking ----------

var variableRef = regexp.MustCompile(`^\{\{[^{}]+\}\}$`)

var authSchemes = []string{"bearer ", "basic ", "token ", "digest ", "apikey ", "oauth "}

var sensitiveExactKeys = map[string]struct{}{
	"authorization":       {},
	"proxy-authorization": {},
	"cookie":              {},
	"set-cookie":          {},
}

var sensitiveKeyParts = []string{"token", "secret", "password", "passwd", "api-key", "api_key", "apikey", "session", "auth"}

// isSensitiveKey reports whether a header, parameter or query name usually carries a credential.
func isSensitiveKey(key string) bool {
	k := strings.ToLower(strings.TrimSpace(key))
	if k == "" {
		return false
	}
	if _, ok := sensitiveExactKeys[k]; ok {
		return true
	}
	for _, part := range sensitiveKeyParts {
		if strings.Contains(k, part) {
			return true
		}
	}
	return false
}

// maskSecret hides most of a secret: "Bearer eyJhbGciOiJIUzI1NiJ9" becomes "Bearer ey…J9".
// Variable references ({{token}}) and an auth scheme word (Bearer, Basic...) stay visible; short values become "••••".
func maskSecret(v string) string {
	if v == "" {
		return ""
	}
	if variableRef.MatchString(strings.TrimSpace(v)) {
		return v
	}
	prefix, rest := "", v
	lower := strings.ToLower(v)
	for _, scheme := range authSchemes {
		if strings.HasPrefix(lower, scheme) {
			prefix, rest = v[:len(scheme)], v[len(scheme):]
			break
		}
	}
	if rest == "" || variableRef.MatchString(strings.TrimSpace(rest)) {
		return v
	}
	runes := []rune(rest)
	if len(runes) >= 8 {
		return prefix + string(runes[:2]) + "…" + string(runes[len(runes)-2:])
	}
	return prefix + "••••"
}

// maskURL masks the values of sensitive query parameters inside a URL, leaving the rest untouched.
func maskURL(u string) string {
	q := strings.IndexByte(u, '?')
	if q < 0 {
		return u
	}
	fragment := ""
	query := u[q+1:]
	if h := strings.IndexByte(query, '#'); h >= 0 {
		fragment, query = query[h:], query[:h]
	}
	pairs := strings.Split(query, "&")
	for i, pair := range pairs {
		eq := strings.IndexByte(pair, '=')
		if eq < 0 {
			continue
		}
		if key, val := pair[:eq], pair[eq+1:]; isSensitiveKey(key) && val != "" {
			pairs[i] = key + "=" + maskSecret(val)
		}
	}
	return u[:q+1] + strings.Join(pairs, "&") + fragment
}

// ---------- line diff ----------

const (
	diffContextLines = 3
	diffMaxCells     = 4_000_000
)

type diffOp struct {
	kind byte // ' ' equal, '-' removed, '+' added
	text string
}

func splitLines(s string) []string {
	if s == "" {
		return nil
	}
	return strings.Split(strings.ReplaceAll(s, "\r\n", "\n"), "\n")
}

// lineDiff returns a unified diff (with 3 lines of context) between two texts.
// ok is false when the inputs are too large to diff, in which case the caller should only record that the text changed.
func lineDiff(oldText, newText string) (diff string, ok bool) {
	a, b := splitLines(oldText), splitLines(newText)

	prefix := 0
	for prefix < len(a) && prefix < len(b) && a[prefix] == b[prefix] {
		prefix++
	}
	suffix := 0
	for suffix < len(a)-prefix && suffix < len(b)-prefix && a[len(a)-1-suffix] == b[len(b)-1-suffix] {
		suffix++
	}
	am, bm := a[prefix:len(a)-suffix], b[prefix:len(b)-suffix]
	n, m := len(am), len(bm)
	if (n+1)*(m+1) > diffMaxCells {
		return "", false
	}

	// dp[i][j] is the length of the longest common subsequence of am[i:] and bm[j:].
	dp := make([][]int32, n+1)
	for i := range dp {
		dp[i] = make([]int32, m+1)
	}
	for i := n - 1; i >= 0; i-- {
		for j := m - 1; j >= 0; j-- {
			if am[i] == bm[j] {
				dp[i][j] = dp[i+1][j+1] + 1
			} else if dp[i+1][j] >= dp[i][j+1] {
				dp[i][j] = dp[i+1][j]
			} else {
				dp[i][j] = dp[i][j+1]
			}
		}
	}

	ops := make([]diffOp, 0, len(a)+len(b))
	for _, l := range a[:prefix] {
		ops = append(ops, diffOp{' ', l})
	}
	i, j := 0, 0
	for i < n && j < m {
		switch {
		case am[i] == bm[j]:
			ops = append(ops, diffOp{' ', am[i]})
			i++
			j++
		case dp[i+1][j] >= dp[i][j+1]:
			ops = append(ops, diffOp{'-', am[i]})
			i++
		default:
			ops = append(ops, diffOp{'+', bm[j]})
			j++
		}
	}
	for ; i < n; i++ {
		ops = append(ops, diffOp{'-', am[i]})
	}
	for ; j < m; j++ {
		ops = append(ops, diffOp{'+', bm[j]})
	}
	for _, l := range a[len(a)-suffix:] {
		ops = append(ops, diffOp{' ', l})
	}

	return formatUnifiedDiff(ops), true
}

func formatUnifiedDiff(ops []diffOp) string {
	// Line numbers consumed before each op.
	oldBefore := make([]int, len(ops)+1)
	newBefore := make([]int, len(ops)+1)
	var changed []int
	for k, op := range ops {
		oldBefore[k+1], newBefore[k+1] = oldBefore[k], newBefore[k]
		if op.kind != '+' {
			oldBefore[k+1]++
		}
		if op.kind != '-' {
			newBefore[k+1]++
		}
		if op.kind != ' ' {
			changed = append(changed, k)
		}
	}
	if len(changed) == 0 {
		return ""
	}

	var sb strings.Builder
	for g := 0; g < len(changed); {
		start, end := changed[g], changed[g]
		g++
		for g < len(changed) && changed[g]-end <= 2*diffContextLines {
			end = changed[g]
			g++
		}
		lo, hi := max(0, start-diffContextLines), min(len(ops)-1, end+diffContextLines)

		oldCount, newCount := oldBefore[hi+1]-oldBefore[lo], newBefore[hi+1]-newBefore[lo]
		oldStart, newStart := oldBefore[lo]+1, newBefore[lo]+1
		if oldCount == 0 {
			oldStart = oldBefore[lo]
		}
		if newCount == 0 {
			newStart = newBefore[lo]
		}
		fmt.Fprintf(&sb, "@@ -%d,%d +%d,%d @@\n", oldStart, oldCount, newStart, newCount)
		for _, op := range ops[lo : hi+1] {
			sb.WriteByte(op.kind)
			sb.WriteString(op.text)
			sb.WriteByte('\n')
		}
	}
	return strings.TrimRight(sb.String(), "\n")
}

// ---------- field changes ----------

func strPtr(s string) *string { return &s }
func boolPtr(b bool) *bool    { return &b }

// valueChange records a change of a short field as old/new. It returns nil when nothing changed.
func valueChange(field, oldV, newV string) *domain.ActivityChange {
	if oldV == newV {
		return nil
	}
	return &domain.ActivityChange{Field: field, Old: strPtr(oldV), New: strPtr(newV)}
}

// textChange records a change of free text. Short text is stored as old/new; text over the large-text
// threshold is stored as a line diff, so repeated saves of a big body do not store two full copies.
// mask is applied to the stored values (never to the comparison); it may be nil.
func textChange(field, oldV, newV string, mask func(string) string) *domain.ActivityChange {
	if oldV == newV {
		return nil
	}
	if mask != nil {
		oldV, newV = mask(oldV), mask(newV)
	}
	return fillText(&domain.ActivityChange{Field: field}, oldV, newV)
}

func fillText(c *domain.ActivityChange, oldV, newV string) *domain.ActivityChange {
	if len(oldV) > domain.LargeTextThreshold || len(newV) > domain.LargeTextThreshold {
		if diff, ok := lineDiff(oldV, newV); ok && diff != "" {
			c.Diff = diff
		} else {
			c.Truncated = true
		}
		return c
	}
	c.Old, c.New = strPtr(oldV), strPtr(newV)
	return c
}

// ---------- list items (headers, params, variables, auth fields, form fields) ----------

type kvItem struct {
	Key     string
	Value   string
	Enabled bool
}

func (i kvItem) blank() bool { return i.Key == "" && i.Value == "" }

type itemOptions struct {
	// matchKey normalizes a key for matching (e.g. lower-casing for headers); nil keeps it as is.
	matchKey func(string) string
	// maskValue returns the value as it will be stored; nil stores it as is.
	maskValue func(key, value string) string
}

// diffItems compares two lists key by key. Duplicate keys are matched by order of appearance.
// Blank placeholder rows are ignored on both sides.
func diffItems(oldItems, newItems []kvItem, opt itemOptions) []domain.ActivityItemChange {
	norm := func(k string) string {
		if opt.matchKey != nil {
			return opt.matchKey(k)
		}
		return k
	}
	mask := func(k, v string) string {
		if opt.maskValue != nil {
			return opt.maskValue(k, v)
		}
		return v
	}

	group := func(items []kvItem) map[string][]kvItem {
		g := make(map[string][]kvItem)
		for _, it := range items {
			if it.blank() {
				continue
			}
			g[norm(it.Key)] = append(g[norm(it.Key)], it)
		}
		return g
	}
	oldG, newG := group(oldItems), group(newItems)

	var changes []domain.ActivityItemChange
	seen := make(map[string]int)
	for _, o := range oldItems {
		if o.blank() {
			continue
		}
		k := norm(o.Key)
		idx := seen[k]
		seen[k]++

		if idx >= len(newG[k]) {
			changes = append(changes, domain.ActivityItemChange{Op: "removed", Key: o.Key, Old: strPtr(mask(o.Key, o.Value))})
			continue
		}
		n := newG[k][idx]
		valueChanged := o.Value != n.Value
		enabledChanged := o.Enabled != n.Enabled
		if !valueChanged && !enabledChanged {
			continue
		}
		c := domain.ActivityItemChange{Op: "changed", Key: n.Key}
		if valueChanged {
			c.Old, c.New = strPtr(mask(n.Key, o.Value)), strPtr(mask(n.Key, n.Value))
		}
		if enabledChanged {
			c.OldEnabled, c.NewEnabled = boolPtr(o.Enabled), boolPtr(n.Enabled)
		}
		changes = append(changes, c)
	}

	seenNew := make(map[string]int)
	for _, n := range newItems {
		if n.blank() {
			continue
		}
		k := norm(n.Key)
		idx := seenNew[k]
		seenNew[k]++
		if idx >= len(oldG[k]) {
			changes = append(changes, domain.ActivityItemChange{Op: "added", Key: n.Key, New: strPtr(mask(n.Key, n.Value))})
		}
	}
	return changes
}

func itemsChange(field string, oldItems, newItems []kvItem, opt itemOptions) *domain.ActivityChange {
	items := diffItems(oldItems, newItems, opt)
	if len(items) == 0 {
		return nil
	}
	return &domain.ActivityChange{Field: field, Items: items}
}

func maskIfSensitiveKey(key, value string) string {
	if isSensitiveKey(key) {
		return maskSecret(value)
	}
	return value
}

var (
	// headers are case-insensitive; params and variables are not.
	headerItemOptions = itemOptions{matchKey: strings.ToLower, maskValue: maskIfSensitiveKey}
	paramItemOptions  = itemOptions{maskValue: maskIfSensitiveKey}
	// every environment variable value is treated as a secret.
	variableItemOptions = itemOptions{maskValue: func(_, v string) string { return maskSecret(v) }}
)

// ---------- request config parsing ----------

func parseConfig(raw string) map[string]any {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return map[string]any{}
	}
	var m map[string]any
	if err := json.Unmarshal([]byte(raw), &m); err != nil || m == nil {
		return map[string]any{}
	}
	return m
}

func asMap(v any) map[string]any {
	m, _ := v.(map[string]any)
	return m
}

func asString(v any) string {
	switch t := v.(type) {
	case nil:
		return ""
	case string:
		return t
	case bool:
		if t {
			return "true"
		}
		return "false"
	case float64:
		return fmt.Sprintf("%v", t)
	default:
		b, _ := json.Marshal(t)
		return string(b)
	}
}

func firstString(m map[string]any, keys ...string) string {
	for _, k := range keys {
		if s := asString(m[k]); s != "" {
			return s
		}
	}
	return ""
}

func parseItems(v any) []kvItem {
	list, _ := v.([]any)
	items := make([]kvItem, 0, len(list))
	for _, e := range list {
		m := asMap(e)
		if m == nil {
			continue
		}
		it := kvItem{Key: asString(m["key"]), Value: asString(m["value"]), Enabled: true}
		if en, ok := m["enabled"].(bool); ok {
			it.Enabled = en
		}
		if asString(m["type"]) == "file" {
			it.Value = "[file] " + firstString(m, "fileName", "value")
		}
		items = append(items, it)
	}
	return items
}

// publicAuthKeys are auth fields that identify the credential type or endpoint but are not secrets themselves.
var publicAuthKeys = map[string]struct{}{
	"username": {}, "apiKey": {}, "addTo": {}, "grantType": {}, "headerPrefix": {}, "authUrl": {}, "tokenUrl": {},
	"clientId": {}, "scope": {}, "state": {}, "pkce": {}, "codeChallengeMethod": {},
}

func isPublicAuthKey(path string) bool {
	last := path
	if i := strings.LastIndexByte(path, '.'); i >= 0 {
		last = path[i+1:]
	}
	_, ok := publicAuthKeys[last]
	return ok
}

// flattenAuth collapses the two auth representations the UI stores (auth and authData) into one
// map of normalized keys, so the same credential is not reported twice.
func flattenAuth(cfg map[string]any) (authType string, fields map[string]string) {
	fields = make(map[string]string)
	auth := asMap(cfg["auth"])
	authData := asMap(cfg["authData"])

	authType = firstString(auth, "type")
	if authType == "" {
		authType = asString(cfg["authType"])
	}

	// authData first (legacy shape), then auth overrides it.
	legacy := map[string]string{
		"bearerToken": "token", "username": "username", "password": "password",
		"apiKeyName": "apiKey", "apiKeyValue": "apiValue", "apiKeyAddTo": "addTo",
	}
	for src, dst := range legacy {
		if v := asString(authData[src]); v != "" {
			fields[dst] = v
		}
	}

	var walk func(prefix string, m map[string]any)
	walk = func(prefix string, m map[string]any) {
		for k, v := range m {
			path := k
			if prefix != "" {
				path = prefix + "." + k
			}
			if prefix == "" && k == "type" {
				continue
			}
			if sub := asMap(v); sub != nil {
				walk(path, sub)
				continue
			}
			s := asString(v)
			if s == "" {
				continue
			}
			switch path {
			case "bearer.token":
				path = "token"
			case "basic.username":
				path = "username"
			case "basic.password":
				path = "password"
			}
			fields[path] = s
		}
	}
	walk("", auth)
	return authType, fields
}

func authChange(oldCfg, newCfg map[string]any) *domain.ActivityChange {
	oldType, oldFields := flattenAuth(oldCfg)
	newType, newFields := flattenAuth(newCfg)

	toItems := func(f map[string]string) []kvItem {
		keys := make([]string, 0, len(f))
		for k := range f {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		items := make([]kvItem, 0, len(keys))
		for _, k := range keys {
			items = append(items, kvItem{Key: k, Value: f[k], Enabled: true})
		}
		return items
	}
	items := diffItems(toItems(oldFields), toItems(newFields), itemOptions{maskValue: func(key, v string) string {
		if isPublicAuthKey(key) {
			return v
		}
		return maskSecret(v)
	}})

	typeChanged := oldType != newType
	if !typeChanged && len(items) == 0 {
		return nil
	}
	c := &domain.ActivityChange{Field: "auth", Items: items}
	if typeChanged {
		c.OldType, c.NewType = oldType, newType
	}
	return c
}

type bodyView struct {
	Type     string
	Text     string
	Items    []kvItem
	ItemBody bool
}

func bodyOf(cfg map[string]any) bodyView {
	body := asMap(cfg["body"])
	typ := firstString(body, "type")
	if typ == "" {
		typ = asString(cfg["bodyType"])
	}
	if typ == "" {
		typ = "none"
	}
	v := bodyView{Type: typ}
	switch typ {
	case "none":
	case "form-data":
		v.ItemBody, v.Items = true, parseItems(body["formData"])
	case "x-www-form-urlencoded":
		v.ItemBody = true
		if _, ok := body["urlEncoded"]; ok {
			v.Items = parseItems(body["urlEncoded"])
		} else {
			v.Items = parseItems(body["urlencoded"])
		}
	case "graphql":
		gql := asMap(body["graphql"])
		query := firstString(gql, "query")
		if query == "" {
			query = asString(body["graphqlQuery"])
		}
		vars := firstString(gql, "variables")
		if vars == "" {
			vars = asString(body["graphqlVariables"])
		}
		v.Text = query
		if vars != "" {
			v.Text += "\n\n// variables\n" + vars
		}
	case "binary":
		v.Text = firstString(asMap(body["binary"]), "fileName")
	case "json":
		v.Text = firstString(body, "json", "raw")
		if v.Text == "" {
			v.Text = asString(cfg["bodyContent"])
		}
	default: // raw, xml, ...
		v.Text = firstString(body, "raw", "json")
		if v.Text == "" {
			v.Text = asString(cfg["bodyContent"])
		}
	}
	return v
}

func bodyChange(oldCfg, newCfg map[string]any) *domain.ActivityChange {
	o, n := bodyOf(oldCfg), bodyOf(newCfg)
	typeChanged := o.Type != n.Type

	c := &domain.ActivityChange{Field: "body", OldType: o.Type, NewType: n.Type}
	if o.ItemBody || n.ItemBody {
		c.Items = diffItems(o.Items, n.Items, paramItemOptions)
		if len(c.Items) == 0 && !typeChanged {
			return nil
		}
		return c
	}
	if o.Text == n.Text {
		if !typeChanged {
			return nil
		}
		return c
	}
	return fillText(c, o.Text, n.Text)
}

type requestView struct {
	Name, Folder, Protocol string
	Config                 map[string]any
}

func buildRequestView(name, folderName, protocol, configJSON string) requestView {
	cfg := parseConfig(configJSON)
	if p := firstString(cfg, "protocol"); p != "" {
		protocol = p
	}
	return requestView{Name: name, Folder: folderName, Protocol: protocol, Config: cfg}
}

// diffRequest lists what changed between two versions of a request (names and config already decrypted).
func diffRequest(oldV, newV requestView) []domain.ActivityChange {
	var changes []domain.ActivityChange
	add := func(c *domain.ActivityChange) {
		if c != nil {
			changes = append(changes, *c)
		}
	}

	add(valueChange("name", oldV.Name, newV.Name))
	add(valueChange("folder", oldV.Folder, newV.Folder))
	add(valueChange("protocol", oldV.Protocol, newV.Protocol))
	add(valueChange("method", firstString(oldV.Config, "method"), firstString(newV.Config, "method")))

	oldURL, newURL := firstString(oldV.Config, "url"), firstString(newV.Config, "url")
	add(textChange("url", oldURL, newURL, maskURL))

	add(itemsChange("params", parseItems(oldV.Config["params"]), parseItems(newV.Config["params"]), paramItemOptions))
	add(itemsChange("path_params", parseItems(oldV.Config["pathParams"]), parseItems(newV.Config["pathParams"]), paramItemOptions))
	add(itemsChange("headers", parseItems(oldV.Config["headers"]), parseItems(newV.Config["headers"]), headerItemOptions))
	add(authChange(oldV.Config, newV.Config))
	add(bodyChange(oldV.Config, newV.Config))
	add(textChange("pre_request_script", firstString(oldV.Config, "preRequestScript"), firstString(newV.Config, "preRequestScript"), nil))
	add(textChange("test_script", firstString(oldV.Config, "testScript"), firstString(newV.Config, "testScript"), nil))
	return changes
}

// diffFolder lists what changed for a folder. Only the name and the parent folder count: sort order is ignored.
func diffFolder(oldName, oldParent, newName, newParent string) []domain.ActivityChange {
	var changes []domain.ActivityChange
	if c := valueChange("name", oldName, newName); c != nil {
		changes = append(changes, *c)
	}
	if c := valueChange("folder", oldParent, newParent); c != nil {
		changes = append(changes, *c)
	}
	return changes
}

type envView struct {
	Name, Color string
	Variables   []kvItem
}

// diffEnvironment lists what changed for an environment. Variable values are always masked.
func diffEnvironment(oldV, newV envView) []domain.ActivityChange {
	var changes []domain.ActivityChange
	if c := valueChange("name", oldV.Name, newV.Name); c != nil {
		changes = append(changes, *c)
	}
	if c := valueChange("color", oldV.Color, newV.Color); c != nil {
		changes = append(changes, *c)
	}
	if c := itemsChange("variables", oldV.Variables, newV.Variables, variableItemOptions); c != nil {
		changes = append(changes, *c)
	}
	return changes
}

// ---------- size cap ----------

// encodeDetails marshals activity details and, when the result is larger than the cap, replaces the largest
// changes with a "truncated" marker until it fits. The UI shows such fields as "changed" without values.
func encodeDetails(d *domain.ActivityDetails, maxBytes int) string {
	if d == nil {
		return ""
	}
	cp := *d
	cp.Changes = append([]domain.ActivityChange(nil), d.Changes...)

	for {
		b, err := json.Marshal(cp)
		if err != nil {
			return ""
		}
		if len(b) <= maxBytes {
			return string(b)
		}
		biggest, biggestSize := -1, 0
		for i, c := range cp.Changes {
			if c.Truncated && c.Old == nil && c.New == nil && len(c.Items) == 0 && c.Diff == "" {
				continue
			}
			cb, _ := json.Marshal(c)
			if len(cb) > biggestSize {
				biggest, biggestSize = i, len(cb)
			}
		}
		if biggest < 0 {
			return string(b) // nothing left to shrink
		}
		cp.Changes[biggest] = domain.ActivityChange{
			Field: cp.Changes[biggest].Field, OldType: cp.Changes[biggest].OldType, NewType: cp.Changes[biggest].NewType, Truncated: true,
		}
	}
}
