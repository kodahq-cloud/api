package service

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/infrastructure/config"
	"github.com/kodahq-cloud/api/internal/ports"
	"github.com/kodahq-cloud/api/internal/version"

	"github.com/rs/zerolog/log"
)

type updateService struct {
	cfg            *config.Config
	releaseClient  ports.ReleaseClient
	httpClient     *http.Client
	installFn      func(filePath string, info domain.UpdateInfo) error
	quitFn         func()
	clientIDOnce   sync.Once
	clientID       string
	verifiedMu     sync.RWMutex
	verifiedUpdate *domain.UpdateInfo
	downloadMu     sync.Mutex
	cancelDownload context.CancelFunc
	isDownloading  bool
}

// NewUpdateService creates a new UpdateService instance.
func NewUpdateService(cfg *config.Config, releaseClient ports.ReleaseClient) ports.UpdateService {
	return &updateService{
		cfg:           cfg,
		releaseClient: releaseClient,
		httpClient: &http.Client{
			Timeout: 15 * time.Minute,
		},
		installFn: installUpdateFile,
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

	platform, arch, pkgType := detectRuntimeTarget()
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

	platform, arch, pkgType := detectRuntimeTarget()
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

func (s *updateService) DownloadAndInstallUpdate(ctx context.Context, info domain.UpdateInfo) error {
	s.downloadMu.Lock()
	if s.isDownloading {
		s.downloadMu.Unlock()
		return errors.New("download already in progress")
	}
	dlCtx, cancel := context.WithCancel(ctx)
	s.cancelDownload = cancel
	s.isDownloading = true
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
		return err
	}
	info = *verified

	downloadURL := strings.TrimSpace(info.DownloadURL)
	if downloadURL == "" {
		return errors.New("download URL is empty")
	}
	if err := validateDownloadURL(downloadURL); err != nil {
		return err
	}

	expectedChecksum := strings.ToLower(strings.TrimSpace(info.ChecksumSHA256))
	if !isValidSHA256Hex(expectedChecksum) {
		return errors.New("update checksum (SHA-256) is required and must be a valid 64-character hex string")
	}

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

	fileName := filepath.Base(strings.TrimSpace(info.FileName))
	if fileName == "" || fileName == "." || fileName == "/" {
		fileName = "koda-api-update"
	}
	tmpDir, err := os.MkdirTemp("", "koda-api-update-*")
	if err != nil {
		return fmt.Errorf("failed to create private update directory: %w", err)
	}
	destPath := filepath.Join(tmpDir, fmt.Sprintf("koda-api-update-%s-%s", sanitizeFilePart(info.LatestVersion), sanitizeFilePart(fileName)))

	emitEvent("update:progress", domain.UpdateProgress{
		Status: "downloading",
		Total:  info.FileSizeBytes,
	})

	if err := s.downloadFile(dlCtx, downloadURL, destPath, info.FileSizeBytes); err != nil {
		_ = os.RemoveAll(tmpDir)
		emitEvent("update:progress", domain.UpdateProgress{
			Status: "error",
			Error:  err.Error(),
		})
		return err
	}

	emitEvent("update:progress", domain.UpdateProgress{
		Status:  "verifying",
		Percent: 100,
	})

	actual, err := computeFileSHA256(destPath)
	if err != nil {
		_ = os.RemoveAll(tmpDir)
		emitEvent("update:progress", domain.UpdateProgress{
			Status: "error",
			Error:  err.Error(),
		})
		return fmt.Errorf("failed to verify checksum: %w", err)
	}
	if !strings.EqualFold(actual, expectedChecksum) {
		_ = os.RemoveAll(tmpDir)
		errMsg := fmt.Sprintf("checksum mismatch: expected %s, got %s", expectedChecksum, actual)
		emitEvent("update:progress", domain.UpdateProgress{
			Status: "error",
			Error:  errMsg,
		})
		return errors.New(errMsg)
	}

	emitEvent("update:progress", domain.UpdateProgress{
		Status:  "installing",
		Percent: 100,
	})

	if err := s.installFn(destPath, info); err != nil {
		_ = os.RemoveAll(tmpDir)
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

func (s *updateService) CancelDownload() {
	s.downloadMu.Lock()
	cancel := s.cancelDownload
	s.isDownloading = false
	s.downloadMu.Unlock()
	if cancel != nil {
		cancel()
	}
}

func (s *updateService) downloadFile(ctx context.Context, downloadURL, destPath string, expectedSize int64) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, downloadURL, nil)
	if err != nil {
		return fmt.Errorf("invalid download request: %w", err)
	}

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("failed to download update: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("download server returned HTTP %d", resp.StatusCode)
	}

	totalBytes := resp.ContentLength
	if totalBytes <= 0 && expectedSize > 0 {
		totalBytes = expectedSize
	}

	out, err := os.OpenFile(destPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return fmt.Errorf("failed to create temp update file: %w", err)
	}
	defer out.Close()

	buf := make([]byte, 32*1024)
	var downloaded int64
	lastEmit := time.Now()

	for {
		n, readErr := resp.Body.Read(buf)
		if n > 0 {
			if _, writeErr := out.Write(buf[:n]); writeErr != nil {
				return fmt.Errorf("failed to write update file: %w", writeErr)
			}
			downloaded += int64(n)

			if time.Since(lastEmit) >= 100*time.Millisecond || readErr == io.EOF {
				var pct float64
				if totalBytes > 0 {
					pct = float64(downloaded) / float64(totalBytes) * 100
					if pct > 100 {
						pct = 100
					}
				}
				emitEvent("update:progress", domain.UpdateProgress{
					Status:     "downloading",
					Downloaded: downloaded,
					Total:      totalBytes,
					Percent:    pct,
				})
				lastEmit = time.Now()
			}
		}
		if readErr != nil {
			if readErr == io.EOF {
				break
			}
			return fmt.Errorf("download interrupted: %w", readErr)
		}
	}

	return nil
}

func computeFileSHA256(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()

	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

func detectRuntimeTarget() (platform, arch, pkgType string) {
	switch runtime.GOOS {
	case "windows":
		platform = "windows"
		pkgType = "exe"
	case "darwin":
		platform = "macos"
		pkgType = "dmg"
	default:
		platform = "linux"
		if os.Getenv("APPIMAGE") != "" {
			pkgType = "appimage"
		} else if _, err := os.Stat("/etc/debian_version"); err == nil {
			pkgType = "deb"
		} else {
			pkgType = "appimage"
		}
	}

	switch runtime.GOARCH {
	case "amd64":
		arch = "x64"
	case "arm64":
		arch = "arm64"
	default:
		arch = runtime.GOARCH
	}

	return platform, arch, pkgType
}

func validateDownloadURL(rawURL string) error {
	parsed, err := url.Parse(rawURL)
	if err != nil || parsed.Host == "" {
		return errors.New("invalid update download URL")
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme == "https" {
		return nil
	}
	// Allow plain HTTP only for loopback addresses (used in local tests).
	if scheme == "http" {
		host := parsed.Hostname()
		if host == "localhost" {
			return nil
		}
		if ip := net.ParseIP(host); ip != nil && ip.IsLoopback() {
			return nil
		}
	}
	return errors.New("update download URL must use https")
}

func isValidSHA256Hex(s string) bool {
	if len(s) != 64 {
		return false
	}
	_, err := hex.DecodeString(s)
	return err == nil
}

func sanitizeFilePart(s string) string {
	s = strings.ReplaceAll(s, "/", "_")
	s = strings.ReplaceAll(s, "\\", "_")
	s = strings.ReplaceAll(s, "..", "_")
	return s
}

func installUpdateFile(filePath string, info domain.UpdateInfo) error {
	pkgType := strings.ToLower(strings.TrimSpace(info.PackageType))
	if pkgType == "" {
		ext := strings.ToLower(filepath.Ext(filePath))
		pkgType = strings.TrimPrefix(ext, ".")
	}

	switch runtime.GOOS {
	case "windows":
		if pkgType == "msi" {
			return exec.Command("msiexec", "/i", filePath).Start()
		}
		return exec.Command(filePath).Start()

	case "darwin":
		if pkgType == "dmg" {
			return installMacOSDMG(filePath)
		}
		return exec.Command("open", filePath).Start()

	case "linux":
		if appImagePath := os.Getenv("APPIMAGE"); appImagePath != "" && (pkgType == "appimage" || strings.HasSuffix(strings.ToLower(filePath), ".appimage")) {
			return replaceAndRestartAppImage(filePath, appImagePath)
		}
		if pkgType == "deb" {
			if _, err := exec.LookPath("pkexec"); err == nil {
				return exec.Command("pkexec", "dpkg", "-i", filePath).Start()
			}
		}
		return exec.Command("xdg-open", filePath).Start()

	default:
		return fmt.Errorf("unsupported operating system: %s", runtime.GOOS)
	}
}

func installMacOSDMG(dmgPath string) error {
	mountDir, err := os.MkdirTemp("", "koda-api-dmg-*")
	if err != nil {
		return exec.Command("open", dmgPath).Start()
	}
	defer os.RemoveAll(mountDir)

	if err := exec.Command("hdiutil", "attach", "-nobrowse", "-quiet", "-mountpoint", mountDir, dmgPath).Run(); err != nil {
		return exec.Command("open", dmgPath).Start()
	}
	defer func() {
		_ = exec.Command("hdiutil", "detach", "-quiet", mountDir).Run()
	}()

	entries, err := os.ReadDir(mountDir)
	if err != nil {
		return exec.Command("open", dmgPath).Start()
	}

	var appBundleName string
	for _, e := range entries {
		if e.IsDir() && strings.HasSuffix(e.Name(), ".app") {
			appBundleName = e.Name()
			break
		}
	}
	if appBundleName == "" {
		return exec.Command("open", dmgPath).Start()
	}

	srcApp := filepath.Join(mountDir, appBundleName)
	dstApp := filepath.Join("/Applications", appBundleName)
	_ = os.RemoveAll(dstApp)
	if err := exec.Command("cp", "-R", srcApp, dstApp).Run(); err != nil {
		return exec.Command("open", dmgPath).Start()
	}

	return exec.Command("open", "-n", dstApp).Start()
}

func replaceAndRestartAppImage(downloadedPath, targetAppImage string) error {
	if err := os.Chmod(downloadedPath, 0o755); err != nil {
		return fmt.Errorf("failed to mark AppImage executable: %w", err)
	}

	tmpTarget := targetAppImage + ".new"
	src, err := os.Open(downloadedPath)
	if err != nil {
		return err
	}
	dst, err := os.OpenFile(tmpTarget, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755)
	if err != nil {
		src.Close()
		return err
	}
	_, copyErr := io.Copy(dst, src)
	src.Close()
	dst.Close()
	if copyErr != nil {
		_ = os.Remove(tmpTarget)
		return copyErr
	}

	if err := os.Rename(tmpTarget, targetAppImage); err != nil {
		_ = os.Remove(tmpTarget)
		return err
	}

	return exec.Command(targetAppImage).Start()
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
		if configDir, err := os.UserConfigDir(); err == nil && configDir != "" {
			idPath := filepath.Join(configDir, "koda-api", "client_id")
			if data, err := os.ReadFile(idPath); err == nil {
				if existing := strings.TrimSpace(string(data)); existing != "" {
					s.clientID = existing
					return
				}
			}
			newID := generateRandomHexID()
			if err := os.MkdirAll(filepath.Dir(idPath), 0o755); err == nil {
				_ = os.WriteFile(idPath, []byte(newID), 0o600)
			}
			s.clientID = newID
			return
		}
		s.clientID = generateRandomHexID()
	})
	return s.clientID
}

func generateRandomHexID() string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return fmt.Sprintf("desktop-%d", time.Now().UnixNano())
	}
	return hex.EncodeToString(b)
}
