package database

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/kodahq-cloud/api/migration"

	"github.com/rs/zerolog/log"
	_ "modernc.org/sqlite"
)

// DB abstracts *sql.DB so repositories work seamlessly with both *sql.DB (in tests)
// and SwitchableDB (for per-user isolated SQLite databases in production).
type DB interface {
	BeginTx(ctx context.Context, opts *sql.TxOptions) (*sql.Tx, error)
	PrepareContext(ctx context.Context, query string) (*sql.Stmt, error)
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
	QueryRow(query string, args ...any) *sql.Row
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
	Close() error
}

// SwitchableDB wraps an active *sql.DB that can be swapped per user on login/logout.
type SwitchableDB struct {
	mu         sync.RWMutex
	db         *sql.DB
	currentKey string
	baseDir    string
}

var (
	activeSwitchableMu sync.RWMutex
	activeSwitchableDB *SwitchableDB
	// ErrDatabaseNotInitialized is returned when querying before a user logs in.
	ErrDatabaseNotInitialized = errors.New("database not initialized (login required)")
)

func userStorageKey(identifier string) string {
	norm := strings.TrimSpace(strings.ToLower(identifier))
	if norm == "" {
		return ""
	}
	if norm == "guest@local" || norm == "guest" {
		return "guest"
	}
	sum := sha256.Sum256([]byte(norm))
	return "u_" + hex.EncodeToString(sum[:8])
}

func openAndMigrateSQLite(dbPath string) (*sql.DB, error) {
	if err := os.MkdirAll(filepath.Dir(dbPath), 0700); err != nil {
		return nil, fmt.Errorf("failed to create database directory: %w", err)
	}
	if err := migration.RunMigrations(dbPath); err != nil {
		return nil, fmt.Errorf("failed to run sqlite migrations: %w", err)
	}

	dsn := fmt.Sprintf("%s?_pragma=busy_timeout(10000)&_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=foreign_keys(ON)&_pragma=cache_size(-8000)&_pragma=temp_store(MEMORY)", dbPath)
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("failed to open sqlite database: %w", err)
	}

	// Serializing connections in desktop SQLite prevents SQLITE_BUSY lock contention completely
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	db.SetConnMaxLifetime(0)

	return db, nil
}

// NewSQLiteDB initializes a per-user switchable SQLite database manager.
// No SQLite file is created on disk until a user logs in (or a saved session is restored).
func NewSQLiteDB() (DB, error) {
	userHome, err := os.UserHomeDir()
	if err != nil {
		userHome = "."
	}
	baseDir := filepath.Join(userHome, ".koda-api", "users")
	if err := os.MkdirAll(baseDir, 0700); err != nil {
		return nil, fmt.Errorf("failed to create users directory: %w", err)
	}

	sdb := &SwitchableDB{
		db:         nil,
		currentKey: "",
		baseDir:    baseDir,
	}

	activeSwitchableMu.Lock()
	activeSwitchableDB = sdb
	activeSwitchableMu.Unlock()

	log.Info().Str("users_dir", baseDir).Msg("Per-user Switchable SQLite database initialized (no DB file until login)")
	return sdb, nil
}

// SwitchActiveUserDB switches the active SQLite database to the isolated DB for the given user identifier (email or "guest@local").
// Passing an empty string closes the active DB without creating any _idle.db file (e.g. on logout).
func SwitchActiveUserDB(userIdentifier string) error {
	activeSwitchableMu.RLock()
	sdb := activeSwitchableDB
	activeSwitchableMu.RUnlock()
	if sdb == nil {
		return nil
	}
	return sdb.SwitchUser(userIdentifier)
}

// ResetActiveUserDB wipes and recreates the currently active user's SQLite database.
// Useful when the server database was reset (same email, new server user ID).
func ResetActiveUserDB() error {
	activeSwitchableMu.RLock()
	sdb := activeSwitchableDB
	activeSwitchableMu.RUnlock()
	if sdb == nil {
		return nil
	}
	return sdb.ResetCurrentUser()
}

// ResetCurrentUser closes, removes, and re-migrates the SQLite database for the current user key.
func (s *SwitchableDB) ResetCurrentUser() error {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.currentKey == "" {
		return ErrDatabaseNotInitialized
	}
	dbPath := filepath.Join(s.baseDir, s.currentKey, "app.db")

	if s.db != nil {
		_ = s.db.Close()
		s.db = nil
	}

	_ = os.Remove(dbPath)
	_ = os.Remove(dbPath + "-wal")
	_ = os.Remove(dbPath + "-shm")

	newDB, err := openAndMigrateSQLite(dbPath)
	if err != nil {
		return err
	}

	s.db = newDB
	log.Info().Str("user_key", s.currentKey).Str("path", dbPath).Msg("Reset active user SQLite database")
	return nil
}

// SwitchUser swaps the underlying SQLite database to the given user's isolated database file.
// Passing an empty userIdentifier closes the active DB without creating any file on disk.
func (s *SwitchableDB) SwitchUser(userIdentifier string) error {
	targetKey := userStorageKey(userIdentifier)

	s.mu.Lock()
	defer s.mu.Unlock()

	if targetKey == "" {
		if s.db != nil {
			_ = s.db.Close()
			s.db = nil
		}
		s.currentKey = ""
		log.Info().Msg("Closed active user SQLite database (no user logged in)")
		return nil
	}

	if s.currentKey == targetKey && s.db != nil {
		return nil
	}

	dbPath := filepath.Join(s.baseDir, targetKey, "app.db")

	if s.db != nil {
		_ = s.db.Close()
		s.db = nil
	}

	newDB, err := openAndMigrateSQLite(dbPath)
	if err != nil {
		return err
	}

	s.db = newDB
	s.currentKey = targetKey

	log.Info().Str("user_key", targetKey).Str("path", dbPath).Msg("Switched active user SQLite database")
	return nil
}

func (s *SwitchableDB) current() *sql.DB {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.db
}

func (s *SwitchableDB) BeginTx(ctx context.Context, opts *sql.TxOptions) (*sql.Tx, error) {
	db := s.current()
	if db == nil {
		return nil, ErrDatabaseNotInitialized
	}
	return db.BeginTx(ctx, opts)
}

func (s *SwitchableDB) PrepareContext(ctx context.Context, query string) (*sql.Stmt, error) {
	db := s.current()
	if db == nil {
		return nil, ErrDatabaseNotInitialized
	}
	return db.PrepareContext(ctx, query)
}

func (s *SwitchableDB) QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error) {
	db := s.current()
	if db == nil {
		return nil, ErrDatabaseNotInitialized
	}
	return db.QueryContext(ctx, query, args...)
}

func (s *SwitchableDB) QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row {
	db := s.current()
	if db == nil {
		return nil
	}
	return db.QueryRowContext(ctx, query, args...)
}

func (s *SwitchableDB) QueryRow(query string, args ...any) *sql.Row {
	db := s.current()
	if db == nil {
		return nil
	}
	return db.QueryRow(query, args...)
}

func (s *SwitchableDB) ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error) {
	db := s.current()
	if db == nil {
		return nil, ErrDatabaseNotInitialized
	}
	return db.ExecContext(ctx, query, args...)
}

func (s *SwitchableDB) Close() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db != nil {
		err := s.db.Close()
		s.db = nil
		return err
	}
	return nil
}
