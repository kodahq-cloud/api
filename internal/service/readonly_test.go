package service_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/ports"
	"github.com/kodahq-cloud/api/internal/service"
)

func strPtr(s string) *string { return &s }

func newReadOnlyFixture(wsType string, endsAt *string) (context.Context, *fixtureAuth) {
	ctx := context.Background()
	wsRepo := newMockWorkspaceRepo()
	projRepo := newMockProjectRepo()
	wsRepo.workspaces = []*domain.Workspace{{
		ID: "ws-1", Name: "WS", Type: wsType, Status: "active", Role: "owner", SubscriptionEndAt: endsAt,
	}}
	projRepo.projects["ws-1"] = []*domain.Project{{ID: "proj-1", WorkspaceID: "ws-1", Name: "P", Status: "active"}}
	a := service.NewAuth(&mockAuthClient{}, &mockKeyManager{}, wsRepo, projRepo, nil, nil, newMockSyncLatestRepo(), &mockSessionStore{})
	return ctx, &fixtureAuth{Auth: a, wsRepo: wsRepo, projRepo: projRepo}
}

type fixtureAuth struct {
	ports.Auth
	wsRepo   *mockWorkspaceRepo
	projRepo *mockProjectRepo
}

func TestAuth_ExpiredWorkspace_BlocksAllWrites(t *testing.T) {
	past := time.Now().UTC().Add(-time.Hour).Format(time.RFC3339)
	ctx, f := newReadOnlyFixture("pro", strPtr(past))

	writes := map[string]func() error{
		"SaveRequest": func() error {
			_, err := f.SaveRequest(ctx, "proj-1", &domain.Request{Name: "r", Type: "rest"})
			return err
		},
		"DeleteRequest": func() error { return f.DeleteRequest(ctx, "proj-1", "r1") },
		"SaveFolder": func() error {
			_, err := f.SaveFolder(ctx, "proj-1", &domain.Folder{Name: "f"})
			return err
		},
		"DeleteFolder": func() error { return f.DeleteFolder(ctx, "proj-1", "f1") },
		"SaveEnvironment": func() error {
			_, err := f.SaveEnvironment(ctx, "proj-1", &domain.Environment{Name: "e"})
			return err
		},
		"DeleteEnvironment": func() error { return f.DeleteEnvironment(ctx, "proj-1", "e1") },
		"BatchImportCollection": func() error {
			return f.BatchImportCollection(ctx, "proj-1", []*domain.Folder{{Name: "f"}}, nil)
		},
		"CreateProject": func() error {
			_, err := f.CreateProject(ctx, "ws-1", "New", "")
			return err
		},
		"UpdateProject":       func() error { return f.UpdateProject(ctx, "proj-1", "x", "") },
		"DeleteProject":       func() error { return f.DeleteProject(ctx, "proj-1") },
		"UpdateWorkspaceName": func() error { return f.UpdateWorkspaceName(ctx, "ws-1", "x") },
		"SetUserProjectAccess": func() error {
			_, err := f.SetUserProjectAccess(ctx, "ws-1", "u2", nil)
			return err
		},
		"SetProjectMembers": func() error {
			_, err := f.SetProjectMembers(ctx, "ws-1", "proj-1", nil)
			return err
		},
		"InviteMember": func() error {
			_, err := f.InviteMember(ctx, "ws-1", "N", "n@x.com", "member", nil)
			return err
		},
		"ResendInvitation": func() error {
			_, err := f.ResendInvitation(ctx, "ws-1", "u2")
			return err
		},
		"SendChatMessage": func() error { return f.SendChatMessage(ctx, "proj-1", "hi", nil) },
		"EnsureProjectWritable": func() error {
			return f.EnsureProjectWritable(ctx, "proj-1")
		},
	}

	for name, call := range writes {
		t.Run(name, func(t *testing.T) {
			if err := call(); !errors.Is(err, domain.ErrWorkspaceReadOnly) {
				t.Fatalf("expected ErrWorkspaceReadOnly, got %v", err)
			}
		})
	}

	if got := len(f.projRepo.folders["proj-1"]) + len(f.projRepo.requests["proj-1"]) + len(f.projRepo.envs["proj-1"]); got != 0 {
		t.Fatalf("nothing may be persisted while read-only, found %d rows", got)
	}
}

func TestAuth_Workspace_WritableCases(t *testing.T) {
	future := time.Now().UTC().Add(24 * time.Hour).Format(time.RFC3339)
	past := time.Now().UTC().Add(-24 * time.Hour).Format(time.RFC3339)

	cases := map[string]struct {
		wsType string
		endsAt *string
	}{
		"pro active":            {"pro", strPtr(future)},
		"pro without end date":  {"pro", nil},
		"free ignores end date": {"free", strPtr(past)},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			ctx, f := newReadOnlyFixture(tc.wsType, tc.endsAt)
			if err := f.EnsureProjectWritable(ctx, "proj-1"); err != nil {
				t.Fatalf("expected writable, got %v", err)
			}
			if _, err := f.SaveFolder(ctx, "proj-1", &domain.Folder{Name: "f"}); err != nil {
				t.Fatalf("expected SaveFolder to succeed, got %v", err)
			}
		})
	}
}

func TestAuth_ExpiredWorkspace_ReadsStillWorkAndRenewalReopens(t *testing.T) {
	past := time.Now().UTC().Add(-time.Hour).Format(time.RFC3339)
	ctx, f := newReadOnlyFixture("pro", strPtr(past))

	if _, err := f.GetFolders(ctx, "proj-1"); err != nil {
		t.Fatalf("reads must work while expired: %v", err)
	}
	if err := f.EnsureProjectWritable(ctx, "proj-1"); !errors.Is(err, domain.ErrWorkspaceReadOnly) {
		t.Fatalf("expected read-only before renewal, got %v", err)
	}

	// Renewal arrives through PullWorkspaces: the local record gets a later end date.
	future := time.Now().UTC().Add(30 * 24 * time.Hour).Format(time.RFC3339)
	f.wsRepo.workspaces[0].SubscriptionEndAt = &future
	if err := f.EnsureProjectWritable(ctx, "proj-1"); err != nil {
		t.Fatalf("expected writable after renewal, got %v", err)
	}
}

func TestIsWorkspaceExpired_DateFormats(t *testing.T) {
	now := time.Date(2026, 9, 1, 12, 0, 0, 0, time.UTC)
	cases := []struct {
		name string
		ws   *domain.Workspace
		want bool
	}{
		{"nil", nil, false},
		{"no end", &domain.Workspace{Type: "pro"}, false},
		{"rfc3339 past", &domain.Workspace{Type: "pro", SubscriptionEndAt: strPtr("2026-08-31T12:00:00Z")}, true},
		{"rfc3339 future", &domain.Workspace{Type: "pro", SubscriptionEndAt: strPtr("2026-09-02T12:00:00Z")}, false},
		{"sqlite style past", &domain.Workspace{Type: "pro", SubscriptionEndAt: strPtr("2026-08-31 12:00:00+00:00")}, true},
		{"date only past", &domain.Workspace{Type: "pro", SubscriptionEndAt: strPtr("2026-08-30")}, true},
		{"free", &domain.Workspace{Type: "free", SubscriptionEndAt: strPtr("2020-01-01T00:00:00Z")}, false},
		{"garbage", &domain.Workspace{Type: "pro", SubscriptionEndAt: strPtr("not-a-date")}, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := service.IsWorkspaceExpired(tc.ws, now); got != tc.want {
				t.Fatalf("IsWorkspaceExpired = %v, want %v", got, tc.want)
			}
		})
	}
}
