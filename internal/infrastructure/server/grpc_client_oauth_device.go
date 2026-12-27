package server

import (
	"context"

	"github.com/kodahq-cloud/api/internal/domain"
	pb "github.com/kodahq-cloud/proto/gen/go/platform/v1"
)

func (c *grpcClient) SetupEncryptionKeys(ctx context.Context, accessToken, publicKey, encryptedPrivateKey string) (*domain.User, error) {
	ctx = c.authCtx(ctx, accessToken)
	res, err := c.authClient.SetupEncryptionKeys(ctx, &pb.SetupEncryptionKeysRequest{
		PublicKey:           publicKey,
		EncryptedPrivateKey: encryptedPrivateKey,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}
	u := pbUserToDomain(res.GetUser())
	return &u, nil
}

func (c *grpcClient) VerifyPassword(ctx context.Context, accessToken, password string) (bool, error) {
	ctx = c.authCtx(ctx, accessToken)
	res, err := c.authClient.VerifyPassword(ctx, &pb.VerifyPasswordRequest{Password: password})
	if err != nil {
		return false, cleanGRPCError(err)
	}
	return res.GetValid(), nil
}

func (c *grpcClient) SetPassword(ctx context.Context, accessToken, newPassword string) error {
	ctx = c.authCtx(ctx, accessToken)
	_, err := c.authClient.SetPassword(ctx, &pb.SetPasswordRequest{NewPassword: newPassword})
	return cleanGRPCError(err)
}

func (c *grpcClient) GetOAuthConfig(ctx context.Context, provider string) (*domain.OAuthProviderConfig, error) {
	res, err := c.authClient.GetOAuthConfig(ctx, &pb.GetOAuthConfigRequest{Provider: provider})
	if err != nil {
		return nil, cleanGRPCError(err)
	}
	return &domain.OAuthProviderConfig{
		Provider: res.GetProvider(),
		ClientID: res.GetClientId(),
		AuthURL:  res.GetAuthUrl(),
		Scopes:   res.GetScopes(),
	}, nil
}

func (c *grpcClient) OAuthLogin(ctx context.Context, provider, code, codeVerifier, redirectURI, deviceName string) (*domain.AuthResponse, error) {
	res, err := c.authClient.OAuthLogin(c.productCtx(ctx), &pb.OAuthLoginRequest{
		Provider:     provider,
		Code:         code,
		CodeVerifier: codeVerifier,
		RedirectUri:  redirectURI,
		DeviceName:   deviceName,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}
	return &domain.AuthResponse{
		User:      pbUserToDomain(res.GetUser()),
		IsNewUser: res.GetIsNewUser(),
		Tokens: domain.AuthTokens{
			AccessToken:  res.GetTokens().GetAccessToken(),
			RefreshToken: res.GetTokens().GetRefreshToken(),
			ExpiresIn:    res.GetTokens().GetExpiresIn(),
		},
	}, nil
}

func (c *grpcClient) OAuthLoginWithIDToken(ctx context.Context, provider, idToken, deviceName string) (*domain.AuthResponse, error) {
	res, err := c.authClient.OAuthLogin(c.productCtx(ctx), &pb.OAuthLoginRequest{
		Provider:   provider,
		IdToken:    idToken,
		DeviceName: deviceName,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}
	return &domain.AuthResponse{
		User:      pbUserToDomain(res.GetUser()),
		IsNewUser: res.GetIsNewUser(),
		Tokens: domain.AuthTokens{
			AccessToken:  res.GetTokens().GetAccessToken(),
			RefreshToken: res.GetTokens().GetRefreshToken(),
			ExpiresIn:    res.GetTokens().GetExpiresIn(),
		},
	}, nil
}

func (c *grpcClient) ListLinkedIdentities(ctx context.Context, accessToken string) (*domain.LinkedIdentitiesResult, error) {
	ctx = c.authCtx(ctx, accessToken)
	res, err := c.authClient.ListLinkedIdentities(ctx, &pb.ListLinkedIdentitiesRequest{})
	if err != nil {
		return nil, cleanGRPCError(err)
	}
	out := make([]domain.OAuthIdentity, 0, len(res.GetIdentities()))
	for _, id := range res.GetIdentities() {
		out = append(out, domain.OAuthIdentity{
			Provider:         id.GetProvider(),
			ProviderEmail:    id.GetProviderEmail(),
			ProviderUsername: id.GetProviderUsername(),
			CreatedAt:        id.GetCreatedAt(),
		})
	}
	return &domain.LinkedIdentitiesResult{
		Identities:  out,
		HasPassword: res.GetHasPassword(),
	}, nil
}

func (c *grpcClient) LinkOAuthIdentity(ctx context.Context, accessToken, provider, code, codeVerifier, redirectURI string) (*domain.OAuthIdentity, error) {
	ctx = c.authCtx(ctx, accessToken)
	res, err := c.authClient.LinkOAuthIdentity(ctx, &pb.LinkOAuthIdentityRequest{
		Provider:     provider,
		Code:         code,
		CodeVerifier: codeVerifier,
		RedirectUri:  redirectURI,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}
	id := res.GetIdentity()
	return &domain.OAuthIdentity{
		Provider:         id.GetProvider(),
		ProviderEmail:    id.GetProviderEmail(),
		ProviderUsername: id.GetProviderUsername(),
		CreatedAt:        id.GetCreatedAt(),
	}, nil
}

func (c *grpcClient) UnlinkOAuthIdentity(ctx context.Context, accessToken, provider string) error {
	ctx = c.authCtx(ctx, accessToken)
	_, err := c.authClient.UnlinkOAuthIdentity(ctx, &pb.UnlinkOAuthIdentityRequest{Provider: provider})
	return cleanGRPCError(err)
}

func pbDeviceApprovalToDomain(r *pb.DeviceApprovalRequestInfo) *domain.DeviceApprovalInfo {
	if r == nil {
		return nil
	}
	return &domain.DeviceApprovalInfo{
		ID:               r.GetId(),
		DeviceName:       r.GetDeviceName(),
		TempPublicKey:    r.GetTempPublicKey(),
		VerificationCode: r.GetVerificationCode(),
		Status:           r.GetStatus(),
		EncryptedPayload: r.GetEncryptedPayload(),
		CreatedAt:        r.GetCreatedAt(),
		ExpiresAt:        r.GetExpiresAt(),
	}
}

func (c *grpcClient) CreateDeviceApproval(ctx context.Context, accessToken, tempPublicKey, deviceName string) (*domain.DeviceApprovalInfo, error) {
	ctx = c.authCtx(ctx, accessToken)
	res, err := c.authClient.CreateDeviceApproval(ctx, &pb.CreateDeviceApprovalRequest{
		TempPublicKey: tempPublicKey,
		DeviceName:    deviceName,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}
	return pbDeviceApprovalToDomain(res.GetRequest()), nil
}

func (c *grpcClient) ListPendingDeviceApprovals(ctx context.Context, accessToken string) ([]*domain.DeviceApprovalInfo, error) {
	ctx = c.authCtx(ctx, accessToken)
	res, err := c.authClient.ListPendingDeviceApprovals(ctx, &pb.ListPendingDeviceApprovalsRequest{})
	if err != nil {
		return nil, cleanGRPCError(err)
	}
	out := make([]*domain.DeviceApprovalInfo, 0, len(res.GetRequests()))
	for _, r := range res.GetRequests() {
		out = append(out, pbDeviceApprovalToDomain(r))
	}
	return out, nil
}

func (c *grpcClient) ApproveDevice(ctx context.Context, accessToken, requestID, encryptedPayload string) error {
	ctx = c.authCtx(ctx, accessToken)
	_, err := c.authClient.ApproveDevice(ctx, &pb.ApproveDeviceRequest{
		RequestId:        requestID,
		EncryptedPayload: encryptedPayload,
	})
	return cleanGRPCError(err)
}

func (c *grpcClient) RejectDeviceApproval(ctx context.Context, accessToken, requestID string) error {
	ctx = c.authCtx(ctx, accessToken)
	_, err := c.authClient.RejectDeviceApproval(ctx, &pb.RejectDeviceApprovalRequest{
		RequestId: requestID,
	})
	return cleanGRPCError(err)
}

func (c *grpcClient) GetDeviceApprovalStatus(ctx context.Context, accessToken, requestID string) (*domain.DeviceApprovalInfo, error) {
	ctx = c.authCtx(ctx, accessToken)
	res, err := c.authClient.GetDeviceApprovalStatus(ctx, &pb.GetDeviceApprovalStatusRequest{
		RequestId: requestID,
	})
	if err != nil {
		return nil, cleanGRPCError(err)
	}
	return pbDeviceApprovalToDomain(res.GetRequest()), nil
}
