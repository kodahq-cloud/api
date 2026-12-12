package service

import (
	"context"
	"strings"
	"time"

	"github.com/kodahq-cloud/api/internal/domain"
)

// parseSubscriptionEnd parses the subscription end timestamp as sent by the server or stored in SQLite.
func parseSubscriptionEnd(raw string) (time.Time, bool) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return time.Time{}, false
	}
	layouts := []string{
		time.RFC3339Nano,
		time.RFC3339,
		"2006-01-02 15:04:05.999999999-07:00",
		"2006-01-02 15:04:05-07:00",
		"2006-01-02 15:04:05.999999999",
		"2006-01-02 15:04:05",
		"2006-01-02",
	}
	for _, layout := range layouts {
		if t, err := time.Parse(layout, raw); err == nil {
			return t.UTC(), true
		}
	}
	return time.Time{}, false
}

// IsUserSubscriptionExpired reports whether a Pro user's subscription has ended (all activities are locked).
// Free users and guest sessions never expire.
func IsUserSubscriptionExpired(u *domain.User, now time.Time) bool {
	if u == nil || u.IsGuest || u.SubscriptionEndAt == nil {
		return false
	}
	if !strings.EqualFold(u.Plan, "pro") {
		return false
	}
	end, ok := parseSubscriptionEnd(*u.SubscriptionEndAt)
	if !ok {
		return false
	}
	return now.UTC().After(end)
}

// IsWorkspaceExpired reports whether a Pro workspace subscription has ended (the workspace is read-only).
// Free workspaces never expire.
func IsWorkspaceExpired(ws *domain.Workspace, now time.Time) bool {
	if ws == nil || ws.SubscriptionEndAt == nil {
		return false
	}
	if strings.EqualFold(ws.Type, "free") || ws.Type == "" {
		return false
	}
	end, ok := parseSubscriptionEnd(*ws.SubscriptionEndAt)
	if !ok {
		return false
	}
	return now.UTC().After(end)
}

// findLocalWorkspace returns the local workspace record without decrypting it.
func (s *auth) findLocalWorkspace(ctx context.Context, workspaceID string) *domain.Workspace {
	if s.workspaceRepo == nil || workspaceID == "" {
		return nil
	}
	list, err := s.workspaceRepo.GetLocalWorkspaces(ctx)
	if err != nil {
		return nil
	}
	for _, ws := range list {
		if ws != nil && ws.ID == workspaceID {
			return ws
		}
	}
	return nil
}

// ensureWorkspaceWritable returns domain.ErrWorkspaceReadOnly when the user's Pro subscription has expired,
// or domain.ErrProSubscriptionRequired when a Free user attempts to modify a non-default workspace.
func (s *auth) ensureWorkspaceWritable(ctx context.Context, workspaceID string) error {
	if s.isGuest() {
		return nil
	}
	s.mu.RLock()
	user := s.currentUser
	s.mu.RUnlock()

	if user != nil {
		if IsUserSubscriptionExpired(user, time.Now()) {
			return domain.ErrWorkspaceReadOnly
		}
		if !strings.EqualFold(user.Plan, "pro") {
			if s.workspaceRepo != nil {
				if list, err := s.workspaceRepo.GetLocalWorkspaces(ctx); err == nil && len(list) > 1 {
					if list[0] != nil && list[0].ID != strings.TrimSpace(workspaceID) {
						return domain.ErrProSubscriptionRequired
					}
				}
			}
			return nil
		}
		return nil
	}

	ws := s.findLocalWorkspace(ctx, strings.TrimSpace(workspaceID))
	if IsWorkspaceExpired(ws, time.Now()) {
		return domain.ErrWorkspaceReadOnly
	}
	return nil
}

// ensureProjectWritable resolves the project's workspace and checks that it is writable.
func (s *auth) ensureProjectWritable(ctx context.Context, projectID string) error {
	if s.isGuest() || s.projectRepo == nil {
		return nil
	}
	projectID = strings.TrimSpace(projectID)
	if projectID == "" {
		return nil
	}
	p, err := s.projectRepo.GetProjectByID(ctx, projectID)
	if err != nil || p == nil {
		return nil
	}
	return s.ensureWorkspaceWritable(ctx, p.WorkspaceID)
}

// EnsureProjectWritable is the exported guard used by the run-request and mock-server entry points.
func (s *auth) EnsureProjectWritable(ctx context.Context, projectID string) error {
	return s.ensureProjectWritable(ctx, projectID)
}
