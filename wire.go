//go:build wireinject
// +build wireinject

package main

import (
	wailsadapter "github.com/kodahq-cloud/api/internal/adapters/wails"
	"github.com/kodahq-cloud/api/internal/infrastructure/config"
	"github.com/kodahq-cloud/api/internal/infrastructure/database"
	"github.com/kodahq-cloud/api/internal/infrastructure/security"
	"github.com/kodahq-cloud/api/internal/infrastructure/server"
	"github.com/kodahq-cloud/api/internal/service"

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
