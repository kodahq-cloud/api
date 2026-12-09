package migration

import (
	"database/sql"
	"embed"
	"errors"
	"fmt"

	"github.com/golang-migrate/migrate/v4"
	"github.com/golang-migrate/migrate/v4/database/sqlite3"
	"github.com/golang-migrate/migrate/v4/source/iofs"
	"github.com/rs/zerolog/log"
	_ "modernc.org/sqlite"
)

//go:embed *.sql
var MigrationFS embed.FS

// RunMigrations executes SQLite database migrations using embedded SQL scripts (alias to MigrateUp)
func RunMigrations(dbPath string) error {
	return MigrateUp(dbPath)
}

func getMigrateInstance(dbPath string) (*migrate.Migrate, *sql.DB, error) {
	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		return nil, nil, fmt.Errorf("failed to open sqlite database: %w", err)
	}

	driver, err := iofs.New(MigrationFS, ".")
	if err != nil {
		db.Close()
		return nil, nil, fmt.Errorf("failed to create migration iofs driver: %w", err)
	}

	dbInstance, err := sqlite3.WithInstance(db, &sqlite3.Config{})
	if err != nil {
		db.Close()
		return nil, nil, fmt.Errorf("failed to create sqlite migration driver instance: %w", err)
	}

	m, err := migrate.NewWithInstance("iofs", driver, "sqlite3", dbInstance)
	if err != nil {
		db.Close()
		return nil, nil, fmt.Errorf("failed to initialize migrate instance: %w", err)
	}
	return m, db, nil
}

// MigrateUp applies all pending SQLite migrations
func MigrateUp(dbPath string) error {
	m, db, err := getMigrateInstance(dbPath)
	if err != nil {
		return err
	}
	defer func() {
		m.Close()
		db.Close()
	}()

	if err := m.Up(); err != nil && !errors.Is(err, migrate.ErrNoChange) {
		return fmt.Errorf("failed to run sqlite database migrations: %w", err)
	}

	log.Info().Str("path", dbPath).Msg("SQLite database migrations (UP) executed successfully")
	return nil
}

// MigrateDown rolls back SQLite migrations. If steps > 0, it rolls back that many steps, otherwise rolls back all.
func MigrateDown(dbPath string, steps int) error {
	m, db, err := getMigrateInstance(dbPath)
	if err != nil {
		return err
	}
	defer func() {
		m.Close()
		db.Close()
	}()

	if steps > 0 {
		if err := m.Steps(-steps); err != nil && !errors.Is(err, migrate.ErrNoChange) {
			return fmt.Errorf("failed to rollback sqlite database migrations: %w", err)
		}
	} else {
		if err := m.Down(); err != nil && !errors.Is(err, migrate.ErrNoChange) {
			return fmt.Errorf("failed to rollback sqlite database migrations: %w", err)
		}
	}

	log.Info().Str("path", dbPath).Int("steps", steps).Msg("SQLite database migrations (DOWN) executed successfully")
	return nil
}

// MigrateReset rolls back all SQLite migrations and reapplies them
func MigrateReset(dbPath string) error {
	if err := MigrateDown(dbPath, 0); err != nil {
		return fmt.Errorf("failed to rollback sqlite database migrations during reset: %w", err)
	}
	if err := MigrateUp(dbPath); err != nil {
		return fmt.Errorf("failed to reapply sqlite database migrations during reset: %w", err)
	}

	log.Info().Str("path", dbPath).Msg("SQLite database migrations (RESET) executed successfully")
	return nil
}

// MigrateForce sets the version in the database without running migrations (useful for repairing dirty/orphaned migration states)
func MigrateForce(dbPath string, version int) error {
	m, db, err := getMigrateInstance(dbPath)
	if err != nil {
		return err
	}
	defer func() {
		m.Close()
		db.Close()
	}()

	if err := m.Force(version); err != nil {
		return fmt.Errorf("failed to force sqlite migration version to %d: %w", version, err)
	}

	log.Info().Str("path", dbPath).Int("version", version).Msg("SQLite database migration version forced successfully")
	return nil
}

