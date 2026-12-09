package database

import (
	"context"
	"database/sql"
	"fmt"
	"strings"

	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/rs/zerolog/log"
)

// UserRepository handles local user profile storage in SQLite.
type UserRepository interface {
	SaveUser(ctx context.Context, user *domain.User) error
	GetUser(ctx context.Context, email string) (*domain.User, error)
	ListUsers(ctx context.Context) ([]*domain.User, error)
	DeleteUser(ctx context.Context, email string) error
}

type sqliteUserRepository struct {
	db DB
}

// NewUserRepository creates a new SQLite-backed UserRepository.
func NewUserRepository(db DB) UserRepository {
	return &sqliteUserRepository{db: db}
}

// SaveUser upserts the user profile into the local SQLite users table.
func (r *sqliteUserRepository) SaveUser(ctx context.Context, user *domain.User) error {
	if user == nil || user.Email == "" {
		return fmt.Errorf("cannot save nil or empty user")
	}

	email := strings.TrimSpace(strings.ToLower(user.Email))
	plan := user.Plan
	if plan == "" {
		plan = "free"
	}

	_, err := r.db.ExecContext(ctx, `
		INSERT INTO users (id, email, name, timezone, language, theme, public_key, encrypted_private_key, plan, current_period_start, subscription_end_at, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
		ON CONFLICT(email) DO UPDATE SET
			id = CASE WHEN excluded.id != '' THEN excluded.id ELSE users.id END,
			name = CASE WHEN excluded.name != '' THEN excluded.name ELSE users.name END,
			timezone = CASE WHEN excluded.timezone != '' THEN excluded.timezone ELSE users.timezone END,
			language = CASE WHEN excluded.language != '' THEN excluded.language ELSE users.language END,
			theme = CASE WHEN excluded.theme != '' THEN excluded.theme ELSE users.theme END,
			public_key = CASE WHEN excluded.public_key != '' THEN excluded.public_key ELSE users.public_key END,
			encrypted_private_key = CASE WHEN excluded.encrypted_private_key != '' THEN excluded.encrypted_private_key ELSE users.encrypted_private_key END,
			plan = excluded.plan,
			current_period_start = excluded.current_period_start,
			subscription_end_at = excluded.subscription_end_at,
			updated_at = CURRENT_TIMESTAMP
	`,
		user.ID,
		email,
		user.Name,
		user.Timezone,
		user.Language,
		user.Theme,
		user.PublicKey,
		user.EncryptedPrivateKey,
		plan,
		user.CurrentPeriodStart,
		user.SubscriptionEndAt,
		user.CreatedAt,
	)
	if err != nil {
		return fmt.Errorf("failed to save user to local sqlite: %w", err)
	}

	log.Debug().Str("email", email).Msg("User profile saved to local SQLite")
	return nil
}

// GetUser retrieves the user profile by email from local SQLite.
func (r *sqliteUserRepository) GetUser(ctx context.Context, email string) (*domain.User, error) {
	email = strings.TrimSpace(strings.ToLower(email))
	row := r.db.QueryRowContext(ctx, `
		SELECT id, email, name,
			COALESCE(timezone, 'UTC'),
			COALESCE(language, 'en'),
			COALESCE(theme, 'system'),
			COALESCE(public_key, ''),
			COALESCE(encrypted_private_key, ''),
			COALESCE(plan, 'free'),
			current_period_start,
			subscription_end_at,
			COALESCE(created_at, '')
		FROM users
		WHERE LOWER(email) = LOWER(?)
	`, email)

	var u domain.User
	var curStart, subEnd sql.NullString
	if err := row.Scan(
		&u.ID,
		&u.Email,
		&u.Name,
		&u.Timezone,
		&u.Language,
		&u.Theme,
		&u.PublicKey,
		&u.EncryptedPrivateKey,
		&u.Plan,
		&curStart,
		&subEnd,
		&u.CreatedAt,
	); err != nil {
		if err == sql.ErrNoRows {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get user from local sqlite: %w", err)
	}
	if curStart.Valid {
		u.CurrentPeriodStart = &curStart.String
	}
	if subEnd.Valid {
		u.SubscriptionEndAt = &subEnd.String
	}

	return &u, nil
}

// ListUsers retrieves all locally stored users.
func (r *sqliteUserRepository) ListUsers(ctx context.Context) ([]*domain.User, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT id, email, name, timezone, language, theme, public_key, encrypted_private_key, COALESCE(plan, 'free'), current_period_start, subscription_end_at, created_at
		FROM users
	`)
	if err != nil {
		return nil, fmt.Errorf("failed to list users from local sqlite: %w", err)
	}
	defer rows.Close()

	var users []*domain.User
	for rows.Next() {
		var u domain.User
		var curStart, subEnd sql.NullString
		if err := rows.Scan(
			&u.ID,
			&u.Email,
			&u.Name,
			&u.Timezone,
			&u.Language,
			&u.Theme,
			&u.PublicKey,
			&u.EncryptedPrivateKey,
			&u.Plan,
			&curStart,
			&subEnd,
			&u.CreatedAt,
		); err != nil {
			return nil, fmt.Errorf("failed to scan user row: %w", err)
		}
		if curStart.Valid {
			u.CurrentPeriodStart = &curStart.String
		}
		if subEnd.Valid {
			u.SubscriptionEndAt = &subEnd.String
		}
		users = append(users, &u)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed to iterate user rows: %w", err)
	}
	return users, nil
}

// DeleteUser removes the user profile from local SQLite on logout.
func (r *sqliteUserRepository) DeleteUser(ctx context.Context, email string) error {
	email = strings.TrimSpace(strings.ToLower(email))
	_, err := r.db.ExecContext(ctx, `DELETE FROM users WHERE LOWER(email) = LOWER(?)`, email)
	if err != nil {
		return fmt.Errorf("failed to delete user from local sqlite: %w", err)
	}
	log.Debug().Str("email", email).Msg("User profile cleared from local SQLite")
	return nil
}
