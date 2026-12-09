package service_test

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/infrastructure/database"
	"github.com/kodahq-cloud/api/internal/ports"
	"github.com/kodahq-cloud/api/internal/service"
	"github.com/kodahq-cloud/api/migration"
	_ "modernc.org/sqlite"
)

// activityEnv wires the real auth service to a real SQLite database (migrations applied) so that
// recording, encryption, diffing, push, pull and retention are exercised end to end.
type activityEnv struct {
	t        *testing.T
	ctx      context.Context
	svc      ports.Auth
	client   *mockAuthClient
	db       *sql.DB
	projRepo database.ProjectRepository
	wsRepo   database.WorkspaceRepository
	latest   database.SyncLatestRepository
	wsID     string
	projID   string
}

func newActivityEnv(t *testing.T) *activityEnv {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "activity.db")
	if err := migration.RunMigrations(dbPath); err != nil {
		t.Fatalf("migration failed: %v", err)
	}
	// Same settings as production (single connection, WAL, busy timeout) so deadlocks and lock errors show up here too.
	db, err := sql.Open("sqlite", dbPath+"?_pragma=busy_timeout(10000)&_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=foreign_keys(ON)")
	if err != nil {
		t.Fatalf("open sqlite failed: %v", err)
	}
	db.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = db.Close() })

	e := &activityEnv{
		t:        t,
		ctx:      context.Background(),
		db:       db,
		projRepo: database.NewProjectRepository(db),
		wsRepo:   database.NewWorkspaceRepository(db),
		latest:   database.NewSyncLatestRepository(db),
		projID:   "proj-" + uuid.NewString(),
	}
	e.client = &mockAuthClient{
		loginFunc: func(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error) {
			return &domain.AuthResponse{
				User:   domain.User{ID: "usr-1", Email: req.Email, Name: "Olivia", Plan: "pro"},
				Tokens: domain.AuthTokens{AccessToken: "token-1"},
			}, nil
		},
		createWorkspaceFunc: func(ctx context.Context, accessToken, name, dekEncrypted string) (*domain.Workspace, error) {
			return &domain.Workspace{ID: "ws-" + uuid.NewString(), Name: name, Type: "pro", Status: "active", Role: "owner", DEKEncrypted: dekEncrypted}, nil
		},
		pullWorkspacesFunc: func(ctx context.Context, accessToken, lastSync string) ([]*domain.Workspace, error) { return nil, nil },
		pullProjectsFunc: func(ctx context.Context, accessToken, workspaceID, lastSync string) ([]*domain.Project, error) {
			return nil, nil
		},
	}
	e.svc = service.NewAuth(e.client, &mockKeyManager{}, e.wsRepo, e.projRepo, nil, database.NewSyncPendingRepository(db), e.latest, &mockSessionStore{})

	if _, err := e.svc.Login(e.ctx, domain.LoginRequest{Email: "olivia@example.com", Password: "pwd"}); err != nil {
		t.Fatalf("login failed: %v", err)
	}
	ws, err := e.svc.CreateWorkspace(e.ctx, "Team")
	if err != nil {
		t.Fatalf("create workspace failed: %v", err)
	}
	e.wsID = ws.ID
	if err := e.projRepo.UpsertProjects(e.ctx, []*domain.Project{{ID: e.projID, WorkspaceID: e.wsID, Name: "API", Status: "active"}}); err != nil {
		t.Fatalf("project upsert failed: %v", err)
	}
	e.setWorkspace("pro", nil)
	return e
}

// setWorkspace changes the type / subscription end of the local workspace record.
func (e *activityEnv) setWorkspace(wsType string, endsAt *string) {
	e.t.Helper()
	list, err := e.wsRepo.GetLocalWorkspaces(e.ctx)
	if err != nil {
		e.t.Fatalf("get workspaces failed: %v", err)
	}
	for _, w := range list {
		if w.ID == e.wsID {
			w.Type, w.SubscriptionEndAt = wsType, endsAt
			if err := e.wsRepo.UpsertWorkspaces(e.ctx, []*domain.Workspace{w}); err != nil {
				e.t.Fatalf("workspace upsert failed: %v", err)
			}
			return
		}
	}
	e.t.Fatalf("workspace %s not found", e.wsID)
}

func (e *activityEnv) history() []*domain.ProjectActivity {
	e.t.Helper()
	page, err := e.svc.GetProjectActivities(e.ctx, e.projID, "", "", 200)
	if err != nil {
		e.t.Fatalf("GetProjectActivities failed: %v", err)
	}
	return page.Items
}

func (e *activityEnv) details(a *domain.ProjectActivity) domain.ActivityDetails {
	e.t.Helper()
	var d domain.ActivityDetails
	if a.Details == "" {
		return d
	}
	if err := json.Unmarshal([]byte(a.Details), &d); err != nil {
		e.t.Fatalf("details are not valid JSON: %v (%q)", err, a.Details)
	}
	return d
}

func (e *activityEnv) raw() []*domain.ProjectActivity {
	e.t.Helper()
	rows, err := e.projRepo.GetProjectActivities(e.ctx, database.ProjectActivityQuery{ProjectID: e.projID, Limit: 500})
	if err != nil {
		e.t.Fatalf("raw query failed: %v", err)
	}
	return rows
}

func (e *activityEnv) saveFolder(id, parentID, name string, sort int) {
	e.t.Helper()
	if _, err := e.svc.SaveFolder(e.ctx, e.projID, &domain.Folder{ID: id, ParentID: parentID, Name: name, Sort: sort}); err != nil {
		e.t.Fatalf("SaveFolder failed: %v", err)
	}
}

func (e *activityEnv) saveRequest(id, folderID, name string, cfg map[string]any) {
	e.t.Helper()
	b, _ := json.Marshal(cfg)
	if _, err := e.svc.SaveRequest(e.ctx, e.projID, &domain.Request{ID: id, FolderID: folderID, Name: name, Type: "rest", Config: string(b)}); err != nil {
		e.t.Fatalf("SaveRequest failed: %v", err)
	}
}

func requestConfig(method, url string, headers ...map[string]any) map[string]any {
	hs := make([]any, 0, len(headers))
	for _, h := range headers {
		hs = append(hs, h)
	}
	return map[string]any{
		"protocol": "rest", "method": method, "url": url, "headers": hs,
		"params": []any{}, "authType": "none", "body": map[string]any{"type": "none"}, "bodyType": "none",
	}
}

func header(key, value string) map[string]any {
	return map[string]any{"key": key, "value": value, "enabled": true}
}

func byAction(items []*domain.ProjectActivity, entityType, action string) []*domain.ProjectActivity {
	var out []*domain.ProjectActivity
	for _, a := range items {
		if a.EntityType == entityType && a.Action == action {
			out = append(out, a)
		}
	}
	return out
}

func changeField(d domain.ActivityDetails, field string) *domain.ActivityChange {
	for i := range d.Changes {
		if d.Changes[i].Field == field {
			return &d.Changes[i]
		}
	}
	return nil
}

func sp(c *string) string {
	if c == nil {
		return "<nil>"
	}
	return *c
}

// ---------- recording ----------

func TestActivity_Folder_CreateRenameMoveDelete(t *testing.T) {
	e := newActivityEnv(t)
	root, child, target := uuid.NewString(), uuid.NewString(), uuid.NewString()

	e.saveFolder(root, "", "Root", 0)
	e.saveFolder(target, "", "Target", 1)
	e.saveFolder(child, root, "Child", 0)
	e.saveFolder(child, root, "Renamed child", 0)   // rename
	e.saveFolder(child, target, "Renamed child", 0) // move

	items := e.history() // newest first
	if got := len(items); got != 5 {
		t.Fatalf("expected 5 entries, got %d", got)
	}
	move, rename := items[0], items[1]
	if move.Action != "updated" || move.EntityType != "folder" || move.EntityID != child || move.EntityName != "Renamed child" {
		t.Fatalf("unexpected move entry: %+v", move)
	}
	moveDetails := e.details(move)
	c := changeField(moveDetails, "folder")
	if c == nil || sp(c.Old) != "Root" || sp(c.New) != "Target" {
		t.Fatalf("a move must name the old and new parent folder: %+v", moveDetails.Changes)
	}
	renameDetails := e.details(rename)
	if c := changeField(renameDetails, "name"); c == nil || sp(c.Old) != "Child" || sp(c.New) != "Renamed child" {
		t.Fatalf("a rename must record old and new name: %+v", renameDetails.Changes)
	}
	if len(byAction(items, "folder", "created")) != 3 {
		t.Fatalf("expected 3 created entries, got %d", len(byAction(items, "folder", "created")))
	}
}

func TestActivity_Folder_SortOnlyAndNoOpSavesAreNotRecorded(t *testing.T) {
	e := newActivityEnv(t)
	id := uuid.NewString()
	e.saveFolder(id, "", "Docs", 0)
	e.saveFolder(id, "", "Docs", 5) // drag-reorder: only sort changed
	e.saveFolder(id, "", "Docs", 5) // save without any change

	if got := len(e.history()); got != 1 {
		t.Fatalf("only the creation must be recorded, got %d entries", got)
	}
}

func TestActivity_Folder_DeleteRecordsNameAndContentCounts(t *testing.T) {
	e := newActivityEnv(t)
	root, sub := uuid.NewString(), uuid.NewString()
	e.saveFolder(root, "", "Legacy", 0)
	e.saveFolder(sub, root, "Nested", 0)
	e.saveRequest(uuid.NewString(), root, "A", requestConfig("GET", "https://x/a"))
	e.saveRequest(uuid.NewString(), sub, "B", requestConfig("GET", "https://x/b"))

	if err := e.svc.DeleteFolder(e.ctx, e.projID, root); err != nil {
		t.Fatalf("DeleteFolder failed: %v", err)
	}
	deleted := byAction(e.history(), "folder", "deleted")
	if len(deleted) != 1 {
		t.Fatalf("expected one delete entry, got %d", len(deleted))
	}
	if deleted[0].EntityName != "Legacy" {
		t.Fatalf("the name must be kept after the folder is gone, got %q", deleted[0].EntityName)
	}
	if d := e.details(deleted[0]); d.DeletedFolders != 1 || d.DeletedRequests != 2 {
		t.Fatalf("expected 1 sub-folder and 2 requests, got %+v", d)
	}

	// Deleting something that no longer exists adds nothing.
	before := len(e.history())
	_ = e.svc.DeleteFolder(e.ctx, e.projID, root)
	if len(e.history()) != before {
		t.Fatal("deleting a missing folder must not record history")
	}
}

func TestActivity_Request_FieldChangesWithMaskedSecrets(t *testing.T) {
	e := newActivityEnv(t)
	folder, req := uuid.NewString(), uuid.NewString()
	e.saveFolder(folder, "", "Auth", 0)
	e.saveRequest(req, folder, "Login", requestConfig("GET", "https://api.example.com/login", header("Accept", "json"), header("Authorization", "Bearer oldtoken-0123456789")))
	e.saveRequest(req, folder, "Sign in", requestConfig("POST", "https://api.example.com/v2/login?api_key=abcdefghijklmnop",
		header("Accept", "json"), header("Authorization", "Bearer newtoken-9876543210"), header("X-Trace", "1")))

	updated := byAction(e.history(), "request", "updated")
	if len(updated) != 1 {
		t.Fatalf("expected one update entry, got %d", len(updated))
	}
	d := e.details(updated[0])
	if c := changeField(d, "name"); c == nil || sp(c.Old) != "Login" || sp(c.New) != "Sign in" {
		t.Fatalf("name change missing: %+v", d.Changes)
	}
	if c := changeField(d, "method"); c == nil || sp(c.Old) != "GET" || sp(c.New) != "POST" {
		t.Fatalf("method change missing: %+v", d.Changes)
	}
	if c := changeField(d, "url"); c == nil || sp(c.New) != "https://api.example.com/v2/login?api_key=ab…op" {
		t.Fatalf("the URL change must have its api_key masked: %+v", c)
	}
	headers := changeField(d, "headers")
	if headers == nil || len(headers.Items) != 2 {
		t.Fatalf("expected Authorization changed and X-Trace added: %+v", headers)
	}
	if changeField(d, "folder") != nil {
		t.Fatal("the folder did not change")
	}

	// The secret must not be readable anywhere in what is stored, even after decryption.
	for _, a := range e.raw() {
		if strings.Contains(a.Details, "newtoken") || strings.Contains(a.Details, "oldtoken") {
			t.Fatalf("plaintext secret found in stored details: %s", a.Details)
		}
	}
	if strings.Contains(updated[0].Details, "newtoken-9876543210") {
		t.Fatalf("a secret leaked into the decrypted history: %s", updated[0].Details)
	}
}

func TestActivity_Request_NoOpAndSortOnlySavesAreNotRecorded(t *testing.T) {
	e := newActivityEnv(t)
	id := uuid.NewString()
	cfg := requestConfig("GET", "https://api.example.com/x")
	e.saveRequest(id, "", "X", cfg)
	e.saveRequest(id, "", "X", cfg)
	e.saveRequest(id, "", "X", cfg)
	if got := len(e.history()); got != 1 {
		t.Fatalf("saving without edits must not create history, got %d entries", got)
	}
}

func TestActivity_Request_MoveBetweenFoldersAndDelete(t *testing.T) {
	e := newActivityEnv(t)
	a, b, req := uuid.NewString(), uuid.NewString(), uuid.NewString()
	e.saveFolder(a, "", "Alpha", 0)
	e.saveFolder(b, "", "Beta", 1)
	cfg := requestConfig("GET", "https://x/y")
	e.saveRequest(req, a, "Ping", cfg)
	e.saveRequest(req, b, "Ping", cfg)

	moved := byAction(e.history(), "request", "updated")
	if len(moved) != 1 {
		t.Fatalf("expected 1 update, got %d", len(moved))
	}
	if c := changeField(e.details(moved[0]), "folder"); c == nil || sp(c.Old) != "Alpha" || sp(c.New) != "Beta" {
		t.Fatalf("a move must name both folders: %+v", c)
	}

	if err := e.svc.DeleteRequest(e.ctx, e.projID, req); err != nil {
		t.Fatalf("DeleteRequest failed: %v", err)
	}
	del := byAction(e.history(), "request", "deleted")
	if len(del) != 1 || del[0].EntityName != "Ping" {
		t.Fatalf("expected the delete to keep the request name: %+v", del)
	}
}

func TestActivity_Environment_VariableValuesAreMasked(t *testing.T) {
	e := newActivityEnv(t)
	envID := uuid.NewString()
	save := func(name string, vars ...domain.EnvironmentValue) {
		values := make([]*domain.EnvironmentValue, len(vars))
		for i := range vars {
			v := vars[i]
			values[i] = &v
		}
		if _, err := e.svc.SaveEnvironment(e.ctx, e.projID, &domain.Environment{ID: envID, Name: name, Color: "#00d85e", Values: values}); err != nil {
			t.Fatalf("SaveEnvironment failed: %v", err)
		}
	}
	save("Prod", domain.EnvironmentValue{Name: "base_url", Value: "https://prod.example.com"}, domain.EnvironmentValue{Name: "api_key", Value: "old-secret-key-1"})
	save("Prod", domain.EnvironmentValue{Name: "base_url", Value: "https://prod2.example.com"}, domain.EnvironmentValue{Name: "api_key", Value: "new-secret-key-2"}, domain.EnvironmentValue{Name: "region", Value: "eu-west-1"})

	items := e.history()
	if len(byAction(items, "environment", "created")) != 1 || len(byAction(items, "environment", "updated")) != 1 {
		t.Fatalf("expected one created and one updated entry, got %d entries", len(items))
	}
	upd := byAction(items, "environment", "updated")[0]
	vars := changeField(e.details(upd), "variables")
	if vars == nil || len(vars.Items) != 3 {
		t.Fatalf("expected 3 variable changes (2 changed, 1 added): %+v", vars)
	}
	for _, secret := range []string{"prod.example.com", "prod2.example.com", "old-secret-key-1", "new-secret-key-2", "eu-west-1"} {
		if strings.Contains(upd.Details, secret) {
			t.Fatalf("variable value %q must be masked, details: %s", secret, upd.Details)
		}
	}
	// The variable names stay readable so people can tell what changed.
	if !strings.Contains(upd.Details, `"base_url"`) || !strings.Contains(upd.Details, `"region"`) {
		t.Fatalf("variable names must be visible: %s", upd.Details)
	}

	// Saving the same variables again (what pre-request scripts do on every run) records nothing new.
	save("Prod", domain.EnvironmentValue{Name: "base_url", Value: "https://prod2.example.com"}, domain.EnvironmentValue{Name: "api_key", Value: "new-secret-key-2"}, domain.EnvironmentValue{Name: "region", Value: "eu-west-1"})
	if got := len(e.history()); got != len(items) {
		t.Fatalf("an identical save must not add history, %d -> %d", len(items), got)
	}

	if err := e.svc.DeleteEnvironment(e.ctx, e.projID, envID); err != nil {
		t.Fatalf("DeleteEnvironment failed: %v", err)
	}
	if del := byAction(e.history(), "environment", "deleted"); len(del) != 1 || del[0].EntityName != "Prod" {
		t.Fatalf("expected the delete to keep the environment name: %+v", del)
	}
}

func TestActivity_Import_IsOneEntryWithCounts(t *testing.T) {
	e := newActivityEnv(t)
	folders := []*domain.Folder{{ID: uuid.NewString(), Name: "F1"}, {ID: uuid.NewString(), Name: "F2"}}
	var reqs []*domain.Request
	for i := 0; i < 5; i++ {
		reqs = append(reqs, &domain.Request{ID: uuid.NewString(), Name: fmt.Sprintf("R%d", i), Type: "rest", Config: "{}"})
	}
	if err := e.svc.BatchImportCollection(e.ctx, e.projID, folders, reqs); err != nil {
		t.Fatalf("import failed: %v", err)
	}
	items := e.history()
	if len(items) != 1 || items[0].EntityType != "collection" || items[0].Action != "imported" {
		t.Fatalf("an import must be a single entry, got %+v", items)
	}
	if d := e.details(items[0]); d.Folders != 2 || d.Requests != 5 {
		t.Fatalf("expected 2 folders and 5 requests, got %+v", d)
	}
	if err := e.svc.BatchImportCollection(e.ctx, e.projID, nil, nil); err != nil || len(e.history()) != 1 {
		t.Fatal("an empty import must not record anything")
	}
}

func TestActivity_DuplicatingAFolderRecordsEveryItem(t *testing.T) {
	e := newActivityEnv(t)
	e.saveFolder(uuid.NewString(), "", "Copy of X", 0)
	for i := 0; i < 3; i++ {
		e.saveRequest(uuid.NewString(), "", fmt.Sprintf("R%d", i), requestConfig("GET", "https://x"))
	}
	if got := len(byAction(e.history(), "request", "created")); got != 3 {
		t.Fatalf("every duplicated request is recorded, got %d", got)
	}
}

func TestActivity_StoredAtRestEncryptedAndReadableThroughTheService(t *testing.T) {
	e := newActivityEnv(t)
	id := uuid.NewString()
	e.saveFolder(id, "", "Payments secrets", 0)
	e.saveFolder(id, "", "Payments secrets v2", 0)

	for _, a := range e.raw() {
		if strings.Contains(a.EntityName, "Payments") {
			t.Fatalf("entity name stored in plaintext: %q", a.EntityName)
		}
		if strings.Contains(a.Details, "Payments") {
			t.Fatalf("details stored in plaintext: %q", a.Details)
		}
	}
	items := e.history()
	if items[0].EntityName != "Payments secrets v2" || !strings.Contains(items[0].Details, "Payments secrets") {
		t.Fatalf("the service must return decrypted values: %+v", items[0])
	}
	if items[0].ActorName != "Olivia" || items[0].ActorID != "usr-1" {
		t.Fatalf("the actor must be recorded: %+v", items[0])
	}
	if items[0].ProjectID != e.projID || items[0].WorkspaceID != e.wsID {
		t.Fatalf("project and workspace must be recorded: %+v", items[0])
	}
	if _, err := uuid.Parse(items[0].ID); err != nil {
		t.Fatalf("entry ids must be UUIDs (the server requires it): %v", err)
	}
}

func TestActivity_NothingIsRecordedWhileReadOnly(t *testing.T) {
	e := newActivityEnv(t)
	e.saveFolder(uuid.NewString(), "", "Before", 0)

	past := time.Now().UTC().Add(-time.Hour).Format(time.RFC3339)
	e.setWorkspace("pro", &past)
	e.client.loginFunc = func(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error) {
		return &domain.AuthResponse{
			User:   domain.User{ID: "usr-1", Email: req.Email, Name: "Olivia", Plan: "pro", SubscriptionEndAt: &past},
			Tokens: domain.AuthTokens{AccessToken: "token-1"},
		}, nil
	}
	_, _ = e.svc.Login(e.ctx, domain.LoginRequest{Email: "olivia@example.com", Password: "pwd"})
	if _, err := e.svc.SaveFolder(e.ctx, e.projID, &domain.Folder{ID: uuid.NewString(), Name: "Blocked"}); !errors.Is(err, domain.ErrWorkspaceReadOnly) {
		t.Fatalf("expected ErrWorkspaceReadOnly, got %v", err)
	}
	if got := len(e.history()); got != 1 {
		t.Fatalf("a rejected save must not leave history, got %d entries", got)
	}
}

// ---------- reading ----------

func TestActivity_Read_PaginatesNewestFirstAndFiltersByType(t *testing.T) {
	e := newActivityEnv(t)
	for i := 0; i < 7; i++ {
		e.saveFolder(uuid.NewString(), "", fmt.Sprintf("F%d", i), i)
	}
	e.saveRequest(uuid.NewString(), "", "R", requestConfig("GET", "https://x"))

	var names []string
	cursor := ""
	pages := 0
	for {
		page, err := e.svc.GetProjectActivities(e.ctx, e.projID, "", cursor, 3)
		if err != nil {
			t.Fatalf("page failed: %v", err)
		}
		pages++
		for _, a := range page.Items {
			names = append(names, a.EntityName)
		}
		if page.NextCursor == "" {
			break
		}
		cursor = page.NextCursor
		if pages > 10 {
			t.Fatal("pagination did not terminate")
		}
	}
	if pages != 3 || len(names) != 8 {
		t.Fatalf("expected 3 pages and 8 entries, got %d pages and %d entries", pages, len(names))
	}
	if names[0] != "R" || names[7] != "F0" {
		t.Fatalf("expected newest first, got %v", names)
	}

	onlyRequests, _ := e.svc.GetProjectActivities(e.ctx, e.projID, "request", "", 50)
	if len(onlyRequests.Items) != 1 || onlyRequests.Items[0].EntityType != "request" {
		t.Fatalf("type filter failed: %+v", onlyRequests.Items)
	}
	if _, err := e.svc.GetProjectActivities(e.ctx, e.projID, "", "garbage-without-separator", 10); !errors.Is(err, domain.ErrInvalidInput) {
		t.Fatalf("a malformed cursor must be rejected, got %v", err)
	}
	if _, err := e.svc.GetProjectActivities(e.ctx, "  ", "", "", 10); !errors.Is(err, domain.ErrInvalidInput) {
		t.Fatalf("a blank project must be rejected, got %v", err)
	}
}

func TestActivity_Read_RetentionWindowDependsOnWorkspaceType(t *testing.T) {
	e := newActivityEnv(t)
	now := time.Now().UTC()
	seed := func(id string, age time.Duration) {
		if err := e.projRepo.SaveProjectActivity(e.ctx, &domain.ProjectActivity{
			ID: id, ProjectID: e.projID, WorkspaceID: e.wsID, EntityType: "folder", Action: "created",
			OccurredAt: database.FormatActivityTime(now.Add(-age)),
		}); err != nil {
			t.Fatal(err)
		}
	}
	seed("a-3d", 3*24*time.Hour)
	seed("b-30d", 30*24*time.Hour)
	seed("c-70d", 70*24*time.Hour)

	ids := func() string {
		var out []string
		for _, a := range e.history() {
			out = append(out, a.ID)
		}
		return strings.Join(out, ",")
	}
	// Reading never reaches the purge for fresh data, so pre-seeded old rows exercise the read-side window.
	e.setWorkspace("pro", nil)
	if got := ids(); !strings.Contains(got, "a-3d") || !strings.Contains(got, "b-30d") {
		t.Fatalf("Pro keeps 60 days: %s", got)
	}
	e.setWorkspace("free", nil)
	if got := ids(); got != "a-3d" {
		t.Fatalf("Free keeps 7 days, got %q", got)
	}
}

func TestActivity_Retention_PurgeRunsAfterAWorkspaceDowngrade(t *testing.T) {
	e := newActivityEnv(t)
	now := time.Now().UTC()
	for id, age := range map[string]time.Duration{"keep": 2 * 24 * time.Hour, "drop": 20 * 24 * time.Hour} {
		_ = e.projRepo.SaveProjectActivity(e.ctx, &domain.ProjectActivity{
			ID: id, ProjectID: e.projID, WorkspaceID: e.wsID, EntityType: "folder", Action: "created",
			OccurredAt: database.FormatActivityTime(now.Add(-age)), SyncedAt: database.FormatActivityTime(now),
		})
	}
	if got := len(e.raw()); got != 2 {
		t.Fatalf("setup: expected 2 rows, got %d", got)
	}

	// The server reports the workspace as Free now (downgraded).
	e.client.pullWorkspacesFunc = func(ctx context.Context, accessToken, lastSync string) ([]*domain.Workspace, error) {
		return []*domain.Workspace{{ID: e.wsID, Name: "Team", Type: "free", Status: "active", Role: "owner"}}, nil
	}
	if _, err := e.svc.PullWorkspaces(e.ctx); err != nil {
		t.Fatalf("PullWorkspaces failed: %v", err)
	}
	left := e.raw()
	if len(left) != 1 || left[0].ID != "keep" {
		t.Fatalf("history beyond the Free window must be deleted right after the downgrade, got %+v", left)
	}
}

// ---------- push ----------

type pushRecorder struct {
	mu    sync.Mutex
	calls []pushCall
	err   error
	// reject lists ids the "server" does not acknowledge.
	reject map[string]bool
}

type pushCall struct {
	projectID string
	acts      []*domain.ProjectActivity
}

func (r *pushRecorder) fn(ctx context.Context, token, projectID string, acts []*domain.ProjectActivity) ([]string, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.err != nil {
		return nil, r.err
	}
	cp := make([]*domain.ProjectActivity, len(acts))
	copy(cp, acts)
	r.calls = append(r.calls, pushCall{projectID, cp})
	var accepted []string
	for _, a := range acts {
		if !r.reject[a.ID] {
			accepted = append(accepted, a.ID)
		}
	}
	return accepted, nil
}

func (r *pushRecorder) count() int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return len(r.calls)
}

func (e *activityEnv) unsynced() []*domain.ProjectActivity {
	e.t.Helper()
	rows, err := e.projRepo.GetUnsyncedProjectActivities(e.ctx, 1000)
	if err != nil {
		e.t.Fatal(err)
	}
	return rows
}

func TestActivity_Push_SendsEncryptedEntriesAndMarksThemSynced(t *testing.T) {
	e := newActivityEnv(t)
	rec := &pushRecorder{}
	e.client.pushActivitiesFunc = rec.fn

	id := uuid.NewString()
	e.saveFolder(id, "", "Secret folder", 0)
	e.saveFolder(id, "", "Secret folder renamed", 0)

	if got := len(e.unsynced()); got != 2 {
		t.Fatalf("new entries start unsynced, got %d", got)
	}
	if err := e.svc.TriggerSync(e.ctx); err != nil {
		t.Fatalf("TriggerSync failed: %v", err)
	}

	if rec.count() != 1 || rec.calls[0].projectID != e.projID || len(rec.calls[0].acts) != 2 {
		t.Fatalf("expected one push of 2 entries for the project, got %+v", rec.calls)
	}
	for _, a := range rec.calls[0].acts {
		if strings.Contains(a.EntityName, "Secret") || strings.Contains(a.Details, "Secret") {
			t.Fatalf("the server must only receive ciphertext, got %+v", a)
		}
		if a.OccurredAt == "" || a.EntityType != "folder" {
			t.Fatalf("incomplete entry pushed: %+v", a)
		}
	}
	if got := len(e.unsynced()); got != 0 {
		t.Fatalf("acknowledged entries must be marked synced, %d left", got)
	}

	// Nothing left: another sync pushes nothing.
	_ = e.svc.TriggerSync(e.ctx)
	if rec.count() != 1 {
		t.Fatalf("synced entries must not be pushed again, got %d pushes", rec.count())
	}
}

func TestActivity_Push_FailureKeepsEntriesQueuedForTheNextSync(t *testing.T) {
	e := newActivityEnv(t)
	rec := &pushRecorder{err: errors.New("unable to connect to server")}
	e.client.pushActivitiesFunc = rec.fn

	e.saveFolder(uuid.NewString(), "", "Offline work", 0)
	_ = e.svc.TriggerSync(e.ctx)
	if got := len(e.unsynced()); got != 1 {
		t.Fatalf("a failed push must keep the entry queued, got %d", got)
	}

	rec.mu.Lock()
	rec.err = nil
	rec.mu.Unlock()
	_ = e.svc.TriggerSync(e.ctx)
	if got := len(e.unsynced()); got != 0 {
		t.Fatalf("the entry must be sent once the server is back, %d left", got)
	}
	if rec.count() != 1 {
		t.Fatalf("expected exactly one successful push, got %d", rec.count())
	}
}

func TestActivity_Push_OnlyAcknowledgedEntriesAreMarkedSynced(t *testing.T) {
	e := newActivityEnv(t)
	rec := &pushRecorder{reject: map[string]bool{}}
	e.client.pushActivitiesFunc = rec.fn

	e.saveFolder(uuid.NewString(), "", "One", 0)
	e.saveFolder(uuid.NewString(), "", "Two", 0)
	pending := e.unsynced()
	rec.reject[pending[1].ID] = true

	_ = e.svc.TriggerSync(e.ctx)
	left := e.unsynced()
	if len(left) != 1 || left[0].ID != pending[1].ID {
		t.Fatalf("only the rejected entry may stay queued, got %+v", left)
	}
}

func TestActivity_Push_GroupsByProjectAndBatchesLargeQueues(t *testing.T) {
	e := newActivityEnv(t)
	rec := &pushRecorder{}
	e.client.pushActivitiesFunc = rec.fn

	other := "proj-" + uuid.NewString()
	_ = e.projRepo.UpsertProjects(e.ctx, []*domain.Project{{ID: other, WorkspaceID: e.wsID, Name: "Other", Status: "active"}})

	for i := 0; i < 250; i++ {
		e.saveFolder(uuid.NewString(), "", fmt.Sprintf("F%d", i), i)
	}
	if _, err := e.svc.SaveFolder(e.ctx, other, &domain.Folder{ID: uuid.NewString(), Name: "In other"}); err != nil {
		t.Fatal(err)
	}

	_ = e.svc.TriggerSync(e.ctx)
	perProject := map[string]int{}
	for _, c := range rec.calls {
		if len(c.acts) > domain.MaxActivitiesPerPush {
			t.Fatalf("a push may carry at most %d entries, got %d", domain.MaxActivitiesPerPush, len(c.acts))
		}
		for _, a := range c.acts {
			if a.ProjectID != c.projectID {
				t.Fatalf("an entry was pushed for the wrong project: %+v in call for %s", a, c.projectID)
			}
		}
		perProject[c.projectID] += len(c.acts)
	}
	if perProject[e.projID] != 250 || perProject[other] != 1 {
		t.Fatalf("every entry must be pushed exactly once per project, got %v", perProject)
	}
	if len(e.unsynced()) != 0 {
		t.Fatal("everything acknowledged must be marked synced")
	}
}

func TestActivity_Push_DebouncesABurstIntoOneRequest(t *testing.T) {
	if testing.Short() {
		t.Skip("waits for the push debounce")
	}
	e := newActivityEnv(t)
	rec := &pushRecorder{}
	e.client.pushActivitiesFunc = rec.fn

	for i := 0; i < 5; i++ {
		e.saveFolder(uuid.NewString(), "", fmt.Sprintf("Burst %d", i), i)
	}
	deadline := time.Now().Add(6 * time.Second)
	for time.Now().Before(deadline) && len(e.unsynced()) > 0 {
		time.Sleep(100 * time.Millisecond)
	}
	if len(e.unsynced()) != 0 {
		t.Fatal("the entries must be pushed shortly after the last change without waiting for a sync")
	}
	if rec.count() != 1 || len(rec.calls[0].acts) != 5 {
		t.Fatalf("a burst of changes must be sent as one batch, got %d calls", rec.count())
	}
}

func TestActivity_Guest_RecordsLocallyAndNeverContactsTheServer(t *testing.T) {
	e := newActivityEnv(t)
	e.client.pushActivitiesFunc = func(ctx context.Context, accessToken, projectID string, activities []*domain.ProjectActivity) ([]string, error) {
		t.Error("a guest must never push activity history")
		return nil, errors.New("unexpected push")
	}
	e.client.pullActivitiesFunc = func(ctx context.Context, accessToken, projectID, cursor string, limit int) ([]*domain.ProjectActivity, string, bool, error) {
		t.Error("a guest must never pull activity history")
		return nil, "", false, errors.New("unexpected pull")
	}

	guestDB := filepath.Join(t.TempDir(), "guest.db")
	if err := migration.RunMigrations(guestDB); err != nil {
		t.Fatal(err)
	}
	db, _ := sql.Open("sqlite", guestDB+"?_pragma=busy_timeout(10000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(ON)")
	db.SetMaxOpenConns(1)
	defer db.Close()
	projRepo := database.NewProjectRepository(db)
	wsRepo := database.NewWorkspaceRepository(db)
	svc := service.NewAuth(e.client, &mockKeyManager{}, wsRepo, projRepo, nil, database.NewSyncPendingRepository(db), database.NewSyncLatestRepository(db), &mockSessionStore{})
	if _, err := svc.LoginGuest(e.ctx); err != nil {
		t.Fatalf("guest login failed: %v", err)
	}
	_ = projRepo.UpsertProjects(e.ctx, []*domain.Project{{ID: "guest-proj", WorkspaceID: "guest-ws", Name: "Local", Status: "active"}})

	if _, err := svc.SaveFolder(e.ctx, "guest-proj", &domain.Folder{ID: uuid.NewString(), Name: "Local folder"}); err != nil {
		t.Fatalf("guest SaveFolder failed: %v", err)
	}
	page, err := svc.GetProjectActivities(e.ctx, "guest-proj", "", "", 10)
	if err != nil || len(page.Items) != 1 || page.Items[0].EntityName != "Local folder" {
		t.Fatalf("a guest still gets local history: %+v err=%v", page, err)
	}
	time.Sleep(2500 * time.Millisecond) // longer than the push debounce
}

// ---------- pull ----------

func TestActivity_Pull_StoresTeammatesEntriesAndPagesThroughTheCursor(t *testing.T) {
	e := newActivityEnv(t)
	now := time.Now().UTC()
	mkAct := func(i int) *domain.ProjectActivity {
		return &domain.ProjectActivity{
			ID: fmt.Sprintf("remote-%02d", i), EntityType: "request", EntityID: uuid.NewString(), Action: "updated",
			EntityName: fmt.Sprintf("Remote request %d", i), ActorID: "usr-2", ActorName: "Bob",
			OccurredAt: database.FormatActivityTime(now.Add(-time.Duration(10-i) * time.Minute)),
		}
	}
	var mu sync.Mutex
	var cursors []string
	e.client.pullActivitiesFunc = func(ctx context.Context, accessToken, projectID, cursor string, limit int) ([]*domain.ProjectActivity, string, bool, error) {
		mu.Lock()
		defer mu.Unlock()
		cursors = append(cursors, cursor)
		switch cursor {
		case "":
			return []*domain.ProjectActivity{mkAct(1), mkAct(2)}, "c1", true, nil
		case "c1":
			return []*domain.ProjectActivity{mkAct(3)}, "c2", false, nil
		}
		return nil, cursor, false, nil
	}

	// Opening the history triggers a background pull.
	_ = e.history()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) && len(e.history()) < 3 {
		time.Sleep(50 * time.Millisecond)
	}
	items := e.history()
	if len(items) != 3 {
		t.Fatalf("expected 3 pulled entries, got %d", len(items))
	}
	for _, a := range items {
		if a.ActorName != "Bob" || a.SyncedAt == "" {
			t.Fatalf("a teammate's entry must keep its actor and be stored as synced: %+v", a)
		}
	}
	if len(e.unsynced()) != 0 {
		t.Fatal("pulled entries must never be pushed back")
	}

	mu.Lock()
	got := strings.Join(cursors, ",")
	mu.Unlock()
	if !strings.HasPrefix(got, ",c1") {
		t.Fatalf("the pull must follow the cursor from page to page, got %q", got)
	}
	if saved, _ := e.latest.GetLastSync(e.ctx, "pull_activities:"+e.projID); saved != "c2" {
		t.Fatalf("the cursor must be stored to resume later, got %q", saved)
	}
}

func TestActivity_Pull_OwnEntriesComingBackAreNotDuplicated(t *testing.T) {
	e := newActivityEnv(t)
	e.saveFolder(uuid.NewString(), "", "Mine", 0)
	mine := e.raw()[0]

	e.client.pullActivitiesFunc = func(ctx context.Context, accessToken, projectID, cursor string, limit int) ([]*domain.ProjectActivity, string, bool, error) {
		if cursor != "" {
			return nil, cursor, false, nil
		}
		echo := *mine
		echo.ActorName = "Olivia (server)"
		return []*domain.ProjectActivity{&echo}, "c1", false, nil
	}
	_ = e.history()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) && len(e.unsynced()) > 0 {
		time.Sleep(50 * time.Millisecond)
	}
	if got := len(e.raw()); got != 1 {
		t.Fatalf("an entry that round-trips through the server must stay a single row, got %d", got)
	}
	if len(e.unsynced()) != 0 {
		t.Fatal("seeing our own entry on the server means it is synced")
	}
}

func TestActivity_Pull_FailureLeavesLocalHistoryIntact(t *testing.T) {
	e := newActivityEnv(t)
	e.saveFolder(uuid.NewString(), "", "Local only", 0)
	e.client.pullActivitiesFunc = func(ctx context.Context, accessToken, projectID, cursor string, limit int) ([]*domain.ProjectActivity, string, bool, error) {
		return nil, "", false, errors.New("unable to connect to server")
	}
	time.Sleep(10 * time.Millisecond)
	items := e.history()
	if len(items) != 1 || items[0].EntityName != "Local only" {
		t.Fatalf("an offline pull must not affect local history: %+v", items)
	}
}
