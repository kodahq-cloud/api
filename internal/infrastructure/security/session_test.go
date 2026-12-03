package security_test

import (
	"testing"

	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/infrastructure/security"
	"github.com/zalando/go-keyring"
)

func TestSessionStore_All(t *testing.T) {
	keyring.MockInit()
	store := security.NewSessionStore()

	// 1. GetSession when empty
	user, access, refresh, err := store.GetSession()
	if err != security.ErrNoSession || user != nil {
		t.Errorf("expected ErrNoSession on empty store, got: %v", err)
	}

	// 2. SaveSession nil user error
	if err := store.SaveSession(nil, "", ""); err == nil {
		t.Error("expected error saving nil user")
	}

	// 3. SaveSession valid user
	sessionUser := &domain.User{
		ID:    "usr-session-1",
		Email: "session@example.com",
		Name:  "Session User",
	}

	err = store.SaveSession(sessionUser, "access-token-123", "refresh-token-456")
	if err != nil {
		t.Fatalf("SaveSession failed: %v", err)
	}

	// 4. GetSession populated
	user, access, refresh, err = store.GetSession()
	if err != nil || user == nil || user.ID != "usr-session-1" || access != "access-token-123" || refresh != "refresh-token-456" {
		t.Errorf("GetSession failed: user=%+v, access=%s, refresh=%s, err=%v", user, access, refresh, err)
	}

	// 5. ClearSession
	if err := store.ClearSession(); err != nil {
		t.Fatalf("ClearSession failed: %v", err)
	}

	// Verify empty after clear
	_, _, _, err = store.GetSession()
	if err != security.ErrNoSession {
		t.Errorf("expected ErrNoSession after clear, got: %v", err)
	}
}
