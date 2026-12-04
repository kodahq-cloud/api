package database_test

import (
	"context"
	"database/sql"
	"fmt"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/kodahq-cloud/api/database/migration"
	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/infrastructure/database"

	_ "modernc.org/sqlite"
)

func setupTestDB(t *testing.T) *sql.DB {
	tempDir := t.TempDir()
	dbPath := filepath.Join(tempDir, "test_repos.db")

	if err := migration.RunMigrations(dbPath); err != nil {
		t.Fatalf("migration failed: %v", err)
	}

	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("failed to open sqlite: %v", err)
	}

	return db
}

func TestWorkspaceRepository_SQLite(t *testing.T) {
	db := setupTestDB(t)
	defer db.Close()

	repo := database.NewWorkspaceRepository(db)
	ctx := context.Background()

	wsList := []*domain.Workspace{
		{
			ID:           "ws-1",
			Name:         "Main Workspace",
			Status:       "active",
			Role:         "owner",
			DEKEncrypted: "enc-dek-1",
			InviteKey:    "inv-1",
			CreatedAt:    time.Now().UTC().Format(time.RFC3339),
			UpdatedAt:    time.Now().UTC().Format(time.RFC3339),
		},
		{
			ID:           "ws-2",
			Name:         "Secondary Workspace",
			Status:       "active",
			Role:         "admin",
			DEKEncrypted: "enc-dek-2",
			InviteKey:    "inv-2",
			CreatedAt:    time.Now().UTC().Format(time.RFC3339),
			UpdatedAt:    time.Now().UTC().Format(time.RFC3339),
		},
	}

	// Empty list no-op
	if err := repo.UpsertWorkspaces(ctx, []*domain.Workspace{}); err != nil {
		t.Fatalf("UpsertWorkspaces empty failed: %v", err)
	}

	// 1. UpsertWorkspaces
	if err := repo.UpsertWorkspaces(ctx, wsList); err != nil {
		t.Fatalf("UpsertWorkspaces failed: %v", err)
	}

	// 1b. UpsertWorkspaces conflict update
	wsList[0].Name = "Re-upserted Main Workspace"
	if err := repo.UpsertWorkspaces(ctx, wsList); err != nil {
		t.Fatalf("UpsertWorkspaces conflict failed: %v", err)
	}

	// 2. GetLocalWorkspaces
	fetched, err := repo.GetLocalWorkspaces(ctx)
	if err != nil {
		t.Fatalf("GetLocalWorkspaces failed: %v", err)
	}
	if len(fetched) != 2 {
		t.Fatalf("expected 2 workspaces, got %d", len(fetched))
	}
	if fetched[0].Name != "Re-upserted Main Workspace" {
		t.Errorf("expected name 'Re-upserted Main Workspace', got '%s'", fetched[0].Name)
	}

	// 3. UpdateWorkspaceName
	if err := repo.UpdateWorkspaceName(ctx, "ws-1", "Updated Main Workspace"); err != nil {
		t.Fatalf("UpdateWorkspaceName failed: %v", err)
	}

	fetchedAfter, _ := repo.GetLocalWorkspaces(ctx)
	if fetchedAfter[0].Name != "Updated Main Workspace" {
		t.Errorf("expected updated name, got '%s'", fetchedAfter[0].Name)
	}

	// 4. DeleteWorkspace
	if err := repo.DeleteWorkspace(ctx, "ws-2"); err != nil {
		t.Fatalf("DeleteWorkspace failed: %v", err)
	}

	fetchedRemaining, _ := repo.GetLocalWorkspaces(ctx)
	if len(fetchedRemaining) != 1 {
		t.Errorf("expected 1 remaining workspace, got %d", len(fetchedRemaining))
	}

	// 5. Inactive owner included, inactive member excluded
	inactiveOwner := &domain.Workspace{
		ID:        "ws-inactive-owner",
		Name:      "Pending Payment WS",
		Status:    "inactive",
		Role:      "owner",
		CreatedAt: time.Now().UTC().Format(time.RFC3339),
		UpdatedAt: time.Now().UTC().Format(time.RFC3339),
	}
	inactiveMember := &domain.Workspace{
		ID:        "ws-inactive-member",
		Name:      "Hidden WS",
		Status:    "inactive",
		Role:      "member",
		CreatedAt: time.Now().UTC().Format(time.RFC3339),
		UpdatedAt: time.Now().UTC().Format(time.RFC3339),
	}
	if err := repo.UpsertWorkspaces(ctx, []*domain.Workspace{inactiveOwner, inactiveMember}); err != nil {
		t.Fatalf("Upsert inactive workspaces failed: %v", err)
	}

	fetchedWithInactive, err := repo.GetLocalWorkspaces(ctx)
	if err != nil {
		t.Fatalf("GetLocalWorkspaces with inactive failed: %v", err)
	}
	// should be 2: ws-1 (active) + ws-inactive-owner (inactive owner). ws-inactive-member (member) should be omitted.
	if len(fetchedWithInactive) != 2 {
		t.Errorf("expected 2 workspaces (1 active + 1 inactive owner), got %d", len(fetchedWithInactive))
	}
}

func TestProjectRepository_SQLite(t *testing.T) {
	db := setupTestDB(t)
	defer db.Close()

	repo := database.NewProjectRepository(db)
	ctx := context.Background()

	projects := []*domain.Project{
		{
			ID:          "proj-1",
			WorkspaceID: "ws-1",
			Name:        "API Alpha",
			Description: "Alpha microservice",
			Role:        "owner",
			Status:      "active",
			CreatedAt:   time.Now().UTC().Format(time.RFC3339),
			UpdatedAt:   time.Now().UTC().Format(time.RFC3339),
		},
		{
			ID:          "proj-2",
			WorkspaceID: "ws-1",
			Name:        "API Beta",
			Description: "Beta microservice",
			Role:        "member",
			Status:      "active",
			CreatedAt:   time.Now().UTC().Format(time.RFC3339),
			UpdatedAt:   time.Now().UTC().Format(time.RFC3339),
		},
	}

	// Empty list no-op
	if err := repo.UpsertProjects(ctx, []*domain.Project{}); err != nil {
		t.Fatalf("UpsertProjects empty failed: %v", err)
	}

	// 1. UpsertProjects
	if err := repo.UpsertProjects(ctx, projects); err != nil {
		t.Fatalf("UpsertProjects failed: %v", err)
	}

	// 1b. UpsertProjects conflict update
	projects[0].Name = "Re-upserted API Alpha"
	if err := repo.UpsertProjects(ctx, projects); err != nil {
		t.Fatalf("UpsertProjects conflict failed: %v", err)
	}

	// 2. GetLocalProjectsByWorkspace
	byWS, err := repo.GetLocalProjectsByWorkspace(ctx, "ws-1")
	if err != nil {
		t.Fatalf("GetLocalProjectsByWorkspace failed: %v", err)
	}
	if len(byWS) != 2 {
		t.Fatalf("expected 2 projects, got %d", len(byWS))
	}
	if byWS[0].Name != "Re-upserted API Alpha" {
		t.Errorf("expected updated name 'Re-upserted API Alpha', got '%s'", byWS[0].Name)
	}

	// 3. GetProjectByID (Found & Not Found)
	p1, err := repo.GetProjectByID(ctx, "proj-1")
	if err != nil || p1 == nil || p1.Name != "Re-upserted API Alpha" {
		t.Errorf("GetProjectByID failed: %v", err)
	}

	pNotFound, err := repo.GetProjectByID(ctx, "proj-missing")
	if err == nil || pNotFound != nil {
		t.Error("expected error for missing project")
	}

	// 4. UpdateProject
	if err := repo.UpdateProject(ctx, "proj-1", "API Alpha Renamed", "Updated description"); err != nil {
		t.Fatalf("UpdateProject failed: %v", err)
	}

	p1Updated, _ := repo.GetProjectByID(ctx, "proj-1")
	if p1Updated.Name != "API Alpha Renamed" || p1Updated.Description != "Updated description" {
		t.Errorf("expected updated name & description, got %+v", p1Updated)
	}
}

func TestSyncPendingRepository_SQLite(t *testing.T) {
	db := setupTestDB(t)
	defer db.Close()

	repo := database.NewSyncPendingRepository(db)
	ctx := context.Background()

	// 1. CreateSyncPending
	p1 := &domain.SyncPending{
		ID:        "pending-ws-1",
		Type:      "workspace_update",
		Data:      `{"workspace_id":"ws-100","name":"EncryptedName"}`,
		CreatedAt: time.Now().UTC(),
	}
	p2 := &domain.SyncPending{
		ID:        "pending-proj-1",
		Type:      "project_update",
		Data:      `{"project_id":"proj-100","workspace_id":"ws-100","name":"EncryptedProj","description":"EncryptedDesc"}`,
		CreatedAt: time.Now().UTC(),
	}

	if err := repo.CreateSyncPending(ctx, p1); err != nil {
		t.Fatalf("CreateSyncPending p1 failed: %v", err)
	}
	if err := repo.CreateSyncPending(ctx, p2); err != nil {
		t.Fatalf("CreateSyncPending p2 failed: %v", err)
	}

	// 2. GetUnsentPendings
	unsent, err := repo.GetUnsentPendings(ctx)
	if err != nil {
		t.Fatalf("GetUnsentPendings failed: %v", err)
	}
	if len(unsent) != 2 {
		t.Fatalf("expected 2 unsent pendings, got %d", len(unsent))
	}

	// 3. MarkWorkspacePendingSent
	if err := repo.MarkWorkspacePendingSent(ctx, "ws-100"); err != nil {
		t.Fatalf("MarkWorkspacePendingSent failed: %v", err)
	}

	// 4. MarkProjectPendingSent
	if err := repo.MarkProjectPendingSent(ctx, "proj-100"); err != nil {
		t.Fatalf("MarkProjectPendingSent failed: %v", err)
	}

	unsentAfter, _ := repo.GetUnsentPendings(ctx)
	if len(unsentAfter) != 0 {
		t.Errorf("expected 0 unsent pendings after marking sent, got %d", len(unsentAfter))
	}

	// 5. MarkPendingSent by ID
	p3 := &domain.SyncPending{
		ID:        "pending-3",
		Type:      "project_create",
		Data:      `{}`,
		CreatedAt: time.Now().UTC(),
	}
	_ = repo.CreateSyncPending(ctx, p3)
	if err := repo.MarkPendingSent(ctx, "pending-3"); err != nil {
		t.Fatalf("MarkPendingSent failed: %v", err)
	}

	// 6. DeletePending
	if err := repo.DeletePending(ctx, "pending-3"); err != nil {
		t.Fatalf("DeletePending failed: %v", err)
	}

	// 7. Test workspace_create, workspace_delete, workspace_leave types
	pWSCreate := &domain.SyncPending{
		ID:        "pending-ws-create",
		Type:      "workspace_create",
		Data:      `{"id":"ws-100","name":"Name","dek_encrypted":"dek"}`,
		CreatedAt: time.Now().UTC(),
	}
	pWSDelete := &domain.SyncPending{
		ID:        "pending-ws-delete",
		Type:      "workspace_delete",
		Data:      `{"workspace_id":"ws-100"}`,
		CreatedAt: time.Now().UTC(),
	}
	pWSLeave := &domain.SyncPending{
		ID:        "pending-ws-leave",
		Type:      "workspace_leave",
		Data:      `{"workspace_id":"ws-100"}`,
		CreatedAt: time.Now().UTC(),
	}
	if err := repo.CreateSyncPending(ctx, pWSCreate); err != nil {
		t.Errorf("CreateSyncPending workspace_create failed: %v", err)
	}
	if err := repo.CreateSyncPending(ctx, pWSDelete); err != nil {
		t.Errorf("CreateSyncPending workspace_delete failed: %v", err)
	}
	if err := repo.CreateSyncPending(ctx, pWSLeave); err != nil {
		t.Errorf("CreateSyncPending workspace_leave failed: %v", err)
	}
	// 8. CreateSyncPending with empty ID, zero CreatedAt, and non-nil SentAt
	now := time.Now().UTC()
	pAuto := &domain.SyncPending{
		Type:   "project_create",
		Data:   `{}`,
		SentAt: &now,
	}
	if err := repo.CreateSyncPending(ctx, pAuto); err != nil {
		t.Errorf("CreateSyncPending auto ID failed: %v", err)
	}
	if pAuto.ID == "" {
		t.Error("expected generated ID")
	}
}

func TestRepositories_ClosedDBErrors(t *testing.T) {
	db := setupTestDB(t)
	db.Close() // close immediately

	ctx := context.Background()
	wsRepo := database.NewWorkspaceRepository(db)
	projRepo := database.NewProjectRepository(db)
	syncRepo := database.NewSyncPendingRepository(db)

	if err := wsRepo.UpsertWorkspaces(ctx, []*domain.Workspace{{ID: "1"}}); err == nil {
		t.Error("expected error on closed db for UpsertWorkspaces")
	}
	if _, err := wsRepo.GetLocalWorkspaces(ctx); err == nil {
		t.Error("expected error on closed db for GetLocalWorkspaces")
	}
	if err := wsRepo.UpdateWorkspaceName(ctx, "1", "name"); err == nil {
		t.Error("expected error on closed db for UpdateWorkspaceName")
	}
	if err := wsRepo.DeleteWorkspace(ctx, "1"); err == nil {
		t.Error("expected error on closed db for DeleteWorkspace")
	}

	if err := projRepo.UpsertProjects(ctx, []*domain.Project{{ID: "1"}}); err == nil {
		t.Error("expected error on closed db for UpsertProjects")
	}
	if _, err := projRepo.GetLocalProjectsByWorkspace(ctx, "ws-1"); err == nil {
		t.Error("expected error on closed db for GetLocalProjectsByWorkspace")
	}
	if _, err := projRepo.GetProjectByID(ctx, "1"); err == nil {
		t.Error("expected error on closed db for GetProjectByID")
	}
	if err := projRepo.UpdateProject(ctx, "1", "name", "desc"); err == nil {
		t.Error("expected error on closed db for UpdateProject")
	}

	if err := syncRepo.CreateSyncPending(ctx, &domain.SyncPending{ID: "1"}); err == nil {
		t.Error("expected error on closed db for CreateSyncPending")
	}
	if _, err := syncRepo.GetUnsentPendings(ctx); err == nil {
		t.Error("expected error on closed db for GetUnsentPendings")
	}
	if err := syncRepo.MarkPendingSent(ctx, "1"); err == nil {
		t.Error("expected error on closed db for MarkPendingSent")
	}
	if err := syncRepo.MarkWorkspacePendingSent(ctx, "ws-1"); err == nil {
		t.Error("expected error on closed db for MarkWorkspacePendingSent")
	}
	if err := syncRepo.MarkProjectPendingSent(ctx, "p-1"); err == nil {
		t.Error("expected error on closed db for MarkProjectPendingSent")
	}
	if err := syncRepo.DeletePending(ctx, "1"); err == nil {
		t.Error("expected error on closed db for DeletePending")
	}

	syncLatestRepo := database.NewSyncLatestRepository(db)
	if _, err := syncLatestRepo.GetLastSync(ctx, "pull_workspaces"); err == nil {
		t.Error("expected error on closed db for GetLastSync")
	}
	if err := syncLatestRepo.UpsertLastSync(ctx, "pull_workspaces", "2026-08-16T10:00:00Z"); err == nil {
		t.Error("expected error on closed db for UpsertLastSync")
	}
	if err := syncLatestRepo.ClearAllLastSync(ctx); err == nil {
		t.Error("expected error on closed db for ClearAllLastSync")
	}
	if err := syncLatestRepo.DeleteLastSync(ctx, "pull_workspaces"); err == nil {
		t.Error("expected error on closed db for DeleteLastSync")
	}
}

func TestSyncLatestRepository_SQLite(t *testing.T) {
	db := setupTestDB(t)
	defer db.Close()

	repo := database.NewSyncLatestRepository(db)
	ctx := context.Background()

	// 1. Get non-existent -> returns empty string, nil err
	lastSync, err := repo.GetLastSync(ctx, "pull_workspaces")
	if err != nil || lastSync != "" {
		t.Errorf("expected empty string for non-existent last_sync, got '%s', err: %v", lastSync, err)
	}

	// 2. Upsert
	ts1 := "2026-08-16T10:00:00Z"
	if err := repo.UpsertLastSync(ctx, "pull_workspaces", ts1); err != nil {
		t.Fatalf("UpsertLastSync failed: %v", err)
	}

	got, err := repo.GetLastSync(ctx, "pull_workspaces")
	if err != nil || got != ts1 {
		t.Errorf("expected '%s', got '%s', err: %v", ts1, got, err)
	}

	// 3. Upsert update (conflict)
	ts2 := "2026-08-16T10:05:00Z"
	if err := repo.UpsertLastSync(ctx, "pull_workspaces", ts2); err != nil {
		t.Fatalf("UpsertLastSync update failed: %v", err)
	}

	got2, err := repo.GetLastSync(ctx, "pull_workspaces")
	if err != nil || got2 != ts2 {
		t.Errorf("expected '%s', got '%s', err: %v", ts2, got2, err)
	}

	// 4. Multiple types
	if err := repo.UpsertLastSync(ctx, "pull_projects:ws-1", ts1); err != nil {
		t.Fatalf("UpsertLastSync project failed: %v", err)
	}

	gotProj, _ := repo.GetLastSync(ctx, "pull_projects:ws-1")
	if gotProj != ts1 {
		t.Errorf("expected project sync '%s', got '%s'", ts1, gotProj)
	}

	// 5. Delete single
	if err := repo.DeleteLastSync(ctx, "pull_projects:ws-1"); err != nil {
		t.Fatalf("DeleteLastSync failed: %v", err)
	}
	gotProjDeleted, _ := repo.GetLastSync(ctx, "pull_projects:ws-1")
	if gotProjDeleted != "" {
		t.Errorf("expected empty string after delete, got '%s'", gotProjDeleted)
	}

	// 6. Clear all
	if err := repo.ClearAllLastSync(ctx); err != nil {
		t.Fatalf("ClearAllLastSync failed: %v", err)
	}
	gotWS, _ := repo.GetLastSync(ctx, "pull_workspaces")
	if gotWS != "" {
		t.Errorf("expected empty string after ClearAllLastSync, got '%s'", gotWS)
	}
}

func TestFolderAndRequestRepository_SQLite(t *testing.T) {
	db := setupTestDB(t)
	defer db.Close()

	repo := database.NewProjectRepository(db)
	ctx := context.Background()

	// 1. Folders CRUD
	f1 := &domain.Folder{
		ID:        "folder-1",
		ProjectID: "proj-1",
		Name:      "Auth",
		Sort:      0,
	}
	f2 := &domain.Folder{
		ID:        "folder-2",
		ParentID:  "folder-1",
		ProjectID: "proj-1",
		Name:      "OAuth",
		Sort:      1,
	}

	if err := repo.UpsertFolders(ctx, "proj-1", []*domain.Folder{f1, f2}); err != nil {
		t.Fatalf("UpsertFolders failed: %v", err)
	}

	folders, err := repo.GetLocalFoldersByProject(ctx, "proj-1")
	if err != nil || len(folders) != 2 {
		t.Fatalf("expected 2 folders, got %d (err: %v)", len(folders), err)
	}

	// 2. Requests CRUD
	r1 := &domain.Request{
		ID:        "req-1",
		FolderID:  "folder-1",
		ProjectID: "proj-1",
		Name:      "Login",
		Type:      "rest",
		Config:    `{"method":"POST"}`,
		Sort:      0,
	}
	if err := repo.UpsertRequests(ctx, "proj-1", []*domain.Request{r1}); err != nil {
		t.Fatalf("UpsertRequests failed: %v", err)
	}

	reqs, err := repo.GetLocalRequestsByProject(ctx, "proj-1")
	if err != nil || len(reqs) != 1 {
		t.Fatalf("expected 1 request, got %d (err: %v)", len(reqs), err)
	}
	if reqs[0].FolderID != "folder-1" {
		t.Errorf("expected folder_id 'folder-1', got '%s'", reqs[0].FolderID)
	}

	// 3. Delete request
	if err := repo.DeleteRequest(ctx, "req-1"); err != nil {
		t.Fatalf("DeleteRequest failed: %v", err)
	}
	reqsAfter, _ := repo.GetLocalRequestsByProject(ctx, "proj-1")
	if len(reqsAfter) != 0 {
		t.Errorf("expected 0 requests after deletion, got %d", len(reqsAfter))
	}

	// 4. Delete folder
	if err := repo.DeleteFolder(ctx, "folder-1"); err != nil {
		t.Fatalf("DeleteFolder failed: %v", err)
	}
	foldersAfter, _ := repo.GetLocalFoldersByProject(ctx, "proj-1")
	if len(foldersAfter) != 0 {
		t.Errorf("expected 0 folders after deletion, got %d", len(foldersAfter))
	}
}

func TestProjectRepository_RequestHistory_Lifecycle(t *testing.T) {
	db := setupTestDB(t)
	defer db.Close()

	repo := database.NewProjectRepository(db)
	ctx := context.Background()

	h1 := &domain.RequestHistory{
		ID:           "hist-1",
		ProjectID:    "proj-1",
		WorkspaceID:  "ws-1",
		RequestID:    "req-1",
		Name:         "Get Users",
		Method:       "GET",
		URL:          "https://api.example.com/users",
		Status:       200,
		StatusText:   "200 OK",
		TimeMs:       45,
		SizeBytes:    128,
		RequestData:  `{"method":"GET","url":"https://api.example.com/users"}`,
		ResponseData: `{"status":200,"body":"[{\"id\":1}]"}`,
	}

	h2 := &domain.RequestHistory{
		ID:           "hist-2",
		ProjectID:    "proj-1",
		WorkspaceID:  "ws-1",
		Name:         "Create User",
		Method:       "POST",
		URL:          "https://api.example.com/users",
		Status:       201,
		StatusText:   "201 Created",
		TimeMs:       80,
		SizeBytes:    64,
		RequestData:  `{"method":"POST","body":"{\"name\":\"Alice\"}"}`,
		ResponseData: `{"status":201,"body":"{\"id\":2}"}`,
	}

	// 1. Save Request Histories
	if err := repo.SaveRequestHistory(ctx, h1); err != nil {
		t.Fatalf("SaveRequestHistory h1 failed: %v", err)
	}
	if err := repo.SaveRequestHistory(ctx, h2); err != nil {
		t.Fatalf("SaveRequestHistory h2 failed: %v", err)
	}

	// 2. Fetch Request Histories
	histories, err := repo.GetRequestHistoriesByProject(ctx, "proj-1", 10)
	if err != nil {
		t.Fatalf("GetRequestHistoriesByProject failed: %v", err)
	}
	if len(histories) != 2 {
		t.Fatalf("expected 2 histories, got %d", len(histories))
	}

	// 3. Delete single history
	if err := repo.DeleteRequestHistory(ctx, "hist-1"); err != nil {
		t.Fatalf("DeleteRequestHistory failed: %v", err)
	}
	historiesAfter, err := repo.GetRequestHistoriesByProject(ctx, "proj-1", 10)
	if err != nil || len(historiesAfter) != 1 {
		t.Fatalf("expected 1 history after deletion, got %d (err: %v)", len(historiesAfter), err)
	}
	if historiesAfter[0].ID != "hist-2" {
		t.Errorf("expected remaining history to be hist-2, got %s", historiesAfter[0].ID)
	}

	// 4. Clear all histories for project
	if err := repo.ClearRequestHistoriesByProject(ctx, "proj-1"); err != nil {
		t.Fatalf("ClearRequestHistoriesByProject failed: %v", err)
	}
	cleared, err := repo.GetRequestHistoriesByProject(ctx, "proj-1", 10)
	if err != nil || len(cleared) != 0 {
		t.Fatalf("expected 0 histories after clear, got %d", len(cleared))
	}
}

func TestProjectRepository_DeleteProject_RemovesRequestHistories(t *testing.T) {
	db := setupTestDB(t)
	defer db.Close()
	repo := database.NewProjectRepository(db)
	ctx := context.Background()

	if err := repo.UpsertProjects(ctx, []*domain.Project{
		{ID: "proj-del", WorkspaceID: "ws-1", Name: "Doomed", Status: "active"},
		{ID: "proj-keep", WorkspaceID: "ws-1", Name: "Keep", Status: "active"},
	}); err != nil {
		t.Fatalf("UpsertProjects failed: %v", err)
	}
	for _, h := range []*domain.RequestHistory{
		{ID: "h-del", ProjectID: "proj-del", WorkspaceID: "ws-1", Name: "n", Method: "GET", URL: "u", Status: 200, RequestData: "{}", ResponseData: "{}"},
		{ID: "h-keep", ProjectID: "proj-keep", WorkspaceID: "ws-1", Name: "n", Method: "GET", URL: "u", Status: 200, RequestData: "{}", ResponseData: "{}"},
	} {
		if err := repo.SaveRequestHistory(ctx, h); err != nil {
			t.Fatalf("SaveRequestHistory failed: %v", err)
		}
	}

	if err := repo.DeleteProject(ctx, "proj-del"); err != nil {
		t.Fatalf("DeleteProject failed: %v", err)
	}

	gone, err := repo.GetRequestHistoriesByProject(ctx, "proj-del", 10)
	if err != nil || len(gone) != 0 {
		t.Fatalf("expected histories of deleted project to be removed, got %d (err: %v)", len(gone), err)
	}
	kept, err := repo.GetRequestHistoriesByProject(ctx, "proj-keep", 10)
	if err != nil || len(kept) != 1 {
		t.Fatalf("expected histories of other projects to stay, got %d (err: %v)", len(kept), err)
	}
}

func TestConcurrentDatabaseWrites_NoBusyError(t *testing.T) {
	tempDir := t.TempDir()
	dbPath := filepath.Join(tempDir, "concurrent_test.db")

	if err := migration.RunMigrations(dbPath); err != nil {
		t.Fatalf("migration failed: %v", err)
	}

	dsn := fmt.Sprintf("%s?_pragma=busy_timeout(10000)&_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=foreign_keys(ON)", dbPath)
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		t.Fatalf("failed to open sqlite: %v", err)
	}
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	db.SetConnMaxLifetime(0)
	defer db.Close()

	wsRepo := database.NewWorkspaceRepository(db)
	projRepo := database.NewProjectRepository(db)
	syncRepo := database.NewSyncPendingRepository(db)
	ctx := context.Background()

	var wg sync.WaitGroup
	errCh := make(chan error, 50)

	// Launch 20 concurrent goroutines doing parallel writes and transactions
	for i := 0; i < 20; i++ {
		wg.Add(1)
		idx := i
		go func() {
			defer wg.Done()
			// Upsert Workspace
			if err := wsRepo.UpsertWorkspaces(ctx, []*domain.Workspace{
				{
					ID:        fmt.Sprintf("ws-%d", idx),
					Name:      fmt.Sprintf("Workspace %d", idx),
					Status:    "active",
					CreatedAt: time.Now().UTC().Format(time.RFC3339),
					UpdatedAt: time.Now().UTC().Format(time.RFC3339),
				},
			}); err != nil {
				errCh <- fmt.Errorf("UpsertWorkspaces failed: %w", err)
				return
			}

			// Upsert Projects
			if err := projRepo.UpsertProjects(ctx, []*domain.Project{
				{
					ID:          fmt.Sprintf("proj-%d", idx),
					WorkspaceID: fmt.Sprintf("ws-%d", idx),
					Name:        fmt.Sprintf("Project %d", idx),
					CreatedAt:   time.Now().UTC().Format(time.RFC3339),
					UpdatedAt:   time.Now().UTC().Format(time.RFC3339),
				},
			}); err != nil {
				errCh <- fmt.Errorf("UpsertProjects failed: %w", err)
				return
			}

			// Create Sync Pending
			if err := syncRepo.CreateSyncPending(ctx, &domain.SyncPending{
				Type: "project_upsert",
				Data: fmt.Sprintf(`{"project_id":"proj-%d"}`, idx),
			}); err != nil {
				errCh <- fmt.Errorf("CreateSyncPending failed: %w", err)
				return
			}
		}()
	}

	wg.Wait()
	close(errCh)

	for err := range errCh {
		t.Errorf("concurrent database operation failed: %v", err)
	}
}

func TestUserRepository_SQLite(t *testing.T) {
	db := setupTestDB(t)
	defer db.Close()

	repo := database.NewUserRepository(db)
	ctx := context.Background()

	testUser := &domain.User{
		ID:                  "usr-123",
		Email:               "test@example.com",
		Name:                "Test User",
		Timezone:            "Asia/Jakarta",
		Language:            "id",
		Theme:               "dark",
		PublicKey:           "pub-key-pem",
		EncryptedPrivateKey: "enc-priv-key-pem",
		CreatedAt:           "2026-09-01T00:00:00Z",
	}

	// 1. SaveUser
	if err := repo.SaveUser(ctx, testUser); err != nil {
		t.Fatalf("SaveUser failed: %v", err)
	}

	// 2. GetUser (case-insensitive email)
	retrieved, err := repo.GetUser(ctx, "TEST@EXAMPLE.COM")
	if err != nil {
		t.Fatalf("GetUser failed: %v", err)
	}
	if retrieved == nil {
		t.Fatal("expected retrieved user to not be nil")
	}
	if retrieved.ID != testUser.ID || retrieved.Name != testUser.Name || retrieved.Timezone != testUser.Timezone ||
		retrieved.Language != testUser.Language || retrieved.Theme != testUser.Theme {
		t.Errorf("retrieved user mismatch: %+v vs %+v", retrieved, testUser)
	}

	// 3. Update profile partially via SaveUser
	updatedUser := &domain.User{
		ID:       "usr-123",
		Email:    "test@example.com",
		Name:     "Updated Name",
		Language: "en",
		Theme:    "light",
	}
	if err := repo.SaveUser(ctx, updatedUser); err != nil {
		t.Fatalf("SaveUser update failed: %v", err)
	}

	retrievedUpdated, err := repo.GetUser(ctx, "test@example.com")
	if err != nil {
		t.Fatalf("GetUser after update failed: %v", err)
	}
	if retrievedUpdated.Name != "Updated Name" || retrievedUpdated.Language != "en" || retrievedUpdated.Theme != "light" {
		t.Errorf("updated fields mismatch: %+v", retrievedUpdated)
	}
	// Verify previously stored non-empty fields were preserved
	if retrievedUpdated.Timezone != "Asia/Jakarta" || retrievedUpdated.PublicKey != "pub-key-pem" {
		t.Errorf("existing fields were overwritten: %+v", retrievedUpdated)
	}

	// 4. ListUsers
	allUsers, err := repo.ListUsers(ctx)
	if err != nil {
		t.Fatalf("ListUsers failed: %v", err)
	}
	if len(allUsers) != 1 {
		t.Fatalf("expected 1 user, got %d", len(allUsers))
	}
	if allUsers[0].Email != "test@example.com" {
		t.Errorf("expected test@example.com, got %s", allUsers[0].Email)
	}

	// 5. DeleteUser
	if err := repo.DeleteUser(ctx, "test@example.com"); err != nil {
		t.Fatalf("DeleteUser failed: %v", err)
	}
	afterDelete, err := repo.GetUser(ctx, "test@example.com")
	if err != nil {
		t.Fatalf("GetUser after delete returned error: %v", err)
	}
	if afterDelete != nil {
		t.Errorf("expected user to be nil after deletion, got: %+v", afterDelete)
	}
}
