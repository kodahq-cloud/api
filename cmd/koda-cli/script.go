package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
)

type ScriptTestResult struct {
	Name   string `json:"name"`
	Passed bool   `json:"passed"`
	Error  string `json:"error,omitempty"`
}

type ScriptResponseCtx struct {
	Status  int
	Body    string
	Headers map[string]string
	TimeMs  int64
}

var (
	reEnvSet = regexp.MustCompile(`(?:ka|pm)\.(?:environment|variables)\.set\(\s*['"]([^'"]+)['"]\s*,\s*(['"][^'"]*['"]|[^)]+)\)`)
	reHdrAdd = regexp.MustCompile(`(?:ka|pm)\.request\.headers\.(?:add|upsert)\(\s*\{\s*key\s*:\s*['"]([^'"]+)['"]\s*,\s*value\s*:\s*['"]([^'"]*)['"]\s*\}\s*\)`)
	reTest   = regexp.MustCompile(`(?s)(?:ka|pm)\.test\(\s*['"]([^'"]+)['"]\s*,\s*(?:function\s*\(\)|\(\)\s*=>)\s*\{(.*?)\}\s*\)`)
	reStatus = regexp.MustCompile(`(?:ka|pm)\.response\.to\.have\.status\(\s*(\d+)\s*\)`)
	reExpect = regexp.MustCompile(`(?:ka|pm)\.expect\(([^)]+)\)\.to\.(not\.)?(equal|eql|include|contain|above|below)\(([^)]+)\)`)
)

func evalPreRequestScript(script string, vars map[string]string, headers map[string]string) {
	if strings.TrimSpace(script) == "" {
		return
	}
	for _, m := range reEnvSet.FindAllStringSubmatch(script, -1) {
		key := strings.TrimSpace(m[1])
		val := strings.TrimSpace(m[2])
		val = strings.Trim(val, `"'`)
		vars[key] = substituteVars(val, vars)
	}
	for _, m := range reHdrAdd.FindAllStringSubmatch(script, -1) {
		k := strings.TrimSpace(m[1])
		v := substituteVars(m[2], vars)
		headers[k] = v
	}
}

func evalTestScript(script string, resp ScriptResponseCtx, vars map[string]string) []ScriptTestResult {
	if strings.TrimSpace(script) == "" {
		return nil
	}
	// Apply any environment.set calls in test script (e.g. token chaining)
	for _, m := range reEnvSet.FindAllStringSubmatch(script, -1) {
		key := strings.TrimSpace(m[1])
		val := strings.TrimSpace(m[2])
		if strings.Contains(val, "jsonData.") || strings.Contains(val, "response.json()") {
			if resolved := resolveJSONExpr(val, resp.Body); resolved != "" {
				vars[key] = resolved
				continue
			}
		}
		vars[key] = substituteVars(strings.Trim(val, `"'`), vars)
	}

	var results []ScriptTestResult
	for _, m := range reTest.FindAllStringSubmatch(script, -1) {
		testName := m[1]
		body := m[2]
		res := ScriptTestResult{Name: testName, Passed: true}

		for _, sm := range reStatus.FindAllStringSubmatch(body, -1) {
			expected, _ := strconv.Atoi(sm[1])
			if resp.Status != expected {
				res.Passed = false
				res.Error = fmt.Sprintf("expected status %d, got %d", expected, resp.Status)
				break
			}
		}

		if res.Passed {
			for _, em := range reExpect.FindAllStringSubmatch(body, -1) {
				lhsExpr := strings.TrimSpace(em[1])
				negated := em[2] != ""
				op := em[3]
				rhsExpr := strings.TrimSpace(em[4])

				lhsVal := evalExpr(lhsExpr, resp, vars)
				rhsVal := evalExpr(rhsExpr, resp, vars)
				ok := compareValues(lhsVal, rhsVal, op)
				if negated {
					ok = !ok
				}
				if !ok {
					res.Passed = false
					res.Error = fmt.Sprintf("assertion failed: expect(%v).to.%s%s(%v)", lhsVal, em[2], op, rhsVal)
					break
				}
			}
		}
		results = append(results, res)
	}
	return results
}

func resolveJSONExpr(expr string, body string) string {
	var parsed any
	if err := json.Unmarshal([]byte(body), &parsed); err != nil {
		return ""
	}
	// Support jsonData.a.b or ka.response.json().a.b
	clean := strings.TrimSpace(expr)
	if idx := strings.Index(clean, "json()."); idx >= 0 {
		clean = clean[idx+len("json()."):]
	} else if idx := strings.Index(clean, "jsonData."); idx >= 0 {
		clean = clean[idx+len("jsonData."):]
	} else {
		return ""
	}
	cur := parsed
	for _, part := range strings.Split(clean, ".") {
		part = strings.TrimSpace(part)
		m, ok := cur.(map[string]any)
		if !ok {
			return ""
		}
		cur, ok = m[part]
		if !ok {
			return ""
		}
	}
	if cur == nil {
		return ""
	}
	return fmt.Sprintf("%v", cur)
}

func evalExpr(expr string, resp ScriptResponseCtx, vars map[string]string) any {
	e := strings.TrimSpace(expr)
	if (strings.HasPrefix(e, `"`) && strings.HasSuffix(e, `"`)) || (strings.HasPrefix(e, `'`) && strings.HasSuffix(e, `'`)) {
		return e[1 : len(e)-1]
	}
	if e == "true" {
		return true
	}
	if e == "false" {
		return false
	}
	if n, err := strconv.ParseFloat(e, 64); err == nil {
		return n
	}
	if strings.HasSuffix(e, ".response.code") || strings.HasSuffix(e, ".response.status") {
		return float64(resp.Status)
	}
	if strings.HasSuffix(e, ".response.responseTime") {
		return float64(resp.TimeMs)
	}
	if strings.Contains(e, ".response.text()") {
		return resp.Body
	}
	if strings.Contains(e, "jsonData.") || strings.Contains(e, ".response.json().") {
		v := resolveJSONExpr(e, resp.Body)
		if n, err := strconv.ParseFloat(v, 64); err == nil {
			return n
		}
		if v == "true" {
			return true
		}
		if v == "false" {
			return false
		}
		return v
	}
	if strings.HasPrefix(e, "ka.environment.get(") || strings.HasPrefix(e, "pm.environment.get(") {
		k := strings.Trim(strings.TrimSuffix(strings.SplitN(e, "(", 2)[1], ")"), `"' `)
		return vars[k]
	}
	return e
}

func compareValues(lhs, rhs any, op string) bool {
	switch op {
	case "equal", "eql":
		return fmt.Sprintf("%v", lhs) == fmt.Sprintf("%v", rhs)
	case "include", "contain":
		return strings.Contains(fmt.Sprintf("%v", lhs), fmt.Sprintf("%v", rhs))
	case "above":
		lf, lok := toFloat(lhs)
		rf, rok := toFloat(rhs)
		return lok && rok && lf > rf
	case "below":
		lf, lok := toFloat(lhs)
		rf, rok := toFloat(rhs)
		return lok && rok && lf < rf
	default:
		return false
	}
}

func toFloat(v any) (float64, bool) {
	switch t := v.(type) {
	case float64:
		return t, true
	case int:
		return float64(t), true
	case string:
		f, err := strconv.ParseFloat(t, 64)
		return f, err == nil
	default:
		return 0, false
	}
}

func applyHeaderMap(req *http.Request, hdrs map[string]string, vars map[string]string) {
	for k, v := range hdrs {
		req.Header.Set(substituteVars(k, vars), substituteVars(v, vars))
	}
}
