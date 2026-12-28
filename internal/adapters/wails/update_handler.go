package wails

import (
	"context"

	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/ports"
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

func (h *UpdateHandler) DownloadAndStage(ctx context.Context, info domain.UpdateInfo) (string, error) {
	return h.updateSvc.DownloadAndStage(ctx, info)
}

func (h *UpdateHandler) ApplyUpdate(filePath string) error {
	return h.updateSvc.ApplyUpdate(filePath)
}

func (h *UpdateHandler) DownloadAndInstallUpdate(ctx context.Context, info domain.UpdateInfo) error {
	return h.updateSvc.DownloadAndInstallUpdate(ctx, info)
}

func (h *UpdateHandler) CancelDownload() {
	h.updateSvc.CancelDownload()
}

//wails:ignore
func (h *UpdateHandler) RecordDesktopHeartbeat(ctx context.Context) error {
	return h.updateSvc.RecordDesktopHeartbeat(ctx)
}
