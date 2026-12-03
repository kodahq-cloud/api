package database

import (
	"context"
	"database/sql"
	"fmt"
	"time"

	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/google/uuid"
	"github.com/rs/zerolog/log"
)

type SyncPendingRepository interface {
	CreateSyncPending(ctx context.Context, pending *domain.SyncPending) error
	GetUnsentPendings(ctx context.Context) ([]*domain.SyncPending, error)
	MarkPendingSent(ctx context.Context, id string) error
	MarkWorkspacePendingSent(ctx context.Context, workspaceID string) error
	MarkProjectPendingSent(ctx context.Context, projectID string) error
	DeletePending(ctx context.Context, id string) error
}

type sqliteSyncPendingRepository struct {
	db DB
}

func NewSyncPendingRepository(db DB) SyncPendingRepository {
	return &sqliteSyncPendingRepository{db: db}
}

func (r *sqliteSyncPendingRepository) CreateSyncPending(ctx context.Context, pending *domain.SyncPending) error {
	if pending.ID == "" {
		newID, err := uuid.NewV7()
		if err != nil {
			newID = uuid.Must(uuid.NewRandom())
		}
		pending.ID = newID.String()
	}

	if pending.CreatedAt.IsZero() {
		pending.CreatedAt = time.Now().UTC()
	}

	stmt, err := r.db.PrepareContext(ctx, `
		INSERT INTO sync_pendings (id, type, data, created_at, sent_at)
		VALUES (?, ?, ?, ?, ?)
	`)
	if err != nil {
		return fmt.Errorf("failed to prepare insert sync_pendings statement: %w", err)
	}
	defer stmt.Close()

	var sentAtVal any = nil
	if pending.SentAt != nil {
		sentAtVal = pending.SentAt
	}

	_, err = stmt.ExecContext(ctx,
		pending.ID,
		pending.Type,
		pending.Data,
		pending.CreatedAt,
		sentAtVal,
	)
	if err != nil {
		log.Error().Err(err).Str("type", pending.Type).Msg("Failed to insert sync pending record")
		return fmt.Errorf("failed to execute insert sync pending: %w", err)
	}

	log.Info().Str("pending_id", pending.ID).Str("type", pending.Type).Msg("Queued mutation in sync_pendings table")
	return nil
}

func (r *sqliteSyncPendingRepository) GetUnsentPendings(ctx context.Context) ([]*domain.SyncPending, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT id, type, data, created_at, sent_at
		FROM sync_pendings
		WHERE sent_at IS NULL
		ORDER BY created_at ASC
	`)
	if err != nil {
		return nil, fmt.Errorf("failed to query unsent sync pendings: %w", err)
	}
	defer rows.Close()

	var result []*domain.SyncPending
	for rows.Next() {
		var p domain.SyncPending
		var sentAt sql.NullTime
		var createdAt time.Time

		if err := rows.Scan(
			&p.ID,
			&p.Type,
			&p.Data,
			&createdAt,
			&sentAt,
		); err != nil {
			return nil, fmt.Errorf("failed to scan sync pending row: %w", err)
		}

		p.CreatedAt = createdAt
		if sentAt.Valid {
			p.SentAt = &sentAt.Time
		}
		result = append(result, &p)
	}

	return result, nil
}

func (r *sqliteSyncPendingRepository) MarkPendingSent(ctx context.Context, id string) error {
	stmt, err := r.db.PrepareContext(ctx, `
		UPDATE sync_pendings
		SET sent_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`)
	if err != nil {
		return fmt.Errorf("failed to prepare mark sync pending sent statement: %w", err)
	}
	defer stmt.Close()

	_, err = stmt.ExecContext(ctx, id)
	if err != nil {
		return fmt.Errorf("failed to execute mark sync pending sent: %w", err)
	}

	log.Debug().Str("pending_id", id).Msg("Marked sync pending as sent")
	return nil
}

func (r *sqliteSyncPendingRepository) MarkWorkspacePendingSent(ctx context.Context, workspaceID string) error {
	stmt, err := r.db.PrepareContext(ctx, `
		UPDATE sync_pendings
		SET sent_at = CURRENT_TIMESTAMP
		WHERE type = 'workspace_update'
		  AND sent_at IS NULL
		  AND json_extract(data, '$.workspace_id') = ?
	`)
	if err != nil {
		return fmt.Errorf("failed to prepare mark workspace pending sent statement: %w", err)
	}
	defer stmt.Close()

	res, err := stmt.ExecContext(ctx, workspaceID)
	if err != nil {
		return fmt.Errorf("failed to execute mark workspace pending sent: %w", err)
	}

	rowsAffected, _ := res.RowsAffected()
	if rowsAffected > 0 {
		log.Info().Str("workspace_id", workspaceID).Int64("superseded_count", rowsAffected).Msg("Marked previous pending workspace updates as sent")
	}
	return nil
}

func (r *sqliteSyncPendingRepository) MarkProjectPendingSent(ctx context.Context, projectID string) error {
	stmt, err := r.db.PrepareContext(ctx, `
		UPDATE sync_pendings
		SET sent_at = CURRENT_TIMESTAMP
		WHERE (type = 'project_update' OR type = 'project_create')
		  AND sent_at IS NULL
		  AND (json_extract(data, '$.id') = ? OR json_extract(data, '$.project_id') = ?)
	`)
	if err != nil {
		return fmt.Errorf("failed to prepare mark project pending sent statement: %w", err)
	}
	defer stmt.Close()

	res, err := stmt.ExecContext(ctx, projectID, projectID)
	if err != nil {
		return fmt.Errorf("failed to execute mark project pending sent: %w", err)
	}

	rowsAffected, _ := res.RowsAffected()
	if rowsAffected > 0 {
		log.Info().Str("project_id", projectID).Int64("superseded_count", rowsAffected).Msg("Marked previous pending project mutations as sent")
	}
	return nil
}

func (r *sqliteSyncPendingRepository) DeletePending(ctx context.Context, id string) error {
	stmt, err := r.db.PrepareContext(ctx, `
		DELETE FROM sync_pendings
		WHERE id = ?
	`)
	if err != nil {
		return fmt.Errorf("failed to prepare delete sync pending statement: %w", err)
	}
	defer stmt.Close()

	_, err = stmt.ExecContext(ctx, id)
	return err
}
