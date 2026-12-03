package database

import (
	"context"
	"database/sql"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/rs/zerolog/log"
)

type SyncLatestRepository interface {
	GetLastSync(ctx context.Context, syncType string) (string, error)
	UpsertLastSync(ctx context.Context, syncType, lastSync string) error
	ClearAllLastSync(ctx context.Context) error
	DeleteLastSync(ctx context.Context, syncType string) error
}

type sqliteSyncLatestRepository struct {
	db DB
}

func NewSyncLatestRepository(db DB) SyncLatestRepository {
	return &sqliteSyncLatestRepository{db: db}
}

func (r *sqliteSyncLatestRepository) GetLastSync(ctx context.Context, syncType string) (string, error) {
	row := r.db.QueryRowContext(ctx, `
		SELECT last_sync 
		FROM sync_latest 
		WHERE type = ?
	`, syncType)

	var lastSync string
	if err := row.Scan(&lastSync); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return "", nil
		}
		return "", fmt.Errorf("failed to get last_sync for type %s: %w", syncType, err)
	}

	return lastSync, nil
}

func (r *sqliteSyncLatestRepository) UpsertLastSync(ctx context.Context, syncType, lastSync string) error {
	newID, err := uuid.NewV7()
	if err != nil {
		newID = uuid.Must(uuid.NewRandom())
	}

	stmt, err := r.db.PrepareContext(ctx, `
		INSERT INTO sync_latest (id, type, last_sync)
		VALUES (?, ?, ?)
		ON CONFLICT(type) DO UPDATE SET
			last_sync = excluded.last_sync
	`)
	if err != nil {
		return fmt.Errorf("failed to prepare upsert sync_latest statement: %w", err)
	}
	defer stmt.Close()

	if _, err := stmt.ExecContext(ctx, newID.String(), syncType, lastSync); err != nil {
		log.Error().Err(err).Str("type", syncType).Str("last_sync", lastSync).Msg("Failed to upsert sync_latest record")
		return fmt.Errorf("failed to execute upsert sync_latest: %w", err)
	}

	log.Debug().Str("type", syncType).Str("last_sync", lastSync).Msg("Updated last sync timestamp")
	return nil
}

func (r *sqliteSyncLatestRepository) ClearAllLastSync(ctx context.Context) error {
	if _, err := r.db.ExecContext(ctx, `DELETE FROM sync_latest`); err != nil {
		return fmt.Errorf("failed to clear all sync_latest records: %w", err)
	}
	log.Info().Msg("Cleared all sync_latest records on logout")
	return nil
}

func (r *sqliteSyncLatestRepository) DeleteLastSync(ctx context.Context, syncType string) error {
	if _, err := r.db.ExecContext(ctx, `DELETE FROM sync_latest WHERE type = ?`, syncType); err != nil {
		return fmt.Errorf("failed to delete sync_latest for type %s: %w", syncType, err)
	}
	return nil
}
