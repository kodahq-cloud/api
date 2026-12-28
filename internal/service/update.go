package service

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/infrastructure/config"
	"github.com/kodahq-cloud/api/internal/ports"
	"github.com/kodahq-cloud/api/internal/version"
	"github.com/kodahq-cloud/core/mobile"
	"github.com/kodahq-cloud/core/updater"

	"github.com/rs/zerolog/log"
)

type updateService struct {
	cfg              *config.Config
	releaseClient    ports.ReleaseClient
	httpClient       *http.Client
	installFn        func(filePath string, info domain.UpdateInfo) error
	quitFn           func()
	clientIDOnce     sync.Once
	clientID         string
	verifiedMu       sync.RWMutex
	verifiedUpdate   *domain.UpdateInfo
	downloadMu       sync.Mutex
	cancelDownload   context.CancelFunc
	isDownloading    bool
	downloadedTarget string
}

// NewUpdateService creates a new UpdateService instance.
func NewUpdateService(cfg *config.Config, releaseClient ports.ReleaseClient) ports.UpdateService {
	return &updateService{
		cfg:           cfg,
		releaseClient: releaseClient,
		httpClient: &http.Client{
			Timeout: 15 * time.Minute,
		},
		installFn: func(filePath string, info domain.UpdateInfo) error {
			return updater.InstallUpdateFile(filePath, info.PackageType, "koda-api")
		},
	}
}

func (s *updateService) GetCurrentVersion() string {
	if s.cfg != nil && strings.TrimSpace(s.cfg.AppVersion) != "" {
		return strings.TrimSpace(s.cfg.AppVersion)
	}
	return version.CurrentVersion
}

func (s *updateService) CheckForUpdate(ctx context.Context) (*domain.UpdateInfo, error) {
	if s.releaseClient == nil {
		return nil, errors.New("release client is not initialized")
	}

	platform, arch, pkgType := updater.DetectRuntimeTarget()
	currentVersion := s.GetCurrentVersion()

	emitEvent("update:progress", domain.UpdateProgress{
		Status: "checking",
	})

	info, err := s.releaseClient.CheckUpdate(ctx, currentVersion, platform, arch, pkgType)
	if err != nil {
		emitEvent("update:progress", domain.UpdateProgress{
			Status: "error",
			Error:  err.Error(),
		})
		return nil, err
	}

	if info != nil && info.UpdateAvailable {
		copied := *info
		s.verifiedMu.Lock()
		s.verifiedUpdate = &copied
		s.verifiedMu.Unlock()
	}

	return info, nil
}

func (s *updateService) resolveVerifiedUpdate(ctx context.Context, requestedVersion string) (*domain.UpdateInfo, error) {
	s.verifiedMu.RLock()
	cached := s.verifiedUpdate
	s.verifiedMu.RUnlock()

	if cached != nil && cached.UpdateAvailable && (requestedVersion == "" || cached.LatestVersion == requestedVersion) {
		copied := *cached
		return &copied, nil
	}

	if s.releaseClient == nil {
		return nil, errors.New("release client is not initialized")
	}

	platform, arch, pkgType := updater.DetectRuntimeTarget()
	fresh, err := s.releaseClient.CheckUpdate(ctx, s.GetCurrentVersion(), platform, arch, pkgType)
	if err != nil {
		return nil, fmt.Errorf("failed to verify update metadata with release server: %w", err)
	}
	if fresh == nil || !fresh.UpdateAvailable {
		return nil, errors.New("no verified update is available from release server")
	}

	copied := *fresh
	s.verifiedMu.Lock()
	s.verifiedUpdate = &copied
	s.verifiedMu.Unlock()
	return &copied, nil
}

// DownloadAndStage verifies update metadata, downloads the asset into a private temp directory,
// validates its SHA-256 checksum, and returns the staged path for ApplyUpdate.
// On mobile platforms it opens the download URL in the system browser.
func (s *updateService) DownloadAndStage(ctx context.Context, info domain.UpdateInfo) (string, error) {
	s.downloadMu.Lock()
	if s.isDownloading {
		s.downloadMu.Unlock()
		return "", errors.New("download already in progress")
	}
	dlCtx, cancel := context.WithCancel(ctx)
	s.cancelDownload = cancel
	s.isDownloading = true
	s.downloadedTarget = ""
	s.downloadMu.Unlock()

	defer func() {
		cancel()
		s.downloadMu.Lock()
		s.isDownloading = false
		s.cancelDownload = nil
		s.downloadMu.Unlock()
	}()

	verified, err := s.resolveVerifiedUpdate(dlCtx, strings.TrimSpace(info.LatestVersion))
	if err != nil {
		return "", err
	}
	info = *verified

	// Best-effort download tracking on backend
	if s.releaseClient != nil && info.DownloadID != "" {
		go func(dlID string) {
			trackCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			if err := s.releaseClient.TrackReleaseDownload(trackCtx, dlID); err != nil {
				log.Warn().Err(err).Str("download_id", dlID).Msg("Failed to track release download")
			}
		}(info.DownloadID)
	}

	if mobile.IsMobile() {
		if err := mobile.OpenURL(info.DownloadURL); err != nil {
			emitEvent("update:progress", domain.UpdateProgress{
				Status: "error",
				Error:  err.Error(),
			})
			return "", err
		}
		emitEvent("update:progress", domain.UpdateProgress{
			Status:  "completed",
			Percent: 100,
		})
		return info.DownloadURL, nil
	}

	destPath, err := updater.DownloadAndStage(dlCtx, s.httpClient, updater.StageRequest{
		AppDirName:     "koda-api",
		LatestVersion:  info.LatestVersion,
		DownloadURL:    info.DownloadURL,
		AssetFileName:  info.FileName,
		ExpectedSize:   info.FileSizeBytes,
		ExpectedSHA256: info.ChecksumSHA256,
		UserAgent:      "Koda-API-Desktop/" + s.GetCurrentVersion(),
	}, func(p updater.Progress) {
		emitEvent("update:progress", domain.UpdateProgress{
			Status:     p.Status,
			Downloaded: p.Downloaded,
			Total:      p.Total,
			Percent:    p.Percent,
			Error:      p.Error,
		})
	})
	if err != nil {
		return "", err
	}

	s.downloadMu.Lock()
	s.downloadedTarget = destPath
	s.downloadMu.Unlock()

	return destPath, nil
}

// ApplyUpdate launches the staged installer and quits the current process.
func (s *updateService) ApplyUpdate(filePath string) error {
	if mobile.IsMobile() {
		return nil
	}

	s.downloadMu.Lock()
	targetPath := strings.TrimSpace(filePath)
	if targetPath == "" {
		targetPath = s.downloadedTarget
	}
	s.downloadMu.Unlock()

	if targetPath == "" {
		return errors.New("no downloaded update found to apply")
	}
	if _, err := os.Stat(targetPath); err != nil {
		return fmt.Errorf("update file not found at %s: %w", targetPath, err)
	}

	s.verifiedMu.RLock()
	var info domain.UpdateInfo
	if s.verifiedUpdate != nil {
		info = *s.verifiedUpdate
	}
	s.verifiedMu.RUnlock()

	emitEvent("update:progress", domain.UpdateProgress{
		Status:  "installing",
		Percent: 100,
	})

	if err := s.installFn(targetPath, info); err != nil {
		emitEvent("update:progress", domain.UpdateProgress{
			Status: "error",
			Error:  err.Error(),
		})
		return err
	}

	emitEvent("update:progress", domain.UpdateProgress{
		Status:  "completed",
		Percent: 100,
	})

	if s.quitFn != nil {
		go func() {
			time.Sleep(500 * time.Millisecond)
			s.quitFn()
		}()
	}

	return nil
}

// DownloadAndInstallUpdate runs the standardized 2-step flow (DownloadAndStage + ApplyUpdate)
// for backwards compatibility with existing callers.
func (s *updateService) DownloadAndInstallUpdate(ctx context.Context, info domain.UpdateInfo) error {
	destPath, err := s.DownloadAndStage(ctx, info)
	if err != nil {
		return err
	}
	if mobile.IsMobile() {
		return nil
	}
	return s.ApplyUpdate(destPath)
}

func (s *updateService) CancelDownload() {
	s.downloadMu.Lock()
	cancel := s.cancelDownload
	s.isDownloading = false
	s.downloadMu.Unlock()
	if cancel != nil {
		cancel()
	}
}

func (s *updateService) RecordDesktopHeartbeat(ctx context.Context) error {
	if s.releaseClient == nil {
		return nil
	}
	clientID := s.getOrCreateClientID()
	return s.releaseClient.RecordDesktopHeartbeat(ctx, clientID, s.GetCurrentVersion(), runtime.GOOS)
}

func (s *updateService) getOrCreateClientID() string {
	s.clientIDOnce.Do(func() {
		s.clientID = updater.GetOrCreateClientID("koda-api")
	})
	return s.clientID
}
