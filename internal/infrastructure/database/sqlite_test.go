package database_test

import (
	"database/sql"
	"os"
	"path/filepath"
	"testing"

	"github.com/kodahq-cloud/api/migration"
	"github.com/kodahq-cloud/api/internal/infrastructure/database"

	_ "modernc.org/sqlite"
)

func TestRunMigrations(t *testing.T) {
	tempDir := t.TempDir()
	dbPath := filepath.Join(tempDir, "test.db")

	if err := migration.RunMigrations(dbPath); err != nil {
		t.Fatalf("expected migration to succeed, got %v", err)
	}

	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("failed to open temp sqlite db: %v", err)
	}
	defer db.Close()

	var exists bool
	for _, tableName := range []string{"workspaces", "sync_pendings", "projects"} {
		query := `SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name=?)`
		if err := db.QueryRow(query, tableName).Scan(&exists); err != nil || !exists {
			t.Errorf("expected %s table to exist in SQLite DB, got exists=%v, err=%v", tableName, exists, err)
		}
	}
}

func TestNewSQLiteDB(t *testing.T) {
	tempHome := t.TempDir()
	t.Setenv("HOME", tempHome)
	t.Setenv("USERPROFILE", tempHome)

	db, err := database.NewSQLiteDB()
	if err != nil {
		t.Fatalf("expected NewSQLiteDB to succeed, got %v", err)
	}
	defer db.Close()

	// No _idle.db file should be created before login.
	idlePath := filepath.Join(tempHome, ".koda-api", "users", "_idle.db")
	if _, statErr := os.Stat(idlePath); !os.IsNotExist(statErr) {
		t.Fatalf("expected no _idle.db before login, got statErr=%v", statErr)
	}

	if err := database.SwitchActiveUserDB("test@example.com"); err != nil {
		t.Fatalf("expected SwitchActiveUserDB to succeed, got %v", err)
	}

	var exists bool
	for _, tableName := range []string{"workspaces", "sync_pendings", "projects"} {
		query := `SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name=?)`
		if err := db.QueryRow(query, tableName).Scan(&exists); err != nil || !exists {
			t.Errorf("expected %s table to exist in real SQLite DB, got exists=%v, err=%v", tableName, exists, err)
		}
	}
}

func TestNewSQLiteDB_Error(t *testing.T) {
	tempFile := filepath.Join(t.TempDir(), "not_a_dir")
	_ = os.WriteFile(tempFile, []byte("data"), 0600)
	t.Setenv("HOME", tempFile)
	t.Setenv("USERPROFILE", tempFile)

	_, err := database.NewSQLiteDB()
	if err == nil {
		t.Error("expected error when HOME is not a directory")
	}
}

func TestSwitchableDB_IsolatesUsersAndGuest(t *testing.T) {
	tempHome := t.TempDir()
	t.Setenv("HOME", tempHome)
	t.Setenv("USERPROFILE", tempHome)

	db, err := database.NewSQLiteDB()
	if err != nil {
		t.Fatalf("expected NewSQLiteDB to succeed, got %v", err)
	}
	defer db.Close()

	// 1. User A logs in and writes a workspace
	if err := database.SwitchActiveUserDB("alice@example.com"); err != nil {
		t.Fatalf("SwitchActiveUserDB(alice) failed: %v", err)
	}
	if _, err := db.ExecContext(t.Context(), `INSERT INTO workspaces (id, name, status) VALUES ('ws-alice', 'Alice WS', 'active')`); err != nil {
		t.Fatalf("insert alice workspace failed: %v", err)
	}

	// 2. Guest logs in -> must NOT see Alice's workspace
	if err := database.SwitchActiveUserDB("guest@local"); err != nil {
		t.Fatalf("SwitchActiveUserDB(guest) failed: %v", err)
	}
	var count int
	if err := db.QueryRow(`SELECT COUNT(*) FROM workspaces`).Scan(&count); err != nil {
		t.Fatalf("count workspaces for guest failed: %v", err)
	}
	if count != 0 {
		t.Fatalf("expected 0 workspaces for guest, got %d", count)
	}
	if _, err := db.ExecContext(t.Context(), `INSERT INTO workspaces (id, name, status) VALUES ('ws-guest', 'Guest WS', 'active')`); err != nil {
		t.Fatalf("insert guest workspace failed: %v", err)
	}

	// 3. User B logs in -> must NOT see Alice's or Guest's workspace
	if err := database.SwitchActiveUserDB("bob@example.com"); err != nil {
		t.Fatalf("SwitchActiveUserDB(bob) failed: %v", err)
	}
	if err := db.QueryRow(`SELECT COUNT(*) FROM workspaces`).Scan(&count); err != nil {
		t.Fatalf("count workspaces for bob failed: %v", err)
	}
	if count != 0 {
		t.Fatalf("expected 0 workspaces for bob, got %d", count)
	}

	// 4. Alice logs back in -> still has her own workspace, and only hers
	if err := database.SwitchActiveUserDB("alice@example.com"); err != nil {
		t.Fatalf("SwitchActiveUserDB(alice again) failed: %v", err)
	}
	var name string
	if err := db.QueryRow(`SELECT name FROM workspaces WHERE id = 'ws-alice'`).Scan(&name); err != nil || name != "Alice WS" {
		t.Fatalf("expected Alice WS to persist, got name=%q, err=%v", name, err)
	}
	if err := db.QueryRow(`SELECT COUNT(*) FROM workspaces`).Scan(&count); err != nil || count != 1 {
		t.Fatalf("expected 1 workspace for alice, got %d, err=%v", count, err)
	}

	// 5. ResetActiveUserDB wipes Alice's stale local DB (e.g. after server reset)
	if err := database.ResetActiveUserDB(); err != nil {
		t.Fatalf("ResetActiveUserDB failed: %v", err)
	}
	if err := db.QueryRow(`SELECT COUNT(*) FROM workspaces`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("expected 0 workspaces for alice after reset, got %d, err=%v", count, err)
	}
}
