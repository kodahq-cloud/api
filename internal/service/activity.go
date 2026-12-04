package service

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/infrastructure/database"
	"github.com/kodahq-cloud/api/internal/infrastructure/security"
	"github.com/rs/zerolog/log"
)

const (
	activityPageDefault    = 50
	activityPageMax        = 200
	activityPullPageSize   = 200
	activityPullMaxPages   = 20
	activityPushDelay      = 2 * time.Second
	activityPurgeThrottle  = time.Hour
	activityPushFetchLimit = 1000
)

// activityState holds the background bookkeeping of the activity history feature.
type activityState struct {
	pushMu    sync.Mutex // guards pushTimer
	pushTimer *time.Timer
	pushing   sync.Mutex // held while a push is running

	pullMu  sync.Mutex
	pulling map[string]bool

	purgeMu   sync.Mutex
	lastPurge time.Time
}

// ---------- text helpers ----------

// decryptActivityText decrypts with the workspace DEK; values that are not ciphertext (guest mode, legacy) are returned as they are.
func decryptActivityText(dek, v string) string {
	if dek == "" || v == "" {
		return v
	}
	if dec, err := security.DecryptAES(v, dek); err == nil {
		return dec
	}
	return v
}

func encryptActivityText(dek, v string) string {
	if dek == "" || v == "" {
		return v
	}
	if enc, err := security.EncryptAES(v, dek); err == nil && enc != "" {
		return enc
	}
	return v
}

func truncateRunes(s string, max int) string {
	r := []rune(s)
	if len(r) <= max {
		return s
	}
	return string(r[:max])
}

// activityActor identifies who performed an action. The server replaces it with the authenticated user when synced.
func (s *auth) activityActor() (id, name string) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.currentUser == nil {
		return "", ""
	}
	name = strings.TrimSpace(s.currentUser.Name)
	if name == "" {
		name = s.currentUser.Email
	}
	return s.currentUser.ID, name
}

// ---------- recording ----------

type activityRecord struct {
	projectID   string
	workspaceID string
	dek         string
	entityType  string
	entityID    string
	action      string
	entityName  string // plain text
	details     *domain.ActivityDetails
}

// recordActivity stores one history entry locally (names and details encrypted), tells the UI, and schedules a push.
// It never fails the caller's operation: problems are only logged.
func (s *auth) recordActivity(ctx context.Context, rec activityRecord) {
	if s.projectRepo == nil || strings.TrimSpace(rec.projectID) == "" {
		return
	}
	id, err := uuid.NewV7()
	if err != nil {
		id = uuid.New()
	}
	actorID, actorName := s.activityActor()

	entry := &domain.ProjectActivity{
		ID:          id.String(),
		ProjectID:   rec.projectID,
		WorkspaceID: rec.workspaceID,
		EntityType:  rec.entityType,
		EntityID:    rec.entityID,
		Action:      rec.action,
		EntityName:  encryptActivityText(rec.dek, truncateRunes(rec.entityName, domain.MaxActivityNameChars)),
		Details:     encryptActivityText(rec.dek, encodeDetails(rec.details, domain.MaxActivityDetailsPlainBytes)),
		ActorID:     actorID,
		ActorName:   actorName,
		OccurredAt:  database.FormatActivityTime(time.Now()),
	}
	if err := s.projectRepo.SaveProjectActivity(ctx, entry); err != nil {
		log.Warn().Err(err).Str("project_id", rec.projectID).Msg("Failed to record project activity")
		return
	}

	emitEvent("project:activity:"+rec.projectID, nil)
	s.schedulePushActivities()
}

func (s *auth) folderNameByID(ctx context.Context, dek, folderID string) string {
	if s.projectRepo == nil || folderID == "" {
		return ""
	}
	f, err := s.projectRepo.GetFolderByID(ctx, folderID)
	if err != nil || f == nil {
		return ""
	}
	return decryptActivityText(dek, f.Name)
}

func (s *auth) recordFolderSaved(ctx context.Context, projectID, workspaceID, dek string, old *domain.Folder, saved *domain.Folder) {
	rec := activityRecord{
		projectID: projectID, workspaceID: workspaceID, dek: dek,
		entityType: domain.ActivityEntityFolder, entityID: saved.ID, entityName: saved.Name,
	}
	if old == nil {
		rec.action = domain.ActivityActionCreated
		s.recordActivity(ctx, rec)
		return
	}
	changes := diffFolder(
		decryptActivityText(dek, old.Name), s.folderNameByID(ctx, dek, old.ParentID),
		saved.Name, s.folderNameByID(ctx, dek, saved.ParentID),
	)
	if len(changes) == 0 {
		return // only the sort order changed
	}
	rec.action = domain.ActivityActionUpdated
	rec.details = &domain.ActivityDetails{Changes: changes}
	s.recordActivity(ctx, rec)
}

func (s *auth) recordFolderDeleted(ctx context.Context, projectID, workspaceID, dek string, old *domain.Folder, subFolders, requests int) {
	if old == nil {
		return
	}
	s.recordActivity(ctx, activityRecord{
		projectID: projectID, workspaceID: workspaceID, dek: dek,
		entityType: domain.ActivityEntityFolder, entityID: old.ID, action: domain.ActivityActionDeleted,
		entityName: decryptActivityText(dek, old.Name),
		details:    &domain.ActivityDetails{DeletedFolders: subFolders, DeletedRequests: requests},
	})
}

func (s *auth) recordRequestSaved(ctx context.Context, projectID, workspaceID, dek string, old *domain.Request, saved *domain.Request) {
	rec := activityRecord{
		projectID: projectID, workspaceID: workspaceID, dek: dek,
		entityType: domain.ActivityEntityRequest, entityID: saved.ID, entityName: saved.Name,
	}
	if old == nil {
		rec.action = domain.ActivityActionCreated
		s.recordActivity(ctx, rec)
		return
	}
	oldView := buildRequestView(decryptActivityText(dek, old.Name), s.folderNameByID(ctx, dek, old.FolderID), old.Type, decryptActivityText(dek, old.Config))
	newView := buildRequestView(saved.Name, s.folderNameByID(ctx, dek, saved.FolderID), saved.Type, saved.Config)
	changes := diffRequest(oldView, newView)
	if len(changes) == 0 {
		return // nothing but the sort order changed, or a save without edits
	}
	rec.action = domain.ActivityActionUpdated
	rec.details = &domain.ActivityDetails{Changes: changes}
	s.recordActivity(ctx, rec)
}

func (s *auth) recordRequestDeleted(ctx context.Context, projectID, workspaceID, dek string, old *domain.Request) {
	if old == nil {
		return
	}
	s.recordActivity(ctx, activityRecord{
		projectID: projectID, workspaceID: workspaceID, dek: dek,
		entityType: domain.ActivityEntityRequest, entityID: old.ID, action: domain.ActivityActionDeleted,
		entityName: decryptActivityText(dek, old.Name),
	})
}

func (s *auth) environmentView(dek string, env *domain.Environment, encrypted bool) envView {
	v := envView{Name: env.Name, Color: env.Color}
	if encrypted {
		v.Name = decryptActivityText(dek, env.Name)
	}
	for _, val := range env.Values {
		if val == nil {
			continue
		}
		key, value := val.Name, val.Value
		if encrypted {
			key, value = decryptActivityText(dek, key), decryptActivityText(dek, value)
		}
		v.Variables = append(v.Variables, kvItem{Key: key, Value: value, Enabled: true})
	}
	return v
}

func (s *auth) recordEnvironmentSaved(ctx context.Context, projectID, workspaceID, dek string, old *domain.Environment, saved *domain.Environment) {
	rec := activityRecord{
		projectID: projectID, workspaceID: workspaceID, dek: dek,
		entityType: domain.ActivityEntityEnvironment, entityID: saved.ID, entityName: saved.Name,
	}
	if old == nil {
		rec.action = domain.ActivityActionCreated
		s.recordActivity(ctx, rec)
		return
	}
	changes := diffEnvironment(s.environmentView(dek, old, true), s.environmentView(dek, saved, false))
	if len(changes) == 0 {
		return
	}
	rec.action = domain.ActivityActionUpdated
	rec.details = &domain.ActivityDetails{Changes: changes}
	s.recordActivity(ctx, rec)
}

func (s *auth) recordEnvironmentDeleted(ctx context.Context, projectID, workspaceID, dek string, old *domain.Environment) {
	if old == nil {
		return
	}
	s.recordActivity(ctx, activityRecord{
		projectID: projectID, workspaceID: workspaceID, dek: dek,
		entityType: domain.ActivityEntityEnvironment, entityID: old.ID, action: domain.ActivityActionDeleted,
		entityName: decryptActivityText(dek, old.Name),
	})
}

func (s *auth) recordCollectionImported(ctx context.Context, projectID, workspaceID, dek string, folders, requests int) {
	if folders == 0 && requests == 0 {
		return
	}
	s.recordActivity(ctx, activityRecord{
		projectID: projectID, workspaceID: workspaceID, dek: dek,
		entityType: domain.ActivityEntityCollection, action: domain.ActivityActionImported,
		details: &domain.ActivityDetails{Folders: folders, Requests: requests},
	})
}

// ---------- push ----------

// schedulePushActivities pushes new entries shortly after the last recording, so a burst (e.g. duplicating a
// folder) is sent as one batch.
func (s *auth) schedulePushActivities() {
	if s.isGuest() || s.GetSessionToken() == "" {
		return
	}
	s.activity.pushMu.Lock()
	defer s.activity.pushMu.Unlock()
	if s.activity.pushTimer != nil {
		s.activity.pushTimer.Stop()
	}
	s.activity.pushTimer = time.AfterFunc(activityPushDelay, func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		s.pushPendingActivities(ctx)
	})
}

// pushPendingActivities sends entries that are not on the server yet. Entries stay queued locally when the
// server is unreachable or rejects them (e.g. the workspace is read-only) and are retried on the next sync.
func (s *auth) pushPendingActivities(ctx context.Context) {
	if s.isGuest() || s.projectRepo == nil || s.client == nil || s.GetSessionToken() == "" {
		return
	}
	if !s.activity.pushing.TryLock() {
		return
	}
	defer s.activity.pushing.Unlock()

	pending, err := s.projectRepo.GetUnsyncedProjectActivities(ctx, activityPushFetchLimit)
	if err != nil || len(pending) == 0 {
		return
	}

	// The server stores entries per project, so group them (keeping the oldest first inside each group).
	var order []string
	byProject := make(map[string][]*domain.ProjectActivity)
	for _, a := range pending {
		if _, ok := byProject[a.ProjectID]; !ok {
			order = append(order, a.ProjectID)
		}
		byProject[a.ProjectID] = append(byProject[a.ProjectID], a)
	}

	for _, projectID := range order {
		for _, batch := range splitActivityBatches(byProject[projectID]) {
			accepted, err := withAuthRetryVal(s, ctx, func(tok string) ([]string, error) {
				return s.client.PushProjectActivities(ctx, tok, projectID, batch)
			})
			if err != nil {
				log.Debug().Err(err).Str("project_id", projectID).Msg("Pushing activity history failed, will retry on the next sync")
				break // keep the remaining entries of this project queued, but try the other projects
			}
			if err := s.projectRepo.MarkProjectActivitiesSynced(ctx, accepted, time.Now()); err != nil {
				log.Warn().Err(err).Msg("Failed to mark activity entries as synced")
				break
			}
		}
	}
}

// splitActivityBatches cuts a list into pushes that respect the server's entry and size limits.
func splitActivityBatches(acts []*domain.ProjectActivity) [][]*domain.ProjectActivity {
	var batches [][]*domain.ProjectActivity
	var cur []*domain.ProjectActivity
	size := 0
	for _, a := range acts {
		entrySize := len(a.EntityName) + len(a.Details) + 512
		if len(cur) > 0 && (len(cur) >= domain.MaxActivitiesPerPush || size+entrySize > domain.MaxActivityPushBytes) {
			batches = append(batches, cur)
			cur, size = nil, 0
		}
		cur = append(cur, a)
		size += entrySize
	}
	if len(cur) > 0 {
		batches = append(batches, cur)
	}
	return batches
}

// ---------- pull ----------

func activityCursorKey(projectID string) string { return "pull_activities:" + projectID }

// pullProjectActivities downloads history entries other members (or other devices) pushed for a project.
func (s *auth) pullProjectActivities(ctx context.Context, projectID string) {
	if s.isGuest() || s.projectRepo == nil || s.client == nil || s.GetSessionToken() == "" || projectID == "" {
		return
	}

	s.activity.pullMu.Lock()
	if s.activity.pulling == nil {
		s.activity.pulling = make(map[string]bool)
	}
	if s.activity.pulling[projectID] {
		s.activity.pullMu.Unlock()
		return
	}
	s.activity.pulling[projectID] = true
	s.activity.pullMu.Unlock()
	defer func() {
		s.activity.pullMu.Lock()
		delete(s.activity.pulling, projectID)
		s.activity.pullMu.Unlock()
	}()

	cursor := ""
	if s.syncLatestRepo != nil {
		cursor, _ = s.syncLatestRepo.GetLastSync(ctx, activityCursorKey(projectID))
	}

	type pullResult struct {
		acts    []*domain.ProjectActivity
		next    string
		hasMore bool
	}
	changed := false
	for page := 0; page < activityPullMaxPages; page++ {
		res, err := withAuthRetryVal(s, ctx, func(tok string) (pullResult, error) {
			acts, next, more, err := s.client.PullProjectActivities(ctx, tok, projectID, cursor, activityPullPageSize)
			return pullResult{acts, next, more}, err
		})
		if err != nil {
			log.Debug().Err(err).Str("project_id", projectID).Msg("Pulling activity history failed")
			break
		}

		now := database.FormatActivityTime(time.Now())
		for _, a := range res.acts {
			if a.ProjectID == "" {
				a.ProjectID = projectID
			}
			a.SyncedAt = now
		}
		if len(res.acts) > 0 {
			if err := s.projectRepo.UpsertPulledProjectActivities(ctx, res.acts); err != nil {
				log.Warn().Err(err).Str("project_id", projectID).Msg("Failed to store pulled activity history")
				break
			}
			changed = true
		}

		cursor = res.next
		if s.syncLatestRepo != nil && cursor != "" {
			_ = s.syncLatestRepo.UpsertLastSync(ctx, activityCursorKey(projectID), cursor)
		}
		if !res.hasMore {
			break
		}
	}

	if changed {
		emitEvent("project:activity:"+projectID, nil)
	}
}

// handleProjectActivityEvent reacts to the server's "someone added history" event for a project we have locally.
func (s *auth) handleProjectActivityEvent(ctx context.Context, payloadJSON string) {
	var payload struct {
		ProjectID string `json:"project_id"`
	}
	if err := json.Unmarshal([]byte(payloadJSON), &payload); err != nil || payload.ProjectID == "" || s.projectRepo == nil {
		return
	}
	if p, err := s.projectRepo.GetProjectByID(ctx, payload.ProjectID); err != nil || p == nil {
		return
	}
	s.pullProjectActivities(ctx, payload.ProjectID)
}

// ---------- read ----------

func (s *auth) GetProjectActivities(ctx context.Context, projectID, entityType, cursor string, limit int) (*domain.ProjectActivityPage, error) {
	projectID = strings.TrimSpace(projectID)
	if projectID == "" {
		return nil, domain.ErrInvalidInput
	}
	if s.projectRepo == nil {
		return &domain.ProjectActivityPage{Items: []*domain.ProjectActivity{}}, nil
	}
	if limit <= 0 {
		limit = activityPageDefault
	}
	if limit > activityPageMax {
		limit = activityPageMax
	}

	s.maybePurgeActivities(ctx)

	dek, workspaceID, _ := s.getWorkspaceDEKByProject(ctx, projectID)
	wsType := "free"
	if ws := s.findLocalWorkspace(ctx, workspaceID); ws != nil && ws.Type != "" {
		wsType = strings.ToLower(ws.Type)
	}

	query := database.ProjectActivityQuery{
		ProjectID:  projectID,
		NotBefore:  time.Now().Add(-domain.ActivityRetention(wsType)),
		EntityType: strings.TrimSpace(entityType),
		Limit:      limit + 1,
	}
	if cursor != "" {
		if i := strings.IndexByte(cursor, '|'); i > 0 {
			query.BeforeOccurredAt, query.BeforeID = cursor[:i], cursor[i+1:]
		} else {
			return nil, domain.ErrInvalidInput
		}
	}

	rows, err := s.projectRepo.GetProjectActivities(ctx, query)
	if err != nil {
		return nil, err
	}

	page := &domain.ProjectActivityPage{Items: []*domain.ProjectActivity{}}
	if len(rows) > limit {
		rows = rows[:limit]
		last := rows[len(rows)-1]
		page.NextCursor = last.OccurredAt + "|" + last.ID
	}
	for _, a := range rows {
		item := *a
		item.EntityName = decryptActivityText(dek, a.EntityName)
		item.Details = decryptActivityText(dek, a.Details)
		page.Items = append(page.Items, &item)
	}

	// Opening the history is the moment to catch up with the team; the UI refreshes on "project:activity:<id>".
	if cursor == "" && !s.isGuest() && s.GetSessionToken() != "" {
		go func() {
			bg, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			defer cancel()
			s.pullProjectActivities(bg, projectID)
		}()
	}
	return page, nil
}

// ---------- retention ----------

// purgeExpiredActivities removes history older than the retention window of each workspace's type (60 days Pro, 7 days otherwise).
func (s *auth) purgeExpiredActivities(ctx context.Context) {
	if s.projectRepo == nil {
		return
	}
	s.activity.purgeMu.Lock()
	s.activity.lastPurge = time.Now()
	s.activity.purgeMu.Unlock()

	purged, err := s.projectRepo.PurgeExpiredProjectActivities(ctx, time.Now())
	if err != nil {
		log.Warn().Err(err).Msg("Failed to purge expired activity history")
		return
	}
	if purged > 0 {
		log.Info().Int64("count", purged).Msg("Purged expired activity history")
	}
}

// maybePurgeActivities runs the purge at most once per hour; used on read paths so guests (no background sync) are covered.
func (s *auth) maybePurgeActivities(ctx context.Context) {
	s.activity.purgeMu.Lock()
	due := time.Since(s.activity.lastPurge) >= activityPurgeThrottle
	s.activity.purgeMu.Unlock()
	if due {
		s.purgeExpiredActivities(ctx)
	}
}
