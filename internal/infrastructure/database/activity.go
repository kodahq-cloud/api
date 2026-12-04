package database

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/kodahq-cloud/api/internal/domain"
)

// ActivityTimeLayout is the fixed-width UTC layout used for activity timestamps, so they sort lexicographically.
const ActivityTimeLayout = "2006-01-02T15:04:05.000Z"

// FormatActivityTime formats a time for storage in project_activities.
func FormatActivityTime(t time.Time) string {
	return t.UTC().Format(ActivityTimeLayout)
}

// ProjectActivityQuery selects a page of activity history, newest first.
type ProjectActivityQuery struct {
	ProjectID string
	// NotBefore hides entries older than the retention window.
	NotBefore time.Time
	// EntityType filters on one entity type; empty means all.
	EntityType string
	// BeforeOccurredAt and BeforeID continue after the last entry of the previous page.
	BeforeOccurredAt string
	BeforeID         string
	Limit            int
}

func (r *sqliteProjectRepository) GetFolderByID(ctx context.Context, id string) (*domain.Folder, error) {
	var f domain.Folder
	err := r.db.QueryRowContext(ctx, `
		SELECT id, COALESCE(parent_id, ''), project_id, name, sort, COALESCE(created_at, ''), COALESCE(updated_at, '')
		FROM folders WHERE id = ?
	`, id).Scan(&f.ID, &f.ParentID, &f.ProjectID, &f.Name, &f.Sort, &f.CreatedAt, &f.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("failed to get folder: %w", err)
	}
	return &f, nil
}

func (r *sqliteProjectRepository) GetRequestByID(ctx context.Context, id string) (*domain.Request, error) {
	var req domain.Request
	err := r.db.QueryRowContext(ctx, `
		SELECT id, COALESCE(folder_id, ''), project_id, name, type, COALESCE(config, ''), sort, COALESCE(created_at, ''), COALESCE(updated_at, '')
		FROM requests WHERE id = ?
	`, id).Scan(&req.ID, &req.FolderID, &req.ProjectID, &req.Name, &req.Type, &req.Config, &req.Sort, &req.CreatedAt, &req.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("failed to get request: %w", err)
	}
	return &req, nil
}

func (r *sqliteProjectRepository) GetEnvironmentByID(ctx context.Context, id string) (*domain.Environment, error) {
	var env domain.Environment
	err := r.db.QueryRowContext(ctx, `
		SELECT id, project_id, name, color, COALESCE(created_at, ''), COALESCE(updated_at, '')
		FROM environments WHERE id = ?
	`, id).Scan(&env.ID, &env.ProjectID, &env.Name, &env.Color, &env.CreatedAt, &env.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("failed to get environment: %w", err)
	}
	env.Values = []*domain.EnvironmentValue{}

	rows, err := r.db.QueryContext(ctx, `
		SELECT id, env_id, name, value, COALESCE(created_at, ''), COALESCE(updated_at, '')
		FROM environment_values WHERE env_id = ? ORDER BY created_at ASC
	`, id)
	if err != nil {
		return nil, fmt.Errorf("failed to query environment values: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var v domain.EnvironmentValue
		if err := rows.Scan(&v.ID, &v.EnvID, &v.Name, &v.Value, &v.CreatedAt, &v.UpdatedAt); err != nil {
			return nil, fmt.Errorf("failed to scan environment value: %w", err)
		}
		env.Values = append(env.Values, &v)
	}
	return &env, rows.Err()
}

func (r *sqliteProjectRepository) CountFolderDescendants(ctx context.Context, folderID string) (int, int, error) {
	var folders, requests int
	err := r.db.QueryRowContext(ctx, `
		WITH RECURSIVE folder_tree AS (
			SELECT id FROM folders WHERE id = ?
			UNION ALL
			SELECT f.id FROM folders f JOIN folder_tree ft ON f.parent_id = ft.id
		)
		SELECT
			(SELECT COUNT(*) FROM folder_tree WHERE id != ?),
			(SELECT COUNT(*) FROM requests WHERE folder_id IN (SELECT id FROM folder_tree))
	`, folderID, folderID).Scan(&folders, &requests)
	if err != nil {
		return 0, 0, fmt.Errorf("failed to count folder descendants: %w", err)
	}
	return folders, requests, nil
}

func nullable(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func (r *sqliteProjectRepository) SaveProjectActivity(ctx context.Context, a *domain.ProjectActivity) error {
	if a == nil {
		return errors.New("activity is nil")
	}
	_, err := r.db.ExecContext(ctx, `
		INSERT OR IGNORE INTO project_activities
			(id, project_id, workspace_id, entity_type, entity_id, action, entity_name, details, actor_id, actor_name, occurred_at, synced_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, a.ID, a.ProjectID, a.WorkspaceID, a.EntityType, nullable(a.EntityID), a.Action, a.EntityName, a.Details,
		a.ActorID, a.ActorName, a.OccurredAt, nullable(a.SyncedAt))
	if err != nil {
		return fmt.Errorf("failed to save project activity: %w", err)
	}
	return nil
}

func (r *sqliteProjectRepository) UpsertPulledProjectActivities(ctx context.Context, activities []*domain.ProjectActivity) error {
	if len(activities) == 0 {
		return nil
	}
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("failed to begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	stmt, err := tx.PrepareContext(ctx, `
		INSERT INTO project_activities
			(id, project_id, workspace_id, entity_type, entity_id, action, entity_name, details, actor_id, actor_name, occurred_at, synced_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(id) DO UPDATE SET
			actor_id = excluded.actor_id,
			actor_name = excluded.actor_name,
			workspace_id = excluded.workspace_id,
			synced_at = COALESCE(project_activities.synced_at, excluded.synced_at)
	`)
	if err != nil {
		return fmt.Errorf("failed to prepare activity upsert: %w", err)
	}
	defer stmt.Close()

	for _, a := range activities {
		if _, err := stmt.ExecContext(ctx, a.ID, a.ProjectID, a.WorkspaceID, a.EntityType, nullable(a.EntityID), a.Action,
			a.EntityName, a.Details, a.ActorID, a.ActorName, a.OccurredAt, a.SyncedAt); err != nil {
			return fmt.Errorf("failed to upsert pulled activity: %w", err)
		}
	}
	return tx.Commit()
}

func scanActivities(rows *sql.Rows) ([]*domain.ProjectActivity, error) {
	defer rows.Close()
	var result []*domain.ProjectActivity
	for rows.Next() {
		var a domain.ProjectActivity
		if err := rows.Scan(&a.ID, &a.ProjectID, &a.WorkspaceID, &a.EntityType, &a.EntityID, &a.Action,
			&a.EntityName, &a.Details, &a.ActorID, &a.ActorName, &a.OccurredAt, &a.SyncedAt); err != nil {
			return nil, fmt.Errorf("failed to scan project activity: %w", err)
		}
		result = append(result, &a)
	}
	return result, rows.Err()
}

const activityColumns = `id, project_id, workspace_id, entity_type, COALESCE(entity_id, ''), action,
	COALESCE(entity_name, ''), COALESCE(details, ''), COALESCE(actor_id, ''), COALESCE(actor_name, ''), occurred_at, COALESCE(synced_at, '')`

func (r *sqliteProjectRepository) GetProjectActivities(ctx context.Context, q ProjectActivityQuery) ([]*domain.ProjectActivity, error) {
	limit := q.Limit
	if limit <= 0 {
		limit = 50
	}

	var where []string
	var args []any
	where = append(where, "project_id = ?")
	args = append(args, q.ProjectID)
	if !q.NotBefore.IsZero() {
		where = append(where, "occurred_at >= ?")
		args = append(args, FormatActivityTime(q.NotBefore))
	}
	if q.EntityType != "" {
		where = append(where, "entity_type = ?")
		args = append(args, q.EntityType)
	}
	if q.BeforeOccurredAt != "" {
		where = append(where, "(occurred_at < ? OR (occurred_at = ? AND id < ?))")
		args = append(args, q.BeforeOccurredAt, q.BeforeOccurredAt, q.BeforeID)
	}
	args = append(args, limit)

	rows, err := r.db.QueryContext(ctx,
		"SELECT "+activityColumns+" FROM project_activities WHERE "+strings.Join(where, " AND ")+
			" ORDER BY occurred_at DESC, id DESC LIMIT ?", args...)
	if err != nil {
		return nil, fmt.Errorf("failed to query project activities: %w", err)
	}
	return scanActivities(rows)
}

func (r *sqliteProjectRepository) GetUnsyncedProjectActivities(ctx context.Context, limit int) ([]*domain.ProjectActivity, error) {
	if limit <= 0 {
		limit = 100
	}
	rows, err := r.db.QueryContext(ctx,
		"SELECT "+activityColumns+" FROM project_activities WHERE synced_at IS NULL ORDER BY occurred_at ASC, id ASC LIMIT ?", limit)
	if err != nil {
		return nil, fmt.Errorf("failed to query unsynced project activities: %w", err)
	}
	return scanActivities(rows)
}

func (r *sqliteProjectRepository) MarkProjectActivitiesSynced(ctx context.Context, ids []string, syncedAt time.Time) error {
	if len(ids) == 0 {
		return nil
	}
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("failed to begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	stmt, err := tx.PrepareContext(ctx, "UPDATE project_activities SET synced_at = ? WHERE id = ? AND synced_at IS NULL")
	if err != nil {
		return fmt.Errorf("failed to prepare mark-synced stmt: %w", err)
	}
	defer stmt.Close()
	ts := FormatActivityTime(syncedAt)
	for _, id := range ids {
		if _, err := stmt.ExecContext(ctx, ts, id); err != nil {
			return fmt.Errorf("failed to mark activity synced: %w", err)
		}
	}
	return tx.Commit()
}

func (r *sqliteProjectRepository) PurgeExpiredProjectActivities(ctx context.Context, now time.Time) (int64, error) {
	// Retention depends on the workspace type: Pro keeps 60 days, everything else (Free, guest, unknown) 7 days.
	res, err := r.db.ExecContext(ctx, `
		DELETE FROM project_activities WHERE id IN (
			SELECT a.id
			FROM project_activities a
			LEFT JOIN workspaces w ON w.id = a.workspace_id
			WHERE a.occurred_at < CASE WHEN w.type = 'pro' THEN ? ELSE ? END
		)
	`, FormatActivityTime(now.Add(-domain.ActivityRetentionPro)), FormatActivityTime(now.Add(-domain.ActivityRetentionFree)))
	if err != nil {
		return 0, fmt.Errorf("failed to purge expired project activities: %w", err)
	}
	return res.RowsAffected()
}
