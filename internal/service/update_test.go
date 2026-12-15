package service

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/infrastructure/config"
)

type mockReleaseClient struct {
	info    *domain.UpdateInfo
	tracked string
}

func (m *mockReleaseClient) CheckUpdate(ctx context.Context, currentVersion, platform, arch, packageType string) (*domain.UpdateInfo, error) {
	return m.info, nil
}

func (m *mockReleaseClient) TrackReleaseDownload(ctx context.Context, downloadID string) error {
	m.tracked = downloadID
	return nil
}

func (m *mockReleaseClient) RecordDesktopHeartbeat(ctx context.Context, clientID, appVersion, platform string) error {
	return nil
}

func TestUpdateService_CheckForUpdate(t *testing.T) {
	cfg := &config.Config{AppVersion: "1.1.10"}
	client := &mockReleaseClient{
		info: &domain.UpdateInfo{
			UpdateAvailable: true,
			CurrentVersion:  "1.1.10",
			LatestVersion:   "1.2.0",
			Title:           "Koda API v1.2.0",
			DownloadURL:     "https://s3.example.com/presigned",
		},
	}

	svc := NewUpdateService(cfg, client)
	info, err := svc.CheckForUpdate(context.Background())
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}
	if !info.UpdateAvailable || info.LatestVersion != "1.2.0" {
		t.Errorf("unexpected update info: %+v", info)
	}
}

func TestUpdateService_DownloadAndInstallUpdate_Success(t *testing.T) {
	payload := []byte("mock-installer-binary-content")
	sum := sha256.Sum256(payload)
	checksum := hex.EncodeToString(sum[:])

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(payload)
	}))
	defer srv.Close()

	cfg := &config.Config{AppVersion: "1.1.10"}
	client := &mockReleaseClient{
		info: &domain.UpdateInfo{
			UpdateAvailable: true,
			LatestVersion:   "1.2.0",
			DownloadID:      "dl-1",
			FileName:        "Koda-API-1.2.0.AppImage",
			DownloadURL:     srv.URL + "/Koda-API-1.2.0.AppImage?X-Amz-Signature=123",
			FileSizeBytes:   int64(len(payload)),
			ChecksumSHA256:  checksum,
		},
	}
	svc := NewUpdateService(cfg, client).(*updateService)

	var installedPath string
	svc.installFn = func(filePath string, info domain.UpdateInfo) error {
		installedPath = filePath
		return nil
	}

	// Even if IPC caller passes untrusted metadata, DownloadAndInstallUpdate must use server-verified metadata.
	err := svc.DownloadAndInstallUpdate(context.Background(), domain.UpdateInfo{
		LatestVersion:  "1.2.0",
		DownloadID:     "dl-spoofed",
		FileName:       "evil.AppImage",
		DownloadURL:    "https://evil.example.com/evil.AppImage",
		FileSizeBytes:  123,
		ChecksumSHA256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
	})
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}
	if installedPath == "" {
		t.Fatalf("expected installFn to be called")
	}
	_ = os.Remove(installedPath)
}

func TestUpdateService_DownloadAndInstallUpdate_ChecksumMismatch(t *testing.T) {
	payload := []byte("corrupted-binary")

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(payload)
	}))
	defer srv.Close()

	cfg := &config.Config{AppVersion: "1.1.10"}
	svc := NewUpdateService(cfg, &mockReleaseClient{
		info: &domain.UpdateInfo{
			UpdateAvailable: true,
			LatestVersion:   "1.2.0",
			FileName:        "Koda-API-1.2.0.AppImage",
			DownloadURL:     srv.URL + "/Koda-API-1.2.0.AppImage",
			ChecksumSHA256:  "0000000000000000000000000000000000000000000000000000000000000000",
		},
	}).(*updateService)

	installCalled := false
	svc.installFn = func(filePath string, info domain.UpdateInfo) error {
		installCalled = true
		return nil
	}

	err := svc.DownloadAndInstallUpdate(context.Background(), domain.UpdateInfo{
		LatestVersion:  "1.2.0",
		FileName:       "Koda-API-1.2.0.AppImage",
		DownloadURL:    srv.URL + "/Koda-API-1.2.0.AppImage",
		ChecksumSHA256: "0000000000000000000000000000000000000000000000000000000000000000",
	})
	if err == nil {
		t.Fatalf("expected checksum mismatch error, got nil")
	}
	if installCalled {
		t.Fatalf("installFn must not be called on checksum mismatch")
	}
}

func TestUpdateService_DownloadAndInstallUpdate_MissingChecksum(t *testing.T) {
	cfg := &config.Config{AppVersion: "1.1.10"}
	svc := NewUpdateService(cfg, &mockReleaseClient{
		info: &domain.UpdateInfo{
			UpdateAvailable: true,
			LatestVersion:   "1.2.0",
			FileName:        "Koda-API-1.2.0.AppImage",
			DownloadURL:     "https://s3.example.com/Koda-API-1.2.0.AppImage",
		},
	}).(*updateService)

	installCalled := false
	svc.installFn = func(filePath string, info domain.UpdateInfo) error {
		installCalled = true
		return nil
	}

	err := svc.DownloadAndInstallUpdate(context.Background(), domain.UpdateInfo{
		LatestVersion: "1.2.0",
		FileName:      "Koda-API-1.2.0.AppImage",
		DownloadURL:   "https://s3.example.com/Koda-API-1.2.0.AppImage",
	})
	if err == nil {
		t.Fatalf("expected error when checksum is missing, got nil")
	}
	if installCalled {
		t.Fatalf("installFn must not be called when checksum is missing")
	}
}

func TestUpdateService_DownloadAndInstallUpdate_InsecureURL(t *testing.T) {
	cfg := &config.Config{AppVersion: "1.1.10"}
	svc := NewUpdateService(cfg, &mockReleaseClient{
		info: &domain.UpdateInfo{
			UpdateAvailable: true,
			LatestVersion:   "1.2.0",
			FileName:        "Koda-API-1.2.0.AppImage",
			DownloadURL:     "http://evil.example.com/Koda-API-1.2.0.AppImage",
			ChecksumSHA256:  "0000000000000000000000000000000000000000000000000000000000000000",
		},
	}).(*updateService)

	err := svc.DownloadAndInstallUpdate(context.Background(), domain.UpdateInfo{
		LatestVersion:  "1.2.0",
		FileName:       "Koda-API-1.2.0.AppImage",
		DownloadURL:    "http://evil.example.com/Koda-API-1.2.0.AppImage",
		ChecksumSHA256: "0000000000000000000000000000000000000000000000000000000000000000",
	})
	if err == nil {
		t.Fatalf("expected error for non-HTTPS remote URL, got nil")
	}
}
