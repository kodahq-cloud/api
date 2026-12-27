package wails

import (
	"context"

	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/ports"
)

// AuthHandler exposes auth methods for Wails bindings
type AuthHandler struct {
	auth ports.Auth
}

// NewAuthHandler creates a new Wails AuthHandler adapter
func NewAuthHandler(auth ports.Auth) *AuthHandler {
	return &AuthHandler{
		auth: auth,
	}
}

// Login handles user login from Wails frontend
func (h *AuthHandler) Login(ctx context.Context, email, password string) (*domain.AuthResponse, error) {
	req := domain.LoginRequest{
		Email:    email,
		Password: password,
	}
	return h.auth.Login(ctx, req)
}

// LoginGuest handles guest login from Wails frontend
func (h *AuthHandler) LoginGuest(ctx context.Context) (*domain.AuthResponse, error) {
	return h.auth.LoginGuest(ctx)
}

// Register handles user registration from Wails frontend
func (h *AuthHandler) Register(ctx context.Context, name, email, password string) (*domain.AuthResponse, error) {
	req := domain.RegisterRequest{
		Name:     name,
		Email:    email,
		Password: password,
	}
	return h.auth.Register(ctx, req)
}

// VerifyOTP handles email OTP verification from Wails frontend
func (h *AuthHandler) VerifyOTP(ctx context.Context, email, otp string) error {
	return h.auth.VerifyOTP(ctx, email, otp)
}

// ResendOTP handles resending email OTP from Wails frontend
func (h *AuthHandler) ResendOTP(ctx context.Context, email string) error {
	return h.auth.ResendOTP(ctx, email)
}

// ForgotPassword handles requesting a password reset OTP from Wails frontend
func (h *AuthHandler) ForgotPassword(ctx context.Context, email string) error {
	return h.auth.ForgotPassword(ctx, email)
}

// ResetPassword handles resetting password with OTP from Wails frontend
func (h *AuthHandler) ResetPassword(ctx context.Context, email, otp, newPassword, privateKeyPEM string) error {
	return h.auth.ResetPassword(ctx, email, otp, newPassword, privateKeyPEM)
}

// GetLocalKeyPair checks and retrieves public and private key from local OS Keychain
func (h *AuthHandler) GetLocalKeyPair(ctx context.Context, email string) (map[string]string, error) {
	pub, priv, err := h.auth.GetLocalKeyPair(ctx, email)
	if err != nil {
		return map[string]string{
			"public_key":  "",
			"private_key": "",
		}, nil
	}
	return map[string]string{
		"public_key":  pub,
		"private_key": priv,
	}, nil
}

// Logout handles user logout from Wails frontend
func (h *AuthHandler) Logout(ctx context.Context) error {
	return h.auth.Logout(ctx)
}

// RefreshToken requests a new access token using the stored refresh token
func (h *AuthHandler) RefreshToken(ctx context.Context) error {
	return h.auth.RefreshToken(ctx)
}

// GetCurrentUser returns the currently logged in user info
func (h *AuthHandler) GetCurrentUser() *domain.User {
	return h.auth.GetCurrentUser()
}

// PullWorkspaces triggers workspace pull from server and updates local SQLite
func (h *AuthHandler) PullWorkspaces(ctx context.Context) ([]*domain.Workspace, error) {
	return h.auth.PullWorkspaces(ctx)
}

// GetLocalWorkspaces retrieves workspaces from local SQLite
func (h *AuthHandler) GetLocalWorkspaces(ctx context.Context) ([]*domain.Workspace, error) {
	return h.auth.GetLocalWorkspaces(ctx)
}

// UpdateWorkspaceName updates the name of a workspace locally and on server
func (h *AuthHandler) UpdateWorkspaceName(ctx context.Context, workspaceID, name string) error {
	return h.auth.UpdateWorkspaceName(ctx, workspaceID, name)
}

// PullProjects triggers project pull from server for given workspace and updates local SQLite
func (h *AuthHandler) PullProjects(ctx context.Context, workspaceID string) ([]*domain.Project, error) {
	return h.auth.PullProjects(ctx, workspaceID)
}

// GetLocalProjects retrieves projects for a workspace from local SQLite
func (h *AuthHandler) GetLocalProjects(ctx context.Context, workspaceID string) ([]*domain.Project, error) {
	return h.auth.GetLocalProjects(ctx, workspaceID)
}

// CreateProject creates a new project locally and pushes to server
func (h *AuthHandler) CreateProject(ctx context.Context, workspaceID, name, description string) (*domain.Project, error) {
	return h.auth.CreateProject(ctx, workspaceID, name, description)
}

// UpdateProject updates an existing project locally and pushes to server
func (h *AuthHandler) UpdateProject(ctx context.Context, projectID, name, description string) error {
	return h.auth.UpdateProject(ctx, projectID, name, description)
}

// DeleteProject deletes an existing project locally and pushes to server
func (h *AuthHandler) DeleteProject(ctx context.Context, projectID string) error {
	return h.auth.DeleteProject(ctx, projectID)
}

// GetEnvironments retrieves environments for a project with offline-first support
func (h *AuthHandler) GetEnvironments(ctx context.Context, projectID string) ([]*domain.Environment, error) {
	return h.auth.GetEnvironments(ctx, projectID)
}

// SaveEnvironment creates or updates an environment locally and syncs to server
func (h *AuthHandler) SaveEnvironment(ctx context.Context, projectID string, env *domain.Environment) (*domain.Environment, error) {
	return h.auth.SaveEnvironment(ctx, projectID, env)
}

// DeleteEnvironment removes an environment locally and syncs to server
func (h *AuthHandler) DeleteEnvironment(ctx context.Context, projectID, envID string) error {
	return h.auth.DeleteEnvironment(ctx, projectID, envID)
}

// GetFolders retrieves folders for a project with offline-first support
func (h *AuthHandler) GetFolders(ctx context.Context, projectID string) ([]*domain.Folder, error) {
	return h.auth.GetFolders(ctx, projectID)
}

// SaveFolder creates or updates a folder locally and syncs to server
func (h *AuthHandler) SaveFolder(ctx context.Context, projectID string, folder *domain.Folder) (*domain.Folder, error) {
	return h.auth.SaveFolder(ctx, projectID, folder)
}

// DeleteFolder removes a folder locally and syncs to server
func (h *AuthHandler) DeleteFolder(ctx context.Context, projectID, folderID string) error {
	return h.auth.DeleteFolder(ctx, projectID, folderID)
}

// GetRequests retrieves requests for a project with offline-first support
func (h *AuthHandler) GetRequests(ctx context.Context, projectID string) ([]*domain.Request, error) {
	return h.auth.GetRequests(ctx, projectID)
}


// SaveRequest creates or updates a request locally and syncs to server
func (h *AuthHandler) SaveRequest(ctx context.Context, projectID string, req *domain.Request) (*domain.Request, error) {
	return h.auth.SaveRequest(ctx, projectID, req)
}

// DeleteRequest removes a request locally and syncs to server
func (h *AuthHandler) DeleteRequest(ctx context.Context, projectID, requestID string) error {
	return h.auth.DeleteRequest(ctx, projectID, requestID)
}

func (h *AuthHandler) GetTestSuites(ctx context.Context, projectID string) ([]*domain.TestSuite, error) {
	return h.auth.GetTestSuites(ctx, projectID)
}

func (h *AuthHandler) SaveTestSuite(ctx context.Context, projectID string, suite *domain.TestSuite) (*domain.TestSuite, error) {
	return h.auth.SaveTestSuite(ctx, projectID, suite)
}

func (h *AuthHandler) DeleteTestSuite(ctx context.Context, projectID, testSuiteID string) error {
	return h.auth.DeleteTestSuite(ctx, projectID, testSuiteID)
}

// BatchImportCollection batch saves folders and requests locally in 1 transaction and syncs to server asynchronously
func (h *AuthHandler) BatchImportCollection(ctx context.Context, projectID string, folders []*domain.Folder, requests []*domain.Request) error {
	return h.auth.BatchImportCollection(ctx, projectID, folders, requests)
}

// SaveRequestHistory saves an encrypted request & response history record to local SQLite
func (h *AuthHandler) SaveRequestHistory(ctx context.Context, projectID string, history *domain.RequestHistory) (*domain.RequestHistory, error) {
	return h.auth.SaveRequestHistory(ctx, projectID, history)
}

// GetRequestHistories retrieves decrypted request histories from local SQLite
func (h *AuthHandler) GetRequestHistories(ctx context.Context, projectID string, limit int) ([]*domain.RequestHistory, error) {
	return h.auth.GetRequestHistories(ctx, projectID, limit)
}

// ClearRequestHistories clears all request histories for a project from local SQLite
func (h *AuthHandler) ClearRequestHistories(ctx context.Context, projectID string) error {
	return h.auth.ClearRequestHistories(ctx, projectID)
}

// GetProjectActivities returns a page of the project's activity history (newest first)
func (h *AuthHandler) GetProjectActivities(ctx context.Context, projectID, entityType, cursor string, limit int) (*domain.ProjectActivityPage, error) {
	return h.auth.GetProjectActivities(ctx, projectID, entityType, cursor, limit)
}

// EnsureProjectWritable returns an error when the project's workspace is read-only (subscription expired)
func (h *AuthHandler) EnsureProjectWritable(ctx context.Context, projectID string) error {
	return h.auth.EnsureProjectWritable(ctx, projectID)
}

// DeleteRequestHistory removes a single request history entry from local SQLite
func (h *AuthHandler) DeleteRequestHistory(ctx context.Context, id string) error {
	return h.auth.DeleteRequestHistory(ctx, id)
}




// CreateWorkspace creates a new workspace locally and pushes to server
func (h *AuthHandler) CreateWorkspace(ctx context.Context, name string) (*domain.Workspace, error) {
	return h.auth.CreateWorkspace(ctx, name)
}

// DeleteWorkspace deletes a workspace locally and on server
func (h *AuthHandler) DeleteWorkspace(ctx context.Context, workspaceID, password string) error {
	return h.auth.DeleteWorkspace(ctx, workspaceID, password)
}

// ListTrashedWorkspaces returns workspaces in Trash (deleted within the last 30 days)
func (h *AuthHandler) ListTrashedWorkspaces(ctx context.Context) ([]*domain.Workspace, error) {
	return h.auth.ListTrashedWorkspaces(ctx)
}

// RestoreWorkspace restores a trashed workspace back to active
func (h *AuthHandler) RestoreWorkspace(ctx context.Context, workspaceID string) (*domain.Workspace, error) {
	return h.auth.RestoreWorkspace(ctx, workspaceID)
}

// LeaveWorkspace leaves a workspace locally and on server
func (h *AuthHandler) LeaveWorkspace(ctx context.Context, workspaceID, password string) error {
	return h.auth.LeaveWorkspace(ctx, workspaceID, password)
}

// DowngradeWorkspace downgrades workspace to Free plan
func (h *AuthHandler) DowngradeWorkspace(ctx context.Context, workspaceID string) (*domain.Workspace, error) {
	return h.auth.DowngradeWorkspace(ctx, workspaceID)
}

// UpgradeWorkspace upgrades workspace to Pro plan with specified seats (min 3)
func (h *AuthHandler) UpgradeWorkspace(ctx context.Context, workspaceID string, seats int) (*domain.Workspace, error) {
	return h.auth.UpgradeWorkspace(ctx, workspaceID, seats)
}

// RemoveWorkspaceUser removes a member from workspace
func (h *AuthHandler) RemoveWorkspaceUser(ctx context.Context, workspaceID, targetUserID string) error {
	return h.auth.RemoveWorkspaceUser(ctx, workspaceID, targetUserID)
}

// GetTeams retrieves workspace team members online from server
func (h *AuthHandler) GetTeams(ctx context.Context, workspaceID string) (*domain.WorkspaceTeamsResponse, error) {
	return h.auth.GetTeams(ctx, workspaceID)
}

// LookupUserByEmail looks up user status and public key by email
func (h *AuthHandler) LookupUserByEmail(ctx context.Context, email string) (*domain.UserLookupResponse, error) {
	return h.auth.LookupUserByEmail(ctx, email)
}

// InviteMember invites a member to workspace with DEK encryption
func (h *AuthHandler) InviteMember(ctx context.Context, workspaceID, name, email, role string, projects []string) (*domain.TeamMember, error) {
	return h.auth.InviteMember(ctx, workspaceID, name, email, role, projects)
}

// ListInvitations lists all pending workspace invitations for the current user
func (h *AuthHandler) ListInvitations(ctx context.Context) ([]*domain.WorkspaceInvitation, error) {
	return h.auth.ListInvitations(ctx)
}

// AcceptInvitation accepts a workspace invitation and decrypts/re-encrypts DEK
func (h *AuthHandler) AcceptInvitation(ctx context.Context, invitationID string) (*domain.Workspace, error) {
	return h.auth.AcceptInvitation(ctx, invitationID)
}

// RejectInvitation declines a workspace invitation
func (h *AuthHandler) RejectInvitation(ctx context.Context, invitationID string) error {
	return h.auth.RejectInvitation(ctx, invitationID)
}

// CreateInvoice creates a new invoice for a workspace
func (h *AuthHandler) CreateInvoice(ctx context.Context, workspaceID string, invType string, seats int, price float64, paymentMethod string) (*domain.Invoice, error) {
	return h.auth.CreateInvoice(ctx, workspaceID, invType, seats, price, paymentMethod)
}

// CreateSubscriptionInvoice creates a user-level Pro subscription or renewal invoice
func (h *AuthHandler) CreateSubscriptionInvoice(ctx context.Context, planID, invType, paymentMethod, voucherCode string) (*domain.Invoice, error) {
	return h.auth.CreateSubscriptionInvoice(ctx, planID, invType, paymentMethod, voucherCode)
}

// ValidateVoucher checks if a voucher code is valid for the selected plan and current user
func (h *AuthHandler) ValidateVoucher(ctx context.Context, planID, code string) (*domain.VoucherValidation, error) {
	return h.auth.ValidateVoucher(ctx, planID, code)
}

// RefreshCurrentUser fetches the latest authenticated user profile and subscription status from server
func (h *AuthHandler) RefreshCurrentUser(ctx context.Context) (*domain.User, error) {
	return h.auth.RefreshCurrentUser(ctx)
}

// DowngradeToFree switches an expired or active Pro user back to the Free offline plan
func (h *AuthHandler) DowngradeToFree(ctx context.Context) (*domain.User, error) {
	return h.auth.DowngradeToFree(ctx)
}

// ListInvoices lists invoices directly online from server
func (h *AuthHandler) ListInvoices(ctx context.Context, workspaceID string, page, limit int, statuses []string, search string) (*domain.InvoiceListResponse, error) {
	return h.auth.ListInvoices(ctx, workspaceID, page, limit, statuses, search)
}

// GetPlans fetches available subscription plans and seat pricing online from server
func (h *AuthHandler) GetPlans(ctx context.Context) ([]*domain.Plan, error) {
	return h.auth.GetPlans(ctx)
}

// CreateWorkspaceWithBilling creates a workspace, generates a subscription invoice, and initiates payment with Duitku
func (h *AuthHandler) CreateWorkspaceWithBilling(ctx context.Context, name string, seats int, paymentMethod string, price float64) (*domain.CreateWorkspaceWithBillingResult, error) {
	return h.auth.CreateWorkspaceWithBilling(ctx, name, seats, paymentMethod, price)
}

// GetPaymentMethods fetches active payment methods and fee structures from Duitku
func (h *AuthHandler) GetPaymentMethods(ctx context.Context, amount int64) (*domain.PaymentMethodResponse, error) {
	return h.auth.GetPaymentMethods(ctx, amount)
}

// CreatePaymentTransaction initiates or retrieves an online payment transaction for an existing invoice
func (h *AuthHandler) CreatePaymentTransaction(ctx context.Context, invoiceID, paymentMethod string) (*domain.PaymentTransactionResponse, error) {
	return h.auth.CreatePaymentTransaction(ctx, invoiceID, paymentMethod)
}

// CancelInvoice cancels a pending invoice on the server
func (h *AuthHandler) CancelInvoice(ctx context.Context, invoiceID string) (*domain.Invoice, error) {
	return h.auth.CancelInvoice(ctx, invoiceID)
}

// CheckPaymentStatus queries the payment gateway to verify transaction status
func (h *AuthHandler) CheckPaymentStatus(ctx context.Context, invoiceID string) (*domain.PaymentStatusResponse, error) {
	return h.auth.CheckPaymentStatus(ctx, invoiceID)
}

// TriggerSync forces an immediate sync of pending mutations and pulls fresh data
func (h *AuthHandler) TriggerSync(ctx context.Context) error {
	return h.auth.TriggerSync(ctx)
}

// CheckServerStatus checks if the backend API server is reachable
func (h *AuthHandler) CheckServerStatus(ctx context.Context) bool {
	return h.auth.CheckServerStatus(ctx)
}

// UpdateProfile updates the current user's display name, timezone, language, and theme
func (h *AuthHandler) UpdateProfile(ctx context.Context, name, timezone, language, theme string) (*domain.User, error) {
	return h.auth.UpdateProfile(ctx, name, timezone, language, theme)
}

// RequestChangeEmail sends an OTP verification code to the requested new email address
func (h *AuthHandler) RequestChangeEmail(ctx context.Context, newEmail string) error {
	return h.auth.RequestChangeEmail(ctx, newEmail)
}

// VerifyChangeEmail verifies OTP and updates user's email address
func (h *AuthHandler) VerifyChangeEmail(ctx context.Context, newEmail, otp string) (*domain.User, error) {
	return h.auth.VerifyChangeEmail(ctx, newEmail, otp)
}

// ChangePassword changes the current user's password
func (h *AuthHandler) ChangePassword(ctx context.Context, oldPassword, newPassword string) error {
	return h.auth.ChangePassword(ctx, oldPassword, newPassword)
}

// ListSessions lists all active sessions for the current user
func (h *AuthHandler) ListSessions(ctx context.Context) ([]*domain.UserSession, error) {
	return h.auth.ListSessions(ctx)
}

// RevokeSession revokes a specific user session by ID
func (h *AuthHandler) RevokeSession(ctx context.Context, sessionID string) error {
	return h.auth.RevokeSession(ctx, sessionID)
}

// RevokeAllOtherSessions revokes all active sessions except the current one
func (h *AuthHandler) RevokeAllOtherSessions(ctx context.Context) error {
	return h.auth.RevokeAllOtherSessions(ctx)
}

// GetUserProjectAccess fetches member's project access details for the project access modal
func (h *AuthHandler) GetUserProjectAccess(ctx context.Context, workspaceID, targetUserID string) (*domain.UserProjectAccessResult, error) {
	return h.auth.GetUserProjectAccess(ctx, workspaceID, targetUserID)
}

// SetUserProjectAccess updates member's project assignments and roles
func (h *AuthHandler) SetUserProjectAccess(ctx context.Context, workspaceID, targetUserID string, assignments []domain.ProjectAccessAssignment) ([]*domain.MemberProjectAccess, error) {
	return h.auth.SetUserProjectAccess(ctx, workspaceID, targetUserID, assignments)
}

// ResendInvitation resends pending invitation email and resets 48h expiration
func (h *AuthHandler) ResendInvitation(ctx context.Context, workspaceID, targetUserID string) (int64, error) {
	return h.auth.ResendInvitation(ctx, workspaceID, targetUserID)
}

// RevokeInvitation cancels/deletes a pending invitation
func (h *AuthHandler) RevokeInvitation(ctx context.Context, workspaceID, targetUserID string) error {
	return h.auth.RevokeInvitation(ctx, workspaceID, targetUserID)
}

// GetProjectMembers fetches all team members and their access status for a specific project
func (h *AuthHandler) GetProjectMembers(ctx context.Context, workspaceID, projectID string) (*domain.ProjectMembersResult, error) {
	return h.auth.GetProjectMembers(ctx, workspaceID, projectID)
}

// SetProjectMembers updates member assignments and roles for a specific project
func (h *AuthHandler) SetProjectMembers(ctx context.Context, workspaceID, projectID string, assignments []domain.ProjectMemberAssignment) ([]*domain.ProjectMemberDetail, error) {
	return h.auth.SetProjectMembers(ctx, workspaceID, projectID, assignments)
}

// SendChatMessage sends an E2EE encrypted chat message to the project chat
func (h *AuthHandler) SendChatMessage(ctx context.Context, projectID, content string, mentions []domain.ChatMention) error {
	return h.auth.SendChatMessage(ctx, projectID, content, mentions)
}

// GetChatMessages retrieves paginated and decrypted chat history for a project
func (h *AuthHandler) GetChatMessages(ctx context.Context, projectID, cursor string, limit int) (*domain.ChatMessagesPage, error) {
	return h.auth.GetChatMessages(ctx, projectID, cursor, limit)
}

// StartChatStream opens real-time gRPC live stream for project chat and emits Wails events
func (h *AuthHandler) StartChatStream(ctx context.Context, projectID string) error {
	return h.auth.StartChatStream(ctx, projectID)
}

// StopChatStream closes the active gRPC chat stream for a project
func (h *AuthHandler) StopChatStream(projectID string) {
	h.auth.StopChatStream(projectID)
}

// CreateFeedback submits a new feedback ticket with system metadata
func (h *AuthHandler) CreateFeedback(ctx context.Context, subject, message string) (*domain.Feedback, error) {
	return h.auth.CreateFeedback(ctx, subject, message)
}

// ListMyFeedbacks retrieves the current user's feedback tickets
func (h *AuthHandler) ListMyFeedbacks(ctx context.Context, status string, page, limit int) (*domain.FeedbackListResponse, error) {
	return h.auth.ListMyFeedbacks(ctx, status, page, limit)
}

// GetFeedbackDetail retrieves a feedback ticket and its conversation messages
func (h *AuthHandler) GetFeedbackDetail(ctx context.Context, feedbackID string) (*domain.Feedback, error) {
	return h.auth.GetFeedbackDetail(ctx, feedbackID)
}

// ReplyFeedback posts a reply message to a feedback ticket
func (h *AuthHandler) ReplyFeedback(ctx context.Context, feedbackID, message string) (*domain.Feedback, error) {
	return h.auth.ReplyFeedback(ctx, feedbackID, message)
}

// SetOAuthRunner injects the OAuth browser flow runner into the underlying auth service.
func (h *AuthHandler) SetOAuthRunner(fn func(authURL, clientID, scope string) (code, verifier, redirectURI string, err error)) {
	if setter, ok := h.auth.(interface {
		SetOAuthRunner(func(authURL, clientID, scope string) (string, string, string, error))
	}); ok {
		setter.SetOAuthRunner(fn)
	}
}

func (h *AuthHandler) GetKeyStatus() string {
	return h.auth.GetKeyStatus()
}

func (h *AuthHandler) UnlockWithRecoveryCode(ctx context.Context, recoveryCode string) error {
	return h.auth.UnlockWithRecoveryCode(ctx, recoveryCode)
}

func (h *AuthHandler) SetupEncryptionKeys(ctx context.Context) (string, error) {
	return h.auth.SetupEncryptionKeys(ctx)
}

func (h *AuthHandler) ViewRecoveryCode(ctx context.Context, password string) (string, error) {
	return h.auth.ViewRecoveryCode(ctx, password)
}

func (h *AuthHandler) ViewRecoveryCodeViaOAuth(ctx context.Context, provider string) (string, error) {
	return h.auth.ViewRecoveryCodeViaOAuth(ctx, provider)
}

func (h *AuthHandler) RotateRecoveryCode(ctx context.Context) (string, error) {
	return h.auth.RotateRecoveryCode(ctx)
}

func (h *AuthHandler) ResetEncryptionKeys(ctx context.Context) (string, error) {
	return h.auth.ResetEncryptionKeys(ctx)
}

func (h *AuthHandler) SetPassword(ctx context.Context, newPassword string) error {
	return h.auth.SetPassword(ctx, newPassword)
}

func (h *AuthHandler) OAuthLogin(ctx context.Context, provider string) (*domain.AuthResponse, error) {
	return h.auth.OAuthLogin(ctx, provider)
}

func (h *AuthHandler) GetGoogleWebClientID(ctx context.Context) (string, error) {
	return h.auth.GetGoogleWebClientID(ctx)
}

func (h *AuthHandler) OAuthLoginWithIDToken(ctx context.Context, provider, idToken string) (*domain.AuthResponse, error) {
	return h.auth.OAuthLoginWithIDToken(ctx, provider, idToken)
}

func (h *AuthHandler) ListLinkedIdentities(ctx context.Context) (*domain.LinkedIdentitiesResult, error) {
	return h.auth.ListLinkedIdentities(ctx)
}

func (h *AuthHandler) LinkOAuthIdentity(ctx context.Context, provider string) (*domain.OAuthIdentity, error) {
	return h.auth.LinkOAuthIdentity(ctx, provider)
}

func (h *AuthHandler) UnlinkOAuthIdentity(ctx context.Context, provider string) error {
	return h.auth.UnlinkOAuthIdentity(ctx, provider)
}

func (h *AuthHandler) StartDeviceApproval(ctx context.Context) (*domain.DeviceApprovalInfo, error) {
	return h.auth.StartDeviceApproval(ctx)
}

func (h *AuthHandler) PollDeviceApproval(ctx context.Context, requestID string) (*domain.DeviceApprovalInfo, error) {
	return h.auth.PollDeviceApproval(ctx, requestID)
}

func (h *AuthHandler) ListPendingDeviceApprovals(ctx context.Context) ([]*domain.DeviceApprovalInfo, error) {
	return h.auth.ListPendingDeviceApprovals(ctx)
}

func (h *AuthHandler) ApproveDeviceRequest(ctx context.Context, requestID, tempPublicKey string) error {
	return h.auth.ApproveDeviceRequest(ctx, requestID, tempPublicKey)
}

func (h *AuthHandler) RejectDeviceApproval(ctx context.Context, requestID string) error {
	return h.auth.RejectDeviceApproval(ctx, requestID)
}






