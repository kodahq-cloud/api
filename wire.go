//go:build wireinject
// +build wireinject

package main

import (
	wailsadapter "app/internal/adapters/wails"
	"app/internal/infrastructure/config"
	"app/internal/infrastructure/database"
	"app/internal/infrastructure/security"
	"app/internal/infrastructure/server"
	"app/internal/service"

	"github.com/google/wire"
)

// InitializeApp constructs the application dependency graph using Google Wire
func InitializeApp(cfg *config.Config) (*App, error) {
	wire.Build(
		database.NewSQLiteDB,
		database.NewWorkspaceRepository,
		database.NewProjectRepository,
		database.NewUserRepository,
		database.NewSyncPendingRepository,
		database.NewSyncLatestRepository,
		security.NewKeyManager,
		security.NewSessionStore,
		server.NewGRPCAuthClient,
		server.NewGRPCReleaseClient,
		service.NewAuth,
		service.NewUpdateService,
		wailsadapter.NewAuthHandler,
		wailsadapter.NewUpdateHandler,
		NewApp,
	)
	return &App{}, nil
}
