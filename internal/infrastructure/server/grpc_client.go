package server

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"net"
	"strings"
	"time"

	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/infrastructure/config"
	"github.com/kodahq-cloud/api/internal/ports"

	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
	pb "github.com/kodahq-cloud/proto/gen/go/koda-api/v1"
	platformpb "github.com/kodahq-cloud/proto/gen/go/platform/v1"
)

type grpcClient struct {
	conn            *grpc.ClientConn
	authClient      platformpb.AuthServiceClient
	workspaceClient pb.WorkspaceServiceClient
	projectClient   pb.ProjectServiceClient
	invoiceClient   platformpb.InvoiceServiceClient
	eventClient     pb.EventServiceClient
	chatClient      pb.ChatServiceClient
	feedbackClient  platformpb.FeedbackServiceClient
}

// cleanGRPCError extracts the user-friendly description message from gRPC status errors
func cleanGRPCError(err error) error {
	if err == nil {
		return nil
	}
	if st, ok := status.FromError(err); ok {
		msg := st.Message()
		lower := strings.ToLower(msg)
		if st.Code() == codes.Unavailable || strings.Contains(lower, "connection refused") || strings.Contains(lower, "error while dialing") || strings.Contains(lower, "dial tcp") {
			return errors.New("unable to connect to server, please check your network connection")
		}
		if msg != "" {
			return errors.New(msg)
		}
	}
	errStr := strings.ToLower(err.Error())
	if strings.Contains(errStr, "connection refused") || strings.Contains(errStr, "dial tcp") || strings.Contains(errStr, "error while dialing") {
		return errors.New("unable to connect to server, please check your network connection")
	}
	return err
}

func isLoopbackAddr(hostPort string) bool {
	host := hostPort
	if h, _, err := net.SplitHostPort(hostPort); err == nil {
		host = h
	}
	if strings.EqualFold(host, "localhost") {
		return true
	}
	if ip := net.ParseIP(host); ip != nil {
		return ip.IsLoopback()
	}
	return false
}

func resolveGRPCTransport(cfg *config.Config) (string, credentials.TransportCredentials) {
	addr := ""
	useTLS := false
	if cfg != nil {
		addr = strings.TrimSpace(cfg.GRPCServerAddr)
		useTLS = cfg.GRPCUseTLS
	}
	if addr == "" {
		addr = "127.0.0.1:50051"
	}

	explicitPlaintext := strings.HasPrefix(addr, "http://") || strings.HasPrefix(addr, "grpc://")
	explicitTLS := strings.HasPrefix(addr, "https://") || strings.HasPrefix(addr, "grpcs://")

	cleanAddr := strings.TrimPrefix(addr, "https://")
	cleanAddr = strings.TrimPrefix(cleanAddr, "http://")
	cleanAddr = strings.TrimPrefix(cleanAddr, "grpcs://")
	cleanAddr = strings.TrimPrefix(cleanAddr, "grpc://")

	if useTLS || explicitTLS || strings.HasSuffix(cleanAddr, ":443") || (!explicitPlaintext && !isLoopbackAddr(cleanAddr)) {
		return cleanAddr, credentials.NewTLS(&tls.Config{MinVersion: tls.VersionTLS12})
	}
	return cleanAddr, insecure.NewCredentials()
}

// NewGRPCAuthClient creates a new gRPC implementation of ports.AuthClient
func NewGRPCAuthClient(cfg *config.Config) (ports.AuthClient, error) {
	cleanAddr, creds := resolveGRPCTransport(cfg)

	conn, err := grpc.NewClient(cleanAddr, grpc.WithTransportCredentials(creds))
	if err != nil {
		return nil, fmt.Errorf("failed to create gRPC client connection: %w", err)
	}

	return &grpcClient{
		conn:            conn,
		authClient:      platformpb.NewAuthServiceClient(conn),
		workspaceClient: pb.NewWorkspaceServiceClient(conn),
		projectClient:   pb.NewProjectServiceClient(conn),
		invoiceClient:   platformpb.NewInvoiceServiceClient(conn),
		eventClient:     pb.NewEventServiceClient(conn),
		chatClient:      pb.NewChatServiceClient(conn),
		feedbackClient:  platformpb.NewFeedbackServiceClient(conn),
	}, nil
}

const (
	kodaProductMetadataKey = "x-koda-product"
	kodaProductCode        = "api"
)

func (c *grpcClient) productCtx(ctx context.Context) context.Context {
	return metadata.AppendToOutgoingContext(ctx, kodaProductMetadataKey, kodaProductCode)
}

func (c *grpcClient) authCtx(ctx context.Context, accessToken string) context.Context {
	if accessToken == "" {
		return c.productCtx(ctx)
	}
	return metadata.AppendToOutgoingContext(ctx,
		"authorization", "Bearer "+accessToken,
		kodaProductMetadataKey, kodaProductCode,
	)
}

func pbUserToDomain(u *platformpb.User) domain.User {
	if u == nil {
		return domain.User{}
	}
	plan := u.GetPlan()
	if plan == "" {
		plan = "free"
	}
	var curStart, subEnd *string
	if u.GetCurrentPeriodStart() != "" {
		v := u.GetCurrentPeriodStart()
		curStart = &v
	}
	if u.GetSubscriptionEndAt() != "" {
		v := u.GetSubscriptionEndAt()
		subEnd = &v
	}
	return domain.User{
		ID:                  u.GetId(),
		Email:               u.GetEmail(),
		Name:                u.GetName(),
		PublicKey:           u.GetPublicKey(),
		EncryptedPrivateKey: u.GetEncryptedPrivateKey(),
		EmailVerified:       u.GetEmailVerified(),
		Timezone:            u.GetTimezone(),
		Language:            u.GetLanguage(),
		Theme:               u.GetTheme(),
		Plan:                plan,
		CurrentPeriodStart:  curStart,
		SubscriptionEndAt:   subEnd,
		HasPassword:         u.GetHasPassword(),
		CreatedAt:           u.GetCreatedAt(),
	}
}

func (c *grpcClient) PostLogin(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error) {
	res, err := c.authClient.Login(c.productCtx(ctx), &platformpb.LoginRequest{
		Email:      req.Email,
		Password:   req.Password,
		PublicKey:  req.PublicKey,
		DeviceName: req.DeviceName,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	return &domain.AuthResponse{
		User: pbUserToDomain(res.User),
		Tokens: domain.AuthTokens{
			AccessToken:  res.Tokens.AccessToken,
			RefreshToken: res.Tokens.RefreshToken,
			ExpiresIn:    res.Tokens.ExpiresIn,
		},
	}, nil
}

func (c *grpcClient) PostRegister(ctx context.Context, req domain.RegisterRequest) (*domain.AuthResponse, error) {
	res, err := c.authClient.Register(c.productCtx(ctx), &platformpb.RegisterRequest{
		Name:                req.Name,
		Email:               req.Email,
		Password:            req.Password,
		PublicKey:           req.PublicKey,
		EncryptedPrivateKey: req.EncryptedPrivateKey,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	var tokens domain.AuthTokens
	if res.Tokens != nil {
		tokens = domain.AuthTokens{
			AccessToken:  res.Tokens.AccessToken,
			RefreshToken: res.Tokens.RefreshToken,
			ExpiresIn:    res.Tokens.ExpiresIn,
		}
	}

	return &domain.AuthResponse{
		User:   pbUserToDomain(res.User),
		Tokens: tokens,
	}, nil
}

func (c *grpcClient) PostVerifyOTP(ctx context.Context, email, otp string) error {
	_, err := c.authClient.VerifyOTP(ctx, &platformpb.VerifyOTPRequest{
		Email: email,
		Otp:   otp,
	})
	return cleanGRPCError(err)
}

func (c *grpcClient) PostResendOTP(ctx context.Context, email string) error {
	_, err := c.authClient.ResendOTP(ctx, &platformpb.ResendOTPRequest{
		Email: email,
	})
	return cleanGRPCError(err)
}

func (c *grpcClient) PostForgotPassword(ctx context.Context, email string) error {
	_, err := c.authClient.ForgotPassword(ctx, &platformpb.ForgotPasswordRequest{
		Email: email,
	})
	return cleanGRPCError(err)
}

func (c *grpcClient) PostResetPassword(ctx context.Context, email, otp, newPassword, encryptedPrivateKey, publicKey string) error {
	_, err := c.authClient.ResetPassword(ctx, &platformpb.ResetPasswordRequest{
		Email:               email,
		Otp:                 otp,
		NewPassword:         newPassword,
		EncryptedPrivateKey: encryptedPrivateKey,
		PublicKey:           publicKey,
	})
	return cleanGRPCError(err)
}

func (c *grpcClient) PostLogout(ctx context.Context, accessToken string) error {
	_, err := c.authClient.Logout(c.authCtx(ctx, accessToken), &platformpb.LogoutRequest{})
	return cleanGRPCError(err)
}

func (c *grpcClient) PostRefreshToken(ctx context.Context, refreshToken string) (*domain.AuthTokens, error) {
	res, err := c.authClient.RefreshToken(c.productCtx(ctx), &platformpb.RefreshTokenRequest{
		RefreshToken: refreshToken,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	return &domain.AuthTokens{
		AccessToken:  res.Tokens.AccessToken,
		RefreshToken: res.Tokens.RefreshToken,
		ExpiresIn:    res.Tokens.ExpiresIn,
	}, nil
}

func (c *grpcClient) PullWorkspaces(ctx context.Context, accessToken, lastSync string) ([]*domain.Workspace, error) {
	res, err := c.workspaceClient.PullWorkspaces(c.authCtx(ctx, accessToken), &pb.PullWorkspacesRequest{
		LastSync: lastSync,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	var workspaces []*domain.Workspace
	for _, ws := range res.Workspaces {
		wsType := "free"
		if ws.Type == pb.WorkspaceType_WORKSPACE_TYPE_PRO {
			wsType = "pro"
		}

		var curStart, subEnd *string
		if ws.CurrentPeriodStart != "" {
			val := ws.CurrentPeriodStart
			curStart = &val
		}
		if ws.SubscriptionEndAt != "" {
			val := ws.SubscriptionEndAt
			subEnd = &val
		}

		workspaces = append(workspaces, &domain.Workspace{
			ID:                 ws.Id,
			Name:               ws.Name,
			Type:               wsType,
			Seats:              int(ws.Seats),
			CurrentPeriodStart: curStart,
			SubscriptionEndAt:  subEnd,
			Status:             ws.Status,
			Role:               ws.Role,
			DEKEncrypted:       ws.DekEncrypted,
			InviteKey:          ws.InviteKey,
			CreatedAt:          ws.CreatedAt,
			UpdatedAt:          ws.UpdatedAt,
		})
	}

	return workspaces, nil
}

func (c *grpcClient) PostCreateWorkspace(ctx context.Context, accessToken, name, dekEncrypted string, seats int, isDefault ...bool) (*domain.Workspace, error) {
	res, err := c.workspaceClient.CreateWorkspace(c.authCtx(ctx, accessToken), &pb.CreateWorkspaceRequest{
		Name:         name,
		DekEncrypted: dekEncrypted,
		Seats:        int32(seats),
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	ws := res.Workspace
	wsType := "free"
	if ws.Type == pb.WorkspaceType_WORKSPACE_TYPE_PRO {
		wsType = "pro"
	}

	var curStart, subEnd *string
	if ws.CurrentPeriodStart != "" {
		val := ws.CurrentPeriodStart
		curStart = &val
	}
	if ws.SubscriptionEndAt != "" {
		val := ws.SubscriptionEndAt
		subEnd = &val
	}

	return &domain.Workspace{
		ID:                 ws.Id,
		Name:               ws.Name,
		Type:               wsType,
		Seats:              int(ws.Seats),
		CurrentPeriodStart: curStart,
		SubscriptionEndAt:  subEnd,
		Status:             ws.Status,
		Role:               ws.Role,
		DEKEncrypted:       ws.DekEncrypted,
		InviteKey:          ws.InviteKey,
		CreatedAt:          ws.CreatedAt,
		UpdatedAt:          ws.UpdatedAt,
	}, nil
}

func (c *grpcClient) PutUpdateWorkspace(ctx context.Context, accessToken, workspaceID, name string) error {
	_, err := c.workspaceClient.UpdateWorkspace(c.authCtx(ctx, accessToken), &pb.UpdateWorkspaceRequest{
		WorkspaceId: workspaceID,
		Name:        name,
	})
	return cleanGRPCError(err)
}

func (c *grpcClient) DeleteWorkspace(ctx context.Context, accessToken, workspaceID, password string) error {
	_, err := c.workspaceClient.DeleteWorkspace(c.authCtx(ctx, accessToken), &pb.DeleteWorkspaceRequest{
		WorkspaceId: workspaceID,
		Password:    password,
	})
	return cleanGRPCError(err)
}

func (c *grpcClient) ListTrashedWorkspaces(ctx context.Context, accessToken string) ([]*domain.Workspace, error) {
	res, err := c.workspaceClient.ListTrashedWorkspaces(c.authCtx(ctx, accessToken), &pb.ListTrashedWorkspacesRequest{})
	if err != nil {
		return nil, cleanGRPCError(err)
	}
	out := make([]*domain.Workspace, 0, len(res.GetWorkspaces()))
	for _, ws := range res.GetWorkspaces() {
		out = append(out, pbWorkspaceToDomainHelper(ws))
	}
	return out, nil
}

func (c *grpcClient) RestoreWorkspace(ctx context.Context, accessToken, workspaceID string) (*domain.Workspace, error) {
	res, err := c.workspaceClient.RestoreWorkspace(c.authCtx(ctx, accessToken), &pb.RestoreWorkspaceRequest{
		WorkspaceId: workspaceID,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}
	return pbWorkspaceToDomainHelper(res.GetWorkspace()), nil
}

func pbWorkspaceToDomainHelper(ws *pb.Workspace) *domain.Workspace {
	if ws == nil {
		return nil
	}
	wsType := "free"
	if ws.Type == pb.WorkspaceType_WORKSPACE_TYPE_PRO {
		wsType = "pro"
	}
	var curStart, subEnd, deletedAt *string
	if ws.CurrentPeriodStart != "" {
		v := ws.CurrentPeriodStart
		curStart = &v
	}
	if ws.SubscriptionEndAt != "" {
		v := ws.SubscriptionEndAt
		subEnd = &v
	}
	if ws.DeletedAt != "" {
		v := ws.DeletedAt
		deletedAt = &v
	}
	return &domain.Workspace{
		ID:                 ws.Id,
		Name:               ws.Name,
		Type:               wsType,
		Seats:              int(ws.Seats),
		CurrentPeriodStart: curStart,
		SubscriptionEndAt:  subEnd,
		Status:             ws.Status,
		Role:               ws.Role,
		DEKEncrypted:       ws.DekEncrypted,
		InviteKey:          ws.InviteKey,
		DeletedAt:          deletedAt,
		CreatedAt:          ws.CreatedAt,
		UpdatedAt:          ws.UpdatedAt,
	}
}

func (c *grpcClient) PostLeaveWorkspace(ctx context.Context, accessToken, workspaceID, password string) error {
	_, err := c.workspaceClient.LeaveWorkspace(c.authCtx(ctx, accessToken), &pb.LeaveWorkspaceRequest{
		WorkspaceId: workspaceID,
		Password:    password,
	})
	return cleanGRPCError(err)
}

func (c *grpcClient) PostDowngradeWorkspace(ctx context.Context, accessToken, workspaceID string) (*domain.Workspace, error) {
	res, err := c.workspaceClient.DowngradeWorkspace(c.authCtx(ctx, accessToken), &pb.DowngradeWorkspaceRequest{
		WorkspaceId: workspaceID,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	ws := res.Workspace
	wsType := "free"
	if ws.Type == pb.WorkspaceType_WORKSPACE_TYPE_PRO {
		wsType = "pro"
	}

	var curStart, subEnd *string
	if ws.CurrentPeriodStart != "" {
		val := ws.CurrentPeriodStart
		curStart = &val
	}
	if ws.SubscriptionEndAt != "" {
		val := ws.SubscriptionEndAt
		subEnd = &val
	}

	return &domain.Workspace{
		ID:                 ws.Id,
		Name:               ws.Name,
		Type:               wsType,
		Seats:              int(ws.Seats),
		CurrentPeriodStart: curStart,
		SubscriptionEndAt:  subEnd,
		Status:             ws.Status,
		Role:               ws.Role,
		DEKEncrypted:       ws.DekEncrypted,
		InviteKey:          ws.InviteKey,
		CreatedAt:          ws.CreatedAt,
		UpdatedAt:          ws.UpdatedAt,
	}, nil
}

func (c *grpcClient) PostUpgradeWorkspace(ctx context.Context, accessToken, workspaceID string, seats int) (*domain.Workspace, error) {
	res, err := c.workspaceClient.UpgradeWorkspace(c.authCtx(ctx, accessToken), &pb.UpgradeWorkspaceRequest{
		WorkspaceId: workspaceID,
		Seats:       int32(seats),
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	ws := res.Workspace
	wsType := "pro"

	var curStart, subEnd *string
	if ws.CurrentPeriodStart != "" {
		val := ws.CurrentPeriodStart
		curStart = &val
	}
	if ws.SubscriptionEndAt != "" {
		val := ws.SubscriptionEndAt
		subEnd = &val
	}

	return &domain.Workspace{
		ID:                 ws.Id,
		Name:               ws.Name,
		Type:               wsType,
		Seats:              int(ws.Seats),
		CurrentPeriodStart: curStart,
		SubscriptionEndAt:  subEnd,
		Status:             ws.Status,
		Role:               ws.Role,
		DEKEncrypted:       ws.DekEncrypted,
		InviteKey:          ws.InviteKey,
		CreatedAt:          ws.CreatedAt,
		UpdatedAt:          ws.UpdatedAt,
	}, nil
}

func (c *grpcClient) PostRemoveWorkspaceUser(ctx context.Context, accessToken, workspaceID, targetUserID string) error {
	_, err := c.workspaceClient.RemoveWorkspaceUser(c.authCtx(ctx, accessToken), &pb.RemoveWorkspaceUserRequest{
		WorkspaceId:  workspaceID,
		TargetUserId: targetUserID,
	})
	return cleanGRPCError(err)
}

func (c *grpcClient) PullProjects(ctx context.Context, accessToken, workspaceID, lastSync string) ([]*domain.Project, error) {
	res, err := c.projectClient.PullProjects(c.authCtx(ctx, accessToken), &pb.PullProjectsRequest{
		WorkspaceId: workspaceID,
		LastSync:    lastSync,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	var projects []*domain.Project
	for _, p := range res.Projects {
		projects = append(projects, &domain.Project{
			ID:          p.Id,
			WorkspaceID: p.WorkspaceId,
			Name:        p.Name,
			Description: p.Description,
			Role:        p.Role,
			Status:      p.Status,
			CreatedAt:   p.CreatedAt,
			UpdatedAt:   p.UpdatedAt,
		})
	}

	return projects, nil
}

func (c *grpcClient) PostCreateProject(ctx context.Context, accessToken, workspaceID, name, description string) (*domain.Project, error) {
	res, err := c.projectClient.CreateProject(c.authCtx(ctx, accessToken), &pb.CreateProjectRequest{
		WorkspaceId: workspaceID,
		Name:        name,
		Description: description,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	p := res.Project
	return &domain.Project{
		ID:          p.Id,
		WorkspaceID: p.WorkspaceId,
		Name:        p.Name,
		Description: p.Description,
		Role:        p.Role,
		Status:      p.Status,
		CreatedAt:   p.CreatedAt,
		UpdatedAt:   p.UpdatedAt,
	}, nil
}

func (c *grpcClient) PutUpdateProject(ctx context.Context, accessToken, projectID, name, description string) error {
	_, err := c.projectClient.UpdateProject(c.authCtx(ctx, accessToken), &pb.UpdateProjectRequest{
		ProjectId:   projectID,
		Name:        name,
		Description: description,
	})
	return cleanGRPCError(err)
}

func (c *grpcClient) DeleteProject(ctx context.Context, accessToken, projectID string) error {
	_, err := c.projectClient.DeleteProject(c.authCtx(ctx, accessToken), &pb.DeleteProjectRequest{
		ProjectId: projectID,
	})
	return cleanGRPCError(err)
}

func (c *grpcClient) GetTeams(ctx context.Context, accessToken, workspaceID string) (*domain.WorkspaceTeamsResponse, error) {
	res, err := c.workspaceClient.GetTeams(c.authCtx(ctx, accessToken), &pb.GetTeamsRequest{
		WorkspaceId: workspaceID,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	wsType := "free"
	if res.Type == pb.WorkspaceType_WORKSPACE_TYPE_PRO {
		wsType = "pro"
	}

	var curStart, subEnd *string
	if res.CurrentPeriodStart != "" {
		val := res.CurrentPeriodStart
		curStart = &val
	}
	if res.SubscriptionEndAt != "" {
		val := res.SubscriptionEndAt
		subEnd = &val
	}

	var members []*domain.TeamMember
	for _, m := range res.Members {
		var roleStr string
		switch m.Role {
		case pb.WorkspaceRole_WORKSPACE_ROLE_OWNER:
			roleStr = "owner"
		case pb.WorkspaceRole_WORKSPACE_ROLE_ADMIN:
			roleStr = "admin"
		case pb.WorkspaceRole_WORKSPACE_ROLE_MEMBER:
			roleStr = "member"
		case pb.WorkspaceRole_WORKSPACE_ROLE_VIEWER:
			roleStr = "viewer"
		default:
			roleStr = "member"
		}

		members = append(members, &domain.TeamMember{
			ID:            m.Id,
			UserID:        m.UserId,
			Name:          m.Name,
			Email:         m.Email,
			Role:          roleStr,
			Status:        m.Status,
			Projects:      m.Projects,
			ExpiresAtUnix: m.ExpiresAtUnix,
			IsExpired:     m.IsExpired,
		})
	}

	return &domain.WorkspaceTeamsResponse{
		WorkspaceID:        res.WorkspaceId,
		WorkspaceName:      res.WorkspaceName,
		Type:               wsType,
		SeatsLimit:         int(res.SeatsLimit),
		SeatsUsed:          int(res.SeatsUsed),
		CurrentPeriodStart: curStart,
		SubscriptionEndAt:  subEnd,
		IsExpired:          res.IsExpired,
		Members:            members,
	}, nil
}

func (c *grpcClient) LookupUserByEmail(ctx context.Context, accessToken, email string) (*domain.UserLookupResponse, error) {
	res, err := c.workspaceClient.LookupUserByEmail(c.authCtx(ctx, accessToken), &pb.LookupUserByEmailRequest{
		Email: email,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	return &domain.UserLookupResponse{
		UserID:       res.UserId,
		Name:         res.Name,
		Email:        res.Email,
		PublicKey:    res.PublicKey,
		Status:       res.Status,
		IsRegistered: res.IsRegistered,
	}, nil
}

func (c *grpcClient) InviteMember(
	ctx context.Context,
	accessToken, workspaceID, name, email, role string,
	projects []string,
	dekEncrypted, inviteKey string,
) (*domain.TeamMember, error) {
	var pbRole pb.WorkspaceRole
	switch strings.ToLower(role) {
	case "owner":
		pbRole = pb.WorkspaceRole_WORKSPACE_ROLE_OWNER
	case "admin":
		pbRole = pb.WorkspaceRole_WORKSPACE_ROLE_ADMIN
	case "member":
		pbRole = pb.WorkspaceRole_WORKSPACE_ROLE_MEMBER
	case "viewer":
		pbRole = pb.WorkspaceRole_WORKSPACE_ROLE_VIEWER
	default:
		pbRole = pb.WorkspaceRole_WORKSPACE_ROLE_MEMBER
	}

	res, err := c.workspaceClient.InviteMember(c.authCtx(ctx, accessToken), &pb.InviteMemberRequest{
		WorkspaceId:  workspaceID,
		Name:         name,
		Email:        email,
		Role:         pbRole,
		Projects:     projects,
		DekEncrypted: dekEncrypted,
		InviteKey:    inviteKey,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	m := res.Member
	var roleStr string
	switch m.Role {
	case pb.WorkspaceRole_WORKSPACE_ROLE_OWNER:
		roleStr = "owner"
	case pb.WorkspaceRole_WORKSPACE_ROLE_ADMIN:
		roleStr = "admin"
	case pb.WorkspaceRole_WORKSPACE_ROLE_MEMBER:
		roleStr = "member"
	case pb.WorkspaceRole_WORKSPACE_ROLE_VIEWER:
		roleStr = "viewer"
	default:
		roleStr = "member"
	}

	return &domain.TeamMember{
		ID:            m.Id,
		UserID:        m.UserId,
		Name:          m.Name,
		Email:         m.Email,
		Role:          roleStr,
		Status:        m.Status,
		Projects:      m.Projects,
		ExpiresAtUnix: m.ExpiresAtUnix,
		IsExpired:     m.IsExpired,
	}, nil
}

func (c *grpcClient) ResendInvitation(ctx context.Context, accessToken, workspaceID, targetUserID string) (int64, error) {
	res, err := c.workspaceClient.ResendInvitation(c.authCtx(ctx, accessToken), &pb.ResendInvitationRequest{
		WorkspaceId:  workspaceID,
		TargetUserId: targetUserID,
	})
	if err != nil {
		return 0, cleanGRPCError(err)
	}
	return res.ExpiresAtUnix, nil
}

func (c *grpcClient) RevokeInvitation(ctx context.Context, accessToken, workspaceID, targetUserID string) error {
	_, err := c.workspaceClient.RevokeInvitation(c.authCtx(ctx, accessToken), &pb.RevokeInvitationRequest{
		WorkspaceId:  workspaceID,
		TargetUserId: targetUserID,
	})
	return cleanGRPCError(err)
}

func (c *grpcClient) ListInvitations(ctx context.Context, accessToken string) ([]*domain.WorkspaceInvitation, error) {
	res, err := c.workspaceClient.ListInvitations(c.authCtx(ctx, accessToken), &pb.ListInvitationsRequest{})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	var invitations []*domain.WorkspaceInvitation
	for _, inv := range res.Invitations {
		var roleStr string
		switch inv.Role {
		case pb.WorkspaceRole_WORKSPACE_ROLE_OWNER:
			roleStr = "owner"
		case pb.WorkspaceRole_WORKSPACE_ROLE_ADMIN:
			roleStr = "admin"
		case pb.WorkspaceRole_WORKSPACE_ROLE_MEMBER:
			roleStr = "member"
		case pb.WorkspaceRole_WORKSPACE_ROLE_VIEWER:
			roleStr = "viewer"
		default:
			roleStr = "member"
		}

		invitations = append(invitations, &domain.WorkspaceInvitation{
			ID:            inv.Id,
			WorkspaceID:   inv.WorkspaceId,
			WorkspaceName: inv.WorkspaceName,
			InviterName:   inv.InviterName,
			Role:          roleStr,
			DEKEncrypted:  inv.DekEncrypted,
			InviteKey:     inv.InviteKey,
			CreatedAt:     inv.CreatedAt,
			ExpiresAtUnix: inv.ExpiresAtUnix,
			IsExpired:     inv.IsExpired,
		})
	}

	return invitations, nil
}

func (c *grpcClient) AcceptInvitation(ctx context.Context, accessToken, invitationID, dekEncrypted string) (*domain.Workspace, error) {
	res, err := c.workspaceClient.AcceptInvitation(c.authCtx(ctx, accessToken), &pb.AcceptInvitationRequest{
		InvitationId: invitationID,
		DekEncrypted: dekEncrypted,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	ws := res.Workspace
	wsType := "free"
	if ws.Type == pb.WorkspaceType_WORKSPACE_TYPE_PRO {
		wsType = "pro"
	}

	var curStart, subEnd *string
	if ws.CurrentPeriodStart != "" {
		val := ws.CurrentPeriodStart
		curStart = &val
	}
	if ws.SubscriptionEndAt != "" {
		val := ws.SubscriptionEndAt
		subEnd = &val
	}

	return &domain.Workspace{
		ID:                 ws.Id,
		Name:               ws.Name,
		Type:               wsType,
		Seats:              int(ws.Seats),
		CurrentPeriodStart: curStart,
		SubscriptionEndAt:  subEnd,
		Status:             ws.Status,
		Role:               ws.Role,
		DEKEncrypted:       ws.DekEncrypted,
		InviteKey:          ws.InviteKey,
		CreatedAt:          ws.CreatedAt,
		UpdatedAt:          ws.UpdatedAt,
	}, nil
}

func (c *grpcClient) RejectInvitation(ctx context.Context, accessToken, invitationID string) error {
	_, err := c.workspaceClient.RejectInvitation(c.authCtx(ctx, accessToken), &pb.RejectInvitationRequest{
		InvitationId: invitationID,
	})
	return cleanGRPCError(err)
}

func (c *grpcClient) ListInvoices(ctx context.Context, accessToken, workspaceID string, page, limit int, statuses []string, search string) (*domain.InvoiceListResponse, error) {
	res, err := c.invoiceClient.ListInvoices(c.authCtx(ctx, accessToken), &platformpb.ListInvoicesRequest{
		WorkspaceId: workspaceID,
		Page:        int32(page),
		Limit:       int32(limit),
		Statuses:    statuses,
		Search:      search,
		Product:     "api",
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	var invoices []*domain.Invoice
	for _, inv := range res.GetInvoices() {
		var pStart, pEnd, paidAt *string
		if inv.GetPeriodStart() != "" {
			val := inv.GetPeriodStart()
			pStart = &val
		}
		if inv.GetPeriodEnd() != "" {
			val := inv.GetPeriodEnd()
			pEnd = &val
		}
		if inv.GetPaidAt() != "" {
			val := inv.GetPaidAt()
			paidAt = &val
		}

		typeStr := "subscription"
		switch inv.GetType() {
		case platformpb.InvoiceType_INVOICE_TYPE_SUBSCRIPTION:
			typeStr = "subscription"
		case platformpb.InvoiceType_INVOICE_TYPE_RENEWAL:
			typeStr = "renewal"
		case platformpb.InvoiceType_INVOICE_TYPE_ADDON:
			typeStr = "addon"
		}

		statusStr := "pending"
		switch inv.GetStatus() {
		case platformpb.InvoiceStatus_INVOICE_STATUS_PENDING:
			statusStr = "pending"
		case platformpb.InvoiceStatus_INVOICE_STATUS_PAID:
			statusStr = "paid"
		case platformpb.InvoiceStatus_INVOICE_STATUS_CANCELLED:
			statusStr = "cancelled"
		case platformpb.InvoiceStatus_INVOICE_STATUS_EXPIRED:
			statusStr = "expired"
		}

		invoices = append(invoices, &domain.Invoice{
			ID:            inv.GetId(),
			WorkspaceID:   inv.GetWorkspaceId(),
			PlanID:        inv.GetPlanId(),
			PlanPricingID: inv.GetPlanPricingId(),
			BillingPeriod: inv.GetBillingPeriod(),
			Product:       inv.GetProduct(),
			Products:      inv.GetProducts(),
			Type:          typeStr,
			Seats:         int(inv.GetSeats()),
			Price:         inv.GetPrice(),
			TotalAmount:   float64(inv.GetAmount()),
			PeriodStart:   pStart,
			PeriodEnd:     pEnd,
			Status:        statusStr,
			PaymentMethod: inv.GetPaymentMethod(),
			PaidAt:        paidAt,
			CreatedAt:     inv.GetCreatedAt(),
			UpdatedAt:     inv.GetUpdatedAt(),
		})
	}

	return &domain.InvoiceListResponse{
		Invoices:   invoices,
		Total:      int(res.GetTotal()),
		Page:       int(res.GetPage()),
		Limit:      int(res.GetLimit()),
		TotalPages: int(res.GetTotalPages()),
	}, nil
}

func (c *grpcClient) GetPlans(ctx context.Context, accessToken string) ([]*domain.Plan, error) {
	res, err := c.invoiceClient.GetPlans(c.authCtx(ctx, accessToken), &platformpb.GetPlansRequest{
		Product: "api",
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	var plans []*domain.Plan
	for _, p := range res.GetPlans() {
		pricings := make([]domain.PlanPricing, 0, len(p.GetPricings()))
		for _, pr := range p.GetPricings() {
			pricings = append(pricings, domain.PlanPricing{
				ID:                     pr.GetId(),
				PlanID:                 pr.GetPlanId(),
				BillingPeriod:          pr.GetBillingPeriod(),
				DurationDays:           int(pr.GetDurationDays()),
				OriginalPricePerSeat:   pr.GetOriginalPricePerSeat(),
				DiscountedPricePerSeat: pr.GetDiscountedPricePerSeat(),
				DiscountPercentage:     pr.GetDiscountPercentage(),
				Currency:               pr.GetCurrency(),
			})
		}
		plans = append(plans, &domain.Plan{
			ID:            p.GetId(),
			Product:       p.GetProduct(),
			Products:      p.GetProducts(),
			Name:          p.GetName(),
			Type:          p.GetType(),
			MinSeats:      int(p.GetMinSeats()),
			MaxSeats:      int(p.GetMaxSeats()),
			IncludedSeats: int(p.GetIncludedSeats()),
			Features:      p.GetFeatures(),
			Pricings:      pricings,
		})
	}

	return plans, nil
}

func (c *grpcClient) CreateSubscriptionInvoice(ctx context.Context, accessToken, planID, invType, paymentMethod, voucherCode string) (*domain.Invoice, error) {
	var pbType platformpb.InvoiceType
	switch invType {
	case "renewal":
		pbType = platformpb.InvoiceType_INVOICE_TYPE_RENEWAL
	default:
		pbType = platformpb.InvoiceType_INVOICE_TYPE_SUBSCRIPTION
	}

	res, err := c.invoiceClient.CreateInvoice(c.authCtx(ctx, accessToken), &platformpb.CreateInvoiceRequest{
		PlanId:        planID,
		PlanPricingId: planID,
		Product:       "api",
		Type:          pbType,
		Seats:         1,
		PaymentMethod: paymentMethod,
		VoucherCode:   voucherCode,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}
	inv := res.GetInvoice()
	var pStart, pEnd, paidAt *string
	if inv.GetPeriodStart() != "" {
		val := inv.GetPeriodStart()
		pStart = &val
	}
	if inv.GetPeriodEnd() != "" {
		val := inv.GetPeriodEnd()
		pEnd = &val
	}
	if inv.GetPaidAt() != "" {
		val := inv.GetPaidAt()
		paidAt = &val
	}
	return &domain.Invoice{
		ID:             inv.GetId(),
		UserID:         inv.GetUserId(),
		WorkspaceID:    inv.GetWorkspaceId(),
		PlanID:         inv.GetPlanId(),
		PlanPricingID:  inv.GetPlanPricingId(),
		BillingPeriod:  inv.GetBillingPeriod(),
		Type:           invType,
		Seats:          int(inv.GetSeats()),
		Price:          inv.GetPrice(),
		TotalAmount:    float64(inv.GetAmount()),
		PeriodStart:    pStart,
		PeriodEnd:      pEnd,
		Status:         strings.TrimPrefix(strings.ToLower(inv.GetStatus().String()), "invoice_status_"),
		PaymentMethod:  inv.GetPaymentMethod(),
		VoucherCode:    inv.GetVoucherCode(),
		DiscountAmount: inv.GetDiscountAmount(),
		PaidAt:         paidAt,
		CreatedAt:      inv.GetCreatedAt(),
		UpdatedAt:      inv.GetUpdatedAt(),
	}, nil
}

func (c *grpcClient) ValidateVoucher(ctx context.Context, accessToken, planID, code string) (*domain.VoucherValidation, error) {
	res, err := c.invoiceClient.ValidateVoucher(c.authCtx(ctx, accessToken), &platformpb.ValidateVoucherRequest{
		Code:          code,
		PlanId:        planID,
		PlanPricingId: planID,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}
	return &domain.VoucherValidation{
		Valid:          res.GetValid(),
		Message:        res.GetMessage(),
		VoucherID:      res.GetVoucherId(),
		Code:           res.GetCode(),
		Description:    res.GetDescription(),
		DiscountType:   res.GetDiscountType(),
		DiscountValue:  res.GetDiscountValue(),
		OriginalAmount: res.GetOriginalAmount(),
		DiscountAmount: res.GetDiscountAmount(),
		FinalAmount:    res.GetFinalAmount(),
		TrialDays:      int(res.GetTrialDays()),
	}, nil
}

func (c *grpcClient) CreateInvoice(ctx context.Context, accessToken, workspaceID string, invType string, seats int, price float64, paymentMethod string) (*domain.Invoice, error) {
	var pbType platformpb.InvoiceType
	switch invType {
	case "subscription":
		pbType = platformpb.InvoiceType_INVOICE_TYPE_SUBSCRIPTION
	case "renewal":
		pbType = platformpb.InvoiceType_INVOICE_TYPE_RENEWAL
	case "addon":
		pbType = platformpb.InvoiceType_INVOICE_TYPE_ADDON
	default:
		pbType = platformpb.InvoiceType_INVOICE_TYPE_SUBSCRIPTION
	}

	res, err := c.invoiceClient.CreateInvoice(c.authCtx(ctx, accessToken), &platformpb.CreateInvoiceRequest{
		WorkspaceId:   workspaceID,
		Type:          pbType,
		Seats:         int32(seats),
		Price:         price,
		PaymentMethod: paymentMethod,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	inv := res.GetInvoice()
	var pStart, pEnd, paidAt *string
	if inv.GetPeriodStart() != "" {
		val := inv.GetPeriodStart()
		pStart = &val
	}
	if inv.GetPeriodEnd() != "" {
		val := inv.GetPeriodEnd()
		pEnd = &val
	}
	if inv.GetPaidAt() != "" {
		val := inv.GetPaidAt()
		paidAt = &val
	}

	statusStr := "pending"
	switch inv.GetStatus() {
	case platformpb.InvoiceStatus_INVOICE_STATUS_PAID:
		statusStr = "paid"
	case platformpb.InvoiceStatus_INVOICE_STATUS_CANCELLED:
		statusStr = "cancelled"
	}

	return &domain.Invoice{
		ID:            inv.GetId(),
		WorkspaceID:   inv.GetWorkspaceId(),
		Type:          invType,
		Seats:         int(inv.GetSeats()),
		Price:         inv.GetPrice(),
		TotalAmount:   float64(inv.GetAmount()),
		PeriodStart:   pStart,
		PeriodEnd:     pEnd,
		Status:        statusStr,
		PaymentMethod: inv.GetPaymentMethod(),
		PaidAt:        paidAt,
		CreatedAt:     inv.GetCreatedAt(),
		UpdatedAt:     inv.GetUpdatedAt(),
	}, nil
}

func (c *grpcClient) GetPaymentMethods(ctx context.Context, accessToken string, amount int64) (*domain.PaymentMethodResponse, error) {
	res, err := c.invoiceClient.GetPaymentMethods(c.authCtx(ctx, accessToken), &platformpb.GetPaymentMethodsRequest{
		Amount: amount,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	var fees []*domain.PaymentFeeItem
	for _, f := range res.GetPaymentFee() {
		fees = append(fees, &domain.PaymentFeeItem{
			Provider:       f.GetProvider(),
			PaymentMethod:  f.GetPaymentMethod(),
			PaymentName:    f.GetPaymentName(),
			PaymentImage:   f.GetPaymentImage(),
			TotalFee:       f.GetTotalFee(),
			GroupID:        f.GetGroupId(),
			GroupName:      f.GetGroupName(),
			GroupSortOrder: int(f.GetGroupSortOrder()),
			SortOrder:      int(f.GetSortOrder()),
			MinAmount:      f.GetMinAmount(),
		})
	}

	return &domain.PaymentMethodResponse{
		ResponseCode:    res.GetResponseCode(),
		ResponseMessage: res.GetResponseMessage(),
		PaymentFee:      fees,
	}, nil
}

func (c *grpcClient) CreatePaymentTransaction(ctx context.Context, accessToken, invoiceID, paymentMethod string) (*domain.PaymentTransactionResponse, error) {
	res, err := c.invoiceClient.CreatePaymentTransaction(c.authCtx(ctx, accessToken), &platformpb.CreatePaymentTransactionRequest{
		InvoiceId:     invoiceID,
		PaymentMethod: paymentMethod,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	return &domain.PaymentTransactionResponse{
		Reference:     res.GetReference(),
		PaymentURL:    res.GetPaymentUrl(),
		VANumber:      res.GetVaNumber(),
		QRString:      res.GetQrString(),
		Amount:        res.GetAmount(),
		StatusCode:    res.GetStatusCode(),
		StatusMessage: res.GetStatusMessage(),
	}, nil
}

func pbInvoiceToDomain(inv *platformpb.Invoice) *domain.Invoice {
	if inv == nil {
		return nil
	}
	var pStart, pEnd, paidAt *string
	if inv.GetPeriodStart() != "" {
		val := inv.GetPeriodStart()
		pStart = &val
	}
	if inv.GetPeriodEnd() != "" {
		val := inv.GetPeriodEnd()
		pEnd = &val
	}
	if inv.GetPaidAt() != "" {
		val := inv.GetPaidAt()
		paidAt = &val
	}
	return &domain.Invoice{
		ID:            inv.GetId(),
		UserID:        inv.GetUserId(),
		WorkspaceID:   inv.GetWorkspaceId(),
		PlanID:        inv.GetPlanId(),
		Type:          strings.TrimPrefix(strings.ToLower(inv.GetType().String()), "invoice_type_"),
		Seats:         int(inv.GetSeats()),
		Price:         inv.GetPrice(),
		TotalAmount:   float64(inv.GetAmount()),
		PeriodStart:   pStart,
		PeriodEnd:     pEnd,
		Status:        strings.TrimPrefix(strings.ToLower(inv.GetStatus().String()), "invoice_status_"),
		PaymentMethod: inv.GetPaymentMethod(),
		PaidAt:        paidAt,
		CreatedAt:     inv.GetCreatedAt(),
		UpdatedAt:     inv.GetUpdatedAt(),
	}
}

func (c *grpcClient) CancelInvoice(ctx context.Context, accessToken, invoiceID string) (*domain.Invoice, error) {
	res, err := c.invoiceClient.CancelInvoice(c.authCtx(ctx, accessToken), &platformpb.CancelInvoiceRequest{
		InvoiceId: invoiceID,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}
	return pbInvoiceToDomain(res.GetInvoice()), nil
}

func (c *grpcClient) CheckPaymentStatus(ctx context.Context, accessToken, invoiceID string) (*domain.PaymentStatusResponse, error) {
	res, err := c.invoiceClient.CheckPaymentStatus(c.authCtx(ctx, accessToken), &platformpb.CheckPaymentStatusRequest{
		InvoiceId: invoiceID,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	return &domain.PaymentStatusResponse{
		InvoiceID:     res.GetInvoiceId(),
		Status:        res.GetStatus(),
		Amount:        res.GetAmount(),
		StatusCode:    res.GetStatusCode(),
		StatusMessage: res.GetStatusMessage(),
		IsPaid:        res.GetIsPaid(),
	}, nil
}

func (c *grpcClient) UpdateProfile(ctx context.Context, accessToken, name, timezone, language, theme string) (*domain.User, error) {
	authContext := c.authCtx(ctx, accessToken)
	res, err := c.authClient.UpdateProfile(authContext, &platformpb.UpdateProfileRequest{
		Name:     name,
		Timezone: timezone,
		Language: language,
		Theme:    theme,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	u := pbUserToDomain(res.GetUser())
	return &u, nil
}

func (c *grpcClient) RequestChangeEmail(ctx context.Context, accessToken, newEmail string) error {
	authContext := c.authCtx(ctx, accessToken)
	_, err := c.authClient.RequestChangeEmail(authContext, &platformpb.RequestChangeEmailRequest{
		NewEmail: newEmail,
	})
	if err != nil {
		return cleanGRPCError(err)
	}
	return nil
}

func (c *grpcClient) VerifyChangeEmail(ctx context.Context, accessToken, newEmail, otp string) (*domain.User, error) {
	authContext := c.authCtx(ctx, accessToken)
	res, err := c.authClient.VerifyChangeEmail(authContext, &platformpb.VerifyChangeEmailRequest{
		NewEmail: newEmail,
		Otp:      otp,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	u := pbUserToDomain(res.GetUser())
	return &u, nil
}

func (c *grpcClient) ChangePassword(ctx context.Context, accessToken, oldPassword, newPassword string) error {
	authContext := c.authCtx(ctx, accessToken)
	_, err := c.authClient.ChangePassword(authContext, &platformpb.ChangePasswordRequest{
		OldPassword: oldPassword,
		NewPassword: newPassword,
	})
	if err != nil {
		return cleanGRPCError(err)
	}
	return nil
}

func (c *grpcClient) ListSessions(ctx context.Context, accessToken string) ([]*domain.UserSession, error) {
	authContext := c.authCtx(ctx, accessToken)
	res, err := c.authClient.ListSessions(authContext, &platformpb.ListSessionsRequest{})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	var sessions []*domain.UserSession
	for _, s := range res.GetSessions() {
		sessions = append(sessions, &domain.UserSession{
			ID:           s.GetId(),
			DeviceName:   s.GetDeviceName(),
			IPAddress:    s.GetIpAddress(),
			UserAgent:    s.GetUserAgent(),
			IsCurrent:    s.GetIsCurrent(),
			CreatedAt:    s.GetCreatedAt(),
			LastActiveAt: s.GetLastActiveAt(),
		})
	}
	return sessions, nil
}

func (c *grpcClient) RevokeSession(ctx context.Context, accessToken, sessionID string) error {
	authContext := c.authCtx(ctx, accessToken)
	_, err := c.authClient.RevokeSession(authContext, &platformpb.RevokeSessionRequest{
		SessionId: sessionID,
	})
	if err != nil {
		return cleanGRPCError(err)
	}
	return nil
}

func (c *grpcClient) RevokeAllOtherSessions(ctx context.Context, accessToken string) error {
	authContext := c.authCtx(ctx, accessToken)
	_, err := c.authClient.RevokeAllOtherSessions(authContext, &platformpb.RevokeAllOtherSessionsRequest{})
	if err != nil {
		return cleanGRPCError(err)
	}
	return nil
}

func (c *grpcClient) GetCurrentUser(ctx context.Context, accessToken string) (*domain.User, error) {
	res, err := c.authClient.GetCurrentUser(c.authCtx(ctx, accessToken), &platformpb.GetCurrentUserRequest{})
	if err != nil {
		return nil, cleanGRPCError(err)
	}
	u := pbUserToDomain(res.GetUser())
	return &u, nil
}

func (c *grpcClient) PostDowngradeToFree(ctx context.Context, accessToken string) (*domain.User, error) {
	res, err := c.authClient.DowngradeToFree(c.authCtx(ctx, accessToken), &platformpb.DowngradeToFreeRequest{})
	if err != nil {
		return nil, cleanGRPCError(err)
	}
	u := pbUserToDomain(res.GetUser())
	return &u, nil
}

func (c *grpcClient) GetUserProjectAccess(ctx context.Context, accessToken, workspaceID, targetUserID string) (*domain.UserProjectAccessResult, error) {
	res, err := c.projectClient.GetUserProjectAccess(c.authCtx(ctx, accessToken), &pb.GetUserProjectAccessRequest{
		WorkspaceId:  workspaceID,
		TargetUserId: targetUserID,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	var projects []*domain.MemberProjectAccess
	for _, p := range res.GetProjects() {
		projects = append(projects, &domain.MemberProjectAccess{
			ProjectID:          p.GetProjectId(),
			ProjectName:        p.GetProjectName(),
			ProjectDescription: p.GetProjectDescription(),
			HasAccess:          p.GetHasAccess(),
			Role:               p.GetRole(),
			CanManage:          p.GetCanManage(),
		})
	}

	return &domain.UserProjectAccessResult{
		TargetUserID:   res.GetTargetUserId(),
		TargetUserName: res.GetTargetUserName(),
		TargetUserRole: res.GetTargetUserRole(),
		Projects:       projects,
		CanManage:      res.GetCanManage(),
	}, nil
}

func (c *grpcClient) SetUserProjectAccess(ctx context.Context, accessToken, workspaceID, targetUserID string, assignments []domain.ProjectAccessAssignment) ([]*domain.MemberProjectAccess, error) {
	var pbAssignments []*pb.ProjectAccessAssignment
	for _, a := range assignments {
		pbAssignments = append(pbAssignments, &pb.ProjectAccessAssignment{
			ProjectId: a.ProjectID,
			HasAccess: a.HasAccess,
			Role:      a.Role,
		})
	}

	res, err := c.projectClient.SetUserProjectAccess(c.authCtx(ctx, accessToken), &pb.SetUserProjectAccessRequest{
		WorkspaceId:  workspaceID,
		TargetUserId: targetUserID,
		Assignments:  pbAssignments,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	var projects []*domain.MemberProjectAccess
	for _, p := range res.GetProjects() {
		projects = append(projects, &domain.MemberProjectAccess{
			ProjectID:          p.GetProjectId(),
			ProjectName:        p.GetProjectName(),
			ProjectDescription: p.GetProjectDescription(),
			HasAccess:          p.GetHasAccess(),
			Role:               p.GetRole(),
			CanManage:          p.GetCanManage(),
		})
	}

	return projects, nil
}

func (c *grpcClient) GetProjectMembers(ctx context.Context, accessToken, workspaceID, projectID string) (*domain.ProjectMembersResult, error) {
	res, err := c.projectClient.GetProjectMembers(c.authCtx(ctx, accessToken), &pb.GetProjectMembersRequest{
		WorkspaceId: workspaceID,
		ProjectId:   projectID,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	var members []*domain.ProjectMemberDetail
	for _, m := range res.GetMembers() {
		members = append(members, &domain.ProjectMemberDetail{
			UserID:        m.GetUserId(),
			Name:          m.GetName(),
			Email:         m.GetEmail(),
			WorkspaceRole: m.GetWorkspaceRole(),
			HasAccess:     m.GetHasAccess(),
			ProjectRole:   m.GetProjectRole(),
			CanManage:     m.GetCanManage(),
		})
	}

	return &domain.ProjectMembersResult{
		ProjectID:   res.GetProjectId(),
		ProjectName: res.GetProjectName(),
		CanManage:   res.GetCanManage(),
		Members:     members,
	}, nil
}

func (c *grpcClient) SetProjectMembers(ctx context.Context, accessToken, workspaceID, projectID string, assignments []domain.ProjectMemberAssignment) ([]*domain.ProjectMemberDetail, error) {
	var pbAssignments []*pb.ProjectMemberAssignment
	for _, a := range assignments {
		pbAssignments = append(pbAssignments, &pb.ProjectMemberAssignment{
			UserId:    a.UserID,
			HasAccess: a.HasAccess,
			Role:      a.Role,
		})
	}

	res, err := c.projectClient.SetProjectMembers(c.authCtx(ctx, accessToken), &pb.SetProjectMembersRequest{
		WorkspaceId: workspaceID,
		ProjectId:   projectID,
		Assignments: pbAssignments,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	var members []*domain.ProjectMemberDetail
	for _, m := range res.GetMembers() {
		members = append(members, &domain.ProjectMemberDetail{
			UserID:        m.GetUserId(),
			Name:          m.GetName(),
			Email:         m.GetEmail(),
			WorkspaceRole: m.GetWorkspaceRole(),
			HasAccess:     m.GetHasAccess(),
			ProjectRole:   m.GetProjectRole(),
			CanManage:     m.GetCanManage(),
		})
	}

	return members, nil
}

func (c *grpcClient) PullEnvironments(ctx context.Context, accessToken, projectID, lastSync string) ([]*domain.Environment, error) {
	res, err := c.projectClient.PullEnvironments(c.authCtx(ctx, accessToken), &pb.PullEnvironmentsRequest{
		ProjectId: projectID,
		LastSync:  lastSync,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	var envs []*domain.Environment
	for _, pe := range res.GetEnvironments() {
		var vals []*domain.EnvironmentValue
		for _, pv := range pe.GetValues() {
			vals = append(vals, &domain.EnvironmentValue{
				ID:        pv.GetId(),
				EnvID:     pv.GetEnvId(),
				Name:      pv.GetName(),
				Value:     pv.GetValue(),
				CreatedAt: pv.GetCreatedAt(),
				UpdatedAt: pv.GetUpdatedAt(),
			})
		}
		envs = append(envs, &domain.Environment{
			ID:        pe.GetId(),
			ProjectID: pe.GetProjectId(),
			Name:      pe.GetName(),
			Color:     pe.GetColor(),
			Values:    vals,
			CreatedAt: pe.GetCreatedAt(),
			UpdatedAt: pe.GetUpdatedAt(),
		})
	}

	return envs, nil
}

func (c *grpcClient) UpsertEnvironment(ctx context.Context, accessToken, projectID string, env *domain.Environment) (*domain.Environment, error) {
	var pbVals []*pb.EnvironmentValue
	for _, v := range env.Values {
		pbVals = append(pbVals, &pb.EnvironmentValue{
			Id:    v.ID,
			EnvId: v.EnvID,
			Name:  v.Name,
			Value: v.Value,
		})
	}

	pbEnv := &pb.Environment{
		Id:        env.ID,
		ProjectId: projectID,
		Name:      env.Name,
		Color:     env.Color,
		Values:    pbVals,
	}

	res, err := c.projectClient.UpsertEnvironment(c.authCtx(ctx, accessToken), &pb.UpsertEnvironmentRequest{
		ProjectId:   projectID,
		Environment: pbEnv,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	saved := res.GetEnvironment()
	if saved == nil {
		return env, nil
	}

	var vals []*domain.EnvironmentValue
	for _, pv := range saved.GetValues() {
		vals = append(vals, &domain.EnvironmentValue{
			ID:        pv.GetId(),
			EnvID:     pv.GetEnvId(),
			Name:      pv.GetName(),
			Value:     pv.GetValue(),
			CreatedAt: pv.GetCreatedAt(),
			UpdatedAt: pv.GetUpdatedAt(),
		})
	}

	return &domain.Environment{
		ID:        saved.GetId(),
		ProjectID: saved.GetProjectId(),
		Name:      saved.GetName(),
		Color:     saved.GetColor(),
		Values:    vals,
		CreatedAt: saved.GetCreatedAt(),
		UpdatedAt: saved.GetUpdatedAt(),
	}, nil
}

func (c *grpcClient) DeleteEnvironment(ctx context.Context, accessToken, projectID, envID string) error {
	_, err := c.projectClient.DeleteEnvironment(c.authCtx(ctx, accessToken), &pb.DeleteEnvironmentRequest{
		ProjectId:     projectID,
		EnvironmentId: envID,
	})
	return cleanGRPCError(err)
}

func (c *grpcClient) SyncEnvironments(ctx context.Context, accessToken, projectID string, envs []*domain.Environment) ([]*domain.Environment, error) {
	var pbEnvs []*pb.Environment
	for _, env := range envs {
		var pbVals []*pb.EnvironmentValue
		for _, v := range env.Values {
			pbVals = append(pbVals, &pb.EnvironmentValue{
				Id:    v.ID,
				EnvId: v.EnvID,
				Name:  v.Name,
				Value: v.Value,
			})
		}
		pbEnvs = append(pbEnvs, &pb.Environment{
			Id:        env.ID,
			ProjectId: projectID,
			Name:      env.Name,
			Color:     env.Color,
			Values:    pbVals,
		})
	}

	res, err := c.projectClient.SyncEnvironments(c.authCtx(ctx, accessToken), &pb.SyncEnvironmentsRequest{
		ProjectId:    projectID,
		Environments: pbEnvs,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	var result []*domain.Environment
	for _, pe := range res.GetEnvironments() {
		var vals []*domain.EnvironmentValue
		for _, pv := range pe.GetValues() {
			vals = append(vals, &domain.EnvironmentValue{
				ID:        pv.GetId(),
				EnvID:     pv.GetEnvId(),
				Name:      pv.GetName(),
				Value:     pv.GetValue(),
				CreatedAt: pv.GetCreatedAt(),
				UpdatedAt: pv.GetUpdatedAt(),
			})
		}
		result = append(result, &domain.Environment{
			ID:        pe.GetId(),
			ProjectID: pe.GetProjectId(),
			Name:      pe.GetName(),
			Color:     pe.GetColor(),
			Values:    vals,
			CreatedAt: pe.GetCreatedAt(),
			UpdatedAt: pe.GetUpdatedAt(),
		})
	}

	return result, nil
}

func (c *grpcClient) PullFolders(ctx context.Context, accessToken, projectID, lastSync string) ([]*domain.Folder, error) {
	res, err := c.projectClient.PullFolders(c.authCtx(ctx, accessToken), &pb.PullFoldersRequest{
		ProjectId: projectID,
		LastSync:  lastSync,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	var result []*domain.Folder
	for _, pf := range res.GetFolders() {
		result = append(result, &domain.Folder{
			ID:        pf.GetId(),
			ParentID:  pf.GetParentId(),
			ProjectID: pf.GetProjectId(),
			Name:      pf.GetName(),
			Sort:      int(pf.GetSort()),
			CreatedAt: pf.GetCreatedAt(),
			UpdatedAt: pf.GetUpdatedAt(),
		})
	}

	return result, nil
}

func (c *grpcClient) UpsertFolder(ctx context.Context, accessToken, projectID string, folder *domain.Folder) (*domain.Folder, error) {
	res, err := c.projectClient.UpsertFolder(c.authCtx(ctx, accessToken), &pb.UpsertFolderRequest{
		ProjectId: projectID,
		Folder: &pb.Folder{
			Id:        folder.ID,
			ParentId:  folder.ParentID,
			ProjectId: projectID,
			Name:      folder.Name,
			Sort:      int32(folder.Sort),
		},
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	saved := res.GetFolder()
	return &domain.Folder{
		ID:        saved.GetId(),
		ParentID:  saved.GetParentId(),
		ProjectID: saved.GetProjectId(),
		Name:      saved.GetName(),
		Sort:      int(saved.GetSort()),
		CreatedAt: saved.GetCreatedAt(),
		UpdatedAt: saved.GetUpdatedAt(),
	}, nil
}

func (c *grpcClient) DeleteFolder(ctx context.Context, accessToken, projectID, folderID string) error {
	_, err := c.projectClient.DeleteFolder(c.authCtx(ctx, accessToken), &pb.DeleteFolderRequest{
		ProjectId: projectID,
		FolderId:  folderID,
	})
	return cleanGRPCError(err)
}

func (c *grpcClient) SyncFolders(ctx context.Context, accessToken, projectID string, folders []*domain.Folder) ([]*domain.Folder, error) {
	var pbFolders []*pb.Folder
	for _, f := range folders {
		pbFolders = append(pbFolders, &pb.Folder{
			Id:        f.ID,
			ParentId:  f.ParentID,
			ProjectId: projectID,
			Name:      f.Name,
			Sort:      int32(f.Sort),
		})
	}

	res, err := c.projectClient.SyncFolders(c.authCtx(ctx, accessToken), &pb.SyncFoldersRequest{
		ProjectId: projectID,
		Folders:   pbFolders,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	var result []*domain.Folder
	for _, pf := range res.GetFolders() {
		result = append(result, &domain.Folder{
			ID:        pf.GetId(),
			ParentID:  pf.GetParentId(),
			ProjectID: pf.GetProjectId(),
			Name:      pf.GetName(),
			Sort:      int(pf.GetSort()),
			CreatedAt: pf.GetCreatedAt(),
			UpdatedAt: pf.GetUpdatedAt(),
		})
	}

	return result, nil
}

func (c *grpcClient) PullRequests(ctx context.Context, accessToken, projectID, lastSync string) ([]*domain.Request, error) {
	res, err := c.projectClient.PullRequests(c.authCtx(ctx, accessToken), &pb.PullRequestsRequest{
		ProjectId: projectID,
		LastSync:  lastSync,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	var result []*domain.Request
	for _, pr := range res.GetRequests() {
		result = append(result, &domain.Request{
			ID:        pr.GetId(),
			FolderID:  pr.GetFolderId(),
			ProjectID: pr.GetProjectId(),
			Name:      pr.GetName(),
			Type:      pr.GetType(),
			Config:    pr.GetConfig(),
			Sort:      int(pr.GetSort()),
			CreatedAt: pr.GetCreatedAt(),
			UpdatedAt: pr.GetUpdatedAt(),
		})
	}

	return result, nil
}

func (c *grpcClient) UpsertRequest(ctx context.Context, accessToken, projectID string, req *domain.Request) (*domain.Request, error) {
	reqType := strings.ToLower(strings.TrimSpace(req.Type))
	if reqType != "rest" && reqType != "graphql" && reqType != "grpc" && reqType != "websocket" {
		reqType = "rest"
	}

	res, err := c.projectClient.UpsertRequest(c.authCtx(ctx, accessToken), &pb.UpsertRequestRequest{
		ProjectId: projectID,
		Request: &pb.Request{
			Id:        req.ID,
			FolderId:  req.FolderID,
			ProjectId: projectID,
			Name:      req.Name,
			Type:      reqType,
			Config:    req.Config,
			Sort:      int32(req.Sort),
		},
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	saved := res.GetRequest()
	return &domain.Request{
		ID:        saved.GetId(),
		FolderID:  saved.GetFolderId(),
		ProjectID: saved.GetProjectId(),
		Name:      saved.GetName(),
		Type:      saved.GetType(),
		Config:    saved.GetConfig(),
		Sort:      int(saved.GetSort()),
		CreatedAt: saved.GetCreatedAt(),
		UpdatedAt: saved.GetUpdatedAt(),
	}, nil
}

func (c *grpcClient) DeleteRequest(ctx context.Context, accessToken, projectID, requestID string) error {
	_, err := c.projectClient.DeleteRequest(c.authCtx(ctx, accessToken), &pb.DeleteRequestRequest{
		ProjectId: projectID,
		RequestId: requestID,
	})
	return cleanGRPCError(err)
}

func (c *grpcClient) SyncRequests(ctx context.Context, accessToken, projectID string, requests []*domain.Request) ([]*domain.Request, error) {
	var pbReqs []*pb.Request
	for _, r := range requests {
		rType := strings.ToLower(strings.TrimSpace(r.Type))
		if rType != "rest" && rType != "graphql" && rType != "grpc" && rType != "websocket" {
			rType = "rest"
		}

		pbReqs = append(pbReqs, &pb.Request{
			Id:        r.ID,
			FolderId:  r.FolderID,
			ProjectId: projectID,
			Name:      r.Name,
			Type:      rType,
			Config:    r.Config,
			Sort:      int32(r.Sort),
		})
	}

	res, err := c.projectClient.SyncRequests(c.authCtx(ctx, accessToken), &pb.SyncRequestsRequest{
		ProjectId: projectID,
		Requests:  pbReqs,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	var result []*domain.Request
	for _, pr := range res.GetRequests() {
		result = append(result, &domain.Request{
			ID:        pr.GetId(),
			FolderID:  pr.GetFolderId(),
			ProjectID: pr.GetProjectId(),
			Name:      pr.GetName(),
			Type:      pr.GetType(),
			Config:    pr.GetConfig(),
			Sort:      int(pr.GetSort()),
			CreatedAt: pr.GetCreatedAt(),
			UpdatedAt: pr.GetUpdatedAt(),
		})
	}

	return result, nil
}

func (c *grpcClient) PullTestSuites(ctx context.Context, accessToken, projectID, lastSync string) ([]*domain.TestSuite, error) {
	res, err := c.projectClient.PullTestSuites(c.authCtx(ctx, accessToken), &pb.PullTestSuitesRequest{
		ProjectId: projectID,
		LastSync:  lastSync,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	var result []*domain.TestSuite
	for _, ps := range res.GetTestSuites() {
		result = append(result, &domain.TestSuite{
			ID:        ps.GetId(),
			ProjectID: ps.GetProjectId(),
			Name:      ps.GetName(),
			Config:    ps.GetConfig(),
			Sort:      int(ps.GetSort()),
			CreatedAt: ps.GetCreatedAt(),
			UpdatedAt: ps.GetUpdatedAt(),
		})
	}

	return result, nil
}

func (c *grpcClient) UpsertTestSuite(ctx context.Context, accessToken, projectID string, suite *domain.TestSuite) (*domain.TestSuite, error) {
	res, err := c.projectClient.UpsertTestSuite(c.authCtx(ctx, accessToken), &pb.UpsertTestSuiteRequest{
		ProjectId: projectID,
		TestSuite: &pb.TestSuite{
			Id:        suite.ID,
			ProjectId: projectID,
			Name:      suite.Name,
			Config:    suite.Config,
			Sort:      int32(suite.Sort),
		},
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	saved := res.GetTestSuite()
	return &domain.TestSuite{
		ID:        saved.GetId(),
		ProjectID: saved.GetProjectId(),
		Name:      saved.GetName(),
		Config:    saved.GetConfig(),
		Sort:      int(saved.GetSort()),
		CreatedAt: saved.GetCreatedAt(),
		UpdatedAt: saved.GetUpdatedAt(),
	}, nil
}

func (c *grpcClient) DeleteTestSuite(ctx context.Context, accessToken, projectID, testSuiteID string) error {
	_, err := c.projectClient.DeleteTestSuite(c.authCtx(ctx, accessToken), &pb.DeleteTestSuiteRequest{
		ProjectId:   projectID,
		TestSuiteId: testSuiteID,
	})
	return cleanGRPCError(err)
}

func (c *grpcClient) SyncTestSuites(ctx context.Context, accessToken, projectID string, suites []*domain.TestSuite) ([]*domain.TestSuite, error) {
	var pbSuites []*pb.TestSuite
	for _, s := range suites {
		pbSuites = append(pbSuites, &pb.TestSuite{
			Id:        s.ID,
			ProjectId: projectID,
			Name:      s.Name,
			Config:    s.Config,
			Sort:      int32(s.Sort),
		})
	}

	res, err := c.projectClient.SyncTestSuites(c.authCtx(ctx, accessToken), &pb.SyncTestSuitesRequest{
		ProjectId:  projectID,
		TestSuites: pbSuites,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	var result []*domain.TestSuite
	for _, ps := range res.GetTestSuites() {
		result = append(result, &domain.TestSuite{
			ID:        ps.GetId(),
			ProjectID: ps.GetProjectId(),
			Name:      ps.GetName(),
			Config:    ps.GetConfig(),
			Sort:      int(ps.GetSort()),
			CreatedAt: ps.GetCreatedAt(),
			UpdatedAt: ps.GetUpdatedAt(),
		})
	}

	return result, nil
}

func (c *grpcClient) Ping(ctx context.Context) bool {


	if c.conn == nil || c.workspaceClient == nil {
		return false
	}
	ctxTimeout, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()

	_, err := c.workspaceClient.LookupUserByEmail(ctxTimeout, &pb.LookupUserByEmailRequest{
		Email: "probe@ping.internal",
	})
	if err != nil {
		if st, ok := status.FromError(err); ok {
			if st.Code() == codes.Unavailable || st.Code() == codes.DeadlineExceeded {
				return false
			}
		}
		return true
	}
	return true
}

func (c *grpcClient) StreamEvents(ctx context.Context, accessToken string, workspaceIDs []string) (pb.EventService_StreamEventsClient, error) {
	req := &pb.StreamEventsRequest{
		WorkspaceIds: workspaceIDs,
	}
	return c.eventClient.StreamEvents(c.authCtx(ctx, accessToken), req)
}

func (c *grpcClient) SendChatMessage(ctx context.Context, accessToken, projectID, encryptedContent string, mentions []domain.ChatMention) (*domain.ChatMessage, error) {
	pbMentions := make([]*pb.ChatMention, len(mentions))
	for i, m := range mentions {
		pbMentions[i] = &pb.ChatMention{
			Id:         m.ID,
			Type:       m.Type,
			TargetId:   m.TargetID,
			TargetName: m.TargetName,
			Display:    m.Display,
		}
	}

	req := &pb.SendMessageRequest{
		ProjectId:        projectID,
		EncryptedContent: encryptedContent,
		Mentions:         pbMentions,
	}

	res, err := c.chatClient.SendMessage(c.authCtx(ctx, accessToken), req)
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	msg := res.GetMessage()
	if msg == nil {
		return nil, errors.New("empty response from chat server")
	}

	resMentions := make([]*domain.ChatMention, len(msg.GetMentions()))
	for i, m := range msg.GetMentions() {
		resMentions[i] = &domain.ChatMention{
			ID:         m.GetId(),
			Type:       m.GetType(),
			TargetID:   m.GetTargetId(),
			TargetName: m.GetTargetName(),
			Display:    m.GetDisplay(),
		}
	}

	return &domain.ChatMessage{
		ID:         msg.GetId(),
		ProjectID:  msg.GetProjectId(),
		SenderID:   msg.GetSenderId(),
		SenderName: msg.GetSenderName(),
		Content:    msg.GetEncryptedContent(), // Encrypted ciphertext to be decrypted by service
		Mentions:   resMentions,
		CreatedAt:  msg.GetCreatedAt(),
	}, nil
}

func (c *grpcClient) GetChatMessages(ctx context.Context, accessToken, projectID, cursor string, limit int) (*domain.ChatMessagesPage, error) {
	req := &pb.GetMessagesRequest{
		ProjectId: projectID,
		Cursor:    cursor,
		Limit:     int32(limit),
	}

	res, err := c.chatClient.GetMessages(c.authCtx(ctx, accessToken), req)
	if err != nil {
		return nil, cleanGRPCError(err)
	}

	pbMsgs := res.GetMessages()
	messages := make([]*domain.ChatMessage, len(pbMsgs))
	for i, msg := range pbMsgs {
		resMentions := make([]*domain.ChatMention, len(msg.GetMentions()))
		for j, m := range msg.GetMentions() {
			resMentions[j] = &domain.ChatMention{
				ID:         m.GetId(),
				Type:       m.GetType(),
				TargetID:   m.GetTargetId(),
				TargetName: m.GetTargetName(),
				Display:    m.GetDisplay(),
			}
		}

		messages[i] = &domain.ChatMessage{
			ID:         msg.GetId(),
			ProjectID:  msg.GetProjectId(),
			SenderID:   msg.GetSenderId(),
			SenderName: msg.GetSenderName(),
			Content:    msg.GetEncryptedContent(), // Encrypted ciphertext to be decrypted by service
			Mentions:   resMentions,
			CreatedAt:  msg.GetCreatedAt(),
		}
	}

	return &domain.ChatMessagesPage{
		Messages:   messages,
		NextCursor: res.GetNextCursor(),
		HasMore:    res.GetHasMore(),
	}, nil
}

func (c *grpcClient) StreamChatMessages(ctx context.Context, accessToken, projectID string) (pb.ChatService_StreamChatMessagesClient, error) {
	req := &pb.StreamChatRequest{
		ProjectId: projectID,
	}
	return c.chatClient.StreamChatMessages(c.authCtx(ctx, accessToken), req)
}





func (c *grpcClient) PushProjectActivities(ctx context.Context, accessToken, projectID string, activities []*domain.ProjectActivity) ([]string, error) {
	pbActs := make([]*pb.ProjectActivity, 0, len(activities))
	for _, a := range activities {
		pbActs = append(pbActs, &pb.ProjectActivity{
			Id:         a.ID,
			ProjectId:  projectID,
			EntityType: a.EntityType,
			EntityId:   a.EntityID,
			Action:     a.Action,
			EntityName: a.EntityName,
			Details:    a.Details,
			OccurredAt: a.OccurredAt,
		})
	}
	res, err := c.projectClient.PushProjectActivities(c.authCtx(ctx, accessToken), &pb.PushProjectActivitiesRequest{
		ProjectId:  projectID,
		Activities: pbActs,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}
	return res.GetAcceptedIds(), nil
}

func (c *grpcClient) PullProjectActivities(ctx context.Context, accessToken, projectID, cursor string, limit int) ([]*domain.ProjectActivity, string, bool, error) {
	res, err := c.projectClient.PullProjectActivities(c.authCtx(ctx, accessToken), &pb.PullProjectActivitiesRequest{
		ProjectId: projectID,
		Cursor:    cursor,
		Limit:     int32(limit),
	})
	if err != nil {
		return nil, "", false, cleanGRPCError(err)
	}

	result := make([]*domain.ProjectActivity, 0, len(res.GetActivities()))
	for _, pa := range res.GetActivities() {
		result = append(result, &domain.ProjectActivity{
			ID:          pa.GetId(),
			ProjectID:   pa.GetProjectId(),
			WorkspaceID: pa.GetWorkspaceId(),
			EntityType:  pa.GetEntityType(),
			EntityID:    pa.GetEntityId(),
			Action:      pa.GetAction(),
			EntityName:  pa.GetEntityName(),
			Details:     pa.GetDetails(),
			ActorID:     pa.GetActorId(),
			ActorName:   pa.GetActorName(),
			OccurredAt:  pa.GetOccurredAt(),
		})
	}
	return result, res.GetNextCursor(), res.GetHasMore(), nil
}

func pbFeedbackToDomain(f *platformpb.Feedback) *domain.Feedback {
	if f == nil {
		return nil
	}
	msgs := make([]domain.FeedbackMessage, 0, len(f.GetMessages()))
	for _, m := range f.GetMessages() {
		msgs = append(msgs, domain.FeedbackMessage{
			ID:         m.GetId(),
			FeedbackID: m.GetFeedbackId(),
			SenderType: m.GetSenderType(),
			SenderID:   m.GetSenderId(),
			SenderName: m.GetSenderName(),
			Message:    m.GetMessage(),
			CreatedAt:  m.GetCreatedAt(),
		})
	}
	return &domain.Feedback{
		ID:           f.GetId(),
		UserID:       f.GetUserId(),
		Subject:      f.GetSubject(),
		Status:       f.GetStatus(),
		OS:           f.GetOs(),
		OSVersion:    f.GetOsVersion(),
		LinuxDistro:  f.GetLinuxDistro(),
		HardwareInfo: f.GetHardwareInfo(),
		AppVersion:   f.GetAppVersion(),
		LastMessage:  f.GetLastMessage(),
		MessageCount: int(f.GetMessageCount()),
		CreatedAt:    f.GetCreatedAt(),
		UpdatedAt:    f.GetUpdatedAt(),
		Messages:     msgs,
	}
}

func (c *grpcClient) CreateFeedback(ctx context.Context, accessToken string, req domain.CreateFeedbackRequest) (*domain.Feedback, error) {
	res, err := c.feedbackClient.CreateFeedback(c.authCtx(ctx, accessToken), &platformpb.CreateFeedbackRequest{
		Subject:      req.Subject,
		Message:      req.Message,
		Os:           req.OS,
		OsVersion:    req.OSVersion,
		LinuxDistro:  req.LinuxDistro,
		HardwareInfo: req.HardwareInfo,
		AppVersion:   req.AppVersion,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}
	return pbFeedbackToDomain(res.GetFeedback()), nil
}

func (c *grpcClient) ListMyFeedbacks(ctx context.Context, accessToken, status string, page, limit int) (*domain.FeedbackListResponse, error) {
	res, err := c.feedbackClient.ListMyFeedbacks(c.authCtx(ctx, accessToken), &platformpb.ListMyFeedbacksRequest{
		Status: status,
		Page:   int32(page),
		Limit:  int32(limit),
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}
	items := make([]*domain.Feedback, 0, len(res.GetFeedbacks()))
	for _, f := range res.GetFeedbacks() {
		items = append(items, pbFeedbackToDomain(f))
	}
	return &domain.FeedbackListResponse{
		Feedbacks:  items,
		Total:      res.GetTotal(),
		Page:       int(res.GetPage()),
		Limit:      int(res.GetLimit()),
		TotalPages: int(res.GetTotalPages()),
	}, nil
}

func (c *grpcClient) GetFeedbackDetail(ctx context.Context, accessToken, feedbackID string) (*domain.Feedback, error) {
	res, err := c.feedbackClient.GetFeedbackDetail(c.authCtx(ctx, accessToken), &platformpb.GetFeedbackDetailRequest{
		FeedbackId: feedbackID,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}
	return pbFeedbackToDomain(res.GetFeedback()), nil
}

func (c *grpcClient) ReplyFeedback(ctx context.Context, accessToken, feedbackID, message string) (*domain.Feedback, error) {
	res, err := c.feedbackClient.ReplyFeedback(c.authCtx(ctx, accessToken), &platformpb.ReplyFeedbackRequest{
		FeedbackId: feedbackID,
		Message:    message,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}
	return pbFeedbackToDomain(res.GetFeedback()), nil
}
