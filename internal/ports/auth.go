package ports

import (
	"context"

	"github.com/kodahq-cloud/api/internal/domain"
	pb "github.com/kodahq-cloud/proto/gen/go/koda-api/v1"
)


// AuthClient defines the port for communicating with the external auth API server
type AuthClient interface {
	PostLogin(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error)
	PostRegister(ctx context.Context, req domain.RegisterRequest) (*domain.AuthResponse, error)
	PostVerifyOTP(ctx context.Context, email, otp string) error
	PostResendOTP(ctx context.Context, email string) error
	PostForgotPassword(ctx context.Context, email string) error
	PostResetPassword(ctx context.Context, email, otp, newPassword, encryptedPrivateKey, publicKey string) error
	PostLogout(ctx context.Context, accessToken string) error
	PostRefreshToken(ctx context.Context, refreshToken string) (*domain.AuthTokens, error)
	PullWorkspaces(ctx context.Context, accessToken, lastSync string) ([]*domain.Workspace, error)
	PostCreateWorkspace(ctx context.Context, accessToken, name, dekEncrypted string, seats int, isDefault ...bool) (*domain.Workspace, error)
	PutUpdateWorkspace(ctx context.Context, accessToken, workspaceID, name string) error
	DeleteWorkspace(ctx context.Context, accessToken, workspaceID, password string) error
	ListTrashedWorkspaces(ctx context.Context, accessToken string) ([]*domain.Workspace, error)
	RestoreWorkspace(ctx context.Context, accessToken, workspaceID string) (*domain.Workspace, error)
	PostLeaveWorkspace(ctx context.Context, accessToken, workspaceID, password string) error
	PostDowngradeWorkspace(ctx context.Context, accessToken, workspaceID string) (*domain.Workspace, error)
	PostUpgradeWorkspace(ctx context.Context, accessToken, workspaceID string, seats int) (*domain.Workspace, error)
	PostRemoveWorkspaceUser(ctx context.Context, accessToken, workspaceID, targetUserID string) error
	PullProjects(ctx context.Context, accessToken, workspaceID, lastSync string) ([]*domain.Project, error)
	PostCreateProject(ctx context.Context, accessToken, workspaceID, name, description string) (*domain.Project, error)
	PutUpdateProject(ctx context.Context, accessToken, projectID, name, description string) error
	DeleteProject(ctx context.Context, accessToken, projectID string) error
	GetTeams(ctx context.Context, accessToken, workspaceID string) (*domain.WorkspaceTeamsResponse, error)
	LookupUserByEmail(ctx context.Context, accessToken, email string) (*domain.UserLookupResponse, error)
	InviteMember(ctx context.Context, accessToken, workspaceID, name, email, role string, projects []string, dekEncrypted, inviteKey string) (*domain.TeamMember, error)
	ListInvitations(ctx context.Context, accessToken string) ([]*domain.WorkspaceInvitation, error)
	ResendInvitation(ctx context.Context, accessToken, workspaceID, targetUserID string) (int64, error)
	RevokeInvitation(ctx context.Context, accessToken, workspaceID, targetUserID string) error
	AcceptInvitation(ctx context.Context, accessToken, invitationID, dekEncrypted string) (*domain.Workspace, error)
	RejectInvitation(ctx context.Context, accessToken, invitationID string) error
	CreateInvoice(ctx context.Context, accessToken, workspaceID string, invType string, seats int, price float64, paymentMethod string) (*domain.Invoice, error)
	CreateSubscriptionInvoice(ctx context.Context, accessToken, planID, invType, paymentMethod, voucherCode string) (*domain.Invoice, error)
	ValidateVoucher(ctx context.Context, accessToken, planID, code string) (*domain.VoucherValidation, error)
	ListInvoices(ctx context.Context, accessToken, workspaceID string, page, limit int, statuses []string, search string) (*domain.InvoiceListResponse, error)
	GetPlans(ctx context.Context, accessToken string) ([]*domain.Plan, error)
	GetPaymentMethods(ctx context.Context, accessToken string, amount int64) (*domain.PaymentMethodResponse, error)
	CreatePaymentTransaction(ctx context.Context, accessToken, invoiceID, paymentMethod string) (*domain.PaymentTransactionResponse, error)
	CheckPaymentStatus(ctx context.Context, accessToken, invoiceID string) (*domain.PaymentStatusResponse, error)
	CancelInvoice(ctx context.Context, accessToken, invoiceID string) (*domain.Invoice, error)
	GetUserProjectAccess(ctx context.Context, accessToken, workspaceID, targetUserID string) (*domain.UserProjectAccessResult, error)
	SetUserProjectAccess(ctx context.Context, accessToken, workspaceID, targetUserID string, assignments []domain.ProjectAccessAssignment) ([]*domain.MemberProjectAccess, error)
	GetProjectMembers(ctx context.Context, accessToken, workspaceID, projectID string) (*domain.ProjectMembersResult, error)
	SetProjectMembers(ctx context.Context, accessToken, workspaceID, projectID string, assignments []domain.ProjectMemberAssignment) ([]*domain.ProjectMemberDetail, error)
	UpdateProfile(ctx context.Context, accessToken, name, timezone, language, theme string) (*domain.User, error)
	RequestChangeEmail(ctx context.Context, accessToken, newEmail string) error
	VerifyChangeEmail(ctx context.Context, accessToken, newEmail, otp string) (*domain.User, error)
	ChangePassword(ctx context.Context, accessToken, oldPassword, newPassword string) error
	ListSessions(ctx context.Context, accessToken string) ([]*domain.UserSession, error)
	RevokeSession(ctx context.Context, accessToken, sessionID string) error
	RevokeAllOtherSessions(ctx context.Context, accessToken string) error
	GetCurrentUser(ctx context.Context, accessToken string) (*domain.User, error)
	PostDowngradeToFree(ctx context.Context, accessToken string) (*domain.User, error)
	PullEnvironments(ctx context.Context, accessToken, projectID, lastSync string) ([]*domain.Environment, error)
	UpsertEnvironment(ctx context.Context, accessToken, projectID string, env *domain.Environment) (*domain.Environment, error)
	DeleteEnvironment(ctx context.Context, accessToken, projectID, envID string) error
	SyncEnvironments(ctx context.Context, accessToken, projectID string, envs []*domain.Environment) ([]*domain.Environment, error)
	PullFolders(ctx context.Context, accessToken, projectID, lastSync string) ([]*domain.Folder, error)
	UpsertFolder(ctx context.Context, accessToken, projectID string, folder *domain.Folder) (*domain.Folder, error)
	DeleteFolder(ctx context.Context, accessToken, projectID, folderID string) error
	SyncFolders(ctx context.Context, accessToken, projectID string, folders []*domain.Folder) ([]*domain.Folder, error)
	PullRequests(ctx context.Context, accessToken, projectID, lastSync string) ([]*domain.Request, error)
	UpsertRequest(ctx context.Context, accessToken, projectID string, req *domain.Request) (*domain.Request, error)
	DeleteRequest(ctx context.Context, accessToken, projectID, requestID string) error
	SyncRequests(ctx context.Context, accessToken, projectID string, requests []*domain.Request) ([]*domain.Request, error)
	PullTestSuites(ctx context.Context, accessToken, projectID, lastSync string) ([]*domain.TestSuite, error)
	UpsertTestSuite(ctx context.Context, accessToken, projectID string, suite *domain.TestSuite) (*domain.TestSuite, error)
	DeleteTestSuite(ctx context.Context, accessToken, projectID, testSuiteID string) error
	SyncTestSuites(ctx context.Context, accessToken, projectID string, suites []*domain.TestSuite) ([]*domain.TestSuite, error)
	PushProjectActivities(ctx context.Context, accessToken, projectID string, activities []*domain.ProjectActivity) (acceptedIDs []string, err error)
	PullProjectActivities(ctx context.Context, accessToken, projectID, cursor string, limit int) (activities []*domain.ProjectActivity, nextCursor string, hasMore bool, err error)
	StreamEvents(ctx context.Context, accessToken string, workspaceIDs []string) (pb.EventService_StreamEventsClient, error)
	SendChatMessage(ctx context.Context, accessToken, projectID, encryptedContent string, mentions []domain.ChatMention) (*domain.ChatMessage, error)
	GetChatMessages(ctx context.Context, accessToken, projectID, cursor string, limit int) (*domain.ChatMessagesPage, error)
	StreamChatMessages(ctx context.Context, accessToken, projectID string) (pb.ChatService_StreamChatMessagesClient, error)
	CreateFeedback(ctx context.Context, accessToken string, req domain.CreateFeedbackRequest) (*domain.Feedback, error)
	ListMyFeedbacks(ctx context.Context, accessToken, status string, page, limit int) (*domain.FeedbackListResponse, error)
	GetFeedbackDetail(ctx context.Context, accessToken, feedbackID string) (*domain.Feedback, error)
	ReplyFeedback(ctx context.Context, accessToken, feedbackID, message string) (*domain.Feedback, error)
	SetupEncryptionKeys(ctx context.Context, accessToken, publicKey, encryptedPrivateKey string) (*domain.User, error)
	VerifyPassword(ctx context.Context, accessToken, password string) (bool, error)
	SetPassword(ctx context.Context, accessToken, newPassword string) error
	GetOAuthConfig(ctx context.Context, provider string) (*domain.OAuthProviderConfig, error)
	OAuthLogin(ctx context.Context, provider, code, codeVerifier, redirectURI, deviceName string) (*domain.AuthResponse, error)
	OAuthLoginWithIDToken(ctx context.Context, provider, idToken, deviceName string) (*domain.AuthResponse, error)
	ListLinkedIdentities(ctx context.Context, accessToken string) (*domain.LinkedIdentitiesResult, error)
	LinkOAuthIdentity(ctx context.Context, accessToken, provider, code, codeVerifier, redirectURI string) (*domain.OAuthIdentity, error)
	UnlinkOAuthIdentity(ctx context.Context, accessToken, provider string) error
	CreateDeviceApproval(ctx context.Context, accessToken, tempPublicKey, deviceName string) (*domain.DeviceApprovalInfo, error)
	ListPendingDeviceApprovals(ctx context.Context, accessToken string) ([]*domain.DeviceApprovalInfo, error)
	ApproveDevice(ctx context.Context, accessToken, requestID, encryptedPayload string) error
	RejectDeviceApproval(ctx context.Context, accessToken, requestID string) error
	GetDeviceApprovalStatus(ctx context.Context, accessToken, requestID string) (*domain.DeviceApprovalInfo, error)
	Ping(ctx context.Context) bool
}


// Auth defines the primary port for authentication application logic
type Auth interface {
	Login(ctx context.Context, req domain.LoginRequest) (*domain.AuthResponse, error)
	LoginGuest(ctx context.Context) (*domain.AuthResponse, error)
	Register(ctx context.Context, req domain.RegisterRequest) (*domain.AuthResponse, error)
	VerifyOTP(ctx context.Context, email, otp string) error
	ResendOTP(ctx context.Context, email string) error
	ForgotPassword(ctx context.Context, email string) error
	ResetPassword(ctx context.Context, email, otp, newPassword, privateKeyPEM string) error
	GetLocalKeyPair(ctx context.Context, email string) (publicKey, privateKey string, err error)
	Logout(ctx context.Context) error
	RefreshToken(ctx context.Context) error
	GetSessionToken() string
	GetCurrentUser() *domain.User
	UpdateProfile(ctx context.Context, name, timezone, language, theme string) (*domain.User, error)
	RequestChangeEmail(ctx context.Context, newEmail string) error
	VerifyChangeEmail(ctx context.Context, newEmail, otp string) (*domain.User, error)
	ChangePassword(ctx context.Context, oldPassword, newPassword string) error
	ListSessions(ctx context.Context) ([]*domain.UserSession, error)
	RevokeSession(ctx context.Context, sessionID string) error
	RevokeAllOtherSessions(ctx context.Context) error
	RefreshCurrentUser(ctx context.Context) (*domain.User, error)
	DowngradeToFree(ctx context.Context) (*domain.User, error)
	PullWorkspaces(ctx context.Context) ([]*domain.Workspace, error)
	GetLocalWorkspaces(ctx context.Context) ([]*domain.Workspace, error)
	CreateWorkspace(ctx context.Context, name string, seats ...int) (*domain.Workspace, error)
	CreateWorkspaceWithBilling(ctx context.Context, name string, seats int, paymentMethod string, price float64) (*domain.CreateWorkspaceWithBillingResult, error)
	GetPaymentMethods(ctx context.Context, amount int64) (*domain.PaymentMethodResponse, error)
	CreatePaymentTransaction(ctx context.Context, invoiceID, paymentMethod string) (*domain.PaymentTransactionResponse, error)
	CheckPaymentStatus(ctx context.Context, invoiceID string) (*domain.PaymentStatusResponse, error)
	CancelInvoice(ctx context.Context, invoiceID string) (*domain.Invoice, error)
	UpdateWorkspaceName(ctx context.Context, workspaceID, name string) error
	DeleteWorkspace(ctx context.Context, workspaceID, password string) error
	ListTrashedWorkspaces(ctx context.Context) ([]*domain.Workspace, error)
	RestoreWorkspace(ctx context.Context, workspaceID string) (*domain.Workspace, error)
	LeaveWorkspace(ctx context.Context, workspaceID, password string) error
	DowngradeWorkspace(ctx context.Context, workspaceID string) (*domain.Workspace, error)
	UpgradeWorkspace(ctx context.Context, workspaceID string, seats int) (*domain.Workspace, error)
	RemoveWorkspaceUser(ctx context.Context, workspaceID, targetUserID string) error
	PullProjects(ctx context.Context, workspaceID string) ([]*domain.Project, error)
	GetLocalProjects(ctx context.Context, workspaceID string) ([]*domain.Project, error)
	CreateProject(ctx context.Context, workspaceID, name, description string) (*domain.Project, error)
	UpdateProject(ctx context.Context, projectID, name, description string) error
	DeleteProject(ctx context.Context, projectID string) error
	GetUserProjectAccess(ctx context.Context, workspaceID, targetUserID string) (*domain.UserProjectAccessResult, error)
	SetUserProjectAccess(ctx context.Context, workspaceID, targetUserID string, assignments []domain.ProjectAccessAssignment) ([]*domain.MemberProjectAccess, error)
	GetProjectMembers(ctx context.Context, workspaceID, projectID string) (*domain.ProjectMembersResult, error)
	SetProjectMembers(ctx context.Context, workspaceID, projectID string, assignments []domain.ProjectMemberAssignment) ([]*domain.ProjectMemberDetail, error)
	GetEnvironments(ctx context.Context, projectID string) ([]*domain.Environment, error)
	SaveEnvironment(ctx context.Context, projectID string, env *domain.Environment) (*domain.Environment, error)
	DeleteEnvironment(ctx context.Context, projectID, envID string) error
	GetFolders(ctx context.Context, projectID string) ([]*domain.Folder, error)
	SaveFolder(ctx context.Context, projectID string, folder *domain.Folder) (*domain.Folder, error)
	DeleteFolder(ctx context.Context, projectID, folderID string) error
	GetRequests(ctx context.Context, projectID string) ([]*domain.Request, error)
	SaveRequest(ctx context.Context, projectID string, req *domain.Request) (*domain.Request, error)
	DeleteRequest(ctx context.Context, projectID, requestID string) error
	GetTestSuites(ctx context.Context, projectID string) ([]*domain.TestSuite, error)
	SaveTestSuite(ctx context.Context, projectID string, suite *domain.TestSuite) (*domain.TestSuite, error)
	DeleteTestSuite(ctx context.Context, projectID, testSuiteID string) error
	BatchImportCollection(ctx context.Context, projectID string, folders []*domain.Folder, requests []*domain.Request) error
	SaveRequestHistory(ctx context.Context, projectID string, history *domain.RequestHistory) (*domain.RequestHistory, error)
	GetRequestHistories(ctx context.Context, projectID string, limit int) ([]*domain.RequestHistory, error)
	ClearRequestHistories(ctx context.Context, projectID string) error
	DeleteRequestHistory(ctx context.Context, id string) error
	// GetProjectActivities returns a page of a project's activity history (newest first). entityType may be empty;
	// cursor is the NextCursor of the previous page. Remote entries are pulled in the background.
	GetProjectActivities(ctx context.Context, projectID, entityType, cursor string, limit int) (*domain.ProjectActivityPage, error)
	// EnsureProjectWritable returns domain.ErrWorkspaceReadOnly when the project's workspace subscription has expired
	EnsureProjectWritable(ctx context.Context, projectID string) error
	GetTeams(ctx context.Context, workspaceID string) (*domain.WorkspaceTeamsResponse, error)
	LookupUserByEmail(ctx context.Context, email string) (*domain.UserLookupResponse, error)
	InviteMember(ctx context.Context, workspaceID, name, email, role string, projects []string) (*domain.TeamMember, error)
	ListInvitations(ctx context.Context) ([]*domain.WorkspaceInvitation, error)
	ResendInvitation(ctx context.Context, workspaceID, targetUserID string) (int64, error)
	RevokeInvitation(ctx context.Context, workspaceID, targetUserID string) error
	AcceptInvitation(ctx context.Context, invitationID string) (*domain.Workspace, error)
	RejectInvitation(ctx context.Context, invitationID string) error
	CreateInvoice(ctx context.Context, workspaceID string, invType string, seats int, price float64, paymentMethod string) (*domain.Invoice, error)
	CreateSubscriptionInvoice(ctx context.Context, planID, invType, paymentMethod, voucherCode string) (*domain.Invoice, error)
	ValidateVoucher(ctx context.Context, planID, code string) (*domain.VoucherValidation, error)
	ListInvoices(ctx context.Context, workspaceID string, page, limit int, statuses []string, search string) (*domain.InvoiceListResponse, error)
	GetPlans(ctx context.Context) ([]*domain.Plan, error)
	TriggerSync(ctx context.Context) error
	StartAutoSync(ctx context.Context)
	StopAutoSync()
	CheckServerStatus(ctx context.Context) bool
	SendChatMessage(ctx context.Context, projectID, content string, mentions []domain.ChatMention) error
	GetChatMessages(ctx context.Context, projectID, cursor string, limit int) (*domain.ChatMessagesPage, error)
	StartChatStream(ctx context.Context, projectID string) error
	StopChatStream(projectID string)
	CreateFeedback(ctx context.Context, subject, message string) (*domain.Feedback, error)
	ListMyFeedbacks(ctx context.Context, status string, page, limit int) (*domain.FeedbackListResponse, error)
	GetFeedbackDetail(ctx context.Context, feedbackID string) (*domain.Feedback, error)
	ReplyFeedback(ctx context.Context, feedbackID, message string) (*domain.Feedback, error)
	GetKeyStatus() string
	UnlockWithRecoveryCode(ctx context.Context, recoveryCode string) error
	SetupEncryptionKeys(ctx context.Context) (string, error)
	ViewRecoveryCode(ctx context.Context, password string) (string, error)
	ViewRecoveryCodeViaOAuth(ctx context.Context, provider string) (string, error)
	RotateRecoveryCode(ctx context.Context) (string, error)
	ResetEncryptionKeys(ctx context.Context) (string, error)
	SetPassword(ctx context.Context, newPassword string) error
	OAuthLogin(ctx context.Context, provider string) (*domain.AuthResponse, error)
	GetGoogleWebClientID(ctx context.Context) (string, error)
	OAuthLoginWithIDToken(ctx context.Context, provider, idToken string) (*domain.AuthResponse, error)
	ListLinkedIdentities(ctx context.Context) (*domain.LinkedIdentitiesResult, error)
	LinkOAuthIdentity(ctx context.Context, provider string) (*domain.OAuthIdentity, error)
	UnlinkOAuthIdentity(ctx context.Context, provider string) error
	StartDeviceApproval(ctx context.Context) (*domain.DeviceApprovalInfo, error)
	PollDeviceApproval(ctx context.Context, requestID string) (*domain.DeviceApprovalInfo, error)
	ListPendingDeviceApprovals(ctx context.Context) ([]*domain.DeviceApprovalInfo, error)
	ApproveDeviceRequest(ctx context.Context, requestID, tempPublicKey string) error
	RejectDeviceApproval(ctx context.Context, requestID string) error
}



