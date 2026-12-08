package monitor

import (
	"database/sql"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	_ "modernc.org/sqlite"
)

func setupTestDB(t *testing.T) *sql.DB {
	t.Helper()
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	t.Cleanup(func() { db.Close() })

	_, err = db.Exec(`
		CREATE TABLE monitors (
			id TEXT PRIMARY KEY,
			project_id TEXT NOT NULL,
			name TEXT NOT NULL,
			suite_id TEXT NOT NULL DEFAULT '',
			environment_id TEXT NOT NULL DEFAULT '',
			requests_json TEXT NOT NULL DEFAULT '[]',
			interval_sec INTEGER NOT NULL DEFAULT 300,
			enabled INTEGER NOT NULL DEFAULT 1,
			webhook_url TEXT NOT NULL DEFAULT '',
			last_run_at INTEGER NOT NULL DEFAULT 0,
			last_status TEXT NOT NULL DEFAULT '',
			last_summary TEXT NOT NULL DEFAULT '',
			created_at INTEGER NOT NULL DEFAULT 0,
			updated_at INTEGER NOT NULL DEFAULT 0
		);
		CREATE TABLE monitor_runs (
			id TEXT PRIMARY KEY,
			monitor_id TEXT NOT NULL,
			status TEXT NOT NULL,
			total_requests INTEGER NOT NULL DEFAULT 0,
			passed_requests INTEGER NOT NULL DEFAULT 0,
			failed_requests INTEGER NOT NULL DEFAULT 0,
			duration_ms INTEGER NOT NULL DEFAULT 0,
			details_json TEXT NOT NULL DEFAULT '[]',
			ran_at INTEGER NOT NULL DEFAULT 0
		);
	`)
	if err != nil {
		t.Fatalf("create tables: %v", err)
	}
	return db
}

func TestMonitorCRUDAndRunNow(t *testing.T) {
	var webhookHits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/ok" {
			w.WriteHeader(http.StatusOK)
			return
		}
		if r.URL.Path == "/fail" {
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
		if r.URL.Path == "/webhook" {
			webhookHits.Add(1)
			w.WriteHeader(http.StatusOK)
			return
		}
	}))
	defer srv.Close()

	db := setupTestDB(t)
	var emitted int
	mgr := NewManager(db, func(event string, data any) {
		if event == "monitor:run-completed" {
			emitted++
		}
	})

	saved, err := mgr.Save(Monitor{
		ProjectID:   "proj-1",
		Name:        "Health Check",
		IntervalSec: 60,
		Enabled:     true,
		WebhookURL:  srv.URL + "/webhook",
		Requests: []MonitorRequestSpec{
			{ID: "r1", Name: "OK", Method: "GET", URL: srv.URL + "/ok"},
			{ID: "r2", Name: "Fail", Method: "GET", URL: srv.URL + "/fail"},
		},
	})
	if err != nil {
		t.Fatalf("Save failed: %v", err)
	}

	list, err := mgr.List("proj-1")
	if err != nil || len(list) != 1 {
		t.Fatalf("expected 1 monitor, got %d (err=%v)", len(list), err)
	}

	run, err := mgr.RunNow(saved.ID)
	if err != nil {
		t.Fatalf("RunNow failed: %v", err)
	}
	if run.Status != "failed" || run.PassedRequests != 1 || run.FailedRequests != 1 {
		t.Fatalf("unexpected run result: %+v", run)
	}
	if emitted != 1 {
		t.Fatalf("expected 1 emitted event, got %d", emitted)
	}
	if webhookHits.Load() != 1 {
		t.Fatalf("expected webhook to be called once on failure, got %d", webhookHits.Load())
	}

	runs, err := mgr.GetRuns(saved.ID, 10)
	if err != nil || len(runs) != 1 {
		t.Fatalf("expected 1 run in history, got %d (err=%v)", len(runs), err)
	}

	if err := mgr.Delete(saved.ID); err != nil {
		t.Fatalf("Delete failed: %v", err)
	}
	listAfter, _ := mgr.List("proj-1")
	if len(listAfter) != 0 {
		t.Fatalf("expected 0 monitors after delete, got %d", len(listAfter))
	}
}
