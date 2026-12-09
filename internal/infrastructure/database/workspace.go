package database

import (
	"context"
	"database/sql"
	"fmt"
	"time"

	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/rs/zerolog/log"
)

type WorkspaceRepository interface {
	UpsertWorkspaces(ctx context.Context, workspaces []*domain.Workspace) error
	GetLocalWorkspaces(ctx context.Context) ([]*domain.Workspace, error)
	UpdateWorkspaceName(ctx context.Context, id, name string) error
	DeleteWorkspace(ctx context.Context, id string) error
}

type sqliteWorkspaceRepository struct {
	db DB
}

func NewWorkspaceRepository(db DB) WorkspaceRepository {
	return &sqliteWorkspaceRepository{db: db}
}

func (r *sqliteWorkspaceRepository) UpsertWorkspaces(ctx context.Context, workspaces []*domain.Workspace) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("failed to begin transaction: %w", err)
	}
	defer func() {
		_ = tx.Rollback()
	}()

	stmt, err := tx.PrepareContext(ctx, `
		INSERT INTO workspaces (id, name, type, seats, current_period_start, subscription_end_at, status, is_default, role, dek_encrypted, invite_key, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(id) DO UPDATE SET
			name = excluded.name,
			type = excluded.type,
			seats = excluded.seats,
			current_period_start = excluded.current_period_start,
			subscription_end_at = excluded.subscription_end_at,
			status = excluded.status,
			is_default = CASE WHEN excluded.is_default = 1 THEN 1 ELSE workspaces.is_default END,
			role = excluded.role,
			dek_encrypted = excluded.dek_encrypted,
			invite_key = excluded.invite_key,
			created_at = excluded.created_at,
			updated_at = excluded.updated_at
	`)
	if err != nil {
		return fmt.Errorf("failed to prepare upsert workspace statement: %w", err)
	}
	defer stmt.Close()

	for _, ws := range workspaces {
		wsType := ws.Type
		if wsType == "" {
			wsType = "free"
		}
		wsSeats := ws.Seats
		if wsSeats <= 0 {
			wsSeats = 2
		}

		isDefaultInt := 0
		if ws.IsDefault {
			isDefaultInt = 1
		}

		_, err := stmt.ExecContext(ctx,
			ws.ID,
			ws.Name,
			wsType,
			wsSeats,
			ws.CurrentPeriodStart,
			ws.SubscriptionEndAt,
			ws.Status,
			isDefaultInt,
			ws.Role,
			ws.DEKEncrypted,
			ws.InviteKey,
			ws.CreatedAt,
			ws.UpdatedAt,
		)
		if err != nil {
			log.Error().Err(err).Str("workspace_id", ws.ID).Msg("Failed to upsert workspace in sqlite")
			return fmt.Errorf("failed to execute upsert workspace: %w", err)
		}
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("failed to commit workspace transaction: %w", err)
	}

	log.Info().Int("count", len(workspaces)).Msg("Successfully upserted workspaces to local SQLite")
	return nil
}

func (r *sqliteWorkspaceRepository) GetLocalWorkspaces(ctx context.Context) ([]*domain.Workspace, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT id, name, COALESCE(type, 'free'), COALESCE(seats, 2), current_period_start, subscription_end_at, status, COALESCE(is_default, 0), COALESCE(role, ''), COALESCE(dek_encrypted, ''), COALESCE(invite_key, ''), COALESCE(created_at, ''), COALESCE(updated_at, '')
		FROM workspaces
		WHERE status = 'active' OR (status = 'inactive' AND role = 'owner')
		ORDER BY created_at ASC
	`)
	if err != nil {
		return nil, fmt.Errorf("failed to query local workspaces: %w", err)
	}
	defer rows.Close()

	var result []*domain.Workspace
	for rows.Next() {
		var ws domain.Workspace
		var currentPeriodStart, subscriptionEndAt sql.NullString
		var isDefaultInt int
		if err := rows.Scan(
			&ws.ID,
			&ws.Name,
			&ws.Type,
			&ws.Seats,
			&currentPeriodStart,
			&subscriptionEndAt,
			&ws.Status,
			&isDefaultInt,
			&ws.Role,
			&ws.DEKEncrypted,
			&ws.InviteKey,
			&ws.CreatedAt,
			&ws.UpdatedAt,
		); err != nil {
			return nil, fmt.Errorf("failed to scan workspace row: %w", err)
		}
		ws.IsDefault = isDefaultInt != 0
		if currentPeriodStart.Valid {
			ws.CurrentPeriodStart = &currentPeriodStart.String
		}
		if subscriptionEndAt.Valid {
			ws.SubscriptionEndAt = &subscriptionEndAt.String
		}
		result = append(result, &ws)
	}

	return result, nil
}

func (r *sqliteWorkspaceRepository) UpdateWorkspaceName(ctx context.Context, id, name string) error {
	now := time.Now().UTC().Format(time.RFC3339)
	stmt, err := r.db.PrepareContext(ctx, `
		UPDATE workspaces 
		SET name = ?, updated_at = ?
		WHERE id = ?
	`)
	if err != nil {
		return fmt.Errorf("failed to prepare update workspace statement: %w", err)
	}
	defer stmt.Close()

	res, err := stmt.ExecContext(ctx, name, now, id)
	if err != nil {
		return fmt.Errorf("failed to execute update workspace name: %w", err)
	}

	rowsAffected, _ := res.RowsAffected()
	log.Info().Str("workspace_id", id).Str("new_name", name).Int64("rows_affected", rowsAffected).Msg("Updated workspace name in local SQLite")
	return nil
}

func (r *sqliteWorkspaceRepository) DeleteWorkspace(ctx context.Context, id string) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("failed to begin delete workspace tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	// Delete associated projects first
	_, _ = tx.ExecContext(ctx, "DELETE FROM projects WHERE workspace_id = ?", id)

	// Delete workspace
	res, err := tx.ExecContext(ctx, "DELETE FROM workspaces WHERE id = ?", id)
	if err != nil {
		return fmt.Errorf("failed to delete workspace from sqlite: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("failed to commit delete workspace tx: %w", err)
	}

	rowsAffected, _ := res.RowsAffected()
	log.Info().Str("workspace_id", id).Int64("rows_affected", rowsAffected).Msg("Deleted workspace and associated projects from local SQLite")
	return nil
}
