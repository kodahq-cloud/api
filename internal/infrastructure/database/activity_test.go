package database_test

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/infrastructure/database"
)

func act(id, projectID, workspaceID, entityType string, occurred time.Time) *domain.ProjectActivity {
	return &domain.ProjectActivity{
		ID: id, ProjectID: projectID, WorkspaceID: workspaceID, EntityType: entityType, EntityID: "e-" + id,
		Action: domain.ActivityActionUpdated, EntityName: "enc-name-" + id, Details: "enc-details-" + id,
		ActorID: "u1", ActorName: "Olivia", OccurredAt: database.FormatActivityTime(occurred),
	}
}

func TestProjectActivities_SaveAndPageNewestFirst(t *testing.T) {
	db := setupTestDB(t)
	defer db.Close()
	repo := database.NewProjectRepository(db)
	ctx := context.Background()
	now := time.Now().UTC()

	for i := 0; i < 5; i++ {
		a := act(fmt.Sprintf("a%d", i), "proj-1", "ws-1", domain.ActivityEntityRequest, now.Add(-time.Duration(5-i)*time.Minute))
		if err := repo.SaveProjectActivity(ctx, a); err != nil {
			t.Fatalf("save failed: %v", err)
		}
	}
	// Saving the same id again is ignored.
	dup := act("a0", "proj-1", "ws-1", domain.ActivityEntityRequest, now)
	dup.Details = "changed"
	if err := repo.SaveProjectActivity(ctx, dup); err != nil {
		t.Fatalf("duplicate save failed: %v", err)
	}

	page1, err := repo.GetProjectActivities(ctx, database.ProjectActivityQuery{ProjectID: "proj-1", Limit: 2})
	if err != nil || len(page1) != 2 || page1[0].ID != "a4" || page1[1].ID != "a3" {
		t.Fatalf("unexpected first page: %+v err=%v", page1, err)
	}
	if page1[0].EntityName != "enc-name-a4" || page1[0].Details != "enc-details-a4" {
		t.Fatalf("encrypted fields must round trip untouched: %+v", page1[0])
	}
	last := page1[1]
	page2, err := repo.GetProjectActivities(ctx, database.ProjectActivityQuery{ProjectID: "proj-1", Limit: 10, BeforeOccurredAt: last.OccurredAt, BeforeID: last.ID})
	if err != nil || len(page2) != 3 || page2[0].ID != "a2" || page2[2].ID != "a0" {
		t.Fatalf("unexpected second page: %+v err=%v", page2, err)
	}
	if page2[2].Details != "enc-details-a0" {
		t.Fatalf("a duplicate id must not overwrite the stored entry, got %q", page2[2].Details)
	}
}

func TestProjectActivities_SameTimestampPagesWithoutSkipping(t *testing.T) {
	db := setupTestDB(t)
	defer db.Close()
	repo := database.NewProjectRepository(db)
	ctx := context.Background()
	at := time.Now().UTC().Add(-time.Minute)

	for _, id := range []string{"b1", "b2", "b3", "b4"} {
		_ = repo.SaveProjectActivity(ctx, act(id, "proj-1", "ws-1", domain.ActivityEntityFolder, at))
	}
	var seen []string
	q := database.ProjectActivityQuery{ProjectID: "proj-1", Limit: 1}
	for i := 0; i < 10; i++ {
		page, err := repo.GetProjectActivities(ctx, q)
		if err != nil {
			t.Fatalf("query failed: %v", err)
		}
		if len(page) == 0 {
			break
		}
		seen = append(seen, page[0].ID)
		q.BeforeOccurredAt, q.BeforeID = page[0].OccurredAt, page[0].ID
	}
	if fmt.Sprint(seen) != "[b4 b3 b2 b1]" {
		t.Fatalf("entries sharing a timestamp must all be visited exactly once, got %v", seen)
	}
}

func TestProjectActivities_FiltersByTypeProjectAndRetentionWindow(t *testing.T) {
	db := setupTestDB(t)
	defer db.Close()
	repo := database.NewProjectRepository(db)
	ctx := context.Background()
	now := time.Now().UTC()

	_ = repo.SaveProjectActivity(ctx, act("r1", "proj-1", "ws-1", domain.ActivityEntityRequest, now.Add(-time.Hour)))
	_ = repo.SaveProjectActivity(ctx, act("f1", "proj-1", "ws-1", domain.ActivityEntityFolder, now.Add(-time.Hour)))
	_ = repo.SaveProjectActivity(ctx, act("old", "proj-1", "ws-1", domain.ActivityEntityRequest, now.Add(-10*24*time.Hour)))
	_ = repo.SaveProjectActivity(ctx, act("other", "proj-2", "ws-1", domain.ActivityEntityRequest, now.Add(-time.Hour)))

	byType, _ := repo.GetProjectActivities(ctx, database.ProjectActivityQuery{ProjectID: "proj-1", EntityType: domain.ActivityEntityFolder})
	if len(byType) != 1 || byType[0].ID != "f1" {
		t.Fatalf("type filter failed: %+v", byType)
	}
	windowed, _ := repo.GetProjectActivities(ctx, database.ProjectActivityQuery{ProjectID: "proj-1", NotBefore: now.Add(-domain.ActivityRetentionFree)})
	if len(windowed) != 2 {
		t.Fatalf("entries beyond the retention window must be hidden, got %d", len(windowed))
	}
	all, _ := repo.GetProjectActivities(ctx, database.ProjectActivityQuery{ProjectID: "proj-1"})
	if len(all) != 3 {
		t.Fatalf("entries of other projects must not leak, got %d", len(all))
	}
}

func TestProjectActivities_SyncLifecycle(t *testing.T) {
	db := setupTestDB(t)
	defer db.Close()
	repo := database.NewProjectRepository(db)
	ctx := context.Background()
	now := time.Now().UTC()

	for i, id := range []string{"s1", "s2", "s3"} {
		_ = repo.SaveProjectActivity(ctx, act(id, "proj-1", "ws-1", domain.ActivityEntityRequest, now.Add(-time.Duration(3-i)*time.Minute)))
	}

	unsynced, err := repo.GetUnsyncedProjectActivities(ctx, 100)
	if err != nil || len(unsynced) != 3 || unsynced[0].ID != "s1" {
		t.Fatalf("expected 3 unsynced entries oldest first, got %+v err=%v", unsynced, err)
	}
	if limited, _ := repo.GetUnsyncedProjectActivities(ctx, 2); len(limited) != 2 {
		t.Fatalf("limit must apply, got %d", len(limited))
	}

	if err := repo.MarkProjectActivitiesSynced(ctx, []string{"s1", "s2"}, now); err != nil {
		t.Fatalf("mark synced failed: %v", err)
	}
	unsynced, _ = repo.GetUnsyncedProjectActivities(ctx, 100)
	if len(unsynced) != 1 || unsynced[0].ID != "s3" {
		t.Fatalf("only s3 should remain unsynced, got %+v", unsynced)
	}
	if err := repo.MarkProjectActivitiesSynced(ctx, nil, now); err != nil {
		t.Fatalf("marking nothing must be a no-op: %v", err)
	}
}

func TestProjectActivities_PullUpsertMarksLocalEntriesSyncedAndKeepsLocalContent(t *testing.T) {
	db := setupTestDB(t)
	defer db.Close()
	repo := database.NewProjectRepository(db)
	ctx := context.Background()
	now := time.Now().UTC()

	local := act("p1", "proj-1", "ws-1", domain.ActivityEntityRequest, now.Add(-time.Minute))
	local.ActorName = "local"
	_ = repo.SaveProjectActivity(ctx, local)

	synced := database.FormatActivityTime(now)
	fromServer := act("p1", "proj-1", "ws-1", domain.ActivityEntityRequest, now.Add(-time.Minute))
	fromServer.ActorID, fromServer.ActorName, fromServer.SyncedAt = "u-server", "Server Name", synced
	teammate := act("p2", "proj-1", "ws-1", domain.ActivityEntityEnvironment, now)
	teammate.ActorID, teammate.ActorName, teammate.SyncedAt = "u2", "Teammate", synced

	if err := repo.UpsertPulledProjectActivities(ctx, []*domain.ProjectActivity{fromServer, teammate}); err != nil {
		t.Fatalf("upsert failed: %v", err)
	}

	unsynced, _ := repo.GetUnsyncedProjectActivities(ctx, 100)
	if len(unsynced) != 0 {
		t.Fatalf("a pulled copy of a local entry means it reached the server, got %d unsynced", len(unsynced))
	}
	got, _ := repo.GetProjectActivities(ctx, database.ProjectActivityQuery{ProjectID: "proj-1"})
	if len(got) != 2 {
		t.Fatalf("expected 2 entries, got %d", len(got))
	}
	byID := map[string]*domain.ProjectActivity{}
	for _, a := range got {
		byID[a.ID] = a
	}
	if byID["p1"].ActorName != "Server Name" || byID["p1"].ActorID != "u-server" {
		t.Fatalf("the server is the authority on the actor, got %+v", byID["p1"])
	}
	if byID["p2"].ActorName != "Teammate" || byID["p2"].SyncedAt == "" {
		t.Fatalf("a teammate's entry must be stored as synced: %+v", byID["p2"])
	}
	if err := repo.UpsertPulledProjectActivities(ctx, nil); err != nil {
		t.Fatalf("empty upsert must be a no-op: %v", err)
	}
}

func TestProjectActivities_PurgeUsesRetentionOfTheWorkspaceType(t *testing.T) {
	db := setupTestDB(t)
	defer db.Close()
	wsRepo := database.NewWorkspaceRepository(db)
	repo := database.NewProjectRepository(db)
	ctx := context.Background()
	now := time.Now().UTC()

	if err := wsRepo.UpsertWorkspaces(ctx, []*domain.Workspace{
		{ID: "ws-pro", Name: "Pro", Type: "pro", Status: "active", Role: "owner"},
		{ID: "ws-free", Name: "Free", Type: "free", Status: "active", Role: "owner"},
	}); err != nil {
		t.Fatalf("workspace upsert failed: %v", err)
	}

	cases := []struct {
		id, ws string
		age    time.Duration
		kept   bool
	}{
		{"pro-10d", "ws-pro", 10 * 24 * time.Hour, true},
		{"pro-59d", "ws-pro", 59 * 24 * time.Hour, true},
		{"pro-61d", "ws-pro", 61 * 24 * time.Hour, false},
		{"free-6d", "ws-free", 6 * 24 * time.Hour, true},
		{"free-8d", "ws-free", 8 * 24 * time.Hour, false},
		{"guest-8d", "ws-unknown", 8 * 24 * time.Hour, false}, // no workspace row (e.g. guest): Free rules
		{"guest-2d", "ws-unknown", 2 * 24 * time.Hour, true},
	}
	for _, c := range cases {
		_ = repo.SaveProjectActivity(ctx, act(c.id, "proj-1", c.ws, domain.ActivityEntityRequest, now.Add(-c.age)))
	}

	purged, err := repo.PurgeExpiredProjectActivities(ctx, now)
	if err != nil {
		t.Fatalf("purge failed: %v", err)
	}
	if purged != 3 {
		t.Fatalf("expected 3 purged rows, got %d", purged)
	}
	remaining, _ := repo.GetProjectActivities(ctx, database.ProjectActivityQuery{ProjectID: "proj-1", Limit: 100})
	left := map[string]bool{}
	for _, a := range remaining {
		left[a.ID] = true
	}
	for _, c := range cases {
		if left[c.id] != c.kept {
			t.Errorf("%s: kept=%v, want %v", c.id, left[c.id], c.kept)
		}
	}

	// A downgrade shortens the window: the same Pro entry now falls outside it.
	if err := wsRepo.UpsertWorkspaces(ctx, []*domain.Workspace{{ID: "ws-pro", Name: "Pro", Type: "free", Status: "active", Role: "owner"}}); err != nil {
		t.Fatalf("workspace upsert failed: %v", err)
	}
	if purged, _ := repo.PurgeExpiredProjectActivities(ctx, now); purged != 2 {
		t.Fatalf("expected the 10d and 59d Pro entries to be purged after a downgrade, got %d", purged)
	}
}

func TestProjectActivities_DeleteProjectRemovesItsHistory(t *testing.T) {
	db := setupTestDB(t)
	defer db.Close()
	repo := database.NewProjectRepository(db)
	ctx := context.Background()
	now := time.Now().UTC()

	_ = repo.UpsertProjects(ctx, []*domain.Project{{ID: "proj-del", WorkspaceID: "ws-1", Name: "x", Status: "active"}})
	_ = repo.SaveProjectActivity(ctx, act("d1", "proj-del", "ws-1", domain.ActivityEntityRequest, now))
	_ = repo.SaveProjectActivity(ctx, act("k1", "proj-keep", "ws-1", domain.ActivityEntityRequest, now))

	if err := repo.DeleteProject(ctx, "proj-del"); err != nil {
		t.Fatalf("delete project failed: %v", err)
	}
	if gone, _ := repo.GetProjectActivities(ctx, database.ProjectActivityQuery{ProjectID: "proj-del"}); len(gone) != 0 {
		t.Fatalf("history of a deleted project must be removed, got %d", len(gone))
	}
	if kept, _ := repo.GetProjectActivities(ctx, database.ProjectActivityQuery{ProjectID: "proj-keep"}); len(kept) != 1 {
		t.Fatalf("history of other projects must stay, got %d", len(kept))
	}
}

func TestProjectRepository_LookupsAndFolderCounts(t *testing.T) {
	db := setupTestDB(t)
	defer db.Close()
	repo := database.NewProjectRepository(db)
	ctx := context.Background()

	// root > child > grandchild, with requests at each level, plus an unrelated folder.
	for _, f := range []*domain.Folder{
		{ID: "root", ProjectID: "p1", Name: "Root"},
		{ID: "child", ParentID: "root", ProjectID: "p1", Name: "Child"},
		{ID: "grand", ParentID: "child", ProjectID: "p1", Name: "Grand"},
		{ID: "other", ProjectID: "p1", Name: "Other"},
	} {
		if err := repo.UpsertFolder(ctx, f); err != nil {
			t.Fatalf("folder upsert failed: %v", err)
		}
	}
	for _, r := range []*domain.Request{
		{ID: "r-root", FolderID: "root", ProjectID: "p1", Name: "A", Type: "rest", Config: "{}"},
		{ID: "r-grand", FolderID: "grand", ProjectID: "p1", Name: "B", Type: "rest", Config: "{}"},
		{ID: "r-other", FolderID: "other", ProjectID: "p1", Name: "C", Type: "rest", Config: "{}"},
		{ID: "r-loose", ProjectID: "p1", Name: "D", Type: "rest", Config: "{}"},
	} {
		if err := repo.UpsertRequest(ctx, r); err != nil {
			t.Fatalf("request upsert failed: %v", err)
		}
	}

	folders, requests, err := repo.CountFolderDescendants(ctx, "root")
	if err != nil || folders != 2 || requests != 2 {
		t.Fatalf("expected 2 sub-folders and 2 requests under root, got %d/%d err=%v", folders, requests, err)
	}
	if f, r, _ := repo.CountFolderDescendants(ctx, "grand"); f != 0 || r != 1 {
		t.Fatalf("expected 0/1 under grand, got %d/%d", f, r)
	}

	f, err := repo.GetFolderByID(ctx, "child")
	if err != nil || f == nil || f.ParentID != "root" || f.Name != "Child" {
		t.Fatalf("unexpected folder: %+v err=%v", f, err)
	}
	req, err := repo.GetRequestByID(ctx, "r-grand")
	if err != nil || req == nil || req.FolderID != "grand" || req.Name != "B" {
		t.Fatalf("unexpected request: %+v err=%v", req, err)
	}

	if err := repo.UpsertEnvironment(ctx, &domain.Environment{ID: "env1", ProjectID: "p1", Name: "Prod", Color: "#fff", Values: []*domain.EnvironmentValue{
		{ID: "v1", EnvID: "env1", Name: "base", Value: "x"}, {ID: "v2", EnvID: "env1", Name: "key", Value: "y"},
	}}); err != nil {
		t.Fatalf("env upsert failed: %v", err)
	}
	env, err := repo.GetEnvironmentByID(ctx, "env1")
	if err != nil || env == nil || env.Name != "Prod" || len(env.Values) != 2 {
		t.Fatalf("unexpected environment: %+v err=%v", env, err)
	}

	// Missing records are (nil, nil), so callers can tell "new" from "failed".
	if f, err := repo.GetFolderByID(ctx, "nope"); f != nil || err != nil {
		t.Fatalf("missing folder: %v %v", f, err)
	}
	if r, err := repo.GetRequestByID(ctx, "nope"); r != nil || err != nil {
		t.Fatalf("missing request: %v %v", r, err)
	}
	if e, err := repo.GetEnvironmentByID(ctx, "nope"); e != nil || err != nil {
		t.Fatalf("missing environment: %v %v", e, err)
	}
}
