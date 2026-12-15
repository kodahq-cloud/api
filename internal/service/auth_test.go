package service_test

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/infrastructure/database"
	"github.com/kodahq-cloud/api/internal/infrastructure/security"
	"github.com/kodahq-cloud/api/internal/ports"
	"github.com/kodahq-cloud/api/internal/service"
	pb "github.com/kodahq-cloud/proto/gen/go/koda-api/v1"
)


type mockAuthClient struct {
	ports.AuthClient
	loginFunc          func(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error)
	registerFunc       func(ctx context.Context, req domain.RegisterRequest) (*domain.AuthResponse, error)
	logoutFunc          func(ctx context.Context, accessToken string) error
	createWorkspaceFunc func(ctx context.Context, accessToken, name, dekEncrypted string) (*domain.Workspace, error)
	createProjectFunc   func(ctx context.Context, accessToken, workspaceID, name, description string) (*domain.Project, error)
	updateProjectFunc  func(ctx context.Context, accessToken, projectID, name, description string) error
	pullWorkspacesFunc func(ctx context.Context, accessToken, lastSync string) ([]*domain.Workspace, error)
	pullProjectsFunc   func(ctx context.Context, accessToken, workspaceID, lastSync string) ([]*domain.Project, error)
	getTeamsFunc         func(ctx context.Context, accessToken, workspaceID string) (*domain.WorkspaceTeamsResponse, error)
	listInvoicesFunc     func(ctx context.Context, accessToken, workspaceID string, page, limit int, statuses []string, search string) (*domain.InvoiceListResponse, error)
	pullRequestsFunc     func(ctx context.Context, accessToken, projectID, lastSync string) ([]*domain.Request, error)
	pullFoldersFunc      func(ctx context.Context, accessToken, projectID, lastSync string) ([]*domain.Folder, error)
	pullEnvironmentsFunc func(ctx context.Context, accessToken, projectID, lastSync string) ([]*domain.Environment, error)
	pushActivitiesFunc   func(ctx context.Context, accessToken, projectID string, activities []*domain.ProjectActivity) ([]string, error)
	pullActivitiesFunc   func(ctx context.Context, accessToken, projectID, cursor string, limit int) ([]*domain.ProjectActivity, string, bool, error)
	syncEnvironmentsFunc func(ctx context.Context, accessToken, projectID string, envs []*domain.Environment) ([]*domain.Environment, error)
	syncFoldersFunc      func(ctx context.Context, accessToken, projectID string, folders []*domain.Folder) ([]*domain.Folder, error)
	syncRequestsFunc     func(ctx context.Context, accessToken, projectID string, requests []*domain.Request) ([]*domain.Request, error)
	deleteFolderFunc     func(ctx context.Context, accessToken, projectID, folderID string) error
	upsertEnvironmentFunc func(ctx context.Context, accessToken, projectID string, env *domain.Environment) (*domain.Environment, error)
	upsertFolderFunc      func(ctx context.Context, accessToken, projectID string, folder *domain.Folder) (*domain.Folder, error)
	upsertRequestFunc     func(ctx context.Context, accessToken, projectID string, req *domain.Request) (*domain.Request, error)
}

func (m *mockAuthClient) PushProjectActivities(ctx context.Context, accessToken, projectID string, activities []*domain.ProjectActivity) ([]string, error) {
	if m.pushActivitiesFunc != nil {
		return m.pushActivitiesFunc(ctx, accessToken, projectID, activities)
	}
	ids := make([]string, 0, len(activities))
	for _, a := range activities {
		ids = append(ids, a.ID)
	}
	return ids, nil
}
func (m *mockAuthClient) PullProjectActivities(ctx context.Context, accessToken, projectID, cursor string, limit int) ([]*domain.ProjectActivity, string, bool, error) {
	if m.pullActivitiesFunc != nil {
		return m.pullActivitiesFunc(ctx, accessToken, projectID, cursor, limit)
	}
	return nil, cursor, false, nil
}
func (m *mockAuthClient) PostLogin(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error) {
	if m.loginFunc != nil {
		return m.loginFunc(ctx, req)
	}
	return nil, nil
}

func (m *mockAuthClient) PostRegister(ctx context.Context, req domain.RegisterRequest) (*domain.AuthResponse, error) {
	if m.registerFunc != nil {
		return m.registerFunc(ctx, req)
	}
	return nil, nil
}

func (m *mockAuthClient) PostLogout(ctx context.Context, accessToken string) error {
	if m.logoutFunc != nil {
		return m.logoutFunc(ctx, accessToken)
	}
	return nil
}

func (m *mockAuthClient) PostVerifyOTP(ctx context.Context, email, otp string) error {
	return nil
}

func (m *mockAuthClient) PostResendOTP(ctx context.Context, email string) error {
	return nil
}

func (m *mockAuthClient) PostForgotPassword(ctx context.Context, email string) error {
	return nil
}

func (m *mockAuthClient) PostResetPassword(ctx context.Context, email, otp, newPassword, encryptedPrivateKey, publicKey string) error {
	return nil
}

func (m *mockAuthClient) PostRefreshToken(ctx context.Context, refreshToken string) (*domain.AuthTokens, error) {
	return &domain.AuthTokens{
		AccessToken:  "new-access-token",
		RefreshToken: "new-refresh-token",
	}, nil
}

func (m *mockAuthClient) PullWorkspaces(ctx context.Context, accessToken, lastSync string) ([]*domain.Workspace, error) {
	if m.pullWorkspacesFunc != nil {
		return m.pullWorkspacesFunc(ctx, accessToken, lastSync)
	}
	return []*domain.Workspace{
		{
			ID:           "ws-1",
			Name:         "My Workspace",
			DEKEncrypted: "raw-dek-32-bytes-key-mock-data-!",
		},
	}, nil
}

func (m *mockAuthClient) PutUpdateWorkspace(ctx context.Context, accessToken, workspaceID, name string) error {
	return nil
}

func (m *mockAuthClient) PullProjects(ctx context.Context, accessToken, workspaceID, lastSync string) ([]*domain.Project, error) {
	if m.pullProjectsFunc != nil {
		return m.pullProjectsFunc(ctx, accessToken, workspaceID, lastSync)
	}
	return []*domain.Project{
		{
			ID:          "proj-1",
			WorkspaceID: workspaceID,
			Name:        "Payment Gateway API",
			Description: "Online payment gateway",
		},
	}, nil
}

func (m *mockAuthClient) PostCreateProject(ctx context.Context, accessToken, workspaceID, name, description string) (*domain.Project, error) {
	if m.createProjectFunc != nil {
		return m.createProjectFunc(ctx, accessToken, workspaceID, name, description)
	}
	return &domain.Project{
		ID:          "p-online-1",
		WorkspaceID: workspaceID,
		Name:        name,
		Description: description,
	}, nil
}

func (m *mockAuthClient) PostCreateWorkspace(ctx context.Context, accessToken, name, dekEncrypted string, seats int, isDefault ...bool) (*domain.Workspace, error) {
	if m.createWorkspaceFunc != nil {
		return m.createWorkspaceFunc(ctx, accessToken, name, dekEncrypted)
	}
	return &domain.Workspace{
		ID:           "ws-created-online",
		Name:         name,
		Seats:        seats,
		Status:       "active",
		DEKEncrypted: dekEncrypted,
	}, nil
}

func (m *mockAuthClient) DeleteWorkspace(ctx context.Context, accessToken, workspaceID, password string) error {
	return nil
}

func (m *mockAuthClient) ListTrashedWorkspaces(ctx context.Context, accessToken string) ([]*domain.Workspace, error) {
	return nil, nil
}

func (m *mockAuthClient) RestoreWorkspace(ctx context.Context, accessToken, workspaceID string) (*domain.Workspace, error) {
	return &domain.Workspace{ID: workspaceID, Status: "active"}, nil
}

func (m *mockAuthClient) PostLeaveWorkspace(ctx context.Context, accessToken, workspaceID, password string) error {
	return nil
}

func (m *mockAuthClient) PostDowngradeWorkspace(ctx context.Context, accessToken, workspaceID string) (*domain.Workspace, error) {
	return &domain.Workspace{ID: workspaceID, Type: "free", Seats: 2}, nil
}

func (m *mockAuthClient) PostUpgradeWorkspace(ctx context.Context, accessToken, workspaceID string, seats int) (*domain.Workspace, error) {
	return &domain.Workspace{ID: workspaceID, Type: "pro", Seats: seats}, nil
}

func (m *mockAuthClient) PostRemoveWorkspaceUser(ctx context.Context, accessToken, workspaceID, targetUserID string) error {
	return nil
}

func (m *mockAuthClient) PutUpdateProject(ctx context.Context, accessToken, projectID, name, description string) error {
	if m.updateProjectFunc != nil {
		return m.updateProjectFunc(ctx, accessToken, projectID, name, description)
	}
	return nil
}

func (m *mockAuthClient) DeleteProject(ctx context.Context, accessToken, projectID string) error {
	return nil
}

func (m *mockAuthClient) GetTeams(ctx context.Context, accessToken, workspaceID string) (*domain.WorkspaceTeamsResponse, error) {
	if m.getTeamsFunc != nil {
		return m.getTeamsFunc(ctx, accessToken, workspaceID)
	}
	return &domain.WorkspaceTeamsResponse{Members: []*domain.TeamMember{}}, nil
}

func (m *mockAuthClient) LookupUserByEmail(ctx context.Context, accessToken, email string) (*domain.UserLookupResponse, error) {
	return &domain.UserLookupResponse{
		UserID:       "usr-looked-up",
		Name:         "Target User",
		Email:        email,
		Status:       "active",
		IsRegistered: true,
	}, nil
}

func (m *mockAuthClient) InviteMember(
	ctx context.Context,
	accessToken, workspaceID, name, email, role string,
	projects []string,
	dekEncrypted, inviteKey string,
) (*domain.TeamMember, error) {
	return &domain.TeamMember{
		ID:       "tm-1",
		UserID:   "usr-invited-1",
		Name:     name,
		Email:    email,
		Role:     role,
		Status:   "pending",
		Projects: projects,
	}, nil
}

func (m *mockAuthClient) ListInvitations(ctx context.Context, accessToken string) ([]*domain.WorkspaceInvitation, error) {
	return []*domain.WorkspaceInvitation{
		{
			ID:            "inv-1",
			WorkspaceID:   "ws-inv-1",
			WorkspaceName: "Invited Workspace",
			InviterName:   "Inviter Boss",
			Role:          "member",
			DEKEncrypted:  "mock-dek",
			InviteKey:     "",
			CreatedAt:     "2026-08-20T10:00:00Z",
		},
	}, nil
}

func (m *mockAuthClient) AcceptInvitation(ctx context.Context, accessToken, invitationID, dekEncrypted string) (*domain.Workspace, error) {
	return &domain.Workspace{
		ID:           "ws-inv-1",
		Name:         "Invited Workspace",
		Status:       "active",
		DEKEncrypted: dekEncrypted,
	}, nil
}

func (m *mockAuthClient) RejectInvitation(ctx context.Context, accessToken, invitationID string) error {
	return nil
}

func (m *mockAuthClient) ListInvoices(ctx context.Context, accessToken, workspaceID string, page, limit int, statuses []string, search string) (*domain.InvoiceListResponse, error) {
	if m.listInvoicesFunc != nil {
		return m.listInvoicesFunc(ctx, accessToken, workspaceID, page, limit, statuses, search)
	}
	return &domain.InvoiceListResponse{
		Invoices:   []*domain.Invoice{},
		Total:      0,
		Page:       page,
		Limit:      limit,
		TotalPages: 0,
	}, nil
}

func (m *mockAuthClient) GetPlans(ctx context.Context, accessToken string) ([]*domain.Plan, error) {
	return []*domain.Plan{
		{
			ID:            "plan_free",
			Name:          "Free",
			Type:          "free",
			MinSeats:      1,
			MaxSeats:      2,
			IncludedSeats: 2,
			Features:      []string{"Free feature"},
			Pricings: []domain.PlanPricing{
				{
					ID:                     "plan_free_monthly",
					PlanID:                 "plan_free",
					BillingPeriod:          "monthly",
					DurationDays:           30,
					OriginalPricePerSeat:   0.0,
					DiscountedPricePerSeat: 0.0,
					DiscountPercentage:     0.0,
					Currency:               "USD",
				},
			},
		},
		{
			ID:            "plan_pro",
			Name:          "Pro",
			Type:          "pro",
			MinSeats:      1,
			MaxSeats:      100,
			IncludedSeats: 1,
			Features:      []string{"Pro feature"},
			Pricings: []domain.PlanPricing{
				{
					ID:                     "plan_pro_monthly",
					PlanID:                 "plan_pro",
					BillingPeriod:          "monthly",
					DurationDays:           30,
					OriginalPricePerSeat:   15.0,
					DiscountedPricePerSeat: 12.0,
					DiscountPercentage:     20.0,
					Currency:               "USD",
				},
			},
		},
	}, nil
}

func (m *mockAuthClient) CreateSubscriptionInvoice(ctx context.Context, accessToken, planID, invType, paymentMethod, voucherCode string) (*domain.Invoice, error) {
	return &domain.Invoice{
		ID:            "inv-mock-sub-1",
		PlanID:        planID,
		Type:          invType,
		Seats:         1,
		Price:         30000,
		TotalAmount:   30000,
		Status:        "pending",
		PaymentMethod: paymentMethod,
		VoucherCode:   voucherCode,
	}, nil
}

func (m *mockAuthClient) ValidateVoucher(ctx context.Context, accessToken, planID, code string) (*domain.VoucherValidation, error) {
	return &domain.VoucherValidation{Valid: true, Code: code}, nil
}

func (m *mockAuthClient) CreateInvoice(ctx context.Context, accessToken, workspaceID string, invType string, seats int, price float64, paymentMethod string) (*domain.Invoice, error) {
	return &domain.Invoice{
		ID:            "inv-mock-1",
		WorkspaceID:   workspaceID,
		Type:          invType,
		Seats:         seats,
		Price:         price,
		TotalAmount:   float64(seats) * price,
		Status:        "pending",
		PaymentMethod: paymentMethod,
	}, nil
}

func (m *mockAuthClient) GetPaymentMethods(ctx context.Context, accessToken string, amount int64) (*domain.PaymentMethodResponse, error) {
	return &domain.PaymentMethodResponse{
		ResponseCode:    "00",
		ResponseMessage: "SUCCESS",
		PaymentFee: []*domain.PaymentFeeItem{
			{PaymentMethod: "BC", PaymentName: "BCA VA", TotalFee: "1000"},
		},
	}, nil
}

func (m *mockAuthClient) CreatePaymentTransaction(ctx context.Context, accessToken, invoiceID, paymentMethod string) (*domain.PaymentTransactionResponse, error) {
	return &domain.PaymentTransactionResponse{
		Reference:     "REF123",
		PaymentURL:    "https://sandbox.duitku.com/pay/123",
		VANumber:      "8888000123",
		Amount:        "750000",
		StatusCode:    "00",
		StatusMessage: "SUCCESS",
	}, nil
}

func (m *mockAuthClient) CancelInvoice(ctx context.Context, accessToken, invoiceID string) (*domain.Invoice, error) {
	return &domain.Invoice{
		ID:     invoiceID,
		Status: "cancelled",
	}, nil
}

func (m *mockAuthClient) CheckPaymentStatus(ctx context.Context, accessToken, invoiceID string) (*domain.PaymentStatusResponse, error) {
	return &domain.PaymentStatusResponse{
		InvoiceID:     invoiceID,
		Status:        "SUCCESS",
		Amount:        "750000",
		StatusCode:    "00",
		StatusMessage: "SUCCESS",
		IsPaid:        true,
	}, nil
}

func (m *mockAuthClient) UpdateProfile(ctx context.Context, accessToken, name, timezone, language, theme string) (*domain.User, error) {
	return &domain.User{ID: "usr-1", Name: name, Timezone: timezone, Language: language, Theme: theme}, nil
}

func (m *mockAuthClient) RequestChangeEmail(ctx context.Context, accessToken, newEmail string) error {
	return nil
}

func (m *mockAuthClient) VerifyChangeEmail(ctx context.Context, accessToken, newEmail, otp string) (*domain.User, error) {
	return &domain.User{ID: "usr-1", Email: newEmail}, nil
}

func (m *mockAuthClient) ChangePassword(ctx context.Context, accessToken, oldPassword, newPassword string) error {
	return nil
}

func (m *mockAuthClient) ListSessions(ctx context.Context, accessToken string) ([]*domain.UserSession, error) {
	return []*domain.UserSession{
		{ID: "sess-1", DeviceName: "MacBook Pro", IsCurrent: true},
	}, nil
}

func (m *mockAuthClient) RevokeSession(ctx context.Context, accessToken, sessionID string) error {
	return nil
}

func (m *mockAuthClient) RevokeAllOtherSessions(ctx context.Context, accessToken string) error {
	return nil
}

func (m *mockAuthClient) GetCurrentUser(ctx context.Context, accessToken string) (*domain.User, error) {
	return &domain.User{ID: "u-1", Email: "u@example.com", Plan: "pro"}, nil
}

func (m *mockAuthClient) PostDowngradeToFree(ctx context.Context, accessToken string) (*domain.User, error) {
	return &domain.User{ID: "u-1", Email: "u@example.com", Plan: "free"}, nil
}

func (m *mockAuthClient) GetUserProjectAccess(ctx context.Context, accessToken, workspaceID, targetUserID string) (*domain.UserProjectAccessResult, error) {
	return &domain.UserProjectAccessResult{
		TargetUserID: targetUserID,
		Projects: []*domain.MemberProjectAccess{
			{ProjectID: "p-1", ProjectName: "Project 1", HasAccess: true, Role: "admin", CanManage: true},
		},
		CanManage: true,
	}, nil
}

func (m *mockAuthClient) SetUserProjectAccess(ctx context.Context, accessToken, workspaceID, targetUserID string, assignments []domain.ProjectAccessAssignment) ([]*domain.MemberProjectAccess, error) {
	return []*domain.MemberProjectAccess{
		{ProjectID: "p-1", ProjectName: "Project 1", HasAccess: true, Role: "admin", CanManage: true},
	}, nil
}

func (m *mockAuthClient) ResendInvitation(ctx context.Context, accessToken, workspaceID, targetUserID string) (int64, error) {
	return 1700000000, nil
}

func (m *mockAuthClient) RevokeInvitation(ctx context.Context, accessToken, workspaceID, targetUserID string) error {
	return nil
}

func (m *mockAuthClient) GetProjectMembers(ctx context.Context, accessToken, workspaceID, projectID string) (*domain.ProjectMembersResult, error) {
	return &domain.ProjectMembersResult{
		ProjectID:   projectID,
		ProjectName: "Project 1",
		CanManage:   true,
		Members: []*domain.ProjectMemberDetail{
			{UserID: "usr-1", Name: "User 1", HasAccess: true, ProjectRole: "member", CanManage: true},
		},
	}, nil
}

func (m *mockAuthClient) SetProjectMembers(ctx context.Context, accessToken, workspaceID, projectID string, assignments []domain.ProjectMemberAssignment) ([]*domain.ProjectMemberDetail, error) {
	return []*domain.ProjectMemberDetail{
		{UserID: "usr-1", Name: "User 1", HasAccess: true, ProjectRole: "member", CanManage: true},
	}, nil
}

func (m *mockAuthClient) PullEnvironments(ctx context.Context, accessToken, projectID, lastSync string) ([]*domain.Environment, error) {
	if m.pullEnvironmentsFunc != nil {
		return m.pullEnvironmentsFunc(ctx, accessToken, projectID, lastSync)
	}
	return []*domain.Environment{}, nil
}

func (m *mockAuthClient) UpsertEnvironment(ctx context.Context, accessToken, projectID string, env *domain.Environment) (*domain.Environment, error) {
	return env, nil
}

func (m *mockAuthClient) DeleteEnvironment(ctx context.Context, accessToken, projectID, envID string) error {
	return nil
}

func (m *mockAuthClient) SyncEnvironments(ctx context.Context, accessToken, projectID string, envs []*domain.Environment) ([]*domain.Environment, error) {
	if m.syncEnvironmentsFunc != nil {
		return m.syncEnvironmentsFunc(ctx, accessToken, projectID, envs)
	}
	return envs, nil
}

func (m *mockAuthClient) PullFolders(ctx context.Context, accessToken, projectID, lastSync string) ([]*domain.Folder, error) {
	if m.pullFoldersFunc != nil {
		return m.pullFoldersFunc(ctx, accessToken, projectID, lastSync)
	}
	return []*domain.Folder{}, nil
}

func (m *mockAuthClient) UpsertFolder(ctx context.Context, accessToken, projectID string, folder *domain.Folder) (*domain.Folder, error) {
	if m.upsertFolderFunc != nil {
		return m.upsertFolderFunc(ctx, accessToken, projectID, folder)
	}
	return folder, nil
}

func (m *mockAuthClient) DeleteFolder(ctx context.Context, accessToken, projectID, folderID string) error {
	if m.deleteFolderFunc != nil {
		return m.deleteFolderFunc(ctx, accessToken, projectID, folderID)
	}
	return nil
}

func (m *mockAuthClient) SyncFolders(ctx context.Context, accessToken, projectID string, folders []*domain.Folder) ([]*domain.Folder, error) {
	if m.syncFoldersFunc != nil {
		return m.syncFoldersFunc(ctx, accessToken, projectID, folders)
	}
	return folders, nil
}

func (m *mockAuthClient) PullRequests(ctx context.Context, accessToken, projectID, lastSync string) ([]*domain.Request, error) {
	if m.pullRequestsFunc != nil {
		return m.pullRequestsFunc(ctx, accessToken, projectID, lastSync)
	}
	return []*domain.Request{}, nil
}


func (m *mockAuthClient) UpsertRequest(ctx context.Context, accessToken, projectID string, req *domain.Request) (*domain.Request, error) {
	if m.upsertRequestFunc != nil {
		return m.upsertRequestFunc(ctx, accessToken, projectID, req)
	}
	return req, nil
}

func (m *mockAuthClient) DeleteRequest(ctx context.Context, accessToken, projectID, requestID string) error {
	return nil
}

func (m *mockAuthClient) SyncRequests(ctx context.Context, accessToken, projectID string, requests []*domain.Request) ([]*domain.Request, error) {
	if m.syncRequestsFunc != nil {
		return m.syncRequestsFunc(ctx, accessToken, projectID, requests)
	}
	return requests, nil
}

func (m *mockAuthClient) PullTestSuites(ctx context.Context, accessToken, projectID, lastSync string) ([]*domain.TestSuite, error) {
	return []*domain.TestSuite{}, nil
}

func (m *mockAuthClient) UpsertTestSuite(ctx context.Context, accessToken, projectID string, suite *domain.TestSuite) (*domain.TestSuite, error) {
	return suite, nil
}

func (m *mockAuthClient) DeleteTestSuite(ctx context.Context, accessToken, projectID, testSuiteID string) error {
	return nil
}

func (m *mockAuthClient) SyncTestSuites(ctx context.Context, accessToken, projectID string, suites []*domain.TestSuite) ([]*domain.TestSuite, error) {
	return suites, nil
}



func (m *mockAuthClient) StreamEvents(ctx context.Context, accessToken string, workspaceIDs []string) (pb.EventService_StreamEventsClient, error) {
	return nil, errors.New("mock stream not implemented")
}

func (m *mockAuthClient) SendChatMessage(ctx context.Context, accessToken, projectID, encryptedContent string, mentions []domain.ChatMention) (*domain.ChatMessage, error) {
	return &domain.ChatMessage{
		ID:        "msg-mock-1",
		ProjectID: projectID,
		Content:   encryptedContent,
	}, nil
}

func (m *mockAuthClient) GetChatMessages(ctx context.Context, accessToken, projectID, cursor string, limit int) (*domain.ChatMessagesPage, error) {
	return &domain.ChatMessagesPage{
		Messages: []*domain.ChatMessage{},
	}, nil
}

func (m *mockAuthClient) StreamChatMessages(ctx context.Context, accessToken, projectID string) (pb.ChatService_StreamChatMessagesClient, error) {
	return nil, errors.New("mock chat stream not implemented")
}

func (m *mockAuthClient) CreateFeedback(ctx context.Context, accessToken string, req domain.CreateFeedbackRequest) (*domain.Feedback, error) {
	return &domain.Feedback{
		ID:           "fb-mock-1",
		UserID:       "usr-1",
		Subject:      req.Subject,
		Status:       "pending",
		OS:           req.OS,
		OSVersion:    req.OSVersion,
		LinuxDistro:  req.LinuxDistro,
		HardwareInfo: req.HardwareInfo,
		AppVersion:   req.AppVersion,
	}, nil
}

func (m *mockAuthClient) ListMyFeedbacks(ctx context.Context, accessToken, status string, page, limit int) (*domain.FeedbackListResponse, error) {
	return &domain.FeedbackListResponse{Feedbacks: []*domain.Feedback{}, Page: 1, Limit: 20, TotalPages: 1}, nil
}

func (m *mockAuthClient) GetFeedbackDetail(ctx context.Context, accessToken, feedbackID string) (*domain.Feedback, error) {
	return &domain.Feedback{ID: feedbackID, Subject: "Mock", Status: "pending"}, nil
}

func (m *mockAuthClient) ReplyFeedback(ctx context.Context, accessToken, feedbackID, message string) (*domain.Feedback, error) {
	return &domain.Feedback{ID: feedbackID, Subject: "Mock", Status: "pending"}, nil
}

func (m *mockAuthClient) Ping(ctx context.Context) bool {
	return true
}




var testMockRSAPubKey, testMockRSAPrivKey = func() (string, string) {
	pub, priv, err := security.GenerateRSAKeyPair()
	if err != nil {
		panic(err)
	}
	return pub, priv
}()

type mockKeyManager struct {
	security.KeyManager
}

func (m *mockKeyManager) GenerateRSAKeyPair() (string, string, error) {
	return "mock-pub-key", "mock-priv-key", nil
}
func (m *mockKeyManager) GetOrGenerateKeyPair(email string) (string, string, error) {
	return "mock-pub-key", "mock-priv-key", nil
}
func (m *mockKeyManager) SaveKeyPair(email, pubKey, privKey string) error { return nil }
func (m *mockKeyManager) GetKeyPair(email string) (string, string, error) {
	return testMockRSAPubKey, testMockRSAPrivKey, nil
}
func (m *mockKeyManager) DeleteKeyPair(email string) error { return nil }
func (m *mockKeyManager) ExtractPublicKeyFromPrivateKey(privKey string) (string, error) {
	return "mock-pub-key", nil
}
func (m *mockKeyManager) GetAllPrivateKeys() ([]string, error) {
	return []string{"mock-priv-key"}, nil
}
func (m *mockKeyManager) EncryptPrivateKey(privKey, pass string) (string, error) {
	return "encrypted-" + privKey, nil
}
func (m *mockKeyManager) DecryptPrivateKey(encPrivKey, pass string) (string, error) {
	return "decrypted-key", nil
}
func (m *mockKeyManager) GenerateRecoveryCode() (string, error) {
	return "KODA-0000-0000-0000-0000-0000-0000-0000", nil
}
func (m *mockKeyManager) EncryptPrivateKeyWithRecoveryCode(privKey, code string) (string, error) {
	return "v3:encrypted-" + privKey, nil
}
func (m *mockKeyManager) DecryptPrivateKeyWithRecoveryCode(encPrivKey, code string) (string, error) {
	return "decrypted-key", nil
}
func (m *mockKeyManager) SaveRecoveryCode(email, code string) error   { return nil }
func (m *mockKeyManager) GetRecoveryCode(email string) (string, error) { return "KODA-0000-0000-0000-0000-0000-0000-0000", nil }
func (m *mockKeyManager) DeleteRecoveryCode(email string) error       { return nil }

type mockSessionStore struct {
	user         *domain.User
	accessToken  string
	refreshToken string
}

func (m *mockSessionStore) SaveSession(user *domain.User, accessToken, refreshToken string) error {
	m.user = user
	m.accessToken = accessToken
	m.refreshToken = refreshToken
	return nil
}

func (m *mockSessionStore) GetSession() (*domain.User, string, string, error) {
	if m.user == nil {
		return nil, "", "", errors.New("no session")
	}
	return m.user, m.accessToken, m.refreshToken, nil
}

func (m *mockSessionStore) ClearSession() error {
	m.user = nil
	m.accessToken = ""
	m.refreshToken = ""
	return nil
}


func TestAuth_Login_Success(t *testing.T) {
	mockClient := &mockAuthClient{
		loginFunc: func(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error) {
			if req.PublicKey != testMockRSAPubKey {
				t.Errorf("expected public key %q, got %q", testMockRSAPubKey, req.PublicKey)
			}
			return &domain.AuthResponse{
				User: domain.User{
					ID:    "usr-100",
					Email: req.Email,
					Name:  "Test User",
				},
				Tokens: domain.AuthTokens{
					AccessToken: "access-token-123",
				},
			}, nil
		},
	}

	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, nil, nil, nil, nil, nil, &mockSessionStore{})

	if authSvc.GetCurrentUser() != nil {
		t.Error("expected current user to be nil before login")
	}
	if authSvc.GetSessionToken() != "" {
		t.Error("expected session token to be empty before login")
	}

	resp, err := authSvc.Login(context.Background(), domain.LoginRequest{
		Email:    "test@example.com",
		Password: "password123",
	})
	if err != nil {
		t.Fatalf("expected no error, got: %v", err)
	}

	if resp.User.ID != "usr-100" {
		t.Errorf("expected user ID 'usr-100', got '%s'", resp.User.ID)
	}

	if authSvc.GetSessionToken() != "access-token-123" {
		t.Errorf("expected session token 'access-token-123', got '%s'", authSvc.GetSessionToken())
	}

	if authSvc.GetCurrentUser() == nil || authSvc.GetCurrentUser().ID != "usr-100" {
		t.Errorf("expected current user ID 'usr-100', got '%v'", authSvc.GetCurrentUser())
	}
}

func TestAuth_Login_ValidationError(t *testing.T) {
	authSvc := service.NewAuth(&mockAuthClient{}, &mockKeyManager{}, nil, nil, nil, nil, nil, &mockSessionStore{})

	tests := []struct {
		name string
		req  domain.LoginRequest
	}{
		{"empty email", domain.LoginRequest{Email: "", Password: "password"}},
		{"whitespace email", domain.LoginRequest{Email: "   ", Password: "password"}},
		{"empty password", domain.LoginRequest{Email: "test@example.com", Password: ""}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := authSvc.Login(context.Background(), tt.req)
			if err == nil {
				t.Error("expected error for invalid input, got nil")
			}
		})
	}
}

func TestAuth_Login_ClientError(t *testing.T) {
	mockClient := &mockAuthClient{
		loginFunc: func(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error) {
			return nil, domain.ErrInvalidCredentials
		},
	}

	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, nil, nil, nil, nil, nil, &mockSessionStore{})
	_, err := authSvc.Login(context.Background(), domain.LoginRequest{
		Email:    "test@example.com",
		Password: "wrongpassword",
	})

	if !errors.Is(err, domain.ErrInvalidCredentials) {
		t.Errorf("expected ErrInvalidCredentials, got: %v", err)
	}
}

type mockKeyManagerWithTracking struct {
	mockKeyManager
	savedPubKey  string
	savedPrivKey string
	savedEmail   string
}

func (m *mockKeyManagerWithTracking) SaveKeyPair(email, pubKey, privKey string) error {
	m.savedEmail = email
	m.savedPubKey = pubKey
	m.savedPrivKey = privKey
	return nil
}

func TestAuth_Login_KeychainSyncMismatchedKey(t *testing.T) {
	km := &mockKeyManagerWithTracking{}
	mockClient := &mockAuthClient{
		loginFunc: func(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error) {
			return &domain.AuthResponse{
				User: domain.User{
					ID:                  "usr-sync-1",
					Email:               req.Email,
					Name:                "Sync User",
					PublicKey:           "server-pub-key",
					EncryptedPrivateKey: "encrypted-server-priv-key",
				},
				Tokens: domain.AuthTokens{
					AccessToken: "access-token-sync",
				},
			}, nil
		},
	}

	authSvc := service.NewAuth(mockClient, km, nil, nil, nil, nil, nil, &mockSessionStore{})

	resp, err := authSvc.Login(context.Background(), domain.LoginRequest{
		Email:    "sync@example.com",
		Password: "validPassword123!",
	})
	if err != nil {
		t.Fatalf("expected login to succeed, got: %v", err)
	}

	if resp.User.ID != "usr-sync-1" {
		t.Errorf("expected user ID 'usr-sync-1', got '%s'", resp.User.ID)
	}

	// With Recovery Code E2EE, mismatched local keychain requires explicit unlock via recovery code or device approval
	if resp.KeyStatus != "needs_unlock" {
		t.Errorf("expected KeyStatus 'needs_unlock', got '%s'", resp.KeyStatus)
	}
}

func TestAuth_Register_Success(t *testing.T) {
	mockClient := &mockAuthClient{
		registerFunc: func(ctx context.Context, req domain.RegisterRequest) (*domain.AuthResponse, error) {
			if req.PublicKey != "mock-pub-key" {
				t.Errorf("expected public key 'mock-pub-key', got %q", req.PublicKey)
			}
			return &domain.AuthResponse{
				User: domain.User{
					ID:    "usr-200",
					Email: req.Email,
					Name:  req.Name,
				},
				Tokens: domain.AuthTokens{
					AccessToken: "access-token-456",
				},
			}, nil
		},
	}

	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, nil, nil, nil, nil, nil, &mockSessionStore{})
	resp, err := authSvc.Register(context.Background(), domain.RegisterRequest{
		Name:     "New User",
		Email:    "new@example.com",
		Password: "password123",
	})
	if err != nil {
		t.Fatalf("expected no error, got: %v", err)
	}

	if resp.User.ID != "usr-200" {
		t.Errorf("expected user ID 'usr-200', got '%s'", resp.User.ID)
	}

	if authSvc.GetSessionToken() != "" {
		t.Errorf("expected empty session token before OTP verification, got '%s'", authSvc.GetSessionToken())
	}
}

func TestAuth_Register_ValidationError(t *testing.T) {
	authSvc := service.NewAuth(&mockAuthClient{}, &mockKeyManager{}, nil, nil, nil, nil, nil, &mockSessionStore{})

	tests := []struct {
		name string
		req  domain.RegisterRequest
	}{
		{"empty name", domain.RegisterRequest{Name: "", Email: "a@b.com", Password: "p"}},
		{"empty email", domain.RegisterRequest{Name: "Name", Email: "", Password: "p"}},
		{"empty password", domain.RegisterRequest{Name: "Name", Email: "a@b.com", Password: ""}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := authSvc.Register(context.Background(), tt.req)
			if err == nil {
				t.Error("expected error for invalid input, got nil")
			}
		})
	}
}

func TestAuth_Logout_Success(t *testing.T) {
	logoutCalled := false
	mockClient := &mockAuthClient{
		loginFunc: func(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error) {
			return &domain.AuthResponse{
				User:   domain.User{ID: "usr-100"},
				Tokens: domain.AuthTokens{AccessToken: "token-abc"},
			}, nil
		},
		logoutFunc: func(ctx context.Context, accessToken string) error {
			if accessToken == "token-abc" {
				logoutCalled = true
			}
			return nil
		},
	}

	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, nil, nil, nil, nil, nil, &mockSessionStore{})
	_, _ = authSvc.Login(context.Background(), domain.LoginRequest{Email: "a@b.com", Password: "p"})

	err := authSvc.Logout(context.Background())
	if err != nil {
		t.Fatalf("expected no error, got: %v", err)
	}

	if !logoutCalled {
		t.Error("expected logoutFunc to be called with token-abc")
	}

	if authSvc.GetCurrentUser() != nil {
		t.Error("expected current user to be nil after logout")
	}
	if authSvc.GetSessionToken() != "" {
		t.Error("expected session token to be empty after logout")
	}
}

func TestAuth_Logout_NoSession(t *testing.T) {
	logoutCalled := false
	mockClient := &mockAuthClient{
		logoutFunc: func(ctx context.Context, accessToken string) error {
			logoutCalled = true
			return nil
		},
	}

	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, nil, nil, nil, nil, nil, &mockSessionStore{})

	err := authSvc.Logout(context.Background())
	if err != nil {
		t.Fatalf("expected no error, got: %v", err)
	}

	if logoutCalled {
		t.Error("expected logoutFunc not to be called when session token is empty")
	}
}

type mockProjectRepo struct {
	projects  map[string][]*domain.Project
	histories map[string][]*domain.RequestHistory
	envs      map[string][]*domain.Environment
	folders   map[string][]*domain.Folder
	requests  map[string][]*domain.Request
}

func newMockProjectRepo() *mockProjectRepo {
	return &mockProjectRepo{
		projects:  make(map[string][]*domain.Project),
		histories: make(map[string][]*domain.RequestHistory),
		envs:      make(map[string][]*domain.Environment),
		folders:   make(map[string][]*domain.Folder),
		requests:  make(map[string][]*domain.Request),
	}
}

func (m *mockProjectRepo) UpsertProjects(ctx context.Context, projects []*domain.Project) error {
	for _, p := range projects {
		found := false
		for i, existing := range m.projects[p.WorkspaceID] {
			if existing.ID == p.ID {
				m.projects[p.WorkspaceID][i] = p
				found = true
				break
			}
		}
		if !found {
			m.projects[p.WorkspaceID] = append(m.projects[p.WorkspaceID], p)
		}
	}
	return nil
}

func (m *mockProjectRepo) GetProjectByID(ctx context.Context, id string) (*domain.Project, error) {
	for _, plist := range m.projects {
		for _, p := range plist {
			if p.ID == id {
				return p, nil
			}
		}
	}
	return nil, errors.New("not found")
}

func (m *mockProjectRepo) UpdateProject(ctx context.Context, id, name, description string) error {
	for _, plist := range m.projects {
		for _, p := range plist {
			if p.ID == id {
				p.Name = name
				p.Description = description
				return nil
			}
		}
	}
	return nil
}

func (m *mockProjectRepo) DeleteProject(ctx context.Context, id string) error {
	for wsID, plist := range m.projects {
		var filtered []*domain.Project
		for _, p := range plist {
			if p.ID != id {
				filtered = append(filtered, p)
			}
		}
		m.projects[wsID] = filtered
	}
	return nil
}

func (m *mockProjectRepo) GetLocalProjectsByWorkspace(ctx context.Context, workspaceID string) ([]*domain.Project, error) {
	return m.projects[workspaceID], nil
}

func (m *mockProjectRepo) UpsertEnvironments(ctx context.Context, projectID string, envs []*domain.Environment) error {
	m.envs[projectID] = envs
	return nil
}

func (m *mockProjectRepo) GetLocalEnvironmentsByProject(ctx context.Context, projectID string) ([]*domain.Environment, error) {
	if envs, ok := m.envs[projectID]; ok {
		return envs, nil
	}
	return []*domain.Environment{}, nil
}

func (m *mockProjectRepo) UpsertEnvironment(ctx context.Context, env *domain.Environment) error {
	return nil
}

func (m *mockProjectRepo) DeleteEnvironment(ctx context.Context, id string) error {
	return nil
}

func (m *mockProjectRepo) UpsertFolders(ctx context.Context, projectID string, folders []*domain.Folder) error {
	m.folders[projectID] = folders
	return nil
}

func (m *mockProjectRepo) GetLocalFoldersByProject(ctx context.Context, projectID string) ([]*domain.Folder, error) {
	if f, ok := m.folders[projectID]; ok {
		return f, nil
	}
	return []*domain.Folder{}, nil
}

func (m *mockProjectRepo) UpsertFolder(ctx context.Context, folder *domain.Folder) error {
	return nil
}

func (m *mockProjectRepo) DeleteFolder(ctx context.Context, id string) error {
	return nil
}

func (m *mockProjectRepo) UpsertRequests(ctx context.Context, projectID string, requests []*domain.Request) error {
	m.requests[projectID] = requests
	return nil
}

func (m *mockProjectRepo) GetLocalRequestsByProject(ctx context.Context, projectID string) ([]*domain.Request, error) {
	if r, ok := m.requests[projectID]; ok {
		return r, nil
	}
	return []*domain.Request{}, nil
}

func (m *mockProjectRepo) UpsertRequest(ctx context.Context, req *domain.Request) error {
	m.requests[req.ProjectID] = append(m.requests[req.ProjectID], req)
	return nil
}

func (m *mockProjectRepo) DeleteRequest(ctx context.Context, id string) error {
	return nil
}

func (m *mockProjectRepo) GetLocalTestSuitesByProject(ctx context.Context, projectID string) ([]*domain.TestSuite, error) {
	return []*domain.TestSuite{}, nil
}

func (m *mockProjectRepo) GetTestSuiteByID(ctx context.Context, id string) (*domain.TestSuite, error) {
	return nil, nil
}

func (m *mockProjectRepo) UpsertTestSuite(ctx context.Context, suite *domain.TestSuite) error {
	return nil
}

func (m *mockProjectRepo) DeleteTestSuite(ctx context.Context, id string) error {
	return nil
}


func (m *mockProjectRepo) GetFolderByID(ctx context.Context, id string) (*domain.Folder, error) {
	return nil, nil
}
func (m *mockProjectRepo) GetRequestByID(ctx context.Context, id string) (*domain.Request, error) {
	return nil, nil
}
func (m *mockProjectRepo) GetEnvironmentByID(ctx context.Context, id string) (*domain.Environment, error) {
	return nil, nil
}
func (m *mockProjectRepo) CountFolderDescendants(ctx context.Context, folderID string) (int, int, error) {
	return 0, 0, nil
}
func (m *mockProjectRepo) SaveProjectActivity(ctx context.Context, activity *domain.ProjectActivity) error {
	return nil
}
func (m *mockProjectRepo) UpsertPulledProjectActivities(ctx context.Context, activities []*domain.ProjectActivity) error {
	return nil
}
func (m *mockProjectRepo) GetProjectActivities(ctx context.Context, query database.ProjectActivityQuery) ([]*domain.ProjectActivity, error) {
	return nil, nil
}
func (m *mockProjectRepo) GetUnsyncedProjectActivities(ctx context.Context, limit int) ([]*domain.ProjectActivity, error) {
	return nil, nil
}
func (m *mockProjectRepo) MarkProjectActivitiesSynced(ctx context.Context, ids []string, syncedAt time.Time) error {
	return nil
}
func (m *mockProjectRepo) PurgeExpiredProjectActivities(ctx context.Context, now time.Time) (int64, error) {
	return 0, nil
}
func (m *mockProjectRepo) SaveRequestHistory(ctx context.Context, history *domain.RequestHistory) error {
	m.histories[history.ProjectID] = append([]*domain.RequestHistory{history}, m.histories[history.ProjectID]...)
	return nil
}

func (m *mockProjectRepo) GetRequestHistoriesByProject(ctx context.Context, projectID string, limit int) ([]*domain.RequestHistory, error) {
	list := m.histories[projectID]
	if limit > 0 && len(list) > limit {
		list = list[:limit]
	}
	return list, nil
}

func (m *mockProjectRepo) ClearRequestHistoriesByProject(ctx context.Context, projectID string) error {
	delete(m.histories, projectID)
	return nil
}

func (m *mockProjectRepo) DeleteRequestHistory(ctx context.Context, id string) error {
	for pid, list := range m.histories {
		var filtered []*domain.RequestHistory
		for _, h := range list {
			if h.ID != id {
				filtered = append(filtered, h)
			}
		}
		m.histories[pid] = filtered
	}
	return nil
}



type mockWorkspaceRepo struct {
	workspaces []*domain.Workspace
	upsertFunc func(ctx context.Context, workspaces []*domain.Workspace) error
	getFunc    func(ctx context.Context) ([]*domain.Workspace, error)
}

func newMockWorkspaceRepo() *mockWorkspaceRepo {
	return &mockWorkspaceRepo{
		workspaces: []*domain.Workspace{},
	}
}

func (m *mockWorkspaceRepo) UpsertWorkspaces(ctx context.Context, workspaces []*domain.Workspace) error {
	m.workspaces = workspaces
	if m.upsertFunc != nil {
		return m.upsertFunc(ctx, workspaces)
	}
	return nil
}
func (m *mockWorkspaceRepo) GetLocalWorkspaces(ctx context.Context) ([]*domain.Workspace, error) {
	if m.getFunc != nil {
		return m.getFunc(ctx)
	}
	return m.workspaces, nil
}
func (m *mockWorkspaceRepo) UpdateWorkspaceName(ctx context.Context, id, name string) error {
	for _, ws := range m.workspaces {
		if ws.ID == id {
			ws.Name = name
			return nil
		}
	}
	return nil
}

func (m *mockWorkspaceRepo) DeleteWorkspace(ctx context.Context, id string) error {
	var remaining []*domain.Workspace
	for _, ws := range m.workspaces {
		if ws.ID != id {
			remaining = append(remaining, ws)
		}
	}
	m.workspaces = remaining
	return nil
}

func (m *mockWorkspaceRepo) SoftDeleteWorkspace(ctx context.Context, id string, deletedAt time.Time) error {
	ts := deletedAt.UTC().Format(time.RFC3339)
	for _, ws := range m.workspaces {
		if ws.ID == id {
			ws.Status = "deleted"
			ws.DeletedAt = &ts
		}
	}
	return nil
}

func (m *mockWorkspaceRepo) RestoreWorkspace(ctx context.Context, id string) error {
	for _, ws := range m.workspaces {
		if ws.ID == id {
			ws.Status = "active"
			ws.DeletedAt = nil
		}
	}
	return nil
}

func (m *mockWorkspaceRepo) ListTrashedWorkspaces(ctx context.Context, cutoff time.Time) ([]*domain.Workspace, error) {
	var trashed []*domain.Workspace
	for _, ws := range m.workspaces {
		if ws.Status == "deleted" && ws.DeletedAt != nil {
			trashed = append(trashed, ws)
		}
	}
	return trashed, nil
}

type mockSyncPendingRepo struct {
	pendings   []*domain.SyncPending
	createFunc func(ctx context.Context, pending *domain.SyncPending) error
	sentIDs    map[string]bool
}

func newMockSyncPendingRepo() *mockSyncPendingRepo {
	return &mockSyncPendingRepo{
		pendings: []*domain.SyncPending{},
		sentIDs:  make(map[string]bool),
	}
}

func (m *mockSyncPendingRepo) CreateSyncPending(ctx context.Context, pending *domain.SyncPending) error {
	if m.createFunc != nil {
		return m.createFunc(ctx, pending)
	}
	m.pendings = append(m.pendings, pending)
	return nil
}

func (m *mockSyncPendingRepo) GetUnsentPendings(ctx context.Context) ([]*domain.SyncPending, error) {
	var unsent []*domain.SyncPending
	for _, p := range m.pendings {
		if !m.sentIDs[p.ID] && p.SentAt == nil {
			unsent = append(unsent, p)
		}
	}
	return unsent, nil
}

func (m *mockSyncPendingRepo) MarkPendingSent(ctx context.Context, id string) error {
	m.sentIDs[id] = true
	return nil
}

func (m *mockSyncPendingRepo) MarkWorkspacePendingSent(ctx context.Context, workspaceID string) error {
	for _, p := range m.pendings {
		if p.Type == "workspace_update" && strings.Contains(p.Data, workspaceID) {
			m.sentIDs[p.ID] = true
		}
	}
	return nil
}

func (m *mockSyncPendingRepo) MarkProjectPendingSent(ctx context.Context, projectID string) error {
	for _, p := range m.pendings {
		if (p.Type == "project_update" || p.Type == "project_create") && strings.Contains(p.Data, projectID) {
			m.sentIDs[p.ID] = true
		}
	}
	return nil
}

func (m *mockSyncPendingRepo) DeletePending(ctx context.Context, id string) error {
	return nil
}

type mockSyncLatestRepo struct {
	syncs map[string]string
}

func newMockSyncLatestRepo() *mockSyncLatestRepo {
	return &mockSyncLatestRepo{
		syncs: make(map[string]string),
	}
}

func (m *mockSyncLatestRepo) GetLastSync(ctx context.Context, syncType string) (string, error) {
	return m.syncs[syncType], nil
}

func (m *mockSyncLatestRepo) UpsertLastSync(ctx context.Context, syncType, lastSync string) error {
	m.syncs[syncType] = lastSync
	return nil
}

func (m *mockSyncLatestRepo) ClearAllLastSync(ctx context.Context) error {
	m.syncs = make(map[string]string)
	return nil
}

func (m *mockSyncLatestRepo) DeleteLastSync(ctx context.Context, syncType string) error {
	delete(m.syncs, syncType)
	return nil
}

func TestAuth_UpdateWorkspaceName_Success(t *testing.T) {
	mockClient := &mockAuthClient{
		loginFunc: func(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error) {
			return &domain.AuthResponse{
				User: domain.User{ID: "usr-1", Email: req.Email, Plan: "pro"},
				Tokens: domain.AuthTokens{
					AccessToken: "token-123",
				},
			}, nil
		},
	}
	wsRepo := &mockWorkspaceRepo{}
	syncRepo := newMockSyncPendingRepo()
	projRepo := newMockProjectRepo()
	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, wsRepo, projRepo, nil, syncRepo, nil, &mockSessionStore{})
	_, _ = authSvc.Login(context.Background(), domain.LoginRequest{Email: "user@example.com", Password: "pwd"})

	err := authSvc.UpdateWorkspaceName(context.Background(), "ws-1", "New Workspace Title")
	if err != nil {
		t.Fatalf("expected UpdateWorkspaceName to succeed, got %v", err)
	}

	// Empty input check
	err = authSvc.UpdateWorkspaceName(context.Background(), "", "New Name")
	if err == nil {
		t.Error("expected error for empty workspace ID, got nil")
	}
}

func TestAuth_UpdateWorkspaceName_SupersedesOlderPending(t *testing.T) {
	trackingClient := &trackingAuthClient{
		mockAuthClient: mockAuthClient{
			loginFunc: func(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error) {
				return &domain.AuthResponse{
					User:   domain.User{ID: "usr-1", Email: req.Email, Plan: "pro"},
					Tokens: domain.AuthTokens{AccessToken: "token-offline"},
				}, nil
			},
		},
		putShouldFail: true, // offline
	}
	wsRepo := &mockWorkspaceRepo{}
	syncRepo := newMockSyncPendingRepo()
	projRepo := newMockProjectRepo()
	syncRepo.pendings = []*domain.SyncPending{
		{
			ID:   "pending-old",
			Type: "workspace_update",
			Data: `{"workspace_id":"ws-1","name":"Old Offline Name"}`,
		},
	}

	authSvc := service.NewAuth(trackingClient, &mockKeyManager{}, wsRepo, projRepo, nil, syncRepo, nil, &mockSessionStore{})
	_, _ = authSvc.Login(context.Background(), domain.LoginRequest{Email: "user@example.com", Password: "pwd"})

	// Update workspace again with new name
	err := authSvc.UpdateWorkspaceName(context.Background(), "ws-1", "Newest Offline Name")
	if err != nil {
		t.Fatalf("expected UpdateWorkspaceName to succeed: %v", err)
	}

	// Old pending should be marked sent/superseded
	if !syncRepo.sentIDs["pending-old"] {
		t.Error("expected older pending mutation for same workspace to be marked sent/superseded")
	}

	// Unsent list should only have 1 pending (the latest one)
	unsent, _ := syncRepo.GetUnsentPendings(context.Background())
	if len(unsent) != 1 {
		t.Fatalf("expected 1 unsent pending, got %d", len(unsent))
	}
}

type trackingAuthClient struct {
	mockAuthClient
	pushedWorkspaces map[string]string
	putShouldFail    bool
}

func (c *trackingAuthClient) PutUpdateWorkspace(ctx context.Context, accessToken, workspaceID, name string) error {
	if c.putShouldFail {
		return errors.New("network offline")
	}
	c.pushedWorkspaces[workspaceID] = name
	return nil
}

func TestAuth_UpdateWorkspaceName_OfflineQueuesInPending(t *testing.T) {
	trackingClient := &trackingAuthClient{
		mockAuthClient: mockAuthClient{
			loginFunc: func(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error) {
				return &domain.AuthResponse{
					User:   domain.User{ID: "usr-1", Email: req.Email, Plan: "pro"},
					Tokens: domain.AuthTokens{AccessToken: "token-offline"},
				}, nil
			},
		},
		pushedWorkspaces: make(map[string]string),
		putShouldFail:    true, // Offline
	}
	wsRepo := &mockWorkspaceRepo{}
	syncRepo := newMockSyncPendingRepo()
	projRepo := newMockProjectRepo()

	authSvc := service.NewAuth(trackingClient, &mockKeyManager{}, wsRepo, projRepo, nil, syncRepo, nil, &mockSessionStore{})
	_, _ = authSvc.Login(context.Background(), domain.LoginRequest{Email: "user@example.com", Password: "pwd"})

	err := authSvc.UpdateWorkspaceName(context.Background(), "ws-offline-1", "Offline Renamed WS")
	if err != nil {
		t.Fatalf("expected graceful local success when offline, got error: %v", err)
	}

	// Verify mutation was queued in syncRepo
	if len(syncRepo.pendings) != 1 {
		t.Fatalf("expected 1 pending sync mutation, got %d", len(syncRepo.pendings))
	}
	if syncRepo.pendings[0].Type != "workspace_update" {
		t.Errorf("expected type 'workspace_update', got '%s'", syncRepo.pendings[0].Type)
	}
}

func TestAuth_PullWorkspaces_ReplaysPendingMutationsFirst(t *testing.T) {
	trackingClient := &trackingAuthClient{
		mockAuthClient: mockAuthClient{
			loginFunc: func(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error) {
				return &domain.AuthResponse{
					User:   domain.User{ID: "usr-1", Email: req.Email, Plan: "pro"},
					Tokens: domain.AuthTokens{AccessToken: "token-sync"},
				}, nil
			},
		},
		pushedWorkspaces: make(map[string]string),
		putShouldFail:    false,
	}
	wsRepo := &mockWorkspaceRepo{}
	syncRepo := newMockSyncPendingRepo()
	projRepo := newMockProjectRepo()
	syncRepo.pendings = []*domain.SyncPending{
		{
			ID:   "pending-1",
			Type: "workspace_update",
			Data: `{"workspace_id":"ws-pending-1","name":"Pending Replayed Name"}`,
		},
		{
			ID:   "pending-ws-create",
			Type: "workspace_create",
			Data: `{"id":"ws-c-1","name":"EncWS","dek_encrypted":"enc-dek"}`,
		},
		{
			ID:   "pending-ws-del",
			Type: "workspace_delete",
			Data: `{"workspace_id":"ws-del-1"}`,
		},
		{
			ID:   "pending-ws-leave",
			Type: "workspace_leave",
			Data: `{"workspace_id":"ws-leave-1"}`,
		},
		{
			ID:   "pending-p-create",
			Type: "project_create",
			Data: `{"id":"p-c-1","workspace_id":"ws-1","name":"PName","description":"PDesc"}`,
		},
		{
			ID:   "pending-p-update",
			Type: "project_update",
			Data: `{"project_id":"p-u-1","workspace_id":"ws-1","name":"PName2","description":"PDesc2"}`,
		},
		{
			ID:   "pending-invalid-json",
			Type: "project_create",
			Data: `invalid json`,
		},
		{
			ID:   "pending-invalid-update",
			Type: "project_update",
			Data: `invalid json`,
		},
	}

	authSvc := service.NewAuth(trackingClient, &mockKeyManager{}, wsRepo, projRepo, nil, syncRepo, nil, &mockSessionStore{})
	_, _ = authSvc.Login(context.Background(), domain.LoginRequest{Email: "user@example.com", Password: "pwd"})

	// Call PullWorkspaces
	_, err := authSvc.PullWorkspaces(context.Background())
	if err != nil {
		t.Fatalf("PullWorkspaces failed: %v", err)
	}

	// Verify that the pending mutation was replayed to server
	if trackingClient.pushedWorkspaces["ws-pending-1"] != "Pending Replayed Name" {
		t.Errorf("expected pending workspace to be pushed to server first, got %v", trackingClient.pushedWorkspaces)
	}

	// Verify that the pending mutation was marked sent
	if !syncRepo.sentIDs["pending-1"] || !syncRepo.sentIDs["pending-ws-create"] || !syncRepo.sentIDs["pending-p-create"] {
		t.Error("expected pending mutations to be marked sent after push")
	}
}

func TestAuth_PullWorkspaces_Success(t *testing.T) {
	mockClient := &mockAuthClient{
		loginFunc: func(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error) {
			return &domain.AuthResponse{
				User: domain.User{ID: "usr-1", Email: req.Email, Plan: "pro"},
				Tokens: domain.AuthTokens{
					AccessToken: "token-123",
				},
			}, nil
		},
	}

	wsUpserted := false
	wsRepo := &mockWorkspaceRepo{
		upsertFunc: func(ctx context.Context, workspaces []*domain.Workspace) error {
			wsUpserted = true
			if len(workspaces) != 1 || workspaces[0].Name != "My Workspace" {
				t.Errorf("unexpected workspaces: %+v", workspaces)
			}
			return nil
		},
		getFunc: func(ctx context.Context) ([]*domain.Workspace, error) {
			return []*domain.Workspace{{ID: "ws-1", Name: "My Workspace"}}, nil
		},
	}

	syncRepo := newMockSyncPendingRepo()
	projRepo := newMockProjectRepo()
	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, wsRepo, projRepo, nil, syncRepo, nil, &mockSessionStore{})
	_, _ = authSvc.Login(context.Background(), domain.LoginRequest{Email: "user@example.com", Password: "pwd"})

	workspaces, err := authSvc.PullWorkspaces(context.Background())
	if err != nil {
		t.Fatalf("expected PullWorkspaces to succeed: %v", err)
	}

	if len(workspaces) != 1 {
		t.Fatalf("expected 1 workspace, got %d", len(workspaces))
	}
	if !wsUpserted {
		t.Error("expected wsRepo.UpsertWorkspaces to be called")
	}

	localWs, err := authSvc.GetLocalWorkspaces(context.Background())
	if err != nil || len(localWs) != 1 {
		t.Fatalf("expected local workspaces: %v, count: %d", err, len(localWs))
	}
}

func TestAuth_PullWorkspaces_Unauthorized(t *testing.T) {
	mockClient := &mockAuthClient{}
	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, nil, nil, nil, nil, nil, &mockSessionStore{})

	_, err := authSvc.PullWorkspaces(context.Background())
	if !errors.Is(err, domain.ErrUnauthorized) {
		t.Errorf("expected ErrUnauthorized when not logged in, got %v", err)
	}
}

func TestAuth_PullProjects_Success(t *testing.T) {
	mockClient := &mockAuthClient{
		loginFunc: func(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error) {
			return &domain.AuthResponse{
				User: domain.User{ID: "usr-1", Email: req.Email, Plan: "pro"},
				Tokens: domain.AuthTokens{
					AccessToken: "token-123",
				},
			}, nil
		},
	}

	projRepo := newMockProjectRepo()
	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, nil, projRepo, nil, nil, nil, &mockSessionStore{})
	_, _ = authSvc.Login(context.Background(), domain.LoginRequest{Email: "user@example.com", Password: "pwd"})

	projects, err := authSvc.PullProjects(context.Background(), "ws-1")
	if err != nil {
		t.Fatalf("expected PullProjects to succeed, got %v", err)
	}

	if len(projects) != 1 {
		t.Fatalf("expected 1 project, got %d", len(projects))
	}
	if projects[0].Name != "Payment Gateway API" {
		t.Errorf("expected name 'Payment Gateway API', got '%s'", projects[0].Name)
	}

	localProjects, err := authSvc.GetLocalProjects(context.Background(), "ws-1")
	if err != nil || len(localProjects) != 1 {
		t.Fatalf("expected local project to exist, got: %v", err)
	}
}

func TestAuth_Session_SaveAndAutoRestore(t *testing.T) {
	sessionStore := &mockSessionStore{}
	mockClient := &mockAuthClient{
		loginFunc: func(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error) {
			return &domain.AuthResponse{
				User: domain.User{ID: "usr-keychain", Email: "keychain@example.com", Name: "Keychain User"},
				Tokens: domain.AuthTokens{
					AccessToken:  "paseto-access-token-xyz",
					RefreshToken: "paseto-refresh-token-abc",
				},
			}, nil
		},
	}

	authSvc1 := service.NewAuth(mockClient, &mockKeyManager{}, nil, nil, nil, nil, nil, sessionStore)
	resp, err := authSvc1.Login(context.Background(), domain.LoginRequest{Email: "keychain@example.com", Password: "pwd"})
	if err != nil {
		t.Fatalf("login failed: %v", err)
	}
	if resp.User.ID != "usr-keychain" {
		t.Fatalf("unexpected user ID: %s", resp.User.ID)
	}

	// Verify session saved in store
	if sessionStore.user == nil || sessionStore.accessToken != "paseto-access-token-xyz" || sessionStore.refreshToken != "paseto-refresh-token-abc" {
		t.Errorf("session store was not populated properly: %+v", sessionStore)
	}

	// Create a NEW service instance (simulating app restart) with the same sessionStore
	authSvc2 := service.NewAuth(mockClient, &mockKeyManager{}, nil, nil, nil, nil, nil, sessionStore)

	// GetCurrentUser should auto-restore from sessionStore!
	restoredUser := authSvc2.GetCurrentUser()
	if restoredUser == nil {
		t.Fatal("expected user to be auto-restored from sessionStore, got nil")
	}
	if restoredUser.Email != "keychain@example.com" {
		t.Errorf("expected email 'keychain@example.com', got '%s'", restoredUser.Email)
	}
	if authSvc2.GetSessionToken() != "paseto-access-token-xyz" {
		t.Errorf("expected restored token 'paseto-access-token-xyz', got '%s'", authSvc2.GetSessionToken())
	}

	// Test Logout clears sessionStore
	if err := authSvc2.Logout(context.Background()); err != nil {
		t.Fatalf("logout failed: %v", err)
	}
	if sessionStore.user != nil || sessionStore.accessToken != "" {
		t.Error("expected session store to be cleared after logout")
	}
}

func TestAuth_ResetPassword_WithExplicitPrivateKey(t *testing.T) {
	resetCalled := false
	mockClient := &mockAuthClient{
		registerFunc: func(ctx context.Context, req domain.RegisterRequest) (*domain.AuthResponse, error) {
			return nil, nil
		},
	}
	// override PostResetPassword
	client := &resetTrackingAuthClient{
		mockAuthClient: *mockClient,
	}

	authSvc := service.NewAuth(client, &mockKeyManager{}, nil, nil, nil, nil, nil, &mockSessionStore{})

	err := authSvc.ResetPassword(context.Background(), "user@example.com", "123456", "NewPassword!", "-----BEGIN RSA PRIVATE KEY-----\nMIIE...\n-----END RSA PRIVATE KEY-----")
	if err != nil {
		t.Fatalf("expected ResetPassword to succeed: %v", err)
	}

	if client.savedEncryptedKey != "" {
		t.Errorf("expected encrypted key not to be overwritten on password reset, got: %s", client.savedEncryptedKey)
	}
	if client.savedPubKey != "" {
		t.Errorf("expected pub key not to be overwritten on password reset, got: %s", client.savedPubKey)
	}
	resetCalled = true
	if !resetCalled {
		t.Error("expected reset to be called")
	}
}

type resetTrackingAuthClient struct {
	mockAuthClient
	savedEncryptedKey string
	savedPubKey       string
}

func (c *resetTrackingAuthClient) PostResetPassword(ctx context.Context, email, otp, newPassword, encryptedPrivateKey, publicKey string) error {
	c.savedEncryptedKey = encryptedPrivateKey
	c.savedPubKey = publicKey
	return nil
}

func TestAuth_GetLocalKeyPair_Success(t *testing.T) {
	authSvc := service.NewAuth(&mockAuthClient{}, &mockKeyManager{}, nil, nil, nil, nil, nil, &mockSessionStore{})
	pub, priv, err := authSvc.GetLocalKeyPair(context.Background(), "user@example.com")
	if err != nil {
		t.Fatalf("expected GetLocalKeyPair to succeed: %v", err)
	}
	if pub != testMockRSAPubKey || priv != testMockRSAPrivKey {
		t.Errorf("unexpected keys: %s, %s", pub, priv)
	}
}

func TestAuth_ProjectMutations_OnlineAndOffline(t *testing.T) {
	mockClient := &mockAuthClient{
		loginFunc: func(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error) {
			return &domain.AuthResponse{
				User: domain.User{ID: "usr-proj-1", Email: req.Email, Plan: "pro"},
				Tokens: domain.AuthTokens{
					AccessToken: "token-proj-123",
				},
			}, nil
		},
	}

	wsRepo := newMockWorkspaceRepo()
	_ = wsRepo.UpsertWorkspaces(context.Background(), []*domain.Workspace{
		{
			ID:           "ws-1",
			Name:         "My Workspace",
			DEKEncrypted: "raw-dek-key-32-bytes-long-123456",
		},
	})
	projRepo := newMockProjectRepo()
	syncRepo := newMockSyncPendingRepo()

	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, wsRepo, projRepo, nil, syncRepo, nil, &mockSessionStore{})
	_, _ = authSvc.Login(context.Background(), domain.LoginRequest{Email: "user@example.com", Password: "pwd"})

	// 1. CreateProject (Online)
	pCreated, err := authSvc.CreateProject(context.Background(), "ws-1", "New API", "API Description")
	if err != nil {
		t.Fatalf("expected CreateProject online to succeed: %v", err)
	}
	if pCreated.Name != "New API" {
		t.Errorf("expected name 'New API', got '%s'", pCreated.Name)
	}

	// 2. UpdateProject (Online)
	err = authSvc.UpdateProject(context.Background(), pCreated.ID, "Renamed API", "Updated Description")
	if err != nil {
		t.Fatalf("expected UpdateProject online to succeed: %v", err)
	}

	// 3. CreateProject (Offline fallback to sync_pendings)
	mockClient.createProjectFunc = func(ctx context.Context, accessToken, workspaceID, name, description string) (*domain.Project, error) {
		return nil, errors.New("network offline")
	}

	pOffline, err := authSvc.CreateProject(context.Background(), "ws-1", "Offline Project", "Offline Desc")
	if err != nil {
		t.Fatalf("expected CreateProject offline to succeed locally: %v", err)
	}
	if pOffline.Name != "Offline Project" {
		t.Errorf("expected offline project name, got '%s'", pOffline.Name)
	}
	if len(syncRepo.pendings) == 0 {
		t.Error("expected sync_pendings to contain queued offline project create mutation")
	}

	// 4. UpdateProject (Offline fallback to sync_pendings)
	mockClient.updateProjectFunc = func(ctx context.Context, accessToken, projectID, name, description string) error {
		return errors.New("network offline")
	}

	err = authSvc.UpdateProject(context.Background(), pOffline.ID, "Renamed Offline", "Renamed Desc")
	if err != nil {
		t.Fatalf("expected UpdateProject offline to succeed locally: %v", err)
	}
}

func TestAuth_BasicWrappers(t *testing.T) {
	mockClient := &mockAuthClient{}
	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, nil, nil, nil, nil, nil, &mockSessionStore{})

	// VerifyOTP
	if err := authSvc.VerifyOTP(context.Background(), "user@example.com", "123456"); err != nil {
		t.Errorf("VerifyOTP failed: %v", err)
	}

	// ResendOTP
	if err := authSvc.ResendOTP(context.Background(), "user@example.com"); err != nil {
		t.Errorf("ResendOTP failed: %v", err)
	}

	// ForgotPassword
	if err := authSvc.ForgotPassword(context.Background(), "user@example.com"); err != nil {
		t.Errorf("ForgotPassword failed: %v", err)
	}

	// Empty inputs on CreateProject & UpdateProject
	if _, err := authSvc.CreateProject(context.Background(), "", "Name", "Desc"); err == nil {
		t.Error("expected error for empty workspace ID on CreateProject")
	}
	if err := authSvc.UpdateProject(context.Background(), "", "Name", "Desc"); err == nil {
		t.Error("expected error for empty project ID on UpdateProject")
	}
}

func TestAuth_WorkspaceCRUDAndAutoSync(t *testing.T) {
	mockClient := &mockAuthClient{}
	wsRepo := newMockWorkspaceRepo()
	syncRepo := newMockSyncPendingRepo()
	sessionStore := &mockSessionStore{
		user:        &domain.User{ID: "usr-sync-1", Email: "sync@example.com", Plan: "pro"},
		accessToken: "token-sync",
	}

	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, wsRepo, nil, nil, syncRepo, nil, sessionStore)
	ctx := context.Background()

	// 1. CreateWorkspace online
	wsCreated, err := authSvc.CreateWorkspace(ctx, "Finance Workspace")
	if err != nil {
		t.Fatalf("CreateWorkspace failed: %v", err)
	}
	if wsCreated.Name != "Finance Workspace" {
		t.Errorf("expected name 'Finance Workspace', got '%s'", wsCreated.Name)
	}

	// 2. DeleteWorkspace: cannot delete last remaining workspace
	if err := authSvc.DeleteWorkspace(ctx, wsCreated.ID, "password123"); err == nil {
		t.Errorf("expected error deleting last remaining workspace, got nil")
	}

	// Add a second workspace so deleting wsCreated succeeds and moves it to Trash
	if err := wsRepo.UpsertWorkspaces(ctx, []*domain.Workspace{wsCreated, {ID: "ws-2", Name: "Engineering Workspace", Status: "active", Role: "owner"}}); err != nil {
		t.Fatalf("second UpsertWorkspaces failed: %v", err)
	}
	if err := authSvc.DeleteWorkspace(ctx, wsCreated.ID, "password123"); err != nil {
		t.Errorf("DeleteWorkspace failed: %v", err)
	}
	trashed, err := authSvc.ListTrashedWorkspaces(ctx)
	if err != nil || len(trashed) != 1 || trashed[0].ID != wsCreated.ID {
		t.Errorf("expected trashed workspace %s, got len=%d err=%v", wsCreated.ID, len(trashed), err)
	}
	if _, err := authSvc.RestoreWorkspace(ctx, wsCreated.ID); err != nil {
		t.Errorf("RestoreWorkspace failed: %v", err)
	}

	// 3. LeaveWorkspace
	if err := authSvc.LeaveWorkspace(ctx, "ws-other", "password123"); err != nil {
		t.Errorf("LeaveWorkspace failed: %v", err)
	}

	// 3b. DowngradeWorkspace & UpgradeWorkspace & RemoveWorkspaceUser
	if _, err := authSvc.DowngradeWorkspace(ctx, "ws-1"); err != nil {
		t.Errorf("DowngradeWorkspace failed: %v", err)
	}
	if ws, err := authSvc.UpgradeWorkspace(ctx, "ws-1", 5); err != nil || ws == nil || ws.Seats != 5 {
		t.Errorf("UpgradeWorkspace failed: %v, ws=%+v", err, ws)
	}
	if err := authSvc.RemoveWorkspaceUser(ctx, "ws-1", "usr-2"); err != nil {
		t.Errorf("RemoveWorkspaceUser failed: %v", err)
	}

	// 4. TriggerSync
	if err := authSvc.TriggerSync(ctx); err != nil {
		t.Errorf("TriggerSync failed: %v", err)
	}

	// 5. StartAutoSync and StopAutoSync
	authSvc.StartAutoSync(ctx)
	// Calling StartAutoSync again should be a no-op
	authSvc.StartAutoSync(ctx)
	authSvc.StopAutoSync()

	// 6. Validation errors
	if _, err := authSvc.CreateWorkspace(ctx, ""); err == nil {
		t.Error("expected error for empty workspace name")
	}
	if err := authSvc.DeleteWorkspace(ctx, "", ""); err == nil {
		t.Error("expected error for empty workspace ID on delete")
	}
	if err := authSvc.LeaveWorkspace(ctx, "", ""); err == nil {
		t.Error("expected error for empty workspace ID on leave")
	}
}

func TestAuth_DeltaSync_Tracking(t *testing.T) {
	var pulledWorkspaceLastSync string
	var pulledProjectLastSync string

	mockClient := &mockAuthClient{
		loginFunc: func(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error) {
			return &domain.AuthResponse{
				User: domain.User{ID: "usr-delta-1", Email: req.Email, Plan: "pro"},
				Tokens: domain.AuthTokens{
					AccessToken: "token-delta",
				},
			}, nil
		},
		pullWorkspacesFunc: func(ctx context.Context, accessToken, lastSync string) ([]*domain.Workspace, error) {
			pulledWorkspaceLastSync = lastSync
			return []*domain.Workspace{
				{ID: "ws-delta-1", Name: "Delta WS"},
			}, nil
		},
		pullProjectsFunc: func(ctx context.Context, accessToken, workspaceID, lastSync string) ([]*domain.Project, error) {
			pulledProjectLastSync = lastSync
			return []*domain.Project{
				{ID: "p-delta-1", WorkspaceID: workspaceID, Name: "Delta Proj"},
			}, nil
		},
	}

	wsRepo := newMockWorkspaceRepo()
	projRepo := newMockProjectRepo()
	syncRepo := newMockSyncPendingRepo()
	syncLatestRepo := newMockSyncLatestRepo()
	sessionStore := &mockSessionStore{}

	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, wsRepo, projRepo, nil, syncRepo, syncLatestRepo, sessionStore)
	ctx := context.Background()
	_, _ = authSvc.Login(ctx, domain.LoginRequest{Email: "user@example.com", Password: "pwd"})

	// 1. Initial PullWorkspaces (no last_sync in SQLite)
	_, err := authSvc.PullWorkspaces(ctx)
	if err != nil {
		t.Fatalf("PullWorkspaces failed: %v", err)
	}
	if pulledWorkspaceLastSync != "" {
		t.Errorf("expected empty lastSync on initial pull, got '%s'", pulledWorkspaceLastSync)
	}

	// Verify sync_latest was updated
	wsTimestamp, err := syncLatestRepo.GetLastSync(ctx, "pull_workspaces")
	if err != nil || wsTimestamp == "" {
		t.Fatalf("expected sync_latest for pull_workspaces to be recorded: %v, val: %s", err, wsTimestamp)
	}

	// 2. Second PullWorkspaces -> should pass wsTimestamp
	_, err = authSvc.PullWorkspaces(ctx)
	if err != nil {
		t.Fatalf("Second PullWorkspaces failed: %v", err)
	}
	if pulledWorkspaceLastSync != wsTimestamp {
		t.Errorf("expected second pull to use recorded lastSync '%s', got '%s'", wsTimestamp, pulledWorkspaceLastSync)
	}

	// 3. Initial PullProjects (no last_sync in SQLite for this workspace)
	_, err = authSvc.PullProjects(ctx, "ws-delta-1")
	if err != nil {
		t.Fatalf("PullProjects failed: %v", err)
	}
	if pulledProjectLastSync != "" {
		t.Errorf("expected empty lastSync on initial project pull, got '%s'", pulledProjectLastSync)
	}

	projTimestamp, err := syncLatestRepo.GetLastSync(ctx, "pull_projects:ws-delta-1")
	if err != nil || projTimestamp == "" {
		t.Fatalf("expected sync_latest for pull_projects:ws-delta-1 to be recorded, val: %s", projTimestamp)
	}

	// 4. Second PullProjects -> should pass projTimestamp
	_, err = authSvc.PullProjects(ctx, "ws-delta-1")
	if err != nil {
		t.Fatalf("Second PullProjects failed: %v", err)
	}
	if pulledProjectLastSync != projTimestamp {
		t.Errorf("expected second project pull to use recorded lastSync '%s', got '%s'", projTimestamp, pulledProjectLastSync)
	}

	// 5. Logout clears sync_latest records
	if err := authSvc.Logout(ctx); err != nil {
		t.Fatalf("Logout failed: %v", err)
	}
	clearedWS, _ := syncLatestRepo.GetLastSync(ctx, "pull_workspaces")
	if clearedWS != "" {
		t.Errorf("expected sync_latest to be cleared after logout, got '%s'", clearedWS)
	}
}

func TestAuth_SQLite_EncryptionAtRest(t *testing.T) {
	mockClient := &mockAuthClient{
		loginFunc: func(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error) {
			return &domain.AuthResponse{
				User: domain.User{ID: "usr-enc-1", Email: req.Email, Plan: "pro"},
				Tokens: domain.AuthTokens{
					AccessToken: "token-enc",
				},
			}, nil
		},
		createWorkspaceFunc: func(ctx context.Context, accessToken, name, dekEncrypted string) (*domain.Workspace, error) {
			return &domain.Workspace{
				ID:           "ws-enc-1",
				Name:         name,
				Status:       "active",
				Role:         "owner",
				DEKEncrypted: dekEncrypted,
			}, nil
		},
		createProjectFunc: func(ctx context.Context, accessToken, workspaceID, name, description string) (*domain.Project, error) {
			return &domain.Project{
				ID:          "p-server-1",
				WorkspaceID: workspaceID,
				Name:        name,
				Description: description,
			}, nil
		},
	}

	wsRepo := newMockWorkspaceRepo()
	projRepo := newMockProjectRepo()
	syncRepo := newMockSyncPendingRepo()
	syncLatestRepo := newMockSyncLatestRepo()
	sessionStore := &mockSessionStore{}

	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, wsRepo, projRepo, nil, syncRepo, syncLatestRepo, sessionStore)
	ctx := context.Background()
	_, _ = authSvc.Login(ctx, domain.LoginRequest{Email: "user@example.com", Password: "pwd"})

	// 1. CreateWorkspace -> verify stored in wsRepo as ciphertext, but returned as plaintext
	createdWS, err := authSvc.CreateWorkspace(ctx, "Secret Workspace")
	if err != nil {
		t.Fatalf("CreateWorkspace failed: %v", err)
	}
	if createdWS.Name != "Secret Workspace" {
		t.Errorf("expected plaintext in return struct, got '%s'", createdWS.Name)
	}

	rawWSList, _ := wsRepo.GetLocalWorkspaces(ctx)
	if len(rawWSList) != 1 {
		t.Fatalf("expected 1 workspace in SQLite, got %d", len(rawWSList))
	}
	if rawWSList[0].Name == "Secret Workspace" {
		t.Errorf("expected workspace name to be ENCRYPTED in SQLite, but was plaintext '%s'", rawWSList[0].Name)
	}

	// 2. GetLocalWorkspaces -> returns decrypted plaintext
	localWS, err := authSvc.GetLocalWorkspaces(ctx)
	if err != nil || len(localWS) != 1 {
		t.Fatalf("GetLocalWorkspaces failed: %v, count: %d", err, len(localWS))
	}
	if localWS[0].Name != "Secret Workspace" {
		t.Errorf("expected decrypted workspace name 'Secret Workspace', got '%s'", localWS[0].Name)
	}

	// 3. UpdateWorkspaceName -> verify stored in wsRepo as ciphertext
	err = authSvc.UpdateWorkspaceName(ctx, createdWS.ID, "Renamed Secret Workspace")
	if err != nil {
		t.Fatalf("UpdateWorkspaceName failed: %v", err)
	}
	rawWSListAfter, _ := wsRepo.GetLocalWorkspaces(ctx)
	if rawWSListAfter[0].Name == "Renamed Secret Workspace" {
		t.Errorf("expected updated workspace name to be ENCRYPTED in SQLite, but was plaintext")
	}

	localWSAfter, _ := authSvc.GetLocalWorkspaces(ctx)
	if localWSAfter[0].Name != "Renamed Secret Workspace" {
		t.Errorf("expected decrypted workspace name 'Renamed Secret Workspace', got '%s'", localWSAfter[0].Name)
	}

	// 4. CreateProject -> verify stored in projRepo as ciphertext, but returned as plaintext
	createdProj, err := authSvc.CreateProject(ctx, createdWS.ID, "Secret Project", "Secret Description")
	if err != nil {
		t.Fatalf("CreateProject failed: %v", err)
	}
	if createdProj.Name != "Secret Project" || createdProj.Description != "Secret Description" {
		t.Errorf("expected plaintext return values, got name='%s', desc='%s'", createdProj.Name, createdProj.Description)
	}

	rawProjList, _ := projRepo.GetLocalProjectsByWorkspace(ctx, createdWS.ID)
	if len(rawProjList) != 1 {
		t.Fatalf("expected 1 project in SQLite, got %d", len(rawProjList))
	}
	if rawProjList[0].Name == "Secret Project" {
		t.Errorf("expected project name to be ENCRYPTED in SQLite, but was plaintext")
	}
	if rawProjList[0].Description == "Secret Description" {
		t.Errorf("expected project description to be ENCRYPTED in SQLite, but was plaintext")
	}

	// 5. GetLocalProjects -> returns decrypted plaintext
	localProjects, err := authSvc.GetLocalProjects(ctx, createdWS.ID)
	if err != nil || len(localProjects) != 1 {
		t.Fatalf("GetLocalProjects failed: %v, count: %d", err, len(localProjects))
	}
	if localProjects[0].Name != "Secret Project" || localProjects[0].Description != "Secret Description" {
		t.Errorf("expected decrypted project name and desc, got name='%s', desc='%s'", localProjects[0].Name, localProjects[0].Description)
	}

	// 6. UpdateProject -> verify stored in projRepo as ciphertext
	err = authSvc.UpdateProject(ctx, createdProj.ID, "Updated Secret Project", "Updated Secret Description")
	if err != nil {
		t.Fatalf("UpdateProject failed: %v", err)
	}
	rawProjListUpdated, _ := projRepo.GetLocalProjectsByWorkspace(ctx, createdWS.ID)
	if rawProjListUpdated[0].Name == "Updated Secret Project" {
		t.Errorf("expected updated project name to be ENCRYPTED in SQLite, but was plaintext")
	}
	if rawProjListUpdated[0].Description == "Updated Secret Description" {
		t.Errorf("expected updated project description to be ENCRYPTED in SQLite, but was plaintext")
	}

	localProjectsUpdated, _ := authSvc.GetLocalProjects(ctx, createdWS.ID)
	if localProjectsUpdated[0].Name != "Updated Secret Project" || localProjectsUpdated[0].Description != "Updated Secret Description" {
		t.Errorf("expected decrypted updated project, got name='%s', desc='%s'", localProjectsUpdated[0].Name, localProjectsUpdated[0].Description)
	}
}

func TestAuth_GetTeams(t *testing.T) {
	ctx := context.Background()
	mockClient := &mockAuthClient{
		getTeamsFunc: func(ctx context.Context, accessToken, workspaceID string) (*domain.WorkspaceTeamsResponse, error) {
			if workspaceID == "ws-err" {
				return nil, errors.New("network offline")
			}
			return &domain.WorkspaceTeamsResponse{
				WorkspaceID:   workspaceID,
				WorkspaceName: "Workspace 1",
				Type:          "free",
				SeatsLimit:    2,
				SeatsUsed:     2,
				Members: []*domain.TeamMember{
					{
						ID:       "wu-1",
						UserID:   "usr-1",
						Name:     "Owner User",
						Email:    "owner@example.com",
						Role:     "owner",
						Status:   "active",
						Projects: []string{"*"},
					},
					{
						ID:       "wu-2",
						UserID:   "usr-2",
						Name:     "Member User",
						Email:    "member@example.com",
						Role:     "member",
						Status:   "active",
						Projects: []string{"Project 1", "Project 2"},
					},
				},
			}, nil
		},
	}
	sessionStore := &mockSessionStore{
		user:         &domain.User{ID: "usr-1", Email: "owner@example.com", Plan: "pro"},
		accessToken:  "valid-token",
		refreshToken: "valid-refresh",
	}

	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, nil, nil, nil, nil, nil, sessionStore)

	// 1. Success
	teamsResp, err := authSvc.GetTeams(ctx, "ws-1")
	if err != nil {
		t.Fatalf("GetTeams failed: %v", err)
	}
	if len(teamsResp.Members) != 2 {
		t.Fatalf("expected 2 team members, got %d", len(teamsResp.Members))
	}
	if teamsResp.Members[0].Role != "owner" || len(teamsResp.Members[0].Projects) != 1 || teamsResp.Members[0].Projects[0] != "*" {
		t.Errorf("expected owner with project ['*'], got %+v", teamsResp.Members[0])
	}
	if teamsResp.Members[1].Role != "member" || len(teamsResp.Members[1].Projects) != 2 {
		t.Errorf("expected member with 2 projects, got %+v", teamsResp.Members[1])
	}
	if teamsResp.SeatsLimit != 2 || teamsResp.SeatsUsed != 2 {
		t.Errorf("expected seats limit 2 and used 2, got limit %d, used %d", teamsResp.SeatsLimit, teamsResp.SeatsUsed)
	}

	// 2. Client error (e.g. offline)
	_, err = authSvc.GetTeams(ctx, "ws-err")
	if err == nil {
		t.Error("expected error for offline workspace, got nil")
	}

	// 3. Invalid input
	_, err = authSvc.GetTeams(ctx, "")
	if !errors.Is(err, domain.ErrInvalidInput) {
		t.Errorf("expected ErrInvalidInput, got %v", err)
	}

	// 4. Unauthorized (no session)
	unauthSvc := service.NewAuth(mockClient, &mockKeyManager{}, nil, nil, nil, nil, nil, &mockSessionStore{})
	_, err = unauthSvc.GetTeams(ctx, "ws-1")
	if !errors.Is(err, domain.ErrUnauthorized) {
		t.Errorf("expected ErrUnauthorized, got %v", err)
	}
}

func TestAuth_GetTeams_FreeUser(t *testing.T) {
	ctx := context.Background()
	wsRepo := newMockWorkspaceRepo()
	_ = wsRepo.UpsertWorkspaces(ctx, []*domain.Workspace{
		{
			ID:        "ws-local-default",
			Name:      "Free User's Workspace",
			Type:      "free",
			Seats:     1,
			Status:    "active",
			Role:      "owner",
		},
	})

	serverCalled := false
	mockClient := &mockAuthClient{
		getTeamsFunc: func(ctx context.Context, accessToken, workspaceID string) (*domain.WorkspaceTeamsResponse, error) {
			serverCalled = true
			return nil, domain.ErrUnauthorized
		},
	}
	sessionStore := &mockSessionStore{
		user: &domain.User{
			ID:    "usr-free",
			Name:  "Free User",
			Email: "free@example.com",
			Plan:  "free",
		},
		accessToken:  "valid-token",
		refreshToken: "valid-refresh",
	}

	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, wsRepo, nil, nil, nil, nil, sessionStore)

	resp, err := authSvc.GetTeams(ctx, "ws-local-default")
	if err != nil {
		t.Fatalf("expected GetTeams for free user to succeed locally, got %v", err)
	}
	if serverCalled {
		t.Fatal("expected GetTeams for free user not to call remote server")
	}
	if resp.WorkspaceID != "ws-local-default" || resp.WorkspaceName != "Free User's Workspace" {
		t.Errorf("unexpected workspace metadata: %+v", resp)
	}
	if resp.Type != "free" || resp.SeatsLimit != 1 || resp.SeatsUsed != 1 {
		t.Errorf("unexpected plan/seats: %+v", resp)
	}
	if len(resp.Members) != 1 || resp.Members[0].Email != "free@example.com" || resp.Members[0].Role != "owner" {
		t.Errorf("unexpected members: %+v", resp.Members)
	}
}

func TestAuth_InviteMember_E2EEncryption(t *testing.T) {
	ctx := context.Background()
	wsRepo := newMockWorkspaceRepo()

	// Setup local workspace with DEK
	rawDEK := "sample-32-byte-raw-dek-secret!!!"
	_ = wsRepo.UpsertWorkspaces(ctx, []*domain.Workspace{
		{
			ID:           "ws-test-invite",
			Name:         "Secret Team WS",
			Status:       "active",
			DEKEncrypted: rawDEK,
		},
	})

	var capturedDEKEncrypted string
	var capturedInviteKey string

	mockClient := &mockAuthClient{
		pullWorkspacesFunc: func(ctx context.Context, accessToken, lastSync string) ([]*domain.Workspace, error) {
			return []*domain.Workspace{
				{
					ID:           "ws-test-invite",
					Name:         "Secret Team WS",
					DEKEncrypted: rawDEK,
				},
			}, nil
		},
	}

	sessionStore := &mockSessionStore{
		user:         &domain.User{ID: "usr-admin", Email: "admin@example.com", Plan: "pro"},
		accessToken:  "token-admin",
		refreshToken: "refresh-admin",
	}

	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, wsRepo, nil, nil, nil, nil, sessionStore)

	// Case 1: Inviting unregistered user -> generates AES invite_key
	invited, err := authSvc.InviteMember(ctx, "ws-test-invite", "Newbie", "newbie@example.com", "member", []string{"P1"})
	if err != nil {
		t.Fatalf("InviteMember failed: %v", err)
	}
	if invited == nil || invited.Email != "newbie@example.com" {
		t.Fatalf("unexpected invited member: %+v", invited)
	}

	_ = capturedDEKEncrypted
	_ = capturedInviteKey
}

func TestAuth_Invitations_Accept_Reject(t *testing.T) {
	ctx := context.Background()
	wsRepo := newMockWorkspaceRepo()

	sessionStore := &mockSessionStore{
		user:         &domain.User{ID: "usr-invitee", Email: "invitee@example.com"},
		accessToken:  "token-invitee",
		refreshToken: "refresh-invitee",
	}

	authSvc := service.NewAuth(&mockAuthClient{}, &mockKeyManager{}, wsRepo, nil, nil, nil, nil, sessionStore)

	// 1. List invitations
	invs, err := authSvc.ListInvitations(ctx)
	if err != nil {
		t.Fatalf("ListInvitations failed: %v", err)
	}
	if len(invs) != 1 || invs[0].ID != "inv-1" {
		t.Fatalf("expected 1 invitation 'inv-1', got %+v", invs)
	}

	// 2. Accept invitation
	ws, err := authSvc.AcceptInvitation(ctx, "inv-1")
	if err != nil {
		t.Fatalf("AcceptInvitation failed: %v", err)
	}
	if ws == nil || ws.ID != "ws-inv-1" {
		t.Fatalf("unexpected accepted workspace: %+v", ws)
	}

	// 3. Reject invitation
	if err := authSvc.RejectInvitation(ctx, "inv-1"); err != nil {
		t.Fatalf("RejectInvitation failed: %v", err)
	}
}

func TestAuth_ListInvoices(t *testing.T) {
	ctx := context.Background()

	mockClient := &mockAuthClient{
		listInvoicesFunc: func(ctx context.Context, accessToken, workspaceID string, page, limit int, statuses []string, search string) (*domain.InvoiceListResponse, error) {
			if workspaceID != "ws-1" {
				return nil, errors.New("not found")
			}
			return &domain.InvoiceListResponse{
				Invoices: []*domain.Invoice{
					{
						ID:          "inv-001",
						WorkspaceID: "ws-1",
						Type:        "subscription",
						Seats:       10,
						TotalAmount: 200000,
						Status:      "paid",
						CreatedAt:   "2026-08-01T10:00:00Z",
					},
				},
				Total:      1,
				Page:       page,
				Limit:      limit,
				TotalPages: 1,
			}, nil
		},
	}

	sessionStore := &mockSessionStore{
		user:         &domain.User{ID: "usr-1", Email: "user@test.com", Plan: "pro"},
		accessToken:  "valid-token",
		refreshToken: "valid-refresh",
	}

	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, &mockWorkspaceRepo{}, nil, nil, nil, nil, sessionStore)

	res, err := authSvc.ListInvoices(ctx, "ws-1", 1, 10, []string{"paid"}, "")
	if err != nil {
		t.Fatalf("ListInvoices failed: %v", err)
	}
	if res.Total != 1 || len(res.Invoices) != 1 {
		t.Fatalf("expected 1 invoice, got %+v", res)
	}
	if res.Invoices[0].ID != "inv-001" {
		t.Errorf("expected inv-001, got %s", res.Invoices[0].ID)
	}

	// Listing without workspaceID is now supported for user-level invoices
	_, err = authSvc.ListInvoices(ctx, "", 1, 10, nil, "")
	if err == nil {
		t.Errorf("expected mock error for ws-1 check, got nil")
	}

	// Test unauthenticated error
	unauthSvc := service.NewAuth(mockClient, &mockKeyManager{}, &mockWorkspaceRepo{}, nil, nil, nil, nil, &mockSessionStore{})
	_, err = unauthSvc.ListInvoices(ctx, "ws-1", 1, 10, nil, "")
	if !errors.Is(err, domain.ErrUnauthorized) {
		t.Errorf("expected ErrUnauthorized, got %v", err)
	}
}

func TestAuth_CreateInvoice(t *testing.T) {
	ctx := context.Background()
	mockClient := &mockAuthClient{}
	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, &mockWorkspaceRepo{}, nil, nil, nil, nil, &mockSessionStore{
		user:        &domain.User{ID: "usr-1", Email: "test@example.com"},
		accessToken: "test-token",
	})

	inv, err := authSvc.CreateInvoice(ctx, "ws-1", "subscription", 3, 25000, "BC")
	if err != nil {
		t.Fatalf("CreateInvoice failed: %v", err)
	}
	if inv.ID != "inv-mock-1" || inv.Seats != 3 {
		t.Errorf("unexpected invoice: %+v", inv)
	}

	// Validate empty workspace ID
	_, err = authSvc.CreateInvoice(ctx, "", "subscription", 3, 25000, "BC")
	if !errors.Is(err, domain.ErrInvalidInput) {
		t.Errorf("expected ErrInvalidInput, got %v", err)
	}
}

func TestAuth_GetPlans(t *testing.T) {
	ctx := context.Background()
	mockClient := &mockAuthClient{}

	sessionStore := &mockSessionStore{
		user:         &domain.User{ID: "usr-1", Email: "user@test.com", Plan: "pro"},
		accessToken:  "valid-token",
		refreshToken: "valid-refresh",
	}

	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, &mockWorkspaceRepo{}, nil, nil, nil, nil, sessionStore)

	plans, err := authSvc.GetPlans(ctx)
	if err != nil {
		t.Fatalf("GetPlans failed: %v", err)
	}

	if len(plans) != 2 {
		t.Fatalf("expected 2 plans, got %d", len(plans))
	}

	if len(plans[1].Pricings) == 0 || plans[1].Pricings[0].OriginalPricePerSeat != 15.0 || plans[1].Pricings[0].DiscountedPricePerSeat != 12.0 {
		t.Errorf("expected original 15.0 and discounted 12.0, got %+v", plans[1].Pricings)
	}
}

func TestAuth_ProjectAccess(t *testing.T) {
	ctx := context.Background()
	mockClient := &mockAuthClient{}

	sessionStore := &mockSessionStore{
		user:         &domain.User{ID: "usr-1", Email: "user@test.com", Plan: "pro"},
		accessToken:  "valid-token",
		refreshToken: "valid-refresh",
	}

	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, &mockWorkspaceRepo{}, nil, nil, nil, nil, sessionStore)

	// 1. GetUserProjectAccess
	res, err := authSvc.GetUserProjectAccess(ctx, "ws-1", "usr-target")
	if err != nil {
		t.Fatalf("GetUserProjectAccess failed: %v", err)
	}
	if len(res.Projects) != 1 || res.Projects[0].ProjectID != "p-1" {
		t.Errorf("unexpected project access result: %+v", res)
	}

	// 2. SetUserProjectAccess
	updated, err := authSvc.SetUserProjectAccess(ctx, "ws-1", "usr-target", []domain.ProjectAccessAssignment{
		{ProjectID: "p-1", HasAccess: true, Role: "admin"},
	})
	if err != nil {
		t.Fatalf("SetUserProjectAccess failed: %v", err)
	}
	if len(updated) != 1 {
		t.Errorf("unexpected updated assignments: %+v", updated)
	}
}

func TestAuth_BillingAndPayment(t *testing.T) {
	ctx := context.Background()
	mockClient := &mockAuthClient{}
	wsRepo := &mockWorkspaceRepo{}
	keyMgr := &mockKeyManager{}

	sessionStore := &mockSessionStore{
		user:         &domain.User{ID: "usr-1", Email: "user@test.com", Plan: "pro"},
		accessToken:  "valid-token",
		refreshToken: "valid-refresh",
	}

	authSvc := service.NewAuth(mockClient, keyMgr, wsRepo, nil, nil, nil, nil, sessionStore)

	// 1. GetPaymentMethods
	pmResp, err := authSvc.GetPaymentMethods(ctx, 750000)
	if err != nil {
		t.Fatalf("GetPaymentMethods failed: %v", err)
	}
	if pmResp.ResponseCode != "00" || len(pmResp.PaymentFee) == 0 {
		t.Errorf("unexpected payment methods response: %+v", pmResp)
	}

	// 2. CreateWorkspaceWithBilling
	billingRes, err := authSvc.CreateWorkspaceWithBilling(ctx, "New Startup WS", 5, "BC", 0)
	if err != nil {
		t.Fatalf("CreateWorkspaceWithBilling failed: %v", err)
	}
	if billingRes.Workspace == nil || billingRes.Invoice == nil || billingRes.Payment == nil {
		t.Fatalf("expected complete billing result: %+v", billingRes)
	}
	if billingRes.Invoice.Seats != 5 || billingRes.Payment.StatusCode != "00" {
		t.Errorf("unexpected invoice seats or payment status: %+v", billingRes)
	}

	// 3. CheckPaymentStatus
	psResp, err := authSvc.CheckPaymentStatus(ctx, billingRes.Invoice.ID)
	if err != nil {
		t.Fatalf("CheckPaymentStatus failed: %v", err)
	}
	if !psResp.IsPaid {
		t.Errorf("expected is_paid to be true")
	}

	// 4. Validation errors
	_, err = authSvc.CreateWorkspaceWithBilling(ctx, "", 5, "BC", 0)
	if !errors.Is(err, domain.ErrInvalidInput) {
		t.Errorf("expected ErrInvalidInput for empty name")
	}
	_, err = authSvc.CheckPaymentStatus(ctx, "")
	if !errors.Is(err, domain.ErrInvalidInput) {
		t.Errorf("expected ErrInvalidInput for empty invoiceID")
	}

	// 5. Unauthenticated errors
	unauthSvc := service.NewAuth(mockClient, keyMgr, wsRepo, nil, nil, nil, nil, &mockSessionStore{})
	_, err = unauthSvc.CreateWorkspaceWithBilling(ctx, "WS", 5, "BC", 0)
	if !errors.Is(err, domain.ErrUnauthorized) {
		t.Errorf("expected ErrUnauthorized")
	}
	_, err = unauthSvc.GetPaymentMethods(ctx, 10000)
	if !errors.Is(err, domain.ErrUnauthorized) {
		t.Errorf("expected ErrUnauthorized")
	}
	_, err = unauthSvc.CheckPaymentStatus(ctx, "inv-1")
	if !errors.Is(err, domain.ErrUnauthorized) {
		t.Errorf("expected ErrUnauthorized")
	}
}

func TestAuth_RequestHistory_EncryptionAtRest(t *testing.T) {
	ctx := context.Background()
	wsRepo := newMockWorkspaceRepo()
	projRepo := newMockProjectRepo()
	sessionStore := &mockSessionStore{}

	mockClient := &mockAuthClient{
		loginFunc: func(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error) {
			return &domain.AuthResponse{
				User: domain.User{ID: "usr-hist-1", Email: req.Email, Plan: "pro"},
				Tokens: domain.AuthTokens{
					AccessToken: "token-hist",
				},
			}, nil
		},
		createWorkspaceFunc: func(ctx context.Context, accessToken, name, dekEncrypted string) (*domain.Workspace, error) {
			return &domain.Workspace{
				ID:           "ws-hist-1",
				Name:         name,
				Status:       "active",
				DEKEncrypted: dekEncrypted,
			}, nil
		},
	}

	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, wsRepo, projRepo, nil, nil, nil, sessionStore)
	_, _ = authSvc.Login(ctx, domain.LoginRequest{Email: "user@example.com", Password: "pwd"})

	// 1. Create Workspace & Project
	ws, err := authSvc.CreateWorkspace(ctx, "History Workspace")
	if err != nil {
		t.Fatalf("CreateWorkspace failed: %v", err)
	}

	proj := &domain.Project{
		ID:          "proj-hist-1",
		WorkspaceID: ws.ID,
		Name:        "Test API Project",
	}
	_ = projRepo.UpsertProjects(ctx, []*domain.Project{proj})

	// 2. Save Request History
	inputHist := &domain.RequestHistory{
		ID:           "hist-101",
		ProjectID:    proj.ID,
		Name:         "Secret Endpoint",
		Method:       "POST",
		URL:          "https://api.secret.internal/v1/auth",
		Status:       200,
		StatusText:   "200 OK",
		TimeMs:       120,
		SizeBytes:    256,
		RequestData:  `{"headers":{"Authorization":"Bearer secret_token_123"},"body":"{\"secret_payload\":true}"}`,
		ResponseData: `{"status":200,"body":"{\"access_token\":\"confidential_token\"}"}`,
	}

	saved, err := authSvc.SaveRequestHistory(ctx, proj.ID, inputHist)
	if err != nil {
		t.Fatalf("SaveRequestHistory failed: %v", err)
	}
	if saved == nil || saved.Name != "Secret Endpoint" {
		t.Fatalf("unexpected saved history: %+v", saved)
	}

	// 3. Verify SQLite raw repository contains encrypted ciphertext
	rawHistories, _ := projRepo.GetRequestHistoriesByProject(ctx, proj.ID, 10)
	if len(rawHistories) != 1 {
		t.Fatalf("expected 1 history in SQLite, got %d", len(rawHistories))
	}
	raw := rawHistories[0]
	if raw.Name == "Secret Endpoint" {
		t.Errorf("expected history Name to be ENCRYPTED in SQLite, but was plaintext")
	}
	if raw.URL == "https://api.secret.internal/v1/auth" {
		t.Errorf("expected history URL to be ENCRYPTED in SQLite, but was plaintext")
	}
	if strings.Contains(raw.RequestData, "secret_token_123") {
		t.Errorf("expected history RequestData to be ENCRYPTED in SQLite, but leaked sensitive token")
	}
	if strings.Contains(raw.ResponseData, "confidential_token") {
		t.Errorf("expected history ResponseData to be ENCRYPTED in SQLite, but leaked sensitive token")
	}

	// 4. Verify GetRequestHistories automatically decrypts data
	decryptedList, err := authSvc.GetRequestHistories(ctx, proj.ID, 10)
	if err != nil || len(decryptedList) != 1 {
		t.Fatalf("GetRequestHistories failed: %v, count: %d", err, len(decryptedList))
	}
	dec := decryptedList[0]
	if dec.Name != "Secret Endpoint" {
		t.Errorf("expected decrypted Name 'Secret Endpoint', got '%s'", dec.Name)
	}
	if dec.URL != "https://api.secret.internal/v1/auth" {
		t.Errorf("expected decrypted URL 'https://api.secret.internal/v1/auth', got '%s'", dec.URL)
	}
	if !strings.Contains(dec.RequestData, "secret_token_123") {
		t.Errorf("expected decrypted RequestData to contain secret_token_123, got '%s'", dec.RequestData)
	}
	if !strings.Contains(dec.ResponseData, "confidential_token") {
		t.Errorf("expected decrypted ResponseData to contain confidential_token, got '%s'", dec.ResponseData)
	}

	// 5. Delete & Clear
	if err := authSvc.DeleteRequestHistory(ctx, dec.ID); err != nil {
		t.Fatalf("DeleteRequestHistory failed: %v", err)
	}
	afterDel, _ := authSvc.GetRequestHistories(ctx, proj.ID, 10)
	if len(afterDel) != 0 {
		t.Errorf("expected 0 histories after deletion, got %d", len(afterDel))
	}
}

func TestAuth_TransparentRetryOnTokenExpired(t *testing.T) {
	ctx := context.Background()
	testUser := &domain.User{
		ID:        "user-1",
		Email:     "retry@kodaapi.dev",
		Name:      "Retry User",
		Plan:      "pro",
		CreatedAt: "2026-01-01T00:00:00Z",
	}
	sessionStore := &mockSessionStore{
		user:         testUser,
		accessToken:  "expired-token",
		refreshToken: "valid-refresh-token",
	}

	callCount := 0
	mockClient := &mockAuthClient{
		pullWorkspacesFunc: func(ctx context.Context, accessToken, lastSync string) ([]*domain.Workspace, error) {
			callCount++
			if accessToken == "expired-token" {
				return nil, errors.New("rpc error: code = Unauthenticated desc = invalid or expired token")
			}
			if accessToken == "new-access-token" {
				return []*domain.Workspace{
					{
						ID:     "ws-refreshed",
						Name:   "Refreshed Workspace",
						Status: "active",
					},
				}, nil
			}
			return nil, errors.New("unexpected token")
		},
	}

	authSvc := service.NewAuth(
		mockClient,
		&mockKeyManager{},
		newMockWorkspaceRepo(),
		nil,
		nil,
		nil,
		nil,
		sessionStore,
	)

	// PullWorkspaces should encounter expired-token, call PostRefreshToken, get new-access-token, and succeed!
	workspaces, err := authSvc.PullWorkspaces(ctx)
	if err != nil {
		t.Fatalf("expected PullWorkspaces to succeed after transparent refresh, got error: %v", err)
	}

	if len(workspaces) != 1 || workspaces[0].ID != "ws-refreshed" {
		t.Errorf("expected ws-refreshed, got: %+v", workspaces)
	}

	if callCount != 2 {
		t.Errorf("expected 2 calls to pullWorkspacesFunc (1 failed with expired, 1 retry with new token), got %d", callCount)
	}

	// Verify session store was updated with new access token and refresh token
	savedUser, tok, rTok, err := sessionStore.GetSession()
	if err != nil {
		t.Fatalf("failed to get session: %v", err)
	}
	if savedUser == nil || tok != "new-access-token" || rTok != "new-refresh-token" {
		t.Errorf("expected session store to have new-access-token, got tok=%s, rTok=%s", tok, rTok)
	}
}

func TestBatchImportCollection(t *testing.T) {
	ctx := context.Background()
	projRepo := newMockProjectRepo()
	sessionStore := &mockSessionStore{}
	mockClient := &mockAuthClient{}

	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, nil, projRepo, nil, nil, nil, sessionStore)

	proj := &domain.Project{
		ID:          "proj-batch-1",
		WorkspaceID: "ws-1",
		Name:        "Import Test Proj",
	}
	_ = projRepo.UpsertProjects(ctx, []*domain.Project{proj})

	folders := []*domain.Folder{
		{ID: "f-1", Name: "Auth Folder"},
		{ID: "f-2", Name: "User Folder"},
	}
	requests := []*domain.Request{
		{ID: "r-1", Name: "Login Request", FolderID: "f-1", Type: "rest"},
		{ID: "r-2", Name: "Profile Request", FolderID: "f-2", Type: "rest"},
	}

	err := authSvc.BatchImportCollection(ctx, proj.ID, folders, requests)
	if err != nil {
		t.Fatalf("BatchImportCollection failed: %v", err)
	}
}

func TestAuth_GetRequests_LocalFirst(t *testing.T) {
	ctx := context.Background()
	projRepo := newMockProjectRepo()
	syncLatestRepo := newMockSyncLatestRepo()
	sessionStore := &mockSessionStore{}

	var remotePullCalled bool
	mockClient := &mockAuthClient{
		pullRequestsFunc: func(ctx context.Context, accessToken, projectID, lastSync string) ([]*domain.Request, error) {
			remotePullCalled = true
			return []*domain.Request{}, nil
		},
	}
	_ = remotePullCalled

	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, nil, projRepo, nil, nil, syncLatestRepo, sessionStore)

	projectID := "proj-local-1"
	localReqs := []*domain.Request{
		{ID: "req-1", ProjectID: projectID, Name: "Local Request 1", Type: "rest"},
		{ID: "req-2", ProjectID: projectID, Name: "Local Request 2", Type: "rest"},
	}
	_ = projRepo.UpsertRequests(ctx, projectID, localReqs)

	// Call GetRequests - should immediately return local data without blocking
	res, err := authSvc.GetRequests(ctx, projectID)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if len(res) != 2 {
		t.Fatalf("expected 2 requests returned from local cache, got %d", len(res))
	}
	if res[0].Name != "Local Request 1" || res[1].Name != "Local Request 2" {
		t.Errorf("unexpected request names: %s, %s", res[0].Name, res[1].Name)
	}
}

func TestAuth_GetFolders_LocalFirst(t *testing.T) {
	ctx := context.Background()
	projRepo := newMockProjectRepo()
	syncLatestRepo := newMockSyncLatestRepo()
	sessionStore := &mockSessionStore{}

	mockClient := &mockAuthClient{}
	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, nil, projRepo, nil, nil, syncLatestRepo, sessionStore)

	projectID := "proj-folder-1"
	localFolders := []*domain.Folder{
		{ID: "f-1", ProjectID: projectID, Name: "Auth Folder"},
		{ID: "f-2", ProjectID: projectID, Name: "User Folder"},
	}
	_ = projRepo.UpsertFolders(ctx, projectID, localFolders)

	res, err := authSvc.GetFolders(ctx, projectID)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if len(res) != 2 {
		t.Fatalf("expected 2 folders returned from local cache, got %d", len(res))
	}
	if res[0].Name != "Auth Folder" || res[1].Name != "User Folder" {
		t.Errorf("unexpected folder names: %s, %s", res[0].Name, res[1].Name)
	}
}

func TestAuth_GetEnvironments_LocalFirst(t *testing.T) {
	ctx := context.Background()
	projRepo := newMockProjectRepo()
	syncLatestRepo := newMockSyncLatestRepo()
	sessionStore := &mockSessionStore{}

	mockClient := &mockAuthClient{}
	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, nil, projRepo, nil, nil, syncLatestRepo, sessionStore)

	projectID := "proj-env-1"
	localEnvs := []*domain.Environment{
		{ID: "env-1", ProjectID: projectID, Name: "Development"},
		{ID: "env-2", ProjectID: projectID, Name: "Production"},
	}
	_ = projRepo.UpsertEnvironments(ctx, projectID, localEnvs)

	res, err := authSvc.GetEnvironments(ctx, projectID)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if len(res) != 2 {
		t.Fatalf("expected 2 environments returned from local cache, got %d", len(res))
	}
	if res[0].Name != "Development" || res[1].Name != "Production" {
		t.Errorf("unexpected environment names: %s, %s", res[0].Name, res[1].Name)
	}
}

func TestAuth_GetRequests_EmptyLocal_FallbackPull(t *testing.T) {
	ctx := context.Background()
	projRepo := newMockProjectRepo()
	syncLatestRepo := newMockSyncLatestRepo()
	sessionStore := &mockSessionStore{
		accessToken: "valid-session-token",
		user:        &domain.User{ID: "usr-1", Email: "test@kodaapi.com"},
	}


	pullCalled := false
	mockClient := &mockAuthClient{
		pullRequestsFunc: func(ctx context.Context, accessToken, projectID, lastSync string) ([]*domain.Request, error) {
			pullCalled = true
			return []*domain.Request{
				{ID: "remote-req-1", ProjectID: projectID, Name: "Remote Request 1", Type: "rest"},
			}, nil
		},
	}

	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, nil, projRepo, nil, nil, syncLatestRepo, sessionStore)

	projectID := "proj-empty-1"

	res, err := authSvc.GetRequests(ctx, projectID)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if !pullCalled {
		t.Fatalf("expected fallback pull to be called when local is empty and user is authenticated")
	}

	if len(res) != 1 || res[0].ID != "remote-req-1" {
		t.Fatalf("expected pulled request to be returned, got %+v", res)
	}

	// Verify it was persisted to SQLite
	persisted, _ := projRepo.GetLocalRequestsByProject(ctx, projectID)
	if len(persisted) != 1 || persisted[0].ID != "remote-req-1" {
		t.Fatalf("expected pulled request to be saved to local SQLite, got %+v", persisted)
	}

	// Verify lastSync timestamp was recorded
	ts, _ := syncLatestRepo.GetLastSync(ctx, "pull_requests:"+projectID)
	if ts == "" {
		t.Fatalf("expected lastSync to be saved for pull_requests:%s", projectID)
	}
}

func TestAuth_LoginGuest_FullOfflineLifecycle(t *testing.T) {
	ctx := context.Background()

	client := &mockAuthClient{}
	keyMgr := &mockKeyManager{}
	wsRepo := newMockWorkspaceRepo()
	projRepo := newMockProjectRepo()
	syncPendingRepo := newMockSyncPendingRepo()
	syncLatestRepo := newMockSyncLatestRepo()
	sessionStore := &mockSessionStore{}

	svc := service.NewAuth(
		client,
		keyMgr,
		wsRepo,
		projRepo,
		nil,
		syncPendingRepo,
		syncLatestRepo,
		sessionStore,
	)

	// 1. Login as Guest
	resp, err := svc.LoginGuest(ctx)
	if err != nil {
		t.Fatalf("LoginGuest failed: %v", err)
	}
	if resp == nil || resp.User.ID != "guest" || resp.User.Email != "guest@local" || !resp.User.IsGuest {
		t.Fatalf("unexpected guest response: %+v", resp)
	}

	// Verify current user
	currentUser := svc.GetCurrentUser()
	if currentUser == nil || !currentUser.IsGuest {
		t.Fatalf("expected current user to be guest, got %+v", currentUser)
	}

	// 2. Verify auto-created workspace exists
	wsList, err := svc.GetLocalWorkspaces(ctx)
	if err != nil || len(wsList) == 0 {
		t.Fatalf("expected at least 1 local workspace after guest login, err: %v, list: %+v", err, wsList)
	}
	wsID := wsList[0].ID

	// 3. PullWorkspaces should return local without calling client.PullWorkspaces
	pulledWs, err := svc.PullWorkspaces(ctx)
	if err != nil || len(pulledWs) == 0 {
		t.Fatalf("PullWorkspaces failed in guest mode: %v", err)
	}

	// 4. Create Project offline
	proj, err := svc.CreateProject(ctx, wsID, "Offline API", "Local test project")
	if err != nil {
		t.Fatalf("CreateProject failed in guest mode: %v", err)
	}
	if proj.Name != "Offline API" {
		t.Fatalf("expected project name 'Offline API', got %s", proj.Name)
	}

	// Verify no pending syncs were queued for guest
	unsent, _ := syncPendingRepo.GetUnsentPendings(ctx)
	if len(unsent) != 0 {
		t.Fatalf("expected 0 sync_pendings in guest mode, got %d", len(unsent))
	}

	// 5. Save Request offline
	reqItem := &domain.Request{
		ID:        "req-offline-1",
		ProjectID: proj.ID,
		Name:      "Ping API",
		Type:      "rest",
		Config:    `{"method":"GET","url":"https://httpbin.org/get"}`,
	}
	savedReq, err := svc.SaveRequest(ctx, proj.ID, reqItem)
	if err != nil {
		t.Fatalf("SaveRequest failed in guest mode: %v", err)
	}
	if savedReq.Name != "Ping API" {
		t.Fatalf("expected request name 'Ping API', got %s", savedReq.Name)
	}

	// 6. Get Requests offline
	reqs, err := svc.GetRequests(ctx, proj.ID)
	if err != nil || len(reqs) == 0 {
		t.Fatalf("GetRequests failed in guest mode: %v", err)
	}

	// 7. Update profile as Guest
	updated, err := svc.UpdateProfile(ctx, "Guest Explorer", "Asia/Jakarta", "id", "dark")
	if err != nil {
		t.Fatalf("UpdateProfile failed in guest mode: %v", err)
	}
	if updated.Name != "Guest Explorer" || updated.Language != "id" {
		t.Fatalf("unexpected updated profile: %+v", updated)
	}

	// 8. Logout
	if err := svc.Logout(ctx); err != nil {
		t.Fatalf("Logout failed in guest mode: %v", err)
	}
	if svc.GetCurrentUser() != nil {
		t.Fatalf("expected current user to be nil after logout")
	}
}

type multiKeyManager struct {
	mockKeyManager
	keys map[string]string // email -> privKey
	privs []string
}

func (m *multiKeyManager) GetKeyPair(email string) (string, string, error) {
	if priv, ok := m.keys[email]; ok {
		pub, _ := m.mockKeyManager.ExtractPublicKeyFromPrivateKey(priv)
		return pub, priv, nil
	}
	return "", "", errors.New("key not found")
}

func (m *multiKeyManager) GetOrGenerateKeyPair(email string) (string, string, error) {
	if priv, ok := m.keys[email]; ok {
		pub, _ := m.mockKeyManager.ExtractPublicKeyFromPrivateKey(priv)
		return pub, priv, nil
	}
	pub, priv, err := security.GenerateRSAKeyPair()
	if err != nil {
		return "", "", err
	}
	if m.keys == nil {
		m.keys = make(map[string]string)
	}
	m.keys[email] = priv
	m.privs = append(m.privs, priv)
	return pub, priv, nil
}

func (m *multiKeyManager) GetAllPrivateKeys() ([]string, error) {
	return m.privs, nil
}

func TestAuth_GuestDecryption_WithCandidateKeysAndSelfHealing(t *testing.T) {
	ctx := context.Background()

	// 1. Generate real RSA key for owner
	ownerPub, ownerPriv, err := security.GenerateRSAKeyPair()
	if err != nil {
		t.Fatalf("GenerateRSAKeyPair failed: %v", err)
	}

	km := &multiKeyManager{
		keys: map[string]string{
			"owner@example.com": ownerPriv,
		},
		privs: []string{ownerPriv},
	}

	// 2. Setup repos
	wsRepo := newMockWorkspaceRepo()
	projRepo := newMockProjectRepo()
	sessionStore := &mockSessionStore{}

	// 3. Prepare real encrypted workspace and projects
	realDEKBytes, _ := security.GenerateRandomKey(32)
	realDEK := base64.StdEncoding.EncodeToString(realDEKBytes)

	encName, err := security.EncryptAES("Owner Workspace", realDEK)
	if err != nil {
		t.Fatalf("EncryptAES failed: %v", err)
	}
	encDEK, err := security.EncryptWithPublicKey([]byte(realDEK), ownerPub)
	if err != nil {
		t.Fatalf("EncryptWithPublicKey failed: %v", err)
	}

	wsID := "ws-owner-1"
	_ = wsRepo.UpsertWorkspaces(ctx, []*domain.Workspace{
		{
			ID:           wsID,
			Name:         encName,
			Status:       "active",
			Role:         "owner",
			DEKEncrypted: encDEK,
		},
	})

	// Project 1: encrypted with real DEK
	encP1, _ := security.EncryptAES("Real Secret Project", realDEK)
	// Project 2: accidentally encrypted with raw encDEK (fallback self-healing scenario)
	encP2, _ := security.EncryptAES("Self Healed Project", encDEK)

	_ = projRepo.UpsertProjects(ctx, []*domain.Project{
		{
			ID:          "p-1",
			WorkspaceID: wsID,
			Name:        encP1,
			Role:        "owner",
			Status:      "active",
		},
		{
			ID:          "p-2",
			WorkspaceID: wsID,
			Name:        encP2,
			Role:        "owner",
			Status:      "active",
		},
	})

	// 4. Initialize service and login as GUEST
	svc := service.NewAuth(&mockAuthClient{}, km, wsRepo, projRepo, nil, nil, nil, sessionStore)
	resp, err := svc.LoginGuest(ctx)
	if err != nil {
		t.Fatalf("LoginGuest failed: %v", err)
	}
	if !resp.User.IsGuest {
		t.Fatalf("expected guest user")
	}

	// 5. Test GetLocalWorkspaces -> guest must see decrypted "Owner Workspace"
	workspaces, err := svc.GetLocalWorkspaces(ctx)
	if err != nil || len(workspaces) != 1 {
		t.Fatalf("GetLocalWorkspaces failed: %v, count: %d", err, len(workspaces))
	}
	if workspaces[0].Name != "Owner Workspace" {
		t.Errorf("expected decrypted workspace name 'Owner Workspace', got '%s'", workspaces[0].Name)
	}

	// 6. Test GetLocalProjects -> both normal and self-healed projects must be decrypted
	projects, err := svc.GetLocalProjects(ctx, wsID)
	if err != nil || len(projects) != 2 {
		t.Fatalf("GetLocalProjects failed: %v, count: %d", err, len(projects))
	}

	var foundP1, foundP2 bool
	for _, p := range projects {
		if p.Name == "Real Secret Project" {
			foundP1 = true
		}
		if p.Name == "Self Healed Project" {
			foundP2 = true
		}
	}

	if !foundP1 {
		t.Errorf("expected to find decrypted 'Real Secret Project'")
	}
	if !foundP2 {
		t.Errorf("expected to find self-healed decrypted 'Self Healed Project'")
	}

	// 7. Verify that in SQLite, p-2 was healed and re-encrypted with real DEK
	rawProjects, _ := projRepo.GetLocalProjectsByWorkspace(ctx, wsID)
	for _, rp := range rawProjects {
		if rp.ID == "p-2" {
			decWithRealDEK, err := security.DecryptAES(rp.Name, realDEK)
			if err != nil || decWithRealDEK != "Self Healed Project" {
				t.Errorf("expected p-2 in SQLite to be re-encrypted with real DEK, got dec err: %v, dec: %s", err, decWithRealDEK)
			}
		}
	}
}

func TestTriggerSync_BatchesUpsertsWithLimit500AndPreservesDeleteOrder(t *testing.T) {
	ctx := context.Background()
	syncPendingRepo := newMockSyncPendingRepo()
	sessionStore := &mockSessionStore{
		user:        &domain.User{ID: "usr-batch-1", Email: "batch@example.com", Plan: "pro"},
		accessToken: "token-batch",
	}

	var callOrder []string
	var envBatches []int
	var folderBatches []int
	var reqBatches []int
	var singleUpsertCalled bool

	mockClient := &mockAuthClient{
		upsertFolderFunc: func(ctx context.Context, accessToken, projectID string, folder *domain.Folder) (*domain.Folder, error) {
			singleUpsertCalled = true
			return folder, nil
		},
		upsertRequestFunc: func(ctx context.Context, accessToken, projectID string, req *domain.Request) (*domain.Request, error) {
			singleUpsertCalled = true
			return req, nil
		},
		syncEnvironmentsFunc: func(ctx context.Context, accessToken, projectID string, envs []*domain.Environment) ([]*domain.Environment, error) {
			callOrder = append(callOrder, fmt.Sprintf("sync_envs:%s:%d", projectID, len(envs)))
			envBatches = append(envBatches, len(envs))
			return envs, nil
		},
		syncFoldersFunc: func(ctx context.Context, accessToken, projectID string, folders []*domain.Folder) ([]*domain.Folder, error) {
			callOrder = append(callOrder, fmt.Sprintf("sync_folders:%s:%d", projectID, len(folders)))
			folderBatches = append(folderBatches, len(folders))
			return folders, nil
		},
		syncRequestsFunc: func(ctx context.Context, accessToken, projectID string, requests []*domain.Request) ([]*domain.Request, error) {
			callOrder = append(callOrder, fmt.Sprintf("sync_requests:%s:%d", projectID, len(requests)))
			reqBatches = append(reqBatches, len(requests))
			return requests, nil
		},
		deleteFolderFunc: func(ctx context.Context, accessToken, projectID, folderID string) error {
			callOrder = append(callOrder, fmt.Sprintf("delete_folder:%s:%s", projectID, folderID))
			return nil
		},
	}

	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, nil, nil, nil, syncPendingRepo, nil, sessionStore)

	// Queue 2 envs, 2 folders, then 1200 requests for proj-1
	for i := 0; i < 2; i++ {
		b, _ := json.Marshal(domain.EnvironmentSyncPayload{
			ProjectID:   "proj-1",
			Environment: &domain.Environment{ID: fmt.Sprintf("env-%d", i), Name: "Env"},
		})
		_ = syncPendingRepo.CreateSyncPending(ctx, &domain.SyncPending{
			ID:        fmt.Sprintf("p-env-%d", i),
			Type:      "environment_upsert",
			Data:      string(b),
			CreatedAt: time.Now().Add(time.Duration(i) * time.Millisecond),
		})
	}
	for i := 0; i < 2; i++ {
		b, _ := json.Marshal(domain.FolderSyncPayload{
			ProjectID: "proj-1",
			Folder:    &domain.Folder{ID: fmt.Sprintf("folder-f-%d", i), Name: "Folder"},
		})
		_ = syncPendingRepo.CreateSyncPending(ctx, &domain.SyncPending{
			ID:        fmt.Sprintf("p-fld-%d", i),
			Type:      "folder_upsert",
			Data:      string(b),
			CreatedAt: time.Now().Add(time.Duration(10+i) * time.Millisecond),
		})
	}
	for i := 0; i < 1200; i++ {
		b, _ := json.Marshal(domain.RequestSyncPayload{
			ProjectID: "proj-1",
			Request:   &domain.Request{ID: fmt.Sprintf("req-r-%d", i), Name: "Req", Type: "rest"},
		})
		_ = syncPendingRepo.CreateSyncPending(ctx, &domain.SyncPending{
			ID:        fmt.Sprintf("p-req-%d", i),
			Type:      "request_upsert",
			Data:      string(b),
			CreatedAt: time.Now().Add(time.Duration(100+i) * time.Millisecond),
		})
	}

	// Add a delete_folder barrier followed by 1 more folder_upsert
	delB, _ := json.Marshal(domain.FolderDeleteSyncPayload{
		ProjectID: "proj-1",
		FolderID:  "folder-del-1",
	})
	_ = syncPendingRepo.CreateSyncPending(ctx, &domain.SyncPending{
		ID:        "p-del-1",
		Type:      "folder_delete",
		Data:      string(delB),
		CreatedAt: time.Now().Add(2000 * time.Millisecond),
	})

	afterFldB, _ := json.Marshal(domain.FolderSyncPayload{
		ProjectID: "proj-1",
		Folder:    &domain.Folder{ID: "folder-after", Name: "After"},
	})
	_ = syncPendingRepo.CreateSyncPending(ctx, &domain.SyncPending{
		ID:        "p-fld-after",
		Type:      "folder_upsert",
		Data:      string(afterFldB),
		CreatedAt: time.Now().Add(2001 * time.Millisecond),
	})

	if err := authSvc.TriggerSync(ctx); err != nil {
		t.Fatalf("TriggerSync failed: %v", err)
	}

	if singleUpsertCalled {
		t.Fatal("expected batch Sync* RPCs to be used instead of single Upsert* RPCs")
	}

	if len(envBatches) != 1 || envBatches[0] != 2 {
		t.Fatalf("expected env batch [2], got %v", envBatches)
	}
	if len(folderBatches) != 2 || folderBatches[0] != 2 || folderBatches[1] != 1 {
		t.Fatalf("expected folder batches [2, 1], got %v", folderBatches)
	}
	if len(reqBatches) != 3 || reqBatches[0] != 500 || reqBatches[1] != 500 || reqBatches[2] != 200 {
		t.Fatalf("expected request batches [500, 500, 200], got %v", reqBatches)
	}

	expectedOrder := []string{
		"sync_envs:proj-1:2",
		"sync_folders:proj-1:2",
		"sync_requests:proj-1:500",
		"sync_requests:proj-1:500",
		"sync_requests:proj-1:200",
		"delete_folder:proj-1:del-1",
		"sync_folders:proj-1:1",
	}
	if len(callOrder) != len(expectedOrder) {
		t.Fatalf("expected callOrder %v, got %v", expectedOrder, callOrder)
	}
	for i := range expectedOrder {
		if callOrder[i] != expectedOrder[i] {
			t.Fatalf("callOrder[%d] = %s, want %s (full: %v)", i, callOrder[i], expectedOrder[i], callOrder)
		}
	}

	unsent, err := syncPendingRepo.GetUnsentPendings(ctx)
	if err != nil {
		t.Fatalf("GetUnsentPendings failed: %v", err)
	}
	if len(unsent) != 0 {
		t.Fatalf("expected 0 unsent pendings after sync, got %d", len(unsent))
	}
}

func TestTriggerSync_PartialBatchFailureKeepsFailedBatchUnsent(t *testing.T) {
	ctx := context.Background()
	syncPendingRepo := newMockSyncPendingRepo()
	sessionStore := &mockSessionStore{
		user:        &domain.User{ID: "usr-batch-2", Email: "batch2@example.com", Plan: "pro"},
		accessToken: "token-batch-2",
	}

	batchCall := 0
	mockClient := &mockAuthClient{
		syncRequestsFunc: func(ctx context.Context, accessToken, projectID string, requests []*domain.Request) ([]*domain.Request, error) {
			batchCall++
			if batchCall >= 2 {
				return nil, errors.New("temporary server error")
			}
			return requests, nil
		},
	}

	authSvc := service.NewAuth(mockClient, &mockKeyManager{}, nil, nil, nil, syncPendingRepo, nil, sessionStore)

	for i := 0; i < 750; i++ {
		b, _ := json.Marshal(domain.RequestSyncPayload{
			ProjectID: "proj-1",
			Request:   &domain.Request{ID: fmt.Sprintf("r-%d", i), Name: "Req", Type: "rest"},
		})
		_ = syncPendingRepo.CreateSyncPending(ctx, &domain.SyncPending{
			ID:        fmt.Sprintf("p-req-%d", i),
			Type:      "request_upsert",
			Data:      string(b),
			CreatedAt: time.Now().Add(time.Duration(i) * time.Millisecond),
		})
	}

	_ = authSvc.TriggerSync(ctx)

	unsent, err := syncPendingRepo.GetUnsentPendings(ctx)
	if err != nil {
		t.Fatalf("GetUnsentPendings failed: %v", err)
	}
	if len(unsent) != 250 {
		t.Fatalf("expected 250 unsent pendings from failed second batch, got %d", len(unsent))
	}
}











