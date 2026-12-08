package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestRunCollectionCLI_AndJUnit(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/ok" && r.Header.Get("X-Token") == "secret" {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"ok":true}`))
			return
		}
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer srv.Close()

	dir := t.TempDir()
	colPath := filepath.Join(dir, "col.koda.json")
	envPath := filepath.Join(dir, "env.json")

	colJSON := `{
		"project": {"name": "CI Suite"},
		"requests": [
			{"name": "Health", "protocol": "rest", "method": "GET", "url": "{{BASE}}/ok", "headers": [{"key":"X-Token","value":"{{TOK}}","enabled":true}]},
			{"name": "Failing", "protocol": "rest", "method": "GET", "url": "{{BASE}}/fail"}
		]
	}`
	envJSON := `{"variables": [{"key":"BASE","value":"` + srv.URL + `","enabled":true},{"key":"TOK","value":"secret","enabled":true}]}`

	_ = os.WriteFile(colPath, []byte(colJSON), 0o644)
	_ = os.WriteFile(envPath, []byte(envJSON), 0o644)

	summary, err := RunCollectionCLI(CLIRunOptions{
		CollectionPath: colPath,
		EnvPath:        envPath,
		Iterations:     1,
	})
	if err != nil {
		t.Fatalf("RunCollectionCLI failed: %v", err)
	}
	if summary.Total != 2 || summary.Passed != 1 || summary.Failed != 1 {
		t.Fatalf("unexpected summary: %+v", summary)
	}

	xmlBytes, err := RenderJUnitXML(summary)
	if err != nil {
		t.Fatalf("RenderJUnitXML failed: %v", err)
	}
	if !strings.Contains(string(xmlBytes), `<testsuites tests="2" failures="1"`) {
		t.Fatalf("unexpected JUnit XML: %s", string(xmlBytes))
	}
}
