package server

import (
	"context"
	"fmt"
	"strings"

	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/infrastructure/config"
	"github.com/kodahq-cloud/api/internal/ports"

	"google.golang.org/grpc"
	pb "github.com/kodahq-cloud/proto/gen/go/platform/v1"
)

type releaseGRPCClient struct {
	conn          *grpc.ClientConn
	releaseClient pb.ReleaseServiceClient
}

// NewGRPCReleaseClient creates a gRPC client for ReleaseService.
func NewGRPCReleaseClient(cfg *config.Config) (ports.ReleaseClient, error) {
	cleanAddr, creds := resolveGRPCTransport(cfg)

	conn, err := grpc.NewClient(cleanAddr, grpc.WithTransportCredentials(creds))
	if err != nil {
		return nil, fmt.Errorf("failed to create release gRPC client connection: %w", err)
	}

	return &releaseGRPCClient{
		conn:          conn,
		releaseClient: pb.NewReleaseServiceClient(conn),
	}, nil
}

func (c *releaseGRPCClient) CheckUpdate(ctx context.Context, currentVersion, platform, arch, packageType string) (*domain.UpdateInfo, error) {
	res, err := c.releaseClient.CheckUpdate(ctx, &pb.CheckUpdateRequest{
		CurrentVersion: currentVersion,
		Platform:       platform,
		Arch:           arch,
		PackageType:    packageType,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	info := &domain.UpdateInfo{
		UpdateAvailable: res.UpdateAvailable,
		CurrentVersion:  currentVersion,
		LatestVersion:   res.LatestVersion,
		Title:           res.Title,
		Changelog:       res.Changelog,
		ReleasedAt:      res.ReleasedAt,
		Platform:        platform,
		Arch:            arch,
	}

	if res.Download != nil {
		info.DownloadID = res.Download.Id
		info.FileName = res.Download.FileName
		info.DownloadURL = res.Download.DownloadUrl
		info.FileSizeBytes = res.Download.FileSizeBytes
		info.ChecksumSHA256 = res.Download.ChecksumSha256
		info.PackageType = res.Download.PackageType
		if res.Download.Platform != "" {
			info.Platform = res.Download.Platform
		}
		if res.Download.Arch != "" {
			info.Arch = res.Download.Arch
		}
	}

	return info, nil
}

func (c *releaseGRPCClient) TrackReleaseDownload(ctx context.Context, downloadID string) error {
	if strings.TrimSpace(downloadID) == "" {
		return nil
	}
	_, err := c.releaseClient.TrackReleaseDownload(ctx, &pb.TrackReleaseDownloadRequest{
		DownloadId: downloadID,
	})
	if err != nil {
		return cleanGRPCError(err)
	}
	return nil
}

func (c *releaseGRPCClient) RecordDesktopHeartbeat(ctx context.Context, clientID, appVersion, platform string) error {
	if strings.TrimSpace(clientID) == "" {
		return nil
	}
	_, err := c.releaseClient.RecordDesktopHeartbeat(ctx, &pb.RecordDesktopHeartbeatRequest{
		ClientId:   clientID,
		AppVersion: appVersion,
		Platform:   platform,
	})
	if err != nil {
		return cleanGRPCError(err)
	}
	return nil
}
