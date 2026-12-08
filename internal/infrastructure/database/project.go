package database

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/rs/zerolog/log"
)

type ProjectRepository interface {
	UpsertProjects(ctx context.Context, projects []*domain.Project) error
	GetLocalProjectsByWorkspace(ctx context.Context, workspaceID string) ([]*domain.Project, error)
	GetProjectByID(ctx context.Context, id string) (*domain.Project, error)
	UpdateProject(ctx context.Context, id, name, description string) error
	DeleteProject(ctx context.Context, id string) error
	UpsertEnvironments(ctx context.Context, projectID string, envs []*domain.Environment) error
	GetLocalEnvironmentsByProject(ctx context.Context, projectID string) ([]*domain.Environment, error)
	UpsertEnvironment(ctx context.Context, env *domain.Environment) error
	DeleteEnvironment(ctx context.Context, id string) error
	UpsertFolders(ctx context.Context, projectID string, folders []*domain.Folder) error
	GetLocalFoldersByProject(ctx context.Context, projectID string) ([]*domain.Folder, error)
	UpsertFolder(ctx context.Context, folder *domain.Folder) error
	DeleteFolder(ctx context.Context, id string) error
	UpsertRequests(ctx context.Context, projectID string, requests []*domain.Request) error
	GetLocalRequestsByProject(ctx context.Context, projectID string) ([]*domain.Request, error)
	UpsertRequest(ctx context.Context, req *domain.Request) error
	DeleteRequest(ctx context.Context, id string) error
	GetLocalTestSuitesByProject(ctx context.Context, projectID string) ([]*domain.TestSuite, error)
	GetTestSuiteByID(ctx context.Context, id string) (*domain.TestSuite, error)
	UpsertTestSuite(ctx context.Context, suite *domain.TestSuite) error
	DeleteTestSuite(ctx context.Context, id string) error
	SaveRequestHistory(ctx context.Context, history *domain.RequestHistory) error
	GetRequestHistoriesByProject(ctx context.Context, projectID string, limit int) ([]*domain.RequestHistory, error)
	ClearRequestHistoriesByProject(ctx context.Context, projectID string) error
	DeleteRequestHistory(ctx context.Context, id string) error

	// Lookups used to detect what changed on save. They return (nil, nil) when the record does not exist.
	GetFolderByID(ctx context.Context, id string) (*domain.Folder, error)
	GetRequestByID(ctx context.Context, id string) (*domain.Request, error)
	GetEnvironmentByID(ctx context.Context, id string) (*domain.Environment, error)
	// CountFolderDescendants returns the number of sub-folders (excluding the folder itself) and requests under a folder.
	CountFolderDescendants(ctx context.Context, folderID string) (folders int, requests int, err error)

	// Activity history
	SaveProjectActivity(ctx context.Context, activity *domain.ProjectActivity) error
	UpsertPulledProjectActivities(ctx context.Context, activities []*domain.ProjectActivity) error
	GetProjectActivities(ctx context.Context, query ProjectActivityQuery) ([]*domain.ProjectActivity, error)
	GetUnsyncedProjectActivities(ctx context.Context, limit int) ([]*domain.ProjectActivity, error)
	MarkProjectActivitiesSynced(ctx context.Context, ids []string, syncedAt time.Time) error
	PurgeExpiredProjectActivities(ctx context.Context, now time.Time) (int64, error)
}

type sqliteProjectRepository struct {
	db DB
}

func NewProjectRepository(db DB) ProjectRepository {
	return &sqliteProjectRepository{db: db}
}

func (r *sqliteProjectRepository) UpsertProjects(ctx context.Context, projects []*domain.Project) error {
	if len(projects) == 0 {
		return nil
	}

	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("failed to begin transaction: %w", err)
	}
	defer func() {
		_ = tx.Rollback()
	}()

	stmt, err := tx.PrepareContext(ctx, `
		INSERT INTO projects (id, workspace_id, name, description, role, status, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(id) DO UPDATE SET
			workspace_id = excluded.workspace_id,
			name = excluded.name,
			description = excluded.description,
			role = excluded.role,
			status = excluded.status,
			created_at = excluded.created_at,
			updated_at = excluded.updated_at
	`)
	if err != nil {
		return fmt.Errorf("failed to prepare upsert projects statement: %w", err)
	}
	defer stmt.Close()

	for _, p := range projects {
		if strings.EqualFold(p.Status, "deleted") {
			_, _ = tx.ExecContext(ctx, "DELETE FROM requests WHERE project_id = ?", p.ID)
			_, _ = tx.ExecContext(ctx, "DELETE FROM folders WHERE project_id = ?", p.ID)
			_, _ = tx.ExecContext(ctx, "DELETE FROM environment_values WHERE env_id IN (SELECT id FROM environments WHERE project_id = ?)", p.ID)
			_, _ = tx.ExecContext(ctx, "DELETE FROM environments WHERE project_id = ?", p.ID)
			_, _ = tx.ExecContext(ctx, "DELETE FROM projects WHERE id = ?", p.ID)
			continue
		}

		_, err := stmt.ExecContext(ctx,
			p.ID,
			p.WorkspaceID,
			p.Name,
			p.Description,
			p.Role,
			p.Status,
			p.CreatedAt,
			p.UpdatedAt,
		)
		if err != nil {
			log.Error().Err(err).Str("project_id", p.ID).Msg("Failed to upsert project into sqlite")
			return fmt.Errorf("failed to execute upsert project: %w", err)
		}
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("failed to commit project transaction: %w", err)
	}

	log.Info().Int("count", len(projects)).Msg("Successfully upserted projects to local SQLite")
	return nil
}

func (r *sqliteProjectRepository) GetLocalProjectsByWorkspace(ctx context.Context, workspaceID string) ([]*domain.Project, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT id, workspace_id, name, COALESCE(description, ''), COALESCE(role, ''), status, COALESCE(created_at, ''), COALESCE(updated_at, '')
		FROM projects
		WHERE workspace_id = ? AND status != 'deleted'
		ORDER BY created_at ASC
	`, workspaceID)
	if err != nil {
		return nil, fmt.Errorf("failed to query local projects: %w", err)
	}
	defer rows.Close()

	var result []*domain.Project
	for rows.Next() {
		var p domain.Project
		if err := rows.Scan(
			&p.ID,
			&p.WorkspaceID,
			&p.Name,
			&p.Description,
			&p.Role,
			&p.Status,
			&p.CreatedAt,
			&p.UpdatedAt,
		); err != nil {
			return nil, fmt.Errorf("failed to scan project row: %w", err)
		}
		result = append(result, &p)
	}

	return result, nil
}

func (r *sqliteProjectRepository) GetProjectByID(ctx context.Context, id string) (*domain.Project, error) {
	row := r.db.QueryRowContext(ctx, `
		SELECT id, workspace_id, name, COALESCE(description, ''), COALESCE(role, ''), status, COALESCE(created_at, ''), COALESCE(updated_at, '')
		FROM projects
		WHERE id = ?
	`, id)

	var p domain.Project
	if err := row.Scan(
		&p.ID,
		&p.WorkspaceID,
		&p.Name,
		&p.Description,
		&p.Role,
		&p.Status,
		&p.CreatedAt,
		&p.UpdatedAt,
	); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, fmt.Errorf("project not found")
		}
		return nil, fmt.Errorf("failed to get project by id: %w", err)
	}

	return &p, nil
}

func (r *sqliteProjectRepository) UpdateProject(ctx context.Context, id, name, description string) error {
	stmt, err := r.db.PrepareContext(ctx, `
		UPDATE projects 
		SET name = ?, description = ?, updated_at = CURRENT_TIMESTAMP 
		WHERE id = ?
	`)
	if err != nil {
		return fmt.Errorf("failed to prepare update project statement: %w", err)
	}
	defer stmt.Close()

	res, err := stmt.ExecContext(ctx, name, description, id)
	if err != nil {
		return fmt.Errorf("failed to execute update project: %w", err)
	}

	rowsAffected, _ := res.RowsAffected()
	log.Info().Str("project_id", id).Str("new_name", name).Int64("rows_affected", rowsAffected).Msg("Updated project in local SQLite")
	return nil
}

func (r *sqliteProjectRepository) DeleteProject(ctx context.Context, id string) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("failed to begin delete project tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	_, _ = tx.ExecContext(ctx, "DELETE FROM request_histories WHERE project_id = ?", id)
	_, _ = tx.ExecContext(ctx, "DELETE FROM project_activities WHERE project_id = ?", id)
	_, _ = tx.ExecContext(ctx, "DELETE FROM requests WHERE project_id = ?", id)
	_, _ = tx.ExecContext(ctx, "DELETE FROM folders WHERE project_id = ?", id)
	_, _ = tx.ExecContext(ctx, "DELETE FROM environment_values WHERE env_id IN (SELECT id FROM environments WHERE project_id = ?)", id)
	_, _ = tx.ExecContext(ctx, "DELETE FROM environments WHERE project_id = ?", id)

	_, err = tx.ExecContext(ctx, "DELETE FROM projects WHERE id = ?", id)
	if err != nil {
		return fmt.Errorf("failed to delete project from sqlite: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("failed to commit delete project tx: %w", err)
	}

	log.Info().Str("project_id", id).Msg("Deleted project and all associated resources from local SQLite")
	return nil
}

func (r *sqliteProjectRepository) UpsertEnvironments(ctx context.Context, projectID string, envs []*domain.Environment) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("failed to begin tx: %w", err)
	}
	defer func() {
		_ = tx.Rollback()
	}()

	for _, env := range envs {
		if env.ProjectID == "" {
			env.ProjectID = projectID
		}
		_, err := tx.ExecContext(ctx, `
			INSERT INTO environments (id, project_id, name, color, created_at, updated_at)
			VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
			ON CONFLICT(id) DO UPDATE SET
				name = excluded.name,
				color = excluded.color,
				updated_at = CURRENT_TIMESTAMP
		`, env.ID, env.ProjectID, env.Name, env.Color)
		if err != nil {
			return fmt.Errorf("failed to upsert environment: %w", err)
		}

		_, _ = tx.ExecContext(ctx, `DELETE FROM environment_values WHERE env_id = ?`, env.ID)

		for _, val := range env.Values {
			_, err := tx.ExecContext(ctx, `
				INSERT INTO environment_values (id, env_id, name, value, created_at, updated_at)
				VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
				ON CONFLICT(id) DO UPDATE SET
					name = excluded.name,
					value = excluded.value,
					updated_at = CURRENT_TIMESTAMP
			`, val.ID, env.ID, val.Name, val.Value)
			if err != nil {
				return fmt.Errorf("failed to insert environment value: %w", err)
			}
		}
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("failed to commit tx: %w", err)
	}

	return nil
}

func (r *sqliteProjectRepository) GetLocalEnvironmentsByProject(ctx context.Context, projectID string) ([]*domain.Environment, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT id, project_id, name, color, COALESCE(created_at, ''), COALESCE(updated_at, '')
		FROM environments
		WHERE project_id = ?
		ORDER BY created_at ASC
	`, projectID)
	if err != nil {
		return nil, fmt.Errorf("failed to query local environments: %w", err)
	}
	defer rows.Close()

	var envs []*domain.Environment
	envMap := make(map[string]*domain.Environment)

	for rows.Next() {
		var env domain.Environment
		if err := rows.Scan(&env.ID, &env.ProjectID, &env.Name, &env.Color, &env.CreatedAt, &env.UpdatedAt); err != nil {
			return nil, fmt.Errorf("failed to scan environment: %w", err)
		}
		env.Values = []*domain.EnvironmentValue{}
		envs = append(envs, &env)
		envMap[env.ID] = &env
	}

	if len(envs) == 0 {
		return envs, nil
	}

	valRows, err := r.db.QueryContext(ctx, `
		SELECT ev.id, ev.env_id, ev.name, ev.value, COALESCE(ev.created_at, ''), COALESCE(ev.updated_at, '')
		FROM environment_values ev
		INNER JOIN environments e ON ev.env_id = e.id
		WHERE e.project_id = ?
		ORDER BY ev.created_at ASC
	`, projectID)
	if err != nil {
		return nil, fmt.Errorf("failed to query local environment values: %w", err)
	}
	defer valRows.Close()

	for valRows.Next() {
		var val domain.EnvironmentValue
		if err := valRows.Scan(&val.ID, &val.EnvID, &val.Name, &val.Value, &val.CreatedAt, &val.UpdatedAt); err != nil {
			return nil, fmt.Errorf("failed to scan environment value: %w", err)
		}
		if parent, ok := envMap[val.EnvID]; ok {
			parent.Values = append(parent.Values, &val)
		}
	}

	return envs, nil
}

func (r *sqliteProjectRepository) UpsertEnvironment(ctx context.Context, env *domain.Environment) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("failed to begin tx: %w", err)
	}
	defer func() {
		_ = tx.Rollback()
	}()

	_, err = tx.ExecContext(ctx, `
		INSERT INTO environments (id, project_id, name, color, created_at, updated_at)
		VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
		ON CONFLICT(id) DO UPDATE SET
			name = excluded.name,
			color = excluded.color,
			updated_at = CURRENT_TIMESTAMP
	`, env.ID, env.ProjectID, env.Name, env.Color)
	if err != nil {
		return fmt.Errorf("failed to upsert environment: %w", err)
	}

	_, _ = tx.ExecContext(ctx, `DELETE FROM environment_values WHERE env_id = ?`, env.ID)

	for _, val := range env.Values {
		_, err := tx.ExecContext(ctx, `
			INSERT INTO environment_values (id, env_id, name, value, created_at, updated_at)
			VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
			ON CONFLICT(id) DO UPDATE SET
				name = excluded.name,
				value = excluded.value,
				updated_at = CURRENT_TIMESTAMP
		`, val.ID, env.ID, val.Name, val.Value)
		if err != nil {
			return fmt.Errorf("failed to insert environment value: %w", err)
		}
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("failed to commit tx: %w", err)
	}

	return nil
}

func (r *sqliteProjectRepository) DeleteEnvironment(ctx context.Context, id string) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() {
		_ = tx.Rollback()
	}()

	_, _ = tx.ExecContext(ctx, `DELETE FROM environment_values WHERE env_id = ?`, id)
	_, err = tx.ExecContext(ctx, `DELETE FROM environments WHERE id = ?`, id)
	if err != nil {
		return fmt.Errorf("failed to delete environment from sqlite: %w", err)
	}

	return tx.Commit()
}

func (r *sqliteProjectRepository) UpsertFolders(ctx context.Context, projectID string, folders []*domain.Folder) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("failed to begin tx: %w", err)
	}
	defer func() {
		_ = tx.Rollback()
	}()

	stmt, err := tx.PrepareContext(ctx, `
		INSERT INTO folders (id, parent_id, project_id, name, sort, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
		ON CONFLICT(id) DO UPDATE SET
			parent_id = excluded.parent_id,
			name = excluded.name,
			sort = excluded.sort,
			updated_at = CURRENT_TIMESTAMP
	`)
	if err != nil {
		return fmt.Errorf("failed to prepare upsert folder stmt: %w", err)
	}
	defer stmt.Close()

	for _, f := range folders {
		if f.ProjectID == "" {
			f.ProjectID = projectID
		}
		var parentID any = nil
		if f.ParentID != "" {
			parentID = f.ParentID
		}
		_, err := stmt.ExecContext(ctx, f.ID, parentID, f.ProjectID, f.Name, f.Sort)
		if err != nil {
			return fmt.Errorf("failed to upsert folder: %w", err)
		}
	}

	return tx.Commit()
}

func (r *sqliteProjectRepository) GetLocalFoldersByProject(ctx context.Context, projectID string) ([]*domain.Folder, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT id, COALESCE(parent_id, ''), project_id, name, sort, COALESCE(created_at, ''), COALESCE(updated_at, '')
		FROM folders
		WHERE project_id = ?
		ORDER BY sort ASC, created_at ASC
	`, projectID)
	if err != nil {
		return nil, fmt.Errorf("failed to query local folders: %w", err)
	}
	defer rows.Close()

	var folders []*domain.Folder
	for rows.Next() {
		var f domain.Folder
		if err := rows.Scan(&f.ID, &f.ParentID, &f.ProjectID, &f.Name, &f.Sort, &f.CreatedAt, &f.UpdatedAt); err != nil {
			return nil, fmt.Errorf("failed to scan folder: %w", err)
		}
		folders = append(folders, &f)
	}
	return folders, nil
}

func (r *sqliteProjectRepository) UpsertFolder(ctx context.Context, folder *domain.Folder) error {
	var parentID any = nil
	if folder.ParentID != "" {
		parentID = folder.ParentID
	}
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO folders (id, parent_id, project_id, name, sort, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
		ON CONFLICT(id) DO UPDATE SET
			parent_id = excluded.parent_id,
			name = excluded.name,
			sort = excluded.sort,
			updated_at = CURRENT_TIMESTAMP
	`, folder.ID, parentID, folder.ProjectID, folder.Name, folder.Sort)
	if err != nil {
		return fmt.Errorf("failed to upsert folder: %w", err)
	}
	return nil
}

func (r *sqliteProjectRepository) DeleteFolder(ctx context.Context, id string) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("failed to begin tx: %w", err)
	}
	defer func() {
		_ = tx.Rollback()
	}()

	// Delete descendant requests first (using recursive CTE)
	_, err = tx.ExecContext(ctx, `
		WITH RECURSIVE folder_tree AS (
			SELECT id FROM folders WHERE id = ?
			UNION ALL
			SELECT f.id FROM folders f
			JOIN folder_tree ft ON f.parent_id = ft.id
		)
		DELETE FROM requests WHERE folder_id IN (SELECT id FROM folder_tree)
	`, id)
	if err != nil {
		return fmt.Errorf("failed to delete child requests from sqlite: %w", err)
	}

	// Delete folder and all its subfolders (using recursive CTE)
	_, err = tx.ExecContext(ctx, `
		WITH RECURSIVE folder_tree AS (
			SELECT id FROM folders WHERE id = ?
			UNION ALL
			SELECT f.id FROM folders f
			JOIN folder_tree ft ON f.parent_id = ft.id
		)
		DELETE FROM folders WHERE id IN (SELECT id FROM folder_tree)
	`, id)
	if err != nil {
		return fmt.Errorf("failed to delete folders from sqlite: %w", err)
	}

	return tx.Commit()
}

func (r *sqliteProjectRepository) UpsertRequests(ctx context.Context, projectID string, requests []*domain.Request) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("failed to begin tx: %w", err)
	}
	defer func() {
		_ = tx.Rollback()
	}()

	stmt, err := tx.PrepareContext(ctx, `
		INSERT INTO requests (id, folder_id, project_id, name, type, config, sort, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
		ON CONFLICT(id) DO UPDATE SET
			folder_id = excluded.folder_id,
			name = excluded.name,
			type = excluded.type,
			config = excluded.config,
			sort = excluded.sort,
			updated_at = CURRENT_TIMESTAMP
	`)
	if err != nil {
		return fmt.Errorf("failed to prepare upsert request stmt: %w", err)
	}
	defer stmt.Close()

	for _, req := range requests {
		if req.ProjectID == "" {
			req.ProjectID = projectID
		}
		var folderID, config any = nil, nil
		if req.FolderID != "" {
			folderID = req.FolderID
		}
		if req.Config != "" {
			config = req.Config
		}

		_, err := stmt.ExecContext(ctx, req.ID, folderID, req.ProjectID, req.Name, req.Type, config, req.Sort)
		if err != nil {
			return fmt.Errorf("failed to upsert request in sqlite: %w", err)
		}
	}

	return tx.Commit()
}

func (r *sqliteProjectRepository) GetLocalRequestsByProject(ctx context.Context, projectID string) ([]*domain.Request, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT id, COALESCE(folder_id, ''), project_id, name, type, COALESCE(config, ''), sort, COALESCE(created_at, ''), COALESCE(updated_at, '')
		FROM requests
		WHERE project_id = ?
		ORDER BY sort ASC, created_at ASC
	`, projectID)
	if err != nil {
		return nil, fmt.Errorf("failed to query local requests: %w", err)
	}
	defer rows.Close()

	var result []*domain.Request
	for rows.Next() {
		var req domain.Request
		if err := rows.Scan(
			&req.ID,
			&req.FolderID,
			&req.ProjectID,
			&req.Name,
			&req.Type,
			&req.Config,
			&req.Sort,
			&req.CreatedAt,
			&req.UpdatedAt,
		); err != nil {
			return nil, fmt.Errorf("failed to scan request: %w", err)
		}
		result = append(result, &req)
	}

	return result, nil
}

func (r *sqliteProjectRepository) UpsertRequest(ctx context.Context, req *domain.Request) error {
	var folderID, config any = nil, nil
	if req.FolderID != "" {
		folderID = req.FolderID
	}
	if req.Config != "" {
		config = req.Config
	}

	_, err := r.db.ExecContext(ctx, `
		INSERT INTO requests (id, folder_id, project_id, name, type, config, sort, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
		ON CONFLICT(id) DO UPDATE SET
			folder_id = excluded.folder_id,
			name = excluded.name,
			type = excluded.type,
			config = excluded.config,
			sort = excluded.sort,
			updated_at = CURRENT_TIMESTAMP
	`, req.ID, folderID, req.ProjectID, req.Name, req.Type, config, req.Sort)
	if err != nil {
		return fmt.Errorf("failed to upsert request to sqlite: %w", err)
	}

	return nil
}

func (r *sqliteProjectRepository) DeleteRequest(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, `DELETE FROM requests WHERE id = ?`, id)
	if err != nil {
		return fmt.Errorf("failed to delete request from sqlite: %w", err)
	}
	return nil
}

func (r *sqliteProjectRepository) GetLocalTestSuitesByProject(ctx context.Context, projectID string) ([]*domain.TestSuite, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT id, project_id, name, COALESCE(config, ''), sort, COALESCE(created_at, ''), COALESCE(updated_at, '')
		FROM test_suites
		WHERE project_id = ?
		ORDER BY sort ASC, created_at ASC
	`, projectID)
	if err != nil {
		return nil, fmt.Errorf("failed to query local test suites: %w", err)
	}
	defer rows.Close()

	var result []*domain.TestSuite
	for rows.Next() {
		var suite domain.TestSuite
		if err := rows.Scan(
			&suite.ID,
			&suite.ProjectID,
			&suite.Name,
			&suite.Config,
			&suite.Sort,
			&suite.CreatedAt,
			&suite.UpdatedAt,
		); err != nil {
			return nil, fmt.Errorf("failed to scan test suite: %w", err)
		}
		result = append(result, &suite)
	}

	return result, nil
}

func (r *sqliteProjectRepository) GetTestSuiteByID(ctx context.Context, id string) (*domain.TestSuite, error) {
	row := r.db.QueryRowContext(ctx, `
		SELECT id, project_id, name, COALESCE(config, ''), sort, COALESCE(created_at, ''), COALESCE(updated_at, '')
		FROM test_suites
		WHERE id = ?
	`, id)

	var suite domain.TestSuite
	if err := row.Scan(
		&suite.ID,
		&suite.ProjectID,
		&suite.Name,
		&suite.Config,
		&suite.Sort,
		&suite.CreatedAt,
		&suite.UpdatedAt,
	); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to query test suite: %w", err)
	}

	return &suite, nil
}

func (r *sqliteProjectRepository) UpsertTestSuite(ctx context.Context, suite *domain.TestSuite) error {
	var config any = nil
	if suite.Config != "" {
		config = suite.Config
	}

	_, err := r.db.ExecContext(ctx, `
		INSERT INTO test_suites (id, project_id, name, config, sort, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
		ON CONFLICT(id) DO UPDATE SET
			name = excluded.name,
			config = excluded.config,
			sort = excluded.sort,
			updated_at = CURRENT_TIMESTAMP
	`, suite.ID, suite.ProjectID, suite.Name, config, suite.Sort)
	if err != nil {
		return fmt.Errorf("failed to upsert test suite to sqlite: %w", err)
	}

	return nil
}

func (r *sqliteProjectRepository) DeleteTestSuite(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, `DELETE FROM test_suites WHERE id = ?`, id)
	if err != nil {
		return fmt.Errorf("failed to delete test suite from sqlite: %w", err)
	}
	return nil
}

func (r *sqliteProjectRepository) SaveRequestHistory(ctx context.Context, history *domain.RequestHistory) error {
	if history == nil {
		return errors.New("history is nil")
	}

	var reqID any = nil
	if history.RequestID != "" {
		reqID = history.RequestID
	}

	_, err := r.db.ExecContext(ctx, `
		INSERT INTO request_histories (id, project_id, workspace_id, request_id, name, method, url, status, status_text, time_ms, size_bytes, request_data, response_data, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
		ON CONFLICT(id) DO UPDATE SET
			status = excluded.status,
			status_text = excluded.status_text,
			time_ms = excluded.time_ms,
			size_bytes = excluded.size_bytes,
			request_data = excluded.request_data,
			response_data = excluded.response_data
	`, history.ID, history.ProjectID, history.WorkspaceID, reqID, history.Name, history.Method, history.URL, history.Status, history.StatusText, history.TimeMs, history.SizeBytes, history.RequestData, history.ResponseData)
	if err != nil {
		return fmt.Errorf("failed to save request history to sqlite: %w", err)
	}
	return nil
}

func (r *sqliteProjectRepository) GetRequestHistoriesByProject(ctx context.Context, projectID string, limit int) ([]*domain.RequestHistory, error) {
	if limit <= 0 {
		limit = 50
	}
	rows, err := r.db.QueryContext(ctx, `
		SELECT id, project_id, workspace_id, COALESCE(request_id, ''), name, method, url, status, COALESCE(status_text, ''), time_ms, size_bytes, request_data, response_data, created_at
		FROM request_histories
		WHERE project_id = ?
		ORDER BY created_at DESC
		LIMIT ?
	`, projectID, limit)
	if err != nil {
		return nil, fmt.Errorf("failed to query request histories from sqlite: %w", err)
	}
	defer rows.Close()

	var result []*domain.RequestHistory
	for rows.Next() {
		h := &domain.RequestHistory{}
		if err := rows.Scan(
			&h.ID,
			&h.ProjectID,
			&h.WorkspaceID,
			&h.RequestID,
			&h.Name,
			&h.Method,
			&h.URL,
			&h.Status,
			&h.StatusText,
			&h.TimeMs,
			&h.SizeBytes,
			&h.RequestData,
			&h.ResponseData,
			&h.CreatedAt,
		); err != nil {
			return nil, fmt.Errorf("failed to scan request history row: %w", err)
		}
		result = append(result, h)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("error during request histories iteration: %w", err)
	}
	return result, nil
}

func (r *sqliteProjectRepository) ClearRequestHistoriesByProject(ctx context.Context, projectID string) error {
	_, err := r.db.ExecContext(ctx, `DELETE FROM request_histories WHERE project_id = ?`, projectID)
	if err != nil {
		return fmt.Errorf("failed to clear request histories for project: %w", err)
	}
	return nil
}

func (r *sqliteProjectRepository) DeleteRequestHistory(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, `DELETE FROM request_histories WHERE id = ?`, id)
	if err != nil {
		return fmt.Errorf("failed to delete request history: %w", err)
	}
	return nil
}
