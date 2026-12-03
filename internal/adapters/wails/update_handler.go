package wails

import (
	"context"

	"app/internal/domain"
	"app/internal/ports"
)

// UpdateHandler exposes app update methods for Wails bindings.
type UpdateHandler struct {
	updateSvc ports.UpdateService
}

// NewUpdateHandler creates a new Wails UpdateHandler adapter.
func NewUpdateHandler(updateSvc ports.UpdateService) *UpdateHandler {
	return &UpdateHandler{
		updateSvc: updateSvc,
	}
}

func (h *UpdateHandler) GetCurrentVersion() string {
	return h.updateSvc.GetCurrentVersion()
}

func (h *UpdateHandler) CheckForUpdate(ctx context.Context) (*domain.UpdateInfo, error) {
	return h.updateSvc.CheckForUpdate(ctx)
}

func (h *UpdateHandler) DownloadAndInstallUpdate(ctx context.Context, info domain.UpdateInfo) error {
	return h.updateSvc.DownloadAndInstallUpdate(ctx, info)
}
