package wails_test

import (
	"context"
	"errors"
	"testing"

	"github.com/kodahq-cloud/api/internal/adapters/wails"
	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/ports"
)

type mockAuthService struct {
	ports.Auth
	loginFunc               func(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error)
	registerFunc            func(ctx context.Context, req domain.RegisterRequest) (*domain.AuthResponse, error)
	verifyOTPFunc           func(ctx context.Context, email, otp string) error
	resendOTPFunc           func(ctx context.Context, email string) error
	forgotPasswordFunc      func(ctx context.Context, email string) error
	resetPasswordFunc       func(ctx context.Context, email, otp, newPassword, privateKeyPEM string) error
	getLocalKeyPairFunc     func(ctx context.Context, email string) (string, string, error)
	logoutFunc              func(ctx context.Context) error
	getSessionTokenFunc     func() string
	getCurrentUserFunc      func() *domain.User
	pullWorkspacesFunc      func(ctx context.Context) ([]*domain.Workspace, error)
	getLocalWorkspacesFunc  func(ctx context.Context) ([]*domain.Workspace, error)
	createWorkspaceFunc     func(ctx context.Context, name string) (*domain.Workspace, error)
	updateWorkspaceNameFunc func(ctx context.Context, workspaceID, name string) error
	deleteWorkspaceFunc     func(ctx context.Context, workspaceID string) error
	leaveWorkspaceFunc      func(ctx context.Context, workspaceID string) error
	pullProjectsFunc        func(ctx context.Context, workspaceID string) ([]*domain.Project, error)
	getLocalProjectsFunc    func(ctx context.Context, workspaceID string) ([]*domain.Project, error)
	createProjectFunc       func(ctx context.Context, workspaceID, name, description string) (*domain.Project, error)
	updateProjectFunc       func(ctx context.Context, projectID, name, description string) error
	getTeamsFunc            func(ctx context.Context, workspaceID string) (*domain.WorkspaceTeamsResponse, error)
	lookupUserByEmailFunc   func(ctx context.Context, email string) (*domain.UserLookupResponse, error)
	inviteMemberFunc        func(ctx context.Context, workspaceID, name, email, role string, projects []string) (*domain.TeamMember, error)
	listInvitationsFunc     func(ctx context.Context) ([]*domain.WorkspaceInvitation, error)
	acceptInvitationFunc    func(ctx context.Context, invitationID string) (*domain.Workspace, error)
	rejectInvitationFunc    func(ctx context.Context, invitationID string) error
	listInvoicesFunc        func(ctx context.Context, workspaceID string, page, limit int, statuses []string, search string) (*domain.InvoiceListResponse, error)
	triggerSyncFunc         func(ctx context.Context) error
	startAutoSyncFunc       func(ctx context.Context)
	stopAutoSyncFunc        func()
}

func (m *mockAuthService) Login(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error) {
	if m.loginFunc != nil {
		return m.loginFunc(ctx, req)
	}
	return &domain.AuthResponse{User: domain.User{ID: "usr-1"}}, nil
}

func (m *mockAuthService) LoginGuest(ctx context.Context) (*domain.AuthResponse, error) {
	return &domain.AuthResponse{User: domain.User{ID: "guest", Email: "guest@local", IsGuest: true}}, nil
}

func (m *mockAuthService) Register(ctx context.Context, req domain.RegisterRequest) (*domain.AuthResponse, error) {
	if m.registerFunc != nil {
		return m.registerFunc(ctx, req)
	}
	return &domain.AuthResponse{User: domain.User{ID: "usr-reg"}}, nil
}

func (m *mockAuthService) VerifyOTP(ctx context.Context, email, otp string) error {
	if m.verifyOTPFunc != nil {
		return m.verifyOTPFunc(ctx, email, otp)
	}
	return nil
}

func (m *mockAuthService) ResendOTP(ctx context.Context, email string) error {
	if m.resendOTPFunc != nil {
		return m.resendOTPFunc(ctx, email)
	}
	return nil
}

func (m *mockAuthService) ForgotPassword(ctx context.Context, email string) error {
	if m.forgotPasswordFunc != nil {
		return m.forgotPasswordFunc(ctx, email)
	}
	return nil
}

func (m *mockAuthService) ResetPassword(ctx context.Context, email, otp, newPassword, privateKeyPEM string) error {
	if m.resetPasswordFunc != nil {
		return m.resetPasswordFunc(ctx, email, otp, newPassword, privateKeyPEM)
	}
	return nil
}

func (m *mockAuthService) GetLocalKeyPair(ctx context.Context, email string) (string, string, error) {
	if m.getLocalKeyPairFunc != nil {
		return m.getLocalKeyPairFunc(ctx, email)
	}
	return "pubKey", "privKey", nil
}

func (m *mockAuthService) Logout(ctx context.Context) error {
	if m.logoutFunc != nil {
		return m.logoutFunc(ctx)
	}
	return nil
}

func (m *mockAuthService) RefreshToken(ctx context.Context) error {
	return nil
}

func (m *mockAuthService) GetSessionToken() string {
	if m.getSessionTokenFunc != nil {
		return m.getSessionTokenFunc()
	}
	return "test-token"
}

func (m *mockAuthService) GetCurrentUser() *domain.User {
	if m.getCurrentUserFunc != nil {
		return m.getCurrentUserFunc()
	}
	return &domain.User{ID: "usr-current"}
}

func (m *mockAuthService) PullWorkspaces(ctx context.Context) ([]*domain.Workspace, error) {
	if m.pullWorkspacesFunc != nil {
		return m.pullWorkspacesFunc(ctx)
	}
	return []*domain.Workspace{{ID: "ws-1"}}, nil
}

func (m *mockAuthService) GetLocalWorkspaces(ctx context.Context) ([]*domain.Workspace, error) {
	if m.getLocalWorkspacesFunc != nil {
		return m.getLocalWorkspacesFunc(ctx)
	}
	return []*domain.Workspace{{ID: "ws-1"}}, nil
}

func (m *mockAuthService) CreateWorkspace(ctx context.Context, name string, seats ...int) (*domain.Workspace, error) {
	if m.createWorkspaceFunc != nil {
		return m.createWorkspaceFunc(ctx, name)
	}
	s := 5
	if len(seats) > 0 && seats[0] > 0 {
		s = seats[0]
	}
	return &domain.Workspace{ID: "ws-new", Name: name, Seats: s}, nil
}

func (m *mockAuthService) UpdateWorkspaceName(ctx context.Context, workspaceID, name string) error {
	if m.updateWorkspaceNameFunc != nil {
		return m.updateWorkspaceNameFunc(ctx, workspaceID, name)
	}
	return nil
}

func (m *mockAuthService) DeleteWorkspace(ctx context.Context, workspaceID, password string) error {
	if m.deleteWorkspaceFunc != nil {
		return m.deleteWorkspaceFunc(ctx, workspaceID)
	}
	return nil
}

func (m *mockAuthService) ListTrashedWorkspaces(ctx context.Context) ([]*domain.Workspace, error) {
	return nil, nil
}

func (m *mockAuthService) RestoreWorkspace(ctx context.Context, workspaceID string) (*domain.Workspace, error) {
	return &domain.Workspace{ID: workspaceID, Status: "active"}, nil
}

func (m *mockAuthService) LeaveWorkspace(ctx context.Context, workspaceID, password string) error {
	if m.leaveWorkspaceFunc != nil {
		return m.leaveWorkspaceFunc(ctx, workspaceID)
	}
	return nil
}

func (m *mockAuthService) DowngradeWorkspace(ctx context.Context, workspaceID string) (*domain.Workspace, error) {
	return &domain.Workspace{ID: workspaceID, Type: "free", Seats: 2}, nil
}

func (m *mockAuthService) UpgradeWorkspace(ctx context.Context, workspaceID string, seats int) (*domain.Workspace, error) {
	return &domain.Workspace{ID: workspaceID, Type: "pro", Seats: seats}, nil
}

func (m *mockAuthService) RemoveWorkspaceUser(ctx context.Context, workspaceID, targetUserID string) error {
	return nil
}

func (m *mockAuthService) GetTeams(ctx context.Context, workspaceID string) (*domain.WorkspaceTeamsResponse, error) {
	if m.getTeamsFunc != nil {
		return m.getTeamsFunc(ctx, workspaceID)
	}
	return &domain.WorkspaceTeamsResponse{Members: []*domain.TeamMember{}}, nil
}

func (m *mockAuthService) LookupUserByEmail(ctx context.Context, email string) (*domain.UserLookupResponse, error) {
	if m.lookupUserByEmailFunc != nil {
		return m.lookupUserByEmailFunc(ctx, email)
	}
	return &domain.UserLookupResponse{Email: email, IsRegistered: true}, nil
}

func (m *mockAuthService) InviteMember(ctx context.Context, workspaceID, name, email, role string, projects []string) (*domain.TeamMember, error) {
	if m.inviteMemberFunc != nil {
		return m.inviteMemberFunc(ctx, workspaceID, name, email, role, projects)
	}
	return &domain.TeamMember{ID: "tm-1", Name: name, Email: email, Role: role}, nil
}

func (m *mockAuthService) ListInvitations(ctx context.Context) ([]*domain.WorkspaceInvitation, error) {
	if m.listInvitationsFunc != nil {
		return m.listInvitationsFunc(ctx)
	}
	return []*domain.WorkspaceInvitation{{ID: "inv-1", WorkspaceName: "Invited WS"}}, nil
}

func (m *mockAuthService) AcceptInvitation(ctx context.Context, invitationID string) (*domain.Workspace, error) {
	if m.acceptInvitationFunc != nil {
		return m.acceptInvitationFunc(ctx, invitationID)
	}
	return &domain.Workspace{ID: "ws-accepted", Name: "Invited WS"}, nil
}

func (m *mockAuthService) RejectInvitation(ctx context.Context, invitationID string) error {
	if m.rejectInvitationFunc != nil {
		return m.rejectInvitationFunc(ctx, invitationID)
	}
	return nil
}

func (m *mockAuthService) CreateInvoice(ctx context.Context, workspaceID string, invType string, seats int, price float64, paymentMethod string) (*domain.Invoice, error) {
	return &domain.Invoice{
		ID:            "inv-wh-1",
		WorkspaceID:   workspaceID,
		Type:          invType,
		Seats:         seats,
		Price:         price,
		TotalAmount:   float64(seats) * price,
		Status:        "pending",
		PaymentMethod: paymentMethod,
	}, nil
}

func (m *mockAuthService) ListInvoices(ctx context.Context, workspaceID string, page, limit int, statuses []string, search string) (*domain.InvoiceListResponse, error) {
	if m.listInvoicesFunc != nil {
		return m.listInvoicesFunc(ctx, workspaceID, page, limit, statuses, search)
	}
	return &domain.InvoiceListResponse{
		Invoices: []*domain.Invoice{
			{ID: "inv-1", WorkspaceID: workspaceID, Status: "paid"},
		},
		Total:      1,
		Page:       page,
		Limit:      limit,
		TotalPages: 1,
	}, nil
}

func (m *mockAuthService) GetPlans(ctx context.Context) ([]*domain.Plan, error) {
	return []*domain.Plan{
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

func (m *mockAuthService) CreateWorkspaceWithBilling(ctx context.Context, name string, seats int, paymentMethod string, price float64) (*domain.CreateWorkspaceWithBillingResult, error) {
	return &domain.CreateWorkspaceWithBillingResult{
		Workspace: &domain.Workspace{ID: "ws-new", Name: name, Seats: seats},
		Invoice:   &domain.Invoice{ID: "inv-1", WorkspaceID: "ws-new", Seats: seats, TotalAmount: float64(seats) * 150000.0},
		Payment:   &domain.PaymentTransactionResponse{Reference: "REF123", StatusCode: "00"},
	}, nil
}

func (m *mockAuthService) GetPaymentMethods(ctx context.Context, amount int64) (*domain.PaymentMethodResponse, error) {
	return &domain.PaymentMethodResponse{
		ResponseCode: "00",
		PaymentFee:   []*domain.PaymentFeeItem{{PaymentMethod: "BC", PaymentName: "BCA VA"}},
	}, nil
}

func (m *mockAuthService) CreatePaymentTransaction(ctx context.Context, invoiceID, paymentMethod string) (*domain.PaymentTransactionResponse, error) {
	return &domain.PaymentTransactionResponse{
		Reference:  "REF-TX-1",
		VANumber:   "8888000123",
		PaymentURL: "https://sandbox.duitku.com/payment",
		StatusCode: "00",
	}, nil
}

func (m *mockAuthService) CancelInvoice(ctx context.Context, invoiceID string) (*domain.Invoice, error) {
	return &domain.Invoice{
		ID:     invoiceID,
		Status: "cancelled",
	}, nil
}

func (m *mockAuthService) CheckPaymentStatus(ctx context.Context, invoiceID string) (*domain.PaymentStatusResponse, error) {
	return &domain.PaymentStatusResponse{
		InvoiceID:  invoiceID,
		StatusCode: "00",
		IsPaid:     true,
	}, nil
}

func (m *mockAuthService) TriggerSync(ctx context.Context) error {
	if m.triggerSyncFunc != nil {
		return m.triggerSyncFunc(ctx)
	}
	return nil
}

func (m *mockAuthService) StartAutoSync(ctx context.Context) {
	if m.startAutoSyncFunc != nil {
		m.startAutoSyncFunc(ctx)
	}
}

func (m *mockAuthService) StopAutoSync() {
	if m.stopAutoSyncFunc != nil {
		m.stopAutoSyncFunc()
	}
}

func (m *mockAuthService) CheckServerStatus(ctx context.Context) bool {
	return true
}

func (m *mockAuthService) UpdateProfile(ctx context.Context, name, timezone, language, theme string) (*domain.User, error) {
	return &domain.User{ID: "usr-1", Name: name, Timezone: timezone, Language: language, Theme: theme}, nil
}

func (m *mockAuthService) RequestChangeEmail(ctx context.Context, newEmail string) error {
	return nil
}

func (m *mockAuthService) VerifyChangeEmail(ctx context.Context, newEmail, otp string) (*domain.User, error) {
	return &domain.User{ID: "usr-1", Email: newEmail}, nil
}

func (m *mockAuthService) ChangePassword(ctx context.Context, oldPassword, newPassword string) error {
	return nil
}

func (m *mockAuthService) ListSessions(ctx context.Context) ([]*domain.UserSession, error) {
	return []*domain.UserSession{
		{ID: "sess-1", DeviceName: "MacBook Pro", IsCurrent: true},
	}, nil
}

func (m *mockAuthService) RevokeSession(ctx context.Context, sessionID string) error {
	return nil
}

func (m *mockAuthService) RevokeAllOtherSessions(ctx context.Context) error {
	return nil
}

func (m *mockAuthService) RefreshCurrentUser(ctx context.Context) (*domain.User, error) {
	return &domain.User{ID: "u-1", Plan: "free"}, nil
}

func (m *mockAuthService) DowngradeToFree(ctx context.Context) (*domain.User, error) {
	return &domain.User{ID: "u-1", Plan: "free"}, nil
}

func (m *mockAuthService) CreateSubscriptionInvoice(ctx context.Context, planID, invType, paymentMethod, voucherCode string) (*domain.Invoice, error) {
	return &domain.Invoice{ID: "inv-1", PlanID: planID, Type: invType, PaymentMethod: paymentMethod, VoucherCode: voucherCode}, nil
}

func (m *mockAuthService) ValidateVoucher(ctx context.Context, planID, code string) (*domain.VoucherValidation, error) {
	return &domain.VoucherValidation{Valid: true, Code: code}, nil
}

func (m *mockAuthService) PullProjects(ctx context.Context, workspaceID string) ([]*domain.Project, error) {
	if m.pullProjectsFunc != nil {
		return m.pullProjectsFunc(ctx, workspaceID)
	}
	return []*domain.Project{{ID: "p-1"}}, nil
}

func (m *mockAuthService) GetLocalProjects(ctx context.Context, workspaceID string) ([]*domain.Project, error) {
	if m.getLocalProjectsFunc != nil {
		return m.getLocalProjectsFunc(ctx, workspaceID)
	}
	return []*domain.Project{{ID: "p-1"}}, nil
}

func (m *mockAuthService) CreateProject(ctx context.Context, workspaceID, name, description string) (*domain.Project, error) {
	if m.createProjectFunc != nil {
		return m.createProjectFunc(ctx, workspaceID, name, description)
	}
	return &domain.Project{ID: "p-new", Name: name}, nil
}

func (m *mockAuthService) UpdateProject(ctx context.Context, projectID, name, description string) error {
	if m.updateProjectFunc != nil {
		return m.updateProjectFunc(ctx, projectID, name, description)
	}
	return nil
}

func (m *mockAuthService) DeleteProject(ctx context.Context, projectID string) error {
	return nil
}

func (m *mockAuthService) GetUserProjectAccess(ctx context.Context, workspaceID, targetUserID string) (*domain.UserProjectAccessResult, error) {
	return &domain.UserProjectAccessResult{
		TargetUserID: targetUserID,
		Projects: []*domain.MemberProjectAccess{
			{ProjectID: "p-1", ProjectName: "Project 1", HasAccess: true, Role: "admin", CanManage: true},
		},
		CanManage: true,
	}, nil
}

func (m *mockAuthService) SetUserProjectAccess(ctx context.Context, workspaceID, targetUserID string, assignments []domain.ProjectAccessAssignment) ([]*domain.MemberProjectAccess, error) {
	return []*domain.MemberProjectAccess{
		{ProjectID: "p-1", ProjectName: "Project 1", HasAccess: true, Role: "admin", CanManage: true},
	}, nil
}

func (m *mockAuthService) ResendInvitation(ctx context.Context, workspaceID, targetUserID string) (int64, error) {
	return 1700000000, nil
}

func (m *mockAuthService) RevokeInvitation(ctx context.Context, workspaceID, targetUserID string) error {
	return nil
}

func (m *mockAuthService) GetProjectMembers(ctx context.Context, workspaceID, projectID string) (*domain.ProjectMembersResult, error) {
	return &domain.ProjectMembersResult{
		ProjectID:   projectID,
		ProjectName: "Project 1",
		CanManage:   true,
		Members: []*domain.ProjectMemberDetail{
			{UserID: "usr-1", Name: "User 1", HasAccess: true, ProjectRole: "member", CanManage: true},
		},
	}, nil
}

func (m *mockAuthService) SetProjectMembers(ctx context.Context, workspaceID, projectID string, assignments []domain.ProjectMemberAssignment) ([]*domain.ProjectMemberDetail, error) {
	return []*domain.ProjectMemberDetail{
		{UserID: "usr-1", Name: "User 1", HasAccess: true, ProjectRole: "member", CanManage: true},
	}, nil
}

func (m *mockAuthService) GetEnvironments(ctx context.Context, projectID string) ([]*domain.Environment, error) {
	return []*domain.Environment{
		{ID: "env-1", ProjectID: projectID, Name: "Production", Color: "#00d85e"},
	}, nil
}

func (m *mockAuthService) SaveEnvironment(ctx context.Context, projectID string, env *domain.Environment) (*domain.Environment, error) {
	return env, nil
}

func (m *mockAuthService) DeleteEnvironment(ctx context.Context, projectID, envID string) error {
	return nil
}

func (m *mockAuthService) GetFolders(ctx context.Context, projectID string) ([]*domain.Folder, error) {
	return []*domain.Folder{
		{ID: "folder-1", ProjectID: projectID, Name: "Auth"},
	}, nil
}

func (m *mockAuthService) SaveFolder(ctx context.Context, projectID string, folder *domain.Folder) (*domain.Folder, error) {
	return folder, nil
}

func (m *mockAuthService) DeleteFolder(ctx context.Context, projectID, folderID string) error {
	return nil
}

func (m *mockAuthService) GetRequests(ctx context.Context, projectID string) ([]*domain.Request, error) {
	return []*domain.Request{
		{ID: "req-1", ProjectID: projectID, Name: "Get User", Type: "rest"},
	}, nil
}

func (m *mockAuthService) SaveRequest(ctx context.Context, projectID string, req *domain.Request) (*domain.Request, error) {
	return req, nil
}

func (m *mockAuthService) DeleteRequest(ctx context.Context, projectID, requestID string) error {
	return nil
}

func (m *mockAuthService) GetTestSuites(ctx context.Context, projectID string) ([]*domain.TestSuite, error) {
	return []*domain.TestSuite{}, nil
}

func (m *mockAuthService) SaveTestSuite(ctx context.Context, projectID string, suite *domain.TestSuite) (*domain.TestSuite, error) {
	return suite, nil
}

func (m *mockAuthService) DeleteTestSuite(ctx context.Context, projectID, testSuiteID string) error {
	return nil
}

func (m *mockAuthService) BatchImportCollection(ctx context.Context, projectID string, folders []*domain.Folder, requests []*domain.Request) error {
	return nil
}

func (m *mockAuthService) SaveRequestHistory(ctx context.Context, projectID string, history *domain.RequestHistory) (*domain.RequestHistory, error) {
	return history, nil
}

func (m *mockAuthService) GetRequestHistories(ctx context.Context, projectID string, limit int) ([]*domain.RequestHistory, error) {
	return []*domain.RequestHistory{
		{ID: "hist-1", ProjectID: projectID, Name: "Test Req", Method: "GET", URL: "https://api.example.com", Status: 200},
	}, nil
}

func (m *mockAuthService) ClearRequestHistories(ctx context.Context, projectID string) error {
	return nil
}

func (m *mockAuthService) GetProjectActivities(ctx context.Context, projectID, entityType, cursor string, limit int) (*domain.ProjectActivityPage, error) {
	return &domain.ProjectActivityPage{Items: []*domain.ProjectActivity{}}, nil
}
func (m *mockAuthService) EnsureProjectWritable(ctx context.Context, projectID string) error {
	return nil
}
func (m *mockAuthService) DeleteRequestHistory(ctx context.Context, id string) error {
	return nil
}

func (m *mockAuthService) SendChatMessage(ctx context.Context, projectID, content string, mentions []domain.ChatMention) error {
	return nil
}

func (m *mockAuthService) GetChatMessages(ctx context.Context, projectID, cursor string, limit int) (*domain.ChatMessagesPage, error) {
	return &domain.ChatMessagesPage{
		Messages: []*domain.ChatMessage{},
	}, nil
}

func (m *mockAuthService) StartChatStream(ctx context.Context, projectID string) error {
	return nil
}

func (m *mockAuthService) StopChatStream(projectID string) {}

func (m *mockAuthService) CreateFeedback(ctx context.Context, subject, message string) (*domain.Feedback, error) {
	return &domain.Feedback{ID: "fb-1", Subject: subject, Status: "pending"}, nil
}

func (m *mockAuthService) ListMyFeedbacks(ctx context.Context, status string, page, limit int) (*domain.FeedbackListResponse, error) {
	return &domain.FeedbackListResponse{Feedbacks: []*domain.Feedback{}, Page: 1, Limit: 20, TotalPages: 1}, nil
}

func (m *mockAuthService) GetFeedbackDetail(ctx context.Context, feedbackID string) (*domain.Feedback, error) {
	return &domain.Feedback{ID: feedbackID, Subject: "Mock", Status: "pending"}, nil
}

func (m *mockAuthService) ReplyFeedback(ctx context.Context, feedbackID, message string) (*domain.Feedback, error) {
	return &domain.Feedback{ID: feedbackID, Subject: "Mock", Status: "pending"}, nil
}





func TestAuthHandler_AllMethods(t *testing.T) {
	mockSvc := &mockAuthService{}
	h := wails.NewAuthHandler(mockSvc)
	ctx := context.Background()

	// 1. Login
	resp, err := h.Login(ctx, "test@example.com", "password")
	if err != nil || resp.User.ID != "usr-1" {
		t.Errorf("Login failed: %v", err)
	}

	// 1b. LoginGuest
	resp, err = h.LoginGuest(ctx)
	if err != nil || resp.User.ID != "guest" || !resp.User.IsGuest {
		t.Errorf("LoginGuest failed: %v", err)
	}

	// 2. Register
	resp, err = h.Register(ctx, "Name", "reg@example.com", "password")
	if err != nil || resp.User.ID != "usr-reg" {
		t.Errorf("Register failed: %v", err)
	}

	// 3. VerifyOTP
	if err := h.VerifyOTP(ctx, "test@example.com", "123456"); err != nil {
		t.Errorf("VerifyOTP failed: %v", err)
	}

	// 4. ResendOTP
	if err := h.ResendOTP(ctx, "test@example.com"); err != nil {
		t.Errorf("ResendOTP failed: %v", err)
	}

	// 5. ForgotPassword
	if err := h.ForgotPassword(ctx, "test@example.com"); err != nil {
		t.Errorf("ForgotPassword failed: %v", err)
	}

	// 6. ResetPassword
	if err := h.ResetPassword(ctx, "test@example.com", "123456", "newpass", "privkey"); err != nil {
		t.Errorf("ResetPassword failed: %v", err)
	}

	// 7. GetLocalKeyPair (Success)
	keys, err := h.GetLocalKeyPair(ctx, "test@example.com")
	if err != nil || keys["public_key"] != "pubKey" || keys["private_key"] != "privKey" {
		t.Errorf("GetLocalKeyPair failed: %v, keys: %+v", err, keys)
	}

	// GetLocalKeyPair (Error fallback)
	mockSvc.getLocalKeyPairFunc = func(ctx context.Context, email string) (string, string, error) {
		return "", "", errors.New("keychain error")
	}
	keysEmpty, err := h.GetLocalKeyPair(ctx, "test@example.com")
	if err != nil || keysEmpty["public_key"] != "" {
		t.Errorf("expected empty keys on error, got: %+v", keysEmpty)
	}

	// 8. Logout
	if err := h.Logout(ctx); err != nil {
		t.Errorf("Logout failed: %v", err)
	}

	// 9. GetCurrentUser
	user := h.GetCurrentUser()
	if user == nil || user.ID != "usr-current" {
		t.Errorf("GetCurrentUser failed: %+v", user)
	}

	// 10. PullWorkspaces
	ws, err := h.PullWorkspaces(ctx)
	if err != nil || len(ws) != 1 {
		t.Errorf("PullWorkspaces failed: %v", err)
	}

	// 11. GetLocalWorkspaces
	wsLocal, err := h.GetLocalWorkspaces(ctx)
	if err != nil || len(wsLocal) != 1 {
		t.Errorf("GetLocalWorkspaces failed: %v", err)
	}

	// 12. UpdateWorkspaceName
	if err := h.UpdateWorkspaceName(ctx, "ws-1", "New Name"); err != nil {
		t.Errorf("UpdateWorkspaceName failed: %v", err)
	}

	// 13. PullProjects
	projs, err := h.PullProjects(ctx, "ws-1")
	if err != nil || len(projs) != 1 {
		t.Errorf("PullProjects failed: %v", err)
	}

	// 14. GetLocalProjects
	projsLocal, err := h.GetLocalProjects(ctx, "ws-1")
	if err != nil || len(projsLocal) != 1 {
		t.Errorf("GetLocalProjects failed: %v", err)
	}

	// 15. CreateProject
	newP, err := h.CreateProject(ctx, "ws-1", "New API", "Desc")
	if err != nil || newP.ID != "p-new" {
		t.Errorf("CreateProject failed: %v", err)
	}

	// 16. UpdateProject
	if err := h.UpdateProject(ctx, "p-1", "Renamed API", "Desc"); err != nil {
		t.Errorf("UpdateProject failed: %v", err)
	}

	// 17. CreateWorkspace
	newWS, err := h.CreateWorkspace(ctx, "New Workspace")
	if err != nil || newWS.ID != "ws-new" {
		t.Errorf("CreateWorkspace failed: %v", err)
	}

	// 18. DeleteWorkspace
	if err := h.DeleteWorkspace(ctx, "ws-1", "password123"); err != nil {
		t.Errorf("DeleteWorkspace failed: %v", err)
	}

	// 19. LeaveWorkspace
	if err := h.LeaveWorkspace(ctx, "ws-2", "password123"); err != nil {
		t.Errorf("LeaveWorkspace failed: %v", err)
	}

	// 19b. DowngradeWorkspace & UpgradeWorkspace & RemoveWorkspaceUser
	if _, err := h.DowngradeWorkspace(ctx, "ws-1"); err != nil {
		t.Errorf("DowngradeWorkspace failed: %v", err)
	}
	if ws, err := h.UpgradeWorkspace(ctx, "ws-1", 4); err != nil || ws == nil || ws.Seats != 4 {
		t.Errorf("UpgradeWorkspace failed: %v, ws=%+v", err, ws)
	}
	if err := h.RemoveWorkspaceUser(ctx, "ws-1", "usr-2"); err != nil {
		t.Errorf("RemoveWorkspaceUser failed: %v", err)
	}

	// 20. TriggerSync
	if err := h.TriggerSync(ctx); err != nil {
		t.Errorf("TriggerSync failed: %v", err)
	}

	// 21. GetTeams
	teams, err := h.GetTeams(ctx, "ws-1")
	if err != nil {
		t.Errorf("GetTeams failed: %v", err)
	}
	if teams == nil {
		t.Error("expected non-nil teams slice")
	}

	// 22. LookupUserByEmail
	lookup, err := h.LookupUserByEmail(ctx, "test@example.com")
	if err != nil || lookup == nil {
		t.Errorf("LookupUserByEmail failed: %v", err)
	}

	// 23. InviteMember
	invited, err := h.InviteMember(ctx, "ws-1", "Bob", "bob@example.com", "member", []string{"p1"})
	if err != nil || invited == nil {
		t.Errorf("InviteMember failed: %v", err)
	}

	// 24. ListInvitations
	invs, err := h.ListInvitations(ctx)
	if err != nil || len(invs) == 0 {
		t.Errorf("ListInvitations failed: %v", err)
	}

	// 25. AcceptInvitation
	accWs, err := h.AcceptInvitation(ctx, "inv-1")
	if err != nil || accWs == nil {
		t.Errorf("AcceptInvitation failed: %v", err)
	}

	// 26. RejectInvitation
	if err := h.RejectInvitation(ctx, "inv-1"); err != nil {
		t.Errorf("RejectInvitation failed: %v", err)
	}

	// 27. CreateInvoice
	newInv, err := h.CreateInvoice(ctx, "ws-1", "subscription", 3, 25000, "BC")
	if err != nil || newInv == nil || newInv.ID != "inv-wh-1" {
		t.Errorf("CreateInvoice failed: %v", err)
	}

	// 28. ListInvoices
	invList, err := h.ListInvoices(ctx, "ws-1", 1, 10, []string{"paid"}, "")
	if err != nil || invList == nil || len(invList.Invoices) == 0 {
		t.Errorf("ListInvoices failed: %v", err)
	}

	// 28. GetPlans
	plans, err := h.GetPlans(ctx)
	if err != nil || len(plans) == 0 {
		t.Errorf("GetPlans failed: %v", err)
	}
	if len(plans[0].Pricings) == 0 || plans[0].Pricings[0].DiscountedPricePerSeat >= plans[0].Pricings[0].OriginalPricePerSeat {
		t.Errorf("expected discounted price < original price")
	}

	// 29. CreateWorkspaceWithBilling
	billingRes, err := h.CreateWorkspaceWithBilling(ctx, "Billing WS", 5, "BC", 0)
	if err != nil || billingRes == nil || billingRes.Workspace == nil || billingRes.Payment == nil {
		t.Errorf("CreateWorkspaceWithBilling failed: %v", err)
	}

	// 30. GetPaymentMethods
	pmRes, err := h.GetPaymentMethods(ctx, 750000)
	if err != nil || pmRes == nil || len(pmRes.PaymentFee) == 0 {
		t.Errorf("GetPaymentMethods failed: %v", err)
	}

	// 31. CheckPaymentStatus
	psRes, err := h.CheckPaymentStatus(ctx, "inv-1")
	if err != nil || psRes == nil || !psRes.IsPaid {
		t.Errorf("CheckPaymentStatus failed: %v", err)
	}

	// 32. RequestHistory Methods
	savedHist, err := h.SaveRequestHistory(ctx, "proj-1", &domain.RequestHistory{ID: "hist-1", Name: "Test Req"})
	if err != nil || savedHist.ID != "hist-1" {
		t.Errorf("SaveRequestHistory failed: %v", err)
	}
	histList, err := h.GetRequestHistories(ctx, "proj-1", 10)
	if err != nil || len(histList) != 1 {
		t.Errorf("GetRequestHistories failed: %v", err)
	}
	if err := h.DeleteRequestHistory(ctx, "hist-1"); err != nil {
		t.Errorf("DeleteRequestHistory failed: %v", err)
	}
	if err := h.ClearRequestHistories(ctx, "proj-1"); err != nil {
		t.Errorf("ClearRequestHistories failed: %v", err)
	}

	// 33. Chat Methods
	if err := h.SendChatMessage(ctx, "proj-1", "Hello team!", nil); err != nil {
		t.Errorf("SendChatMessage failed: %v", err)
	}
	chatPage, err := h.GetChatMessages(ctx, "proj-1", "", 50)
	if err != nil || chatPage == nil {
		t.Errorf("GetChatMessages failed: %v", err)
	}
	if err := h.StartChatStream(ctx, "proj-1"); err != nil {
		t.Errorf("StartChatStream failed: %v", err)
	}

	// 34. BatchImportCollection
	if err := h.BatchImportCollection(ctx, "proj-1", []*domain.Folder{{ID: "f1", Name: "F1"}}, []*domain.Request{{ID: "r1", Name: "R1"}}); err != nil {
		t.Errorf("BatchImportCollection failed: %v", err)
	}
	h.StopChatStream("proj-1")
}

