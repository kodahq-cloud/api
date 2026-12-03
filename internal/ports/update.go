package ports

import (
	"context"

	"github.com/kodahq-cloud/api/internal/domain"
)

// ReleaseClient communicates with the backend ReleaseService over gRPC.
type ReleaseClient interface {
	CheckUpdate(ctx context.Context, currentVersion, platform, arch, packageType string) (*domain.UpdateInfo, error)
	TrackReleaseDownload(ctx context.Context, downloadID string) error
}

// UpdateService manages checking, downloading, verifying, and installing app updates.
type UpdateService interface {
	GetCurrentVersion() string
	CheckForUpdate(ctx context.Context) (*domain.UpdateInfo, error)
	DownloadAndInstallUpdate(ctx context.Context, info domain.UpdateInfo) error
}
