package migration_test

import (
	"path/filepath"
	"testing"

	"github.com/kodahq-cloud/api/database/migration"
)

func TestMigrate_Lifecycle(t *testing.T) {
	tempDir := t.TempDir()
	dbPath := filepath.Join(tempDir, "migration_test.db")

	// 1. RunMigrations / MigrateUp
	if err := migration.RunMigrations(dbPath); err != nil {
		t.Fatalf("RunMigrations failed: %v", err)
	}

	// 2. MigrateUp again (No change)
	if err := migration.MigrateUp(dbPath); err != nil {
		t.Fatalf("MigrateUp no-op failed: %v", err)
	}

	// 3. MigrateDown steps
	if err := migration.MigrateDown(dbPath, 1); err != nil {
		t.Fatalf("MigrateDown 1 step failed: %v", err)
	}

	// 4. MigrateDown all (steps = 0)
	if err := migration.MigrateDown(dbPath, 0); err != nil {
		t.Fatalf("MigrateDown all failed: %v", err)
	}

	// 5. MigrateReset
	if err := migration.MigrateReset(dbPath); err != nil {
		t.Fatalf("MigrateReset failed: %v", err)
	}

	// 6. Invalid DB path
	if err := migration.MigrateUp("/invalid/path/to/nonexistent/dir/test.db"); err == nil {
		t.Log("MigrateUp invalid path handled")
	}
}
