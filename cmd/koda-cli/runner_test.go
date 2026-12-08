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

func TestRunCollectionCLI_ScriptsAndAuth(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/login" {
			if !strings.HasPrefix(r.Header.Get("Authorization"), "Basic ") || r.Header.Get("X-Pre") != "yes" {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"token":"jwt-abc"}`))
			return
		}
		if r.URL.Path == "/me" {
			if r.Header.Get("Authorization") != "Bearer jwt-abc" {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"role":"admin"}`))
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer srv.Close()

	dir := t.TempDir()
	colPath := filepath.Join(dir, "col.koda.json")
	colJSON := `{
		"project": {"name": "Auth & Script Suite"},
		"requests": [
			{
				"name": "Login",
				"protocol": "rest",
				"method": "POST",
				"url": "` + srv.URL + `/login",
				"auth": {"type": "basic", "basic": {"username": "u1", "password": "p1"}},
				"preRequestScript": "ka.request.headers.add({key: 'X-Pre', value: 'yes'});",
				"testScript": "ka.test('status 200', () => { ka.response.to.have.status(200); }); ka.environment.set('TOK', jsonData.token);"
			},
			{
				"name": "Profile",
				"protocol": "rest",
				"method": "GET",
				"url": "` + srv.URL + `/me",
				"auth": {"type": "bearer", "bearer": {"token": "{{TOK}}"}},
				"testScript": "ka.test('role is admin', () => { ka.expect(jsonData.role).to.equal('admin'); });"
			}
		]
	}`
	_ = os.WriteFile(colPath, []byte(colJSON), 0o644)

	summary, err := RunCollectionCLI(CLIRunOptions{CollectionPath: colPath})
	if err != nil {
		t.Fatalf("RunCollectionCLI failed: %v", err)
	}
	if summary.Total != 2 || summary.Passed != 2 || summary.Failed != 0 {
		t.Fatalf("expected 2/2 passed, got %+v", summary)
	}
}
