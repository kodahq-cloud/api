package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/kodahq-cloud/api/internal/adapters/wails"
	"github.com/kodahq-cloud/api/internal/authscheme"
	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/grpcclient"
	"github.com/kodahq-cloud/api/internal/infrastructure/config"
	"github.com/kodahq-cloud/api/internal/infrastructure/database"
	"github.com/kodahq-cloud/api/internal/mockserver"
	"github.com/kodahq-cloud/api/internal/monitor"
	"github.com/kodahq-cloud/api/internal/mqttclient"
	"github.com/kodahq-cloud/api/internal/oauthclient"
	"github.com/kodahq-cloud/api/internal/socketioclient"
	"github.com/kodahq-cloud/api/internal/sseclient"
	"github.com/kodahq-cloud/api/internal/tlsconfig"
	"github.com/kodahq-cloud/api/internal/wsclient"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// App struct
type App struct {
	ctx            context.Context
	wailsApp       *application.App
	config         *config.Config
	AuthHandler    *wails.AuthHandler
	UpdateHandler  *wails.UpdateHandler
	httpCancels    sync.Map
	mockServer     *http.Server
	mockServerPort int
	mockProjectID  string
	mockMu         sync.Mutex
	wsManager      *wsclient.Manager
	grpcClient     *grpcclient.Client
	sseManager     *sseclient.Manager
	oauthManager   *oauthclient.Manager
	monitorManager *monitor.Manager
	sioManager     *socketioclient.Manager
	mqttManager    *mqttclient.Manager
	certStore      *tlsconfig.CertStore
}

// NewApp creates a new App application struct
func NewApp(cfg *config.Config, authHandler *wails.AuthHandler, updateHandler *wails.UpdateHandler, db database.DB) *App {
	a := &App{
		config:        cfg,
		AuthHandler:   authHandler,
		UpdateHandler: updateHandler,
	}
	a.wsManager = wsclient.NewManager(a.emitFrontendEvent)
	a.grpcClient = grpcclient.NewClient(a.emitFrontendEvent)
	a.sseManager = sseclient.NewManager(a.emitFrontendEvent)
	a.monitorManager = monitor.NewManager(db, a.emitFrontendEvent)
	a.sioManager = socketioclient.NewManager(a.emitFrontendEvent)
	a.mqttManager = mqttclient.NewManager(a.emitFrontendEvent)
	a.certStore, _ = tlsconfig.NewCertStore("")
	a.oauthManager = oauthclient.NewManager(func(rawURL string) error {
		parsed, err := url.Parse(strings.TrimSpace(rawURL))
		if err != nil || parsed.Host == "" {
			return errors.New("invalid browser URL")
		}
		scheme := strings.ToLower(parsed.Scheme)
		if scheme != "http" && scheme != "https" {
			return errors.New("unsupported browser URL scheme")
		}
		if a.wailsApp != nil && a.wailsApp.Browser != nil {
			return a.wailsApp.Browser.OpenURL(parsed.String())
		}
		return nil
	})
	if a.AuthHandler != nil {
		a.AuthHandler.SetOAuthRunner(func(authURL, clientID, scope string) (string, string, string, error) {
			res, err := a.oauthManager.RunAuthCodeFlow(authURL, clientID, scope)
			if err != nil {
				return "", "", "", err
			}
			return res.Code, res.CodeVerifier, res.RedirectURI, nil
		})
	}
	return a
}

func (a *App) emitFrontendEvent(name string, data any) {
	if a.wailsApp != nil && a.wailsApp.Event != nil {
		a.wailsApp.Event.Emit(name, data)
	}
}

//wails:ignore
// SetApplication stores the Wails application instance (used for dialogs and events)
func (a *App) SetApplication(app *application.App) {
	a.wailsApp = app
}

// GetConfig returns the application configuration
func (a *App) GetConfig() *config.Config {
	return a.config
}

// GetCurrentVersion returns the current desktop app version
func (a *App) GetCurrentVersion() string {
	return a.UpdateHandler.GetCurrentVersion()
}

// CheckForUpdate checks the backend via gRPC for a newer application release
func (a *App) CheckForUpdate() (*domain.UpdateInfo, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.UpdateHandler.CheckForUpdate(ctx)
}

// DownloadAndStage downloads and verifies the update archive, returning its staged path.
func (a *App) DownloadAndStage(info domain.UpdateInfo) (string, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.UpdateHandler.DownloadAndStage(ctx, info)
}

// ApplyUpdate launches the staged installer and quits the running app instance.
func (a *App) ApplyUpdate(filePath string) error {
	if err := a.UpdateHandler.ApplyUpdate(filePath); err != nil {
		return err
	}
	if a.wailsApp != nil {
		go func() {
			time.Sleep(500 * time.Millisecond)
			a.wailsApp.Quit()
		}()
	}
	return nil
}

// DownloadAndInstallUpdate downloads the update from the S3 presigned URL, verifies SHA256, and launches the installer
func (a *App) DownloadAndInstallUpdate(info domain.UpdateInfo) error {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	if err := a.UpdateHandler.DownloadAndInstallUpdate(ctx, info); err != nil {
		return err
	}
	if a.wailsApp != nil {
		go func() {
			time.Sleep(500 * time.Millisecond)
			a.wailsApp.Quit()
		}()
	}
	return nil
}

// CancelDownload cancels an in-progress update download.
func (a *App) CancelDownload() {
	a.UpdateHandler.CancelDownload()
}

// Login handles user authentication from frontend
func (a *App) Login(email, password string) (*domain.AuthResponse, error) {
	return a.AuthHandler.Login(a.ctx, email, password)
}

// Register handles user registration from frontend
func (a *App) Register(name, email, password string) (*domain.AuthResponse, error) {
	return a.AuthHandler.Register(a.ctx, name, email, password)
}

// VerifyOTP handles email OTP verification from frontend
func (a *App) VerifyOTP(email, otp string) error {
	return a.AuthHandler.VerifyOTP(a.ctx, email, otp)
}

// ResendOTP handles resending email OTP from frontend
func (a *App) ResendOTP(email string) error {
	return a.AuthHandler.ResendOTP(a.ctx, email)
}

// ForgotPassword handles requesting password reset OTP from frontend
func (a *App) ForgotPassword(email string) error {
	return a.AuthHandler.ForgotPassword(a.ctx, email)
}

// ResetPassword handles resetting password with OTP from frontend
func (a *App) ResetPassword(email, otp, newPassword, privateKeyPEM string) error {
	return a.AuthHandler.ResetPassword(a.ctx, email, otp, newPassword, privateKeyPEM)
}

// GetLocalKeyPair checks and retrieves public and private key from local OS Keychain
func (a *App) GetLocalKeyPair(email string) (map[string]string, error) {
	return a.AuthHandler.GetLocalKeyPair(a.ctx, email)
}

// Logout handles user logout from frontend
func (a *App) Logout() error {
	return a.AuthHandler.Logout(a.ctx)
}

// RefreshToken requests a new access token using the stored refresh token
func (a *App) RefreshToken() error {
	return a.AuthHandler.RefreshToken(a.ctx)
}

// GetCurrentUser retrieves currently logged in user info
func (a *App) GetCurrentUser() *domain.User {
	return a.AuthHandler.GetCurrentUser()
}

// UpdateProfile updates the current user's name, timezone, language, and theme
func (a *App) UpdateProfile(name, timezone, language, theme string) (*domain.User, error) {
	return a.AuthHandler.UpdateProfile(a.ctx, name, timezone, language, theme)
}

// RequestChangeEmail requests an OTP code to be sent to the new email address
func (a *App) RequestChangeEmail(newEmail string) error {
	return a.AuthHandler.RequestChangeEmail(a.ctx, newEmail)
}

// VerifyChangeEmail verifies the OTP code and updates the user's email address
func (a *App) VerifyChangeEmail(newEmail, otp string) (*domain.User, error) {
	return a.AuthHandler.VerifyChangeEmail(a.ctx, newEmail, otp)
}

// ChangePassword updates the current user's password
func (a *App) ChangePassword(oldPassword, newPassword string) error {
	return a.AuthHandler.ChangePassword(a.ctx, oldPassword, newPassword)
}

// ListSessions lists all active sessions for the current user
func (a *App) ListSessions() ([]*domain.UserSession, error) {
	return a.AuthHandler.ListSessions(a.ctx)
}

// RevokeSession revokes a specific user session by ID
func (a *App) RevokeSession(sessionID string) error {
	return a.AuthHandler.RevokeSession(a.ctx, sessionID)
}

// RevokeAllOtherSessions revokes all active sessions except the current one
func (a *App) RevokeAllOtherSessions() error {
	return a.AuthHandler.RevokeAllOtherSessions(a.ctx)
}

// PullWorkspaces triggers workspace pull from server and updates local SQLite
func (a *App) PullWorkspaces() ([]*domain.Workspace, error) {
	return a.AuthHandler.PullWorkspaces(a.ctx)
}

// GetLocalWorkspaces retrieves workspaces from local SQLite
func (a *App) GetLocalWorkspaces() ([]*domain.Workspace, error) {
	return a.AuthHandler.GetLocalWorkspaces(a.ctx)
}

// UpdateWorkspaceName updates the workspace name locally and pushes to server
func (a *App) UpdateWorkspaceName(workspaceID, name string) error {
	return a.AuthHandler.UpdateWorkspaceName(a.ctx, workspaceID, name)
}

// PullProjects triggers project pull from server for workspace and updates local SQLite
func (a *App) PullProjects(workspaceID string) ([]*domain.Project, error) {
	return a.AuthHandler.PullProjects(a.ctx, workspaceID)
}

// GetLocalProjects retrieves projects for a workspace from local SQLite
func (a *App) GetLocalProjects(workspaceID string) ([]*domain.Project, error) {
	return a.AuthHandler.GetLocalProjects(a.ctx, workspaceID)
}

// CreateProject creates a project locally and pushes to server
func (a *App) CreateProject(workspaceID, name, description string) (*domain.Project, error) {
	return a.AuthHandler.CreateProject(a.ctx, workspaceID, name, description)
}

// UpdateProject updates a project locally and pushes to server
func (a *App) UpdateProject(projectID, name, description string) error {
	return a.AuthHandler.UpdateProject(a.ctx, projectID, name, description)
}

// DeleteProject deletes a project locally and pushes to server
func (a *App) DeleteProject(projectID string) error {
	return a.AuthHandler.DeleteProject(a.ctx, projectID)
}

// CreateWorkspace creates a workspace locally and pushes to server
func (a *App) CreateWorkspace(name string) (*domain.Workspace, error) {
	return a.AuthHandler.CreateWorkspace(a.ctx, name)
}

// DeleteWorkspace deletes a workspace locally and on server
func (a *App) DeleteWorkspace(workspaceID, password string) error {
	return a.AuthHandler.DeleteWorkspace(a.ctx, workspaceID, password)
}

// ListTrashedWorkspaces returns workspaces in Trash (deleted within the last 30 days)
func (a *App) ListTrashedWorkspaces() ([]*domain.Workspace, error) {
	return a.AuthHandler.ListTrashedWorkspaces(a.ctx)
}

// RestoreWorkspace restores a trashed workspace back to active
func (a *App) RestoreWorkspace(workspaceID string) (*domain.Workspace, error) {
	return a.AuthHandler.RestoreWorkspace(a.ctx, workspaceID)
}

// LeaveWorkspace leaves a workspace locally and on server
func (a *App) LeaveWorkspace(workspaceID, password string) error {
	return a.AuthHandler.LeaveWorkspace(a.ctx, workspaceID, password)
}

// DowngradeWorkspace downgrades workspace to Free plan
func (a *App) DowngradeWorkspace(workspaceID string) (*domain.Workspace, error) {
	return a.AuthHandler.DowngradeWorkspace(a.ctx, workspaceID)
}

// UpgradeWorkspace upgrades workspace to Pro plan with specified seats (min 3)
func (a *App) UpgradeWorkspace(workspaceID string, seats int) (*domain.Workspace, error) {
	return a.AuthHandler.UpgradeWorkspace(a.ctx, workspaceID, seats)
}

// RemoveWorkspaceUser removes a member from workspace
func (a *App) RemoveWorkspaceUser(workspaceID, targetUserID string) error {
	return a.AuthHandler.RemoveWorkspaceUser(a.ctx, workspaceID, targetUserID)
}

// GetTeams retrieves workspace team members directly from server API
func (a *App) GetTeams(workspaceID string) (*domain.WorkspaceTeamsResponse, error) {
	return a.AuthHandler.GetTeams(a.ctx, workspaceID)
}

// LookupUserByEmail looks up user status and public key by email
func (a *App) LookupUserByEmail(email string) (*domain.UserLookupResponse, error) {
	return a.AuthHandler.LookupUserByEmail(a.ctx, email)
}

// InviteMember invites a new or existing member to workspace
func (a *App) InviteMember(workspaceID, name, email, role string, projects []string) (*domain.TeamMember, error) {
	return a.AuthHandler.InviteMember(a.ctx, workspaceID, name, email, role, projects)
}

// ListInvitations lists all pending workspace invitations for the current user
func (a *App) ListInvitations() ([]*domain.WorkspaceInvitation, error) {
	return a.AuthHandler.ListInvitations(a.ctx)
}

// AcceptInvitation accepts an invitation and rejoins workspace
func (a *App) AcceptInvitation(invitationID string) (*domain.Workspace, error) {
	return a.AuthHandler.AcceptInvitation(a.ctx, invitationID)
}

// RejectInvitation declines a pending invitation
func (a *App) RejectInvitation(invitationID string) error {
	return a.AuthHandler.RejectInvitation(a.ctx, invitationID)
}

// CreateInvoice creates a new invoice for a workspace
func (a *App) CreateInvoice(workspaceID string, invType string, seats int, price float64, paymentMethod string) (*domain.Invoice, error) {
	return a.AuthHandler.CreateInvoice(a.ctx, workspaceID, invType, seats, price, paymentMethod)
}

// CreateSubscriptionInvoice creates a user-level Pro subscription or renewal invoice
func (a *App) CreateSubscriptionInvoice(planID, invType, paymentMethod, voucherCode string) (*domain.Invoice, error) {
	return a.AuthHandler.CreateSubscriptionInvoice(a.ctx, planID, invType, paymentMethod, voucherCode)
}

// ValidateVoucher checks if a voucher code is valid for the selected plan and current user
func (a *App) ValidateVoucher(planID, code string) (*domain.VoucherValidation, error) {
	return a.AuthHandler.ValidateVoucher(a.ctx, planID, code)
}

// RefreshCurrentUser fetches the latest authenticated user profile and subscription status from server
func (a *App) RefreshCurrentUser() (*domain.User, error) {
	return a.AuthHandler.RefreshCurrentUser(a.ctx)
}

// DowngradeToFree switches an expired or active Pro user back to the Free offline plan
func (a *App) DowngradeToFree() (*domain.User, error) {
	return a.AuthHandler.DowngradeToFree(a.ctx)
}

// ListInvoices lists invoices directly online from server
func (a *App) ListInvoices(workspaceID string, page, limit int, statuses []string, search string) (*domain.InvoiceListResponse, error) {
	return a.AuthHandler.ListInvoices(a.ctx, workspaceID, page, limit, statuses, search)
}

// GetPlans fetches available subscription plans and seat pricing online from server
func (a *App) GetPlans() ([]*domain.Plan, error) {
	return a.AuthHandler.GetPlans(a.ctx)
}

// CreateWorkspaceWithBilling creates a workspace, generates a subscription invoice, and initiates payment with Duitku
func (a *App) CreateWorkspaceWithBilling(name string, seats int, paymentMethod string, price float64) (*domain.CreateWorkspaceWithBillingResult, error) {
	return a.AuthHandler.CreateWorkspaceWithBilling(a.ctx, name, seats, paymentMethod, price)
}

// GetPaymentMethods fetches active payment methods and fee structures from Duitku
func (a *App) GetPaymentMethods(amount int64) (*domain.PaymentMethodResponse, error) {
	return a.AuthHandler.GetPaymentMethods(a.ctx, amount)
}

// CreatePaymentTransaction initiates or retrieves an online payment transaction for an existing invoice
func (a *App) CreatePaymentTransaction(invoiceID, paymentMethod string) (*domain.PaymentTransactionResponse, error) {
	return a.AuthHandler.CreatePaymentTransaction(a.ctx, invoiceID, paymentMethod)
}

// CancelInvoice cancels a pending invoice on the server
func (a *App) CancelInvoice(invoiceID string) (*domain.Invoice, error) {
	return a.AuthHandler.CancelInvoice(a.ctx, invoiceID)
}

// CheckPaymentStatus queries the payment gateway to verify transaction status
func (a *App) CheckPaymentStatus(invoiceID string) (*domain.PaymentStatusResponse, error) {
	return a.AuthHandler.CheckPaymentStatus(a.ctx, invoiceID)
}

// GetUserProjectAccess fetches member's project access details
func (a *App) GetUserProjectAccess(workspaceID, targetUserID string) (*domain.UserProjectAccessResult, error) {
	return a.AuthHandler.GetUserProjectAccess(a.ctx, workspaceID, targetUserID)
}

// SetUserProjectAccess updates member's project assignments and roles
func (a *App) SetUserProjectAccess(workspaceID, targetUserID string, assignments []domain.ProjectAccessAssignment) ([]*domain.MemberProjectAccess, error) {
	return a.AuthHandler.SetUserProjectAccess(a.ctx, workspaceID, targetUserID, assignments)
}

// ResendInvitation resends invitation email and resets 48h expiration
func (a *App) ResendInvitation(workspaceID, targetUserID string) (int64, error) {
	return a.AuthHandler.ResendInvitation(a.ctx, workspaceID, targetUserID)
}

// RevokeInvitation cancels/deletes a pending invitation
func (a *App) RevokeInvitation(workspaceID, targetUserID string) error {
	return a.AuthHandler.RevokeInvitation(a.ctx, workspaceID, targetUserID)
}

// GetProjectMembers fetches all team members and their access status for a specific project
func (a *App) GetProjectMembers(workspaceID, projectID string) (*domain.ProjectMembersResult, error) {
	return a.AuthHandler.GetProjectMembers(a.ctx, workspaceID, projectID)
}

// SetProjectMembers updates member assignments and roles for a specific project
func (a *App) SetProjectMembers(workspaceID, projectID string, assignments []domain.ProjectMemberAssignment) ([]*domain.ProjectMemberDetail, error) {
	return a.AuthHandler.SetProjectMembers(a.ctx, workspaceID, projectID, assignments)
}

// TriggerSync forces an immediate sync of pending mutations and pulls fresh data
func (a *App) TriggerSync() error {
	return a.AuthHandler.TriggerSync(a.ctx)
}

// GetEnvironments retrieves all environments and variables for a project
func (a *App) GetEnvironments(projectID string) ([]*domain.Environment, error) {
	return a.AuthHandler.GetEnvironments(a.ctx, projectID)
}

// SaveEnvironment creates or updates an environment and its variables
func (a *App) SaveEnvironment(projectID string, env *domain.Environment) (*domain.Environment, error) {
	return a.AuthHandler.SaveEnvironment(a.ctx, projectID, env)
}

// DeleteEnvironment deletes an environment and its variables
func (a *App) DeleteEnvironment(projectID, envID string) error {
	return a.AuthHandler.DeleteEnvironment(a.ctx, projectID, envID)
}

// GetFolders retrieves folders for a project
func (a *App) GetFolders(projectID string) ([]*domain.Folder, error) {
	return a.AuthHandler.GetFolders(a.ctx, projectID)
}

// SaveFolder creates or updates a folder
func (a *App) SaveFolder(projectID string, folder *domain.Folder) (*domain.Folder, error) {
	return a.AuthHandler.SaveFolder(a.ctx, projectID, folder)
}

// DeleteFolder deletes a folder
func (a *App) DeleteFolder(projectID, folderID string) error {
	return a.AuthHandler.DeleteFolder(a.ctx, projectID, folderID)
}

// GetRequests retrieves requests for a project
func (a *App) GetRequests(projectID string) ([]*domain.Request, error) {
	return a.AuthHandler.GetRequests(a.ctx, projectID)
}

// SaveRequest creates or updates a request
func (a *App) SaveRequest(projectID string, req *domain.Request) (*domain.Request, error) {
	return a.AuthHandler.SaveRequest(a.ctx, projectID, req)
}

// DeleteRequest deletes a request
func (a *App) DeleteRequest(projectID, requestID string) error {
	return a.AuthHandler.DeleteRequest(a.ctx, projectID, requestID)
}

// GetTestSuites retrieves test suites for a project
func (a *App) GetTestSuites(projectID string) ([]*domain.TestSuite, error) {
	return a.AuthHandler.GetTestSuites(a.ctx, projectID)
}

// SaveTestSuite saves (creates or updates) a test suite
func (a *App) SaveTestSuite(projectID string, suite *domain.TestSuite) (*domain.TestSuite, error) {
	return a.AuthHandler.SaveTestSuite(a.ctx, projectID, suite)
}

// DeleteTestSuite deletes a test suite
func (a *App) DeleteTestSuite(projectID, testSuiteID string) error {
	return a.AuthHandler.DeleteTestSuite(a.ctx, projectID, testSuiteID)
}

// BatchImportCollection batch saves folders and requests locally in 1 transaction and syncs to server asynchronously
func (a *App) BatchImportCollection(projectID string, folders []*domain.Folder, requests []*domain.Request) error {
	return a.AuthHandler.BatchImportCollection(a.ctx, projectID, folders, requests)
}

// SaveRequestHistory saves an encrypted request & response history record to local SQLite
func (a *App) SaveRequestHistory(projectID string, history *domain.RequestHistory) (*domain.RequestHistory, error) {
	return a.AuthHandler.SaveRequestHistory(a.ctx, projectID, history)
}

// GetRequestHistories retrieves decrypted request histories from local SQLite
func (a *App) GetRequestHistories(projectID string, limit int) ([]*domain.RequestHistory, error) {
	return a.AuthHandler.GetRequestHistories(a.ctx, projectID, limit)
}

// ClearRequestHistories clears all request histories for a project from local SQLite
func (a *App) ClearRequestHistories(projectID string) error {
	return a.AuthHandler.ClearRequestHistories(a.ctx, projectID)
}


// GetProjectActivities returns a page of the project's activity history, newest first.
// entityType filters on request, folder, environment or collection (empty means all); cursor is the next_cursor of the previous page.
func (a *App) GetProjectActivities(projectID, entityType, cursor string, limit int) (*domain.ProjectActivityPage, error) {
	return a.AuthHandler.GetProjectActivities(a.ctx, projectID, entityType, cursor, limit)
}

// DeleteRequestHistory removes a single request history entry from local SQLite
func (a *App) DeleteRequestHistory(id string) error {
	return a.AuthHandler.DeleteRequestHistory(a.ctx, id)
}

// CheckServerStatus checks if the backend API server is reachable

func (a *App) CheckServerStatus() bool {
	return a.AuthHandler.CheckServerStatus(a.ctx)
}

// SendChatMessage sends an E2EE encrypted chat message to a project
func (a *App) SendChatMessage(projectID, content string, mentions []domain.ChatMention) error {
	return a.AuthHandler.SendChatMessage(a.ctx, projectID, content, mentions)
}

// GetChatMessages retrieves decrypted and paginated chat messages for a project
func (a *App) GetChatMessages(projectID, cursor string, limit int) (*domain.ChatMessagesPage, error) {
	return a.AuthHandler.GetChatMessages(a.ctx, projectID, cursor, limit)
}

// StartChatStream starts receiving real-time live chat messages via gRPC streaming
func (a *App) StartChatStream(projectID string) error {
	return a.AuthHandler.StartChatStream(a.ctx, projectID)
}

// StopChatStream stops active real-time chat stream for a project
func (a *App) StopChatStream(projectID string) {
	a.AuthHandler.StopChatStream(projectID)
}

// CreateFeedback submits a new feedback ticket with OS, distro, hardware, and app version metadata
func (a *App) CreateFeedback(subject, message string) (*domain.Feedback, error) {
	return a.AuthHandler.CreateFeedback(a.ctx, subject, message)
}

// ListMyFeedbacks retrieves the current user's feedback tickets
func (a *App) ListMyFeedbacks(status string, page, limit int) (*domain.FeedbackListResponse, error) {
	return a.AuthHandler.ListMyFeedbacks(a.ctx, status, page, limit)
}

// GetFeedbackDetail retrieves a feedback ticket and its conversation messages
func (a *App) GetFeedbackDetail(feedbackID string) (*domain.Feedback, error) {
	return a.AuthHandler.GetFeedbackDetail(a.ctx, feedbackID)
}

// ReplyFeedback sends a reply message to an existing feedback ticket
func (a *App) ReplyFeedback(feedbackID, message string) (*domain.Feedback, error) {
	return a.AuthHandler.ReplyFeedback(a.ctx, feedbackID, message)
}

// SavePrivateKeyFile prompts the user with a native save file dialog and saves the private key file
func (a *App) SavePrivateKeyFile(defaultFilename, content string) (string, error) {
	if defaultFilename == "" {
		defaultFilename = "koda_api_key.txt"
	}
	if a.wailsApp == nil {
		return "", fmt.Errorf("failed to open save file dialog: application not initialised")
	}
	dialog := a.wailsApp.Dialog.SaveFile().
		SetMessage("Save RSA Private Key").
		SetFilename(defaultFilename).
		AddFilter("Text Files (*.txt;*.pem)", "*.txt;*.pem").
		AddFilter("All Files (*.*)", "*.*")
	if w := a.wailsApp.Window.Current(); w != nil {
		dialog.AttachToWindow(w)
	}
	filePath, err := dialog.PromptForSingleSelection()
	if err != nil {
		return "", fmt.Errorf("failed to open save file dialog: %w", err)
	}
	if filePath == "" {
		// User cancelled dialog
		return "", nil
	}

	err = os.WriteFile(filePath, []byte(content), 0600)
	if err != nil {
		return "", fmt.Errorf("failed to write private key file: %w", err)
	}

	return filePath, nil
}

// ServiceStartup is called by Wails v3 when the application starts.
// The context is valid for the lifetime of the application.
func (a *App) ServiceStartup(ctx context.Context, _ application.ServiceOptions) error {
	a.ctx = ctx
	if a.monitorManager != nil {
		a.monitorManager.StartScheduler(ctx)
	}
	go checkAndPromptMoveToApplications(a.wailsApp)
	return nil
}

// Greet returns a greeting for the given name
func (a *App) Greet(name string) string {
	return fmt.Sprintf("Hello %s, It's show time!", name)
}

// ExecuteHttpRequest executes an HTTP request natively in Go without CORS or browser fetch restrictions
func (a *App) ExecuteHttpRequest(req domain.HttpRequestPayload) (*domain.HttpResponsePayload, error) {
	methodUpper := strings.ToUpper(strings.TrimSpace(req.Method))
	if methodUpper == "__CANCEL__" {
		if req.RequestID != "" && req.RequestID != "*" {
			if val, ok := a.httpCancels.LoadAndDelete(req.RequestID); ok {
				if cancelFn, ok := val.(context.CancelFunc); ok {
					cancelFn()
				}
			}
		} else {
			a.httpCancels.Range(func(key, value any) bool {
				if cancelFn, ok := value.(context.CancelFunc); ok {
					cancelFn()
				}
				a.httpCancels.Delete(key)
				return true
			})
		}
		return &domain.HttpResponsePayload{
			Status:     0,
			StatusText: "Cancelled",
			TimeMs:     0,
			SizeBytes:  0,
			Headers:    map[string]string{},
			Cookies:    map[string]string{},
			Body:       "Request cancelled by user",
		}, nil
	}

	if req.ProjectID != "" {
		if err := a.AuthHandler.EnsureProjectWritable(a.ctx, req.ProjectID); err != nil {
			return nil, err
		}
	}

	if methodUpper == "GRAPHQL" || methodUpper == "" {
		methodUpper = "POST"
	}

	var rawBodyBytes []byte
	if methodUpper != "GET" && methodUpper != "HEAD" && req.Body != "" {
		if req.IsBase64Body {
			if decoded, err := base64.StdEncoding.DecodeString(req.Body); err == nil {
				rawBodyBytes = decoded
			} else {
				rawBodyBytes = []byte(req.Body)
			}
		} else {
			rawBodyBytes = []byte(req.Body)
		}
	}
	makeBodyReader := func() io.Reader {
		if len(rawBodyBytes) == 0 {
			return nil
		}
		return bytes.NewReader(rawBodyBytes)
	}

	timeout := 60 * time.Second
	if req.TimeoutMs > 0 {
		timeout = time.Duration(req.TimeoutMs) * time.Millisecond
	}

	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	reqKey := req.RequestID
	if reqKey == "" {
		reqKey = "__latest__"
	}
	a.httpCancels.Store(reqKey, cancel)
	defer func() {
		a.httpCancels.Delete(reqKey)
		cancel()
	}()

	httpReq, err := http.NewRequestWithContext(ctx, methodUpper, req.URL, makeBodyReader())
	if err != nil {
		return &domain.HttpResponsePayload{
			Status:     0,
			StatusText: "Invalid Request",
			TimeMs:     0,
			SizeBytes:  0,
			Headers:    map[string]string{},
			Cookies:    map[string]string{},
			Body:       err.Error(),
		}, nil
	}

	for k, v := range req.Headers {
		if strings.EqualFold(k, "host") {
			httpReq.Host = v
		} else {
			httpReq.Header.Set(k, v)
		}
	}

	if req.Auth != nil {
		var signErr error
		switch strings.ToLower(req.Auth.Type) {
		case "awsv4":
			if req.Auth.AWSV4 != nil {
				signErr = authscheme.SignAWSSigV4(httpReq, rawBodyBytes, *req.Auth.AWSV4, time.Now())
			}
		case "oauth1":
			if req.Auth.OAuth1 != nil {
				signErr = authscheme.SignOAuth1(httpReq, rawBodyBytes, *req.Auth.OAuth1, time.Now(), "")
			}
		case "hawk":
			if req.Auth.Hawk != nil {
				signErr = authscheme.SignHawk(httpReq, rawBodyBytes, *req.Auth.Hawk, time.Now(), "")
			}
		case "ntlm":
			if req.Auth.NTLM != nil {
				httpReq.Header.Set("Authorization", authscheme.BuildNTLMNegotiateMessage(req.Auth.NTLM.Domain, req.Auth.NTLM.Workstation))
			}
		}
		if signErr != nil {
			return &domain.HttpResponsePayload{
				Status:     0,
				StatusText: "Auth Signing Error",
				Headers:    map[string]string{},
				Cookies:    map[string]string{},
				Body:       signErr.Error(),
			}, nil
		}
	}

	clientCertPEM := req.ClientCertPEM
	clientKeyPEM := req.ClientKeyPEM
	clientCertPass := req.ClientCertPassphrase
	if clientCertPEM == "" && a.certStore != nil {
		if c, k, p, ok := a.certStore.MatchForURL(req.URL); ok {
			clientCertPEM = c
			clientKeyPEM = k
			clientCertPass = p
		}
	}

	tlsCfg, err := tlsconfig.Build(tlsconfig.Options{
		VerifySSL:            req.VerifySSL,
		CACertPEM:            req.CACertPEM,
		ClientCertPEM:        clientCertPEM,
		ClientKeyPEM:         clientKeyPEM,
		ClientCertPassphrase: clientCertPass,
	})
	if err != nil {
		return &domain.HttpResponsePayload{
			Status:     0,
			StatusText: "TLS Configuration Error",
			TimeMs:     0,
			SizeBytes:  0,
			Headers:    map[string]string{},
			Cookies:    map[string]string{},
			Body:       err.Error(),
		}, nil
	}

	tr := &http.Transport{
		TLSClientConfig: tlsCfg,
	}
	defer tr.CloseIdleConnections()
	if strings.TrimSpace(req.ProxyURL) != "" {
		if parsedProxy, err := url.Parse(strings.TrimSpace(req.ProxyURL)); err == nil {
			tr.Proxy = http.ProxyURL(parsedProxy)
		}
	}

	client := &http.Client{
		Transport: tr,
		Timeout:   timeout,
	}
	if req.FollowRedirects != nil && !*req.FollowRedirects {
		client.CheckRedirect = func(req *http.Request, via []*http.Request) error {
			return http.ErrUseLastResponse
		}
	} else if len(tlsCfg.Certificates) > 0 {
		initialHost := ""
		if parsedInit, perr := url.Parse(strings.TrimSpace(req.URL)); perr == nil {
			initialHost = parsedInit.Host
		}
		client.CheckRedirect = func(r *http.Request, via []*http.Request) error {
			if len(via) >= 10 {
				return errors.New("stopped after 10 redirects")
			}
			if !strings.EqualFold(r.URL.Host, initialHost) {
				return errors.New("refusing to send mTLS client certificate across redirect to a different host")
			}
			return nil
		}
	}

	startTime := time.Now()
	resp, err := client.Do(httpReq)
	if err == nil && resp.StatusCode == http.StatusUnauthorized && req.Auth != nil {
		wwwAuth := resp.Header.Get("WWW-Authenticate")
		authTypeLower := strings.ToLower(req.Auth.Type)
		var retryAuthHeader string
		if authTypeLower == "digest" && req.Auth.Digest != nil && strings.Contains(strings.ToLower(wwwAuth), "digest ") {
			if h, derr := authscheme.BuildDigestAuthHeader(methodUpper, httpReq.URL.RequestURI(), wwwAuth, req.Auth.Digest.Username, req.Auth.Digest.Password, "", 1); derr == nil {
				retryAuthHeader = h
			}
		} else if authTypeLower == "ntlm" && req.Auth.NTLM != nil && strings.Contains(strings.ToLower(wwwAuth), "ntlm ") {
			if h, nerr := authscheme.BuildNTLMAuthenticateMessage(wwwAuth, req.Auth.NTLM.Username, req.Auth.NTLM.Password, req.Auth.NTLM.Domain, req.Auth.NTLM.Workstation, nil); nerr == nil {
				retryAuthHeader = h
			}
		}
		if retryAuthHeader != "" {
			_, _ = io.Copy(io.Discard, resp.Body)
			resp.Body.Close()
			retryReq, rerr := http.NewRequestWithContext(ctx, methodUpper, req.URL, makeBodyReader())
			if rerr == nil {
				for k, v := range httpReq.Header {
					retryReq.Header[k] = append([]string(nil), v...)
				}
				retryReq.Host = httpReq.Host
				retryReq.Header.Set("Authorization", retryAuthHeader)
				resp, err = client.Do(retryReq)
			}
		}
	}
	elapsedMs := time.Since(startTime).Milliseconds()

	if err != nil {
		return &domain.HttpResponsePayload{
			Status:     0,
			StatusText: "Network Error",
			TimeMs:     elapsedMs,
			SizeBytes:  0,
			Headers:    map[string]string{},
			Cookies:    map[string]string{},
			Body:       formatHttpRequestError(err),
		}, nil
	}
	defer resp.Body.Close()

	const maxResponseBodyBytes = 50 * 1024 * 1024 // 50 MB safety cap to prevent OOM
	bodyBytes, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBodyBytes+1))
	truncated := false
	if err != nil {
		bodyBytes = []byte(fmt.Sprintf("Failed to read response body: %v", err))
	} else if len(bodyBytes) > maxResponseBodyBytes {
		bodyBytes = bodyBytes[:maxResponseBodyBytes]
		truncated = true
	}

	resHeaders := make(map[string]string)
	for k, vals := range resp.Header {
		if strings.EqualFold(k, "set-cookie") {
			resHeaders[k] = strings.Join(vals, "\n")
		} else {
			resHeaders[k] = strings.Join(vals, ", ")
		}
	}
	if truncated {
		resHeaders["X-Koda-Truncated"] = "true"
	}

	resCookies := make(map[string]string)
	for _, c := range resp.Cookies() {
		resCookies[c.Name] = c.Value
	}

	statusText := http.StatusText(resp.StatusCode)
	if statusText == "" {
		statusText = strings.TrimSpace(strings.TrimPrefix(resp.Status, fmt.Sprintf("%d", resp.StatusCode)))
	}
	if statusText == "" {
		statusText = "OK"
	}

	return &domain.HttpResponsePayload{
		Status:     resp.StatusCode,
		StatusText: statusText,
		TimeMs:     elapsedMs,
		SizeBytes:  int64(len(bodyBytes)),
		Headers:    resHeaders,
		Cookies:    resCookies,
		Body:       string(bodyBytes),
	}, nil
}

// SendHttpRequest is an alias for ExecuteHttpRequest
func (a *App) SendHttpRequest(req domain.HttpRequestPayload) (*domain.HttpResponsePayload, error) {
	return a.ExecuteHttpRequest(req)
}

func formatHttpRequestError(err error) string {
	if err == nil {
		return ""
	}
	lower := strings.ToLower(err.Error())
	if strings.Contains(lower, "connection refused") ||
		strings.Contains(lower, "actively refused") ||
		strings.Contains(lower, "connectex") ||
		strings.Contains(lower, "no such host") ||
		strings.Contains(lower, "dial tcp") {
		return "Server not found or unable to connect. Please verify the URL and ensure the server is running."
	}
	if strings.Contains(lower, "context deadline exceeded") || strings.Contains(lower, "i/o timeout") {
		return "Request timed out. The server took too long to respond."
	}
	return err.Error()
}

// StartMockServer starts a local HTTP mock server matching endpoints of a project
func (a *App) StartMockServer(projectID string, port int) error {
	if err := a.AuthHandler.EnsureProjectWritable(a.ctx, projectID); err != nil {
		return err
	}
	a.mockMu.Lock()
	defer a.mockMu.Unlock()

	if a.mockServer != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		_ = a.mockServer.Shutdown(ctx)
		cancel()
		a.mockServer = nil
	}

	if port <= 0 {
		port = 9999
	}

	// Bind first so errors such as "port already in use" reach the UI.
	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		return fmt.Errorf("failed to start mock server on port %d: %w", port, err)
	}

	// Requests are reloaded on every call so mock edits apply without a restart.
	handler := mockserver.NewHandler(func() ([]*domain.Request, error) {
		return a.GetRequests(projectID)
	})

	srv := &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}

	a.mockServer = srv
	a.mockServerPort = port
	a.mockProjectID = projectID

	go func() {
		if err := srv.Serve(ln); err != nil && err != http.ErrServerClosed {
			fmt.Printf("Mock server error: %v\n", err)
		}
	}()

	return nil
}

// StopMockServer stops the running local mock server
func (a *App) StopMockServer() error {
	a.mockMu.Lock()
	defer a.mockMu.Unlock()

	if a.mockServer == nil {
		return nil
	}

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	err := a.mockServer.Shutdown(ctx)
	a.mockServer = nil
	a.mockServerPort = 0
	a.mockProjectID = ""
	return err
}

// GetMockServerStatus returns the status of the local HTTP mock server
func (a *App) GetMockServerStatus() (map[string]interface{}, error) {
	a.mockMu.Lock()
	defer a.mockMu.Unlock()

	running := a.mockServer != nil
	return map[string]interface{}{
		"running":    running,
		"port":       a.mockServerPort,
		"project_id": a.mockProjectID,
	}, nil
}

// resolveMTLSForURL fills client certificate fields from CertStore if not already provided.
func (a *App) resolveMTLSForURL(rawURL string, certPEM, keyPEM, pass string) (string, string, string) {
	if certPEM == "" && a.certStore != nil {
		if c, k, p, ok := a.certStore.MatchForURL(rawURL); ok {
			return c, k, p
		}
	}
	return certPEM, keyPEM, pass
}

// ConnectWebSocket opens a native Go WebSocket connection supporting custom headers and subprotocols.
func (a *App) ConnectWebSocket(req domain.WsConnectRequest) error {
	if req.ProjectID != "" {
		if err := a.AuthHandler.EnsureProjectWritable(a.ctx, req.ProjectID); err != nil {
			return err
		}
	}
	req.ClientCertPEM, req.ClientKeyPEM, req.ClientCertPassphrase = a.resolveMTLSForURL(req.URL, req.ClientCertPEM, req.ClientKeyPEM, req.ClientCertPassphrase)
	return a.wsManager.Connect(req)
}

// SendWebSocketMessage sends a text or binary frame over an active WebSocket connection.
func (a *App) SendWebSocketMessage(connectionID, message string, isBinary bool) error {
	return a.wsManager.Send(connectionID, message, isBinary)
}

// DisconnectWebSocket closes an active WebSocket connection.
func (a *App) DisconnectWebSocket(connectionID string) error {
	return a.wsManager.Disconnect(connectionID)
}

// ReflectGrpcServices discovers gRPC services and methods via server reflection.
func (a *App) ReflectGrpcServices(req domain.GrpcReflectRequest) (*domain.GrpcReflectResponse, error) {
	req.ClientCertPEM, req.ClientKeyPEM, req.ClientCertPassphrase = a.resolveMTLSForURL("https://"+strings.TrimPrefix(strings.TrimPrefix(req.Target, "grpcs://"), "grpc://"), req.ClientCertPEM, req.ClientKeyPEM, req.ClientCertPassphrase)
	return a.grpcClient.ReflectServices(req)
}

// ParseGrpcProto parses .proto text into gRPC services and methods.
func (a *App) ParseGrpcProto(protoContent string) (*domain.GrpcReflectResponse, error) {
	return a.grpcClient.ParseProto(protoContent)
}

// InvokeGrpc executes a native unary or server-streaming gRPC call.
func (a *App) InvokeGrpc(req domain.GrpcInvokeRequest) (*domain.GrpcInvokeResponse, error) {
	if req.ProjectID != "" {
		if err := a.AuthHandler.EnsureProjectWritable(a.ctx, req.ProjectID); err != nil {
			return nil, err
		}
	}
	req.ClientCertPEM, req.ClientKeyPEM, req.ClientCertPassphrase = a.resolveMTLSForURL("https://"+strings.TrimPrefix(strings.TrimPrefix(req.Target, "grpcs://"), "grpc://"), req.ClientCertPEM, req.ClientKeyPEM, req.ClientCertPassphrase)
	return a.grpcClient.Invoke(req)
}

// ConnectSSE opens a Server-Sent Events (SSE) stream and emits parsed events.
func (a *App) ConnectSSE(req domain.SseConnectRequest) error {
	if req.ProjectID != "" {
		if err := a.AuthHandler.EnsureProjectWritable(a.ctx, req.ProjectID); err != nil {
			return err
		}
	}
	req.ClientCertPEM, req.ClientKeyPEM, req.ClientCertPassphrase = a.resolveMTLSForURL(req.URL, req.ClientCertPEM, req.ClientKeyPEM, req.ClientCertPassphrase)
	return a.sseManager.Connect(req)
}

// DisconnectSSE closes an active SSE stream.
func (a *App) DisconnectSSE(connectionID string) error {
	return a.sseManager.Disconnect(connectionID)
}

// RunOAuth2Flow starts a local localhost callback server, opens the system browser for OAuth 2.0,
// and exchanges the authorization code (PKCE) or implicit fragment for an access token.
func (a *App) RunOAuth2Flow(req domain.OAuthFlowRequest) (*domain.OAuthFlowResponse, error) {
	return a.oauthManager.RunFlow(req)
}

// CancelOAuth2Flow aborts any pending OAuth 2.0 browser authorization flow.
func (a *App) CancelOAuth2Flow() error {
	a.oauthManager.Cancel()
	return nil
}

// ListMonitors returns all scheduled monitors for a project.
func (a *App) ListMonitors(projectID string) ([]*monitor.Monitor, error) {
	return a.monitorManager.List(projectID)
}

// SaveMonitor creates or updates a scheduled monitor.
func (a *App) SaveMonitor(mon monitor.Monitor) (*monitor.Monitor, error) {
	return a.monitorManager.Save(mon)
}

// DeleteMonitor deletes a scheduled monitor and its run history.
func (a *App) DeleteMonitor(monitorID string) error {
	return a.monitorManager.Delete(monitorID)
}

// GetMonitorRuns returns recent execution runs for a scheduled monitor.
func (a *App) GetMonitorRuns(monitorID string, limit int) ([]*monitor.MonitorRun, error) {
	return a.monitorManager.GetRuns(monitorID, limit)
}

// RunMonitorNow immediately executes a scheduled monitor.
func (a *App) RunMonitorNow(monitorID string) (*monitor.MonitorRun, error) {
	return a.monitorManager.RunNow(monitorID)
}

// ConnectSocketIO connects to a Socket.IO v4 server over WebSocket.
func (a *App) ConnectSocketIO(req socketioclient.ConnectRequest) error {
	req.ClientCertPEM, req.ClientKeyPEM, req.ClientCertPassphrase = a.resolveMTLSForURL(req.URL, req.ClientCertPEM, req.ClientKeyPEM, req.ClientCertPassphrase)
	return a.sioManager.Connect(req)
}

// EmitSocketIO emits an event to an active Socket.IO connection.
func (a *App) EmitSocketIO(connectionID, eventName, dataJSON string) error {
	return a.sioManager.EmitEvent(connectionID, eventName, dataJSON)
}

// DisconnectSocketIO closes an active Socket.IO connection.
func (a *App) DisconnectSocketIO(connectionID string) error {
	return a.sioManager.Disconnect(connectionID)
}

// ConnectMQTT connects to an MQTT 3.1.1 broker over TCP/TLS.
func (a *App) ConnectMQTT(req mqttclient.ConnectRequest) error {
	req.ClientCertPEM, req.ClientKeyPEM, req.ClientCertPassphrase = a.resolveMTLSForURL(req.BrokerURL, req.ClientCertPEM, req.ClientKeyPEM, req.ClientCertPassphrase)
	return a.mqttManager.Connect(req)
}

// SubscribeMQTT subscribes to an MQTT topic.
func (a *App) SubscribeMQTT(connectionID, topic string, qos int) error {
	return a.mqttManager.Subscribe(connectionID, topic, qos)
}

// UnsubscribeMQTT unsubscribes from an MQTT topic.
func (a *App) UnsubscribeMQTT(connectionID, topic string) error {
	return a.mqttManager.Unsubscribe(connectionID, topic)
}

// PublishMQTT publishes a message to an MQTT topic.
func (a *App) PublishMQTT(connectionID, topic, payload string, qos int, retain bool) error {
	return a.mqttManager.Publish(connectionID, topic, payload, qos, retain)
}

// DisconnectMQTT disconnects from an MQTT broker.
func (a *App) DisconnectMQTT(connectionID string) error {
	return a.mqttManager.Disconnect(connectionID)
}

// ListClientCertificates returns mTLS client certificates without exposing secret key/passphrase material.
func (a *App) ListClientCertificates() []tlsconfig.ClientCertificateView {
	if a.certStore == nil {
		return []tlsconfig.ClientCertificateView{}
	}
	return a.certStore.List()
}

// SaveClientCertificate encrypts and stores an mTLS client certificate and private key at rest.
func (a *App) SaveClientCertificate(input tlsconfig.ClientCertificateInput) (*tlsconfig.ClientCertificateView, error) {
	if a.certStore == nil {
		var err error
		a.certStore, err = tlsconfig.NewCertStore("")
		if err != nil {
			return nil, err
		}
	}
	return a.certStore.Save(input)
}

// ToggleClientCertificate enables or disables an mTLS client certificate by ID.
func (a *App) ToggleClientCertificate(id string) error {
	if a.certStore == nil {
		return nil
	}
	return a.certStore.Toggle(id)
}

// DeleteClientCertificate removes an mTLS client certificate by ID.
func (a *App) DeleteClientCertificate(id string) error {
	if a.certStore == nil {
		return nil
	}
	return a.certStore.Delete(id)
}

func (a *App) GetKeyStatus() string {
	return a.AuthHandler.GetKeyStatus()
}

func (a *App) UnlockWithRecoveryCode(recoveryCode string) error {
	return a.AuthHandler.UnlockWithRecoveryCode(a.ctx, recoveryCode)
}

func (a *App) SetupEncryptionKeys() (string, error) {
	return a.AuthHandler.SetupEncryptionKeys(a.ctx)
}

func (a *App) ViewRecoveryCode(password string) (string, error) {
	return a.AuthHandler.ViewRecoveryCode(a.ctx, password)
}

func (a *App) ViewRecoveryCodeViaOAuth(provider string) (string, error) {
	return a.AuthHandler.ViewRecoveryCodeViaOAuth(a.ctx, provider)
}

func (a *App) RotateRecoveryCode() (string, error) {
	return a.AuthHandler.RotateRecoveryCode(a.ctx)
}

func (a *App) ResetEncryptionKeys() (string, error) {
	return a.AuthHandler.ResetEncryptionKeys(a.ctx)
}

func (a *App) SetPassword(newPassword string) error {
	return a.AuthHandler.SetPassword(a.ctx, newPassword)
}

func (a *App) OAuthLogin(provider string) (*domain.AuthResponse, error) {
	return a.AuthHandler.OAuthLogin(a.ctx, provider)
}

func (a *App) GetGoogleWebClientID() (string, error) {
	return a.AuthHandler.GetGoogleWebClientID(a.ctx)
}

func (a *App) OAuthLoginWithIDToken(provider, idToken string) (*domain.AuthResponse, error) {
	return a.AuthHandler.OAuthLoginWithIDToken(a.ctx, provider, idToken)
}

func (a *App) ListLinkedIdentities() (*domain.LinkedIdentitiesResult, error) {
	return a.AuthHandler.ListLinkedIdentities(a.ctx)
}

func (a *App) LinkOAuthIdentity(provider string) (*domain.OAuthIdentity, error) {
	return a.AuthHandler.LinkOAuthIdentity(a.ctx, provider)
}

func (a *App) UnlinkOAuthIdentity(provider string) error {
	return a.AuthHandler.UnlinkOAuthIdentity(a.ctx, provider)
}

func (a *App) StartDeviceApproval() (*domain.DeviceApprovalInfo, error) {
	return a.AuthHandler.StartDeviceApproval(a.ctx)
}

func (a *App) PollDeviceApproval(requestID string) (*domain.DeviceApprovalInfo, error) {
	return a.AuthHandler.PollDeviceApproval(a.ctx, requestID)
}

func (a *App) ListPendingDeviceApprovals() ([]*domain.DeviceApprovalInfo, error) {
	return a.AuthHandler.ListPendingDeviceApprovals(a.ctx)
}

func (a *App) ApproveDeviceRequest(requestID, tempPublicKey string) error {
	return a.AuthHandler.ApproveDeviceRequest(a.ctx, requestID, tempPublicKey)
}

func (a *App) RejectDeviceApproval(requestID string) error {
	return a.AuthHandler.RejectDeviceApproval(a.ctx, requestID)
}
