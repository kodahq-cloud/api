package service

import (
	"context"
	"database/sql"
	"path/filepath"
	"sync"
	"testing"

	"github.com/kodahq-cloud/api/database/migration"
	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/infrastructure/database"
	"github.com/kodahq-cloud/api/internal/ports"

	_ "modernc.org/sqlite"
)

type pullSpy struct {
	ports.AuthClient
	mu    sync.Mutex
	pulls []string
}

func (p *pullSpy) PullProjectActivities(ctx context.Context, token, projectID, cursor string, limit int) ([]*domain.ProjectActivity, string, bool, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.pulls = append(p.pulls, projectID)
	return nil, cursor, false, nil
}

func newEventTestAuth(t *testing.T) (*auth, *pullSpy) {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "events.db")
	if err := migration.RunMigrations(dbPath); err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", dbPath+"?_pragma=busy_timeout(10000)&_pragma=journal_mode(WAL)")
	if err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = db.Close() })

	repo := database.NewProjectRepository(db)
	if err := repo.UpsertProjects(context.Background(), []*domain.Project{{ID: "proj-known", WorkspaceID: "ws-1", Name: "P", Status: "active"}}); err != nil {
		t.Fatal(err)
	}
	spy := &pullSpy{}
	return &auth{client: spy, projectRepo: repo, accessToken: "token", currentUser: &domain.User{ID: "u1", Email: "u@example.com"}}, spy
}

func TestHandleProjectActivityEvent_PullsOnlyProjectsKnownLocally(t *testing.T) {
	a, spy := newEventTestAuth(t)
	ctx := context.Background()

	a.handleProjectActivityEvent(ctx, `{"project_id":"proj-known"}`)
	a.handleProjectActivityEvent(ctx, `{"project_id":"someone-elses-project"}`)
	a.handleProjectActivityEvent(ctx, `not json`)
	a.handleProjectActivityEvent(ctx, `{}`)

	if len(spy.pulls) != 1 || spy.pulls[0] != "proj-known" {
		t.Fatalf("only the project that exists locally may be pulled, got %v", spy.pulls)
	}
}

func TestHandleProjectActivityEvent_GuestNeverPulls(t *testing.T) {
	a, spy := newEventTestAuth(t)
	a.currentUser = &domain.User{ID: "guest", Email: "guest@local", IsGuest: true}
	a.handleProjectActivityEvent(context.Background(), `{"project_id":"proj-known"}`)
	if len(spy.pulls) != 0 {
		t.Fatalf("guests are offline-only, got %v", spy.pulls)
	}
}

func TestPullProjectActivities_SkipsWhenAPullForTheSameProjectIsRunning(t *testing.T) {
	a, spy := newEventTestAuth(t)
	a.activity.pulling = map[string]bool{"proj-known": true}
	a.pullProjectActivities(context.Background(), "proj-known")
	if len(spy.pulls) != 0 {
		t.Fatalf("concurrent pulls for one project must be collapsed, got %v", spy.pulls)
	}
}

func TestSplitActivityBatches_RespectsEntryAndByteLimits(t *testing.T) {
	mk := func(n, size int) []*domain.ProjectActivity {
		out := make([]*domain.ProjectActivity, n)
		for i := range out {
			out[i] = &domain.ProjectActivity{ID: string(rune('a' + i%26)), Details: string(make([]byte, size))}
		}
		return out
	}

	if got := splitActivityBatches(nil); len(got) != 0 {
		t.Fatalf("no entries, no batches: %d", len(got))
	}
	if got := splitActivityBatches(mk(100, 10)); len(got) != 1 {
		t.Fatalf("exactly the entry limit fits in one batch, got %d", len(got))
	}
	batches := splitActivityBatches(mk(250, 10))
	if len(batches) != 3 || len(batches[0]) != 100 || len(batches[1]) != 100 || len(batches[2]) != 50 {
		t.Fatalf("expected 100/100/50, got %d batches", len(batches))
	}

	// 40 entries of ~64 KB cannot share a 2 MB push.
	big := splitActivityBatches(mk(40, 64*1024))
	total := 0
	for _, b := range big {
		size := 0
		for _, a := range b {
			size += len(a.Details)
		}
		if size > domain.MaxActivityPushBytes {
			t.Fatalf("a batch carries %d bytes, above the %d limit", size, domain.MaxActivityPushBytes)
		}
		total += len(b)
	}
	if len(big) < 2 || total != 40 {
		t.Fatalf("expected the large entries to be split without loss, got %d batches / %d entries", len(big), total)
	}
}
