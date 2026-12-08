package main

import (
	"crypto/tls"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"regexp"
	"strings"
	"time"
)

type CLIRunOptions struct {
	CollectionPath string
	EnvPath        string
	Iterations     int
	DelayMs        int
	TimeoutMs      int
	Insecure       bool
	Bail           bool
}

type CLIRequestSpec struct {
	Name    string
	Method  string
	URL     string
	Headers map[string]string
	Body    string
}

type CLIResult struct {
	Iteration int    `json:"iteration"`
	Name      string `json:"name"`
	Method    string `json:"method"`
	URL       string `json:"url"`
	Status    int    `json:"status"`
	TimeMs    int64  `json:"time_ms"`
	Passed    bool   `json:"passed"`
	Error     string `json:"error,omitempty"`
}

type CLISummary struct {
	CollectionName string      `json:"collection_name"`
	Total          int         `json:"total"`
	Passed         int         `json:"passed"`
	Failed         int         `json:"failed"`
	DurationMs     int64       `json:"duration_ms"`
	Results        []CLIResult `json:"results"`
}

var envVarRe = regexp.MustCompile(`\{\{([^}]+)\}\}`)

func substituteVars(input string, vars map[string]string) string {
	if len(vars) == 0 || !strings.Contains(input, "{{") {
		return input
	}
	return envVarRe.ReplaceAllStringFunc(input, func(match string) string {
		key := strings.TrimSpace(match[2 : len(match)-2])
		if val, ok := vars[key]; ok {
			return val
		}
		return match
	})
}

func loadEnvironmentVars(path string) (map[string]string, error) {
	vars := make(map[string]string)
	if strings.TrimSpace(path) == "" {
		return vars, nil
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var doc map[string]any
	if err := json.Unmarshal(raw, &doc); err != nil {
		return nil, err
	}
	// Postman env: values: [{key, value, enabled}]
	if vals, ok := doc["values"].([]any); ok {
		for _, item := range vals {
			if m, ok := item.(map[string]any); ok {
				if enabled, ok := m["enabled"].(bool); ok && !enabled {
					continue
				}
				if k, ok := m["key"].(string); ok && k != "" {
					vars[k] = fmt.Sprintf("%v", m["value"])
				}
			}
		}
	}
	// Koda env: variables: [{key, value, enabled}]
	if vals, ok := doc["variables"].([]any); ok {
		for _, item := range vals {
			if m, ok := item.(map[string]any); ok {
				if enabled, ok := m["enabled"].(bool); ok && !enabled {
					continue
				}
				if k, ok := m["key"].(string); ok && k != "" {
					vars[k] = fmt.Sprintf("%v", m["value"])
				}
			}
		}
	}
	return vars, nil
}

func loadCollectionRequests(path string) (string, []CLIRequestSpec, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return "", nil, err
	}
	var doc map[string]any
	if err := json.Unmarshal(raw, &doc); err != nil {
		return "", nil, err
	}

	// Koda API format
	if reqsRaw, ok := doc["requests"].([]any); ok {
		colName := "Koda Collection"
		if proj, ok := doc["project"].(map[string]any); ok {
			if n, ok := proj["name"].(string); ok && n != "" {
				colName = n
			}
		}
		var specs []CLIRequestSpec
		for _, r := range reqsRaw {
			m, ok := r.(map[string]any)
			if !ok {
				continue
			}
			proto, _ := m["protocol"].(string)
			if proto != "" && proto != "rest" && proto != "graphql" {
				continue
			}
			hdrs := make(map[string]string)
			if hList, ok := m["headers"].([]any); ok {
				for _, h := range hList {
					if hm, ok := h.(map[string]any); ok {
						if en, ok := hm["enabled"].(bool); ok && !en {
							continue
						}
						if k, _ := hm["key"].(string); k != "" {
							v, _ := hm["value"].(string)
							hdrs[k] = v
						}
					}
				}
			}
			name, _ := m["name"].(string)
			method, _ := m["method"].(string)
			rawURL, _ := m["url"].(string)
			body, _ := m["bodyContent"].(string)
			if body == "" {
				if bObj, ok := m["body"].(map[string]any); ok {
					if j, ok := bObj["json"].(string); ok && j != "" {
						body = j
					} else if rw, ok := bObj["raw"].(string); ok && rw != "" {
						body = rw
					}
				}
			}
			specs = append(specs, CLIRequestSpec{
				Name:    name,
				Method:  method,
				URL:     rawURL,
				Headers: hdrs,
				Body:    body,
			})
		}
		return colName, specs, nil
	}

	// Postman v2.1 format
	if items, ok := doc["item"].([]any); ok {
		colName := "Postman Collection"
		if info, ok := doc["info"].(map[string]any); ok {
			if n, ok := info["name"].(string); ok && n != "" {
				colName = n
			}
		}
		var specs []CLIRequestSpec
		var walk func(arr []any)
		walk = func(arr []any) {
			for _, it := range arr {
				m, ok := it.(map[string]any)
				if !ok {
					continue
				}
				if sub, ok := m["item"].([]any); ok {
					walk(sub)
					continue
				}
				reqObj, ok := m["request"].(map[string]any)
				if !ok {
					continue
				}
				name, _ := m["name"].(string)
				method, _ := reqObj["method"].(string)
				rawURL := ""
				switch u := reqObj["url"].(type) {
				case string:
					rawURL = u
				case map[string]any:
					rawURL, _ = u["raw"].(string)
				}
				hdrs := make(map[string]string)
				if hList, ok := reqObj["header"].([]any); ok {
					for _, h := range hList {
						if hm, ok := h.(map[string]any); ok {
							if dis, ok := hm["disabled"].(bool); ok && dis {
								continue
							}
							if k, _ := hm["key"].(string); k != "" {
								v, _ := hm["value"].(string)
								hdrs[k] = v
							}
						}
					}
				}
				body := ""
				if bObj, ok := reqObj["body"].(map[string]any); ok {
					body, _ = bObj["raw"].(string)
				}
				specs = append(specs, CLIRequestSpec{
					Name:    name,
					Method:  method,
					URL:     rawURL,
					Headers: hdrs,
					Body:    body,
				})
			}
		}
		walk(items)
		return colName, specs, nil
	}

	return "", nil, errors.New("unrecognized collection format (expected Koda .koda.json or Postman v2.1 JSON)")
}

func RunCollectionCLI(opts CLIRunOptions) (*CLISummary, error) {
	colName, specs, err := loadCollectionRequests(opts.CollectionPath)
	if err != nil {
		return nil, err
	}
	vars, err := loadEnvironmentVars(opts.EnvPath)
	if err != nil {
		return nil, err
	}
	if opts.Iterations <= 0 {
		opts.Iterations = 1
	}
	timeout := 30 * time.Second
	if opts.TimeoutMs > 0 {
		timeout = time.Duration(opts.TimeoutMs) * time.Millisecond
	}

	client := &http.Client{
		Timeout: timeout,
		Transport: &http.Transport{
			TLSClientConfig: &tls.Config{InsecureSkipVerify: opts.Insecure},
		},
	}

	summary := &CLISummary{CollectionName: colName}
	startAll := time.Now()

	for iter := 1; iter <= opts.Iterations; iter++ {
		for _, spec := range specs {
			method := strings.ToUpper(strings.TrimSpace(spec.Method))
			if method == "" || method == "GRAPHQL" {
				if method == "GRAPHQL" {
					method = "POST"
				} else {
					method = "GET"
				}
			}
			targetURL := substituteVars(spec.URL, vars)
			if targetURL != "" && !strings.HasPrefix(targetURL, "http://") && !strings.HasPrefix(targetURL, "https://") {
				targetURL = "http://" + targetURL
			}
			bodyStr := substituteVars(spec.Body, vars)
			var bodyReader io.Reader
			if method != "GET" && method != "HEAD" && bodyStr != "" {
				bodyReader = strings.NewReader(bodyStr)
			}

			reqStart := time.Now()
			httpReq, err := http.NewRequest(method, targetURL, bodyReader)
			res := CLIResult{
				Iteration: iter,
				Name:      spec.Name,
				Method:    method,
				URL:       targetURL,
			}
			if err != nil {
				res.Error = err.Error()
				res.TimeMs = time.Since(reqStart).Milliseconds()
				summary.Failed++
				summary.Total++
				summary.Results = append(summary.Results, res)
				if opts.Bail {
					summary.DurationMs = time.Since(startAll).Milliseconds()
					return summary, nil
				}
				continue
			}

			for k, v := range spec.Headers {
				httpReq.Header.Set(substituteVars(k, vars), substituteVars(v, vars))
			}

			resp, err := client.Do(httpReq)
			res.TimeMs = time.Since(reqStart).Milliseconds()
			if err != nil {
				res.Error = err.Error()
				summary.Failed++
			} else {
				_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4*1024*1024))
				resp.Body.Close()
				res.Status = resp.StatusCode
				if resp.StatusCode >= 200 && resp.StatusCode < 400 {
					res.Passed = true
					summary.Passed++
				} else {
					res.Error = fmt.Sprintf("HTTP %d", resp.StatusCode)
					summary.Failed++
				}
			}
			summary.Total++
			summary.Results = append(summary.Results, res)

			if !res.Passed && opts.Bail {
				summary.DurationMs = time.Since(startAll).Milliseconds()
				return summary, nil
			}
			if opts.DelayMs > 0 {
				time.Sleep(time.Duration(opts.DelayMs) * time.Millisecond)
			}
		}
	}

	summary.DurationMs = time.Since(startAll).Milliseconds()
	return summary, nil
}

type junitTestSuites struct {
	XMLName xml.Name         `xml:"testsuites"`
	Tests   int              `xml:"tests,attr"`
	Failures int             `xml:"failures,attr"`
	Time    string           `xml:"time,attr"`
	Suite   junitTestSuite   `xml:"testsuite"`
}

type junitTestSuite struct {
	Name     string          `xml:"name,attr"`
	Tests    int             `xml:"tests,attr"`
	Failures int             `xml:"failures,attr"`
	Time     string          `xml:"time,attr"`
	Cases    []junitTestCase `xml:"testcase"`
}

type junitTestCase struct {
	Name      string        `xml:"name,attr"`
	Classname string        `xml:"classname,attr"`
	Time      string        `xml:"time,attr"`
	Failure   *junitFailure `xml:"failure,omitempty"`
}

type junitFailure struct {
	Message string `xml:"message,attr"`
	Text    string `xml:",chardata"`
}

func RenderJUnitXML(s *CLISummary) ([]byte, error) {
	sec := fmt.Sprintf("%.3f", float64(s.DurationMs)/1000.0)
	cases := make([]junitTestCase, 0, len(s.Results))
	for _, r := range s.Results {
		tc := junitTestCase{
			Name:      fmt.Sprintf("[iter %d] %s %s", r.Iteration, r.Method, r.Name),
			Classname: s.CollectionName,
			Time:      fmt.Sprintf("%.3f", float64(r.TimeMs)/1000.0),
		}
		if !r.Passed {
			tc.Failure = &junitFailure{
				Message: r.Error,
				Text:    fmt.Sprintf("%s %s -> %s", r.Method, r.URL, r.Error),
			}
		}
		cases = append(cases, tc)
	}
	out := junitTestSuites{
		Tests:    s.Total,
		Failures: s.Failed,
		Time:     sec,
		Suite: junitTestSuite{
			Name:     s.CollectionName,
			Tests:    s.Total,
			Failures: s.Failed,
			Time:     sec,
			Cases:    cases,
		},
	}
	b, err := xml.MarshalIndent(out, "", "  ")
	if err != nil {
		return nil, err
	}
	return append([]byte(xml.Header), b...), nil
}
