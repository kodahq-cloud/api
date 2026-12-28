package monitor

import (
	"bytes"
	"context"
	"crypto/tls"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/kodahq-cloud/api/internal/authscheme"
	"github.com/kodahq-cloud/api/internal/domain"
	"github.com/kodahq-cloud/api/internal/tlsconfig"
)

type MonitorRequestSpec struct {
	ID             string                 `json:"id"`
	Name           string                 `json:"name"`
	Method         string                 `json:"method"`
	URL            string                 `json:"url"`
	Headers        map[string]string      `json:"headers,omitempty"`
	Body           string                 `json:"body,omitempty"`
	VerifySSL      *bool                  `json:"verify_ssl,omitempty"`
	Auth           *domain.HttpAuthConfig `json:"auth,omitempty"`
	ExpectedStatus int                    `json:"expected_status,omitempty"`
	BodyContains   string                 `json:"body_contains,omitempty"`
	MaxLatencyMs   int64                  `json:"max_latency_ms,omitempty"`
}

type Monitor struct {
	ID            string               `json:"id"`
	ProjectID     string               `json:"project_id"`
	Name          string               `json:"name"`
	SuiteID       string               `json:"suite_id,omitempty"`
	EnvironmentID string               `json:"environment_id,omitempty"`
	Requests      []MonitorRequestSpec `json:"requests"`
	IntervalSec   int                  `json:"interval_sec"`
	Enabled       bool                 `json:"enabled"`
	WebhookURL    string               `json:"webhook_url,omitempty"`
	LastRunAt     int64                `json:"last_run_at"`
	LastStatus    string               `json:"last_status"`
	LastSummary   string               `json:"last_summary"`
	CreatedAt     int64                `json:"created_at"`
	UpdatedAt     int64                `json:"updated_at"`
}

type MonitorRunDetail struct {
	RequestID   string `json:"request_id"`
	RequestName string `json:"request_name"`
	Method      string `json:"method"`
	URL         string `json:"url"`
	Status      int    `json:"status"`
	TimeMs      int64  `json:"time_ms"`
	Passed      bool   `json:"passed"`
	Error       string `json:"error,omitempty"`
}

type MonitorRun struct {
	ID             string `json:"id"`
	MonitorID      string `json:"monitor_id"`
	Status         string `json:"status"`
	TotalRequests  int    `json:"total_requests"`
	PassedRequests int    `json:"passed_requests"`
	FailedRequests int    `json:"failed_requests"`
	DurationMs     int64  `json:"duration_ms"`
	DetailsJSON    string `json:"details_json"`
	RanAt          int64  `json:"ran_at"`
}

type DB interface {
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRow(query string, args ...any) *sql.Row
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
}

type Manager struct {
	db      DB
	emit    func(string, any)
	client  *http.Client
	running sync.Map // monitorID -> bool
}

func NewManager(db DB, emit func(string, any)) *Manager {
	return &Manager{
		db:   db,
		emit: emit,
		client: &http.Client{
			Timeout: 30 * time.Second,
			Transport: &http.Transport{
				TLSClientConfig:     &tls.Config{InsecureSkipVerify: false},
				MaxIdleConns:        20,
				MaxIdleConnsPerHost: 5,
				IdleConnTimeout:     60 * time.Second,
			},
		},
	}
}

func (m *Manager) List(projectID string) ([]*Monitor, error) {
	if m.db == nil {
		return []*Monitor{}, nil
	}
	rows, err := m.db.QueryContext(context.Background(),
		`SELECT id, project_id, name, suite_id, environment_id, requests_json, interval_sec, enabled, webhook_url, last_run_at, last_status, last_summary, created_at, updated_at
		 FROM monitors WHERE project_id = ? ORDER BY created_at DESC`,
		projectID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var result []*Monitor
	for rows.Next() {
		mon, err := scanMonitor(rows)
		if err != nil {
			return nil, err
		}
		result = append(result, mon)
	}
	if result == nil {
		result = []*Monitor{}
	}
	return result, nil
}

func (m *Manager) Get(id string) (*Monitor, error) {
	if m.db == nil {
		return nil, errors.New("database not initialized")
	}
	row := m.db.QueryRow(
		`SELECT id, project_id, name, suite_id, environment_id, requests_json, interval_sec, enabled, webhook_url, last_run_at, last_status, last_summary, created_at, updated_at
		 FROM monitors WHERE id = ?`,
		id,
	)
	return scanMonitor(row)
}

type scanner interface {
	Scan(dest ...any) error
}

func scanMonitor(s scanner) (*Monitor, error) {
	var mon Monitor
	var reqJSON string
	var enabledInt int
	err := s.Scan(
		&mon.ID, &mon.ProjectID, &mon.Name, &mon.SuiteID, &mon.EnvironmentID,
		&reqJSON, &mon.IntervalSec, &enabledInt, &mon.WebhookURL,
		&mon.LastRunAt, &mon.LastStatus, &mon.LastSummary, &mon.CreatedAt, &mon.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	mon.Enabled = enabledInt != 0
	if reqJSON != "" {
		_ = json.Unmarshal([]byte(reqJSON), &mon.Requests)
	}
	if mon.Requests == nil {
		mon.Requests = []MonitorRequestSpec{}
	}
	return &mon, nil
}

func (m *Manager) Save(mon Monitor) (*Monitor, error) {
	if m.db == nil {
		return nil, errors.New("database not initialized")
	}
	if strings.TrimSpace(mon.ProjectID) == "" {
		return nil, errors.New("project_id is required")
	}
	if strings.TrimSpace(mon.Name) == "" {
		mon.Name = "API Monitor"
	}
	if mon.IntervalSec < 10 {
		mon.IntervalSec = 10
	}
	now := time.Now().Unix()
	if mon.ID == "" {
		u, err := uuid.NewV7()
		if err != nil {
			u = uuid.Must(uuid.NewRandom())
		}
		mon.ID = u.String()
		mon.CreatedAt = now
	}
	mon.UpdatedAt = now
	if mon.Requests == nil {
		mon.Requests = []MonitorRequestSpec{}
	}
	reqBytes, _ := json.Marshal(mon.Requests)
	enabledInt := 0
	if mon.Enabled {
		enabledInt = 1
	}

	_, err := m.db.ExecContext(context.Background(),
		`INSERT INTO monitors (id, project_id, name, suite_id, environment_id, requests_json, interval_sec, enabled, webhook_url, last_run_at, last_status, last_summary, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET
			name = excluded.name,
			suite_id = excluded.suite_id,
			environment_id = excluded.environment_id,
			requests_json = excluded.requests_json,
			interval_sec = excluded.interval_sec,
			enabled = excluded.enabled,
			webhook_url = excluded.webhook_url,
			updated_at = excluded.updated_at`,
		mon.ID, mon.ProjectID, mon.Name, mon.SuiteID, mon.EnvironmentID,
		string(reqBytes), mon.IntervalSec, enabledInt, mon.WebhookURL,
		mon.LastRunAt, mon.LastStatus, mon.LastSummary, mon.CreatedAt, mon.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	return m.Get(mon.ID)
}

func (m *Manager) Delete(id string) error {
	if m.db == nil {
		return errors.New("database not initialized")
	}
	_, _ = m.db.ExecContext(context.Background(), `DELETE FROM monitor_runs WHERE monitor_id = ?`, id)
	_, err := m.db.ExecContext(context.Background(), `DELETE FROM monitors WHERE id = ?`, id)
	return err
}

func (m *Manager) GetRuns(monitorID string, limit int) ([]*MonitorRun, error) {
	if m.db == nil {
		return []*MonitorRun{}, nil
	}
	if limit <= 0 {
		limit = 20
	}
	rows, err := m.db.QueryContext(context.Background(),
		`SELECT id, monitor_id, status, total_requests, passed_requests, failed_requests, duration_ms, details_json, ran_at
		 FROM monitor_runs WHERE monitor_id = ? ORDER BY ran_at DESC LIMIT ?`,
		monitorID, limit,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var runs []*MonitorRun
	for rows.Next() {
		var r MonitorRun
		if err := rows.Scan(&r.ID, &r.MonitorID, &r.Status, &r.TotalRequests, &r.PassedRequests, &r.FailedRequests, &r.DurationMs, &r.DetailsJSON, &r.RanAt); err != nil {
			return nil, err
		}
		runs = append(runs, &r)
	}
	if runs == nil {
		runs = []*MonitorRun{}
	}
	return runs, nil
}

func (m *Manager) RunNow(monitorID string) (*MonitorRun, error) {
	mon, err := m.Get(monitorID)
	if err != nil {
		return nil, err
	}
	return m.executeMonitor(mon), nil
}

func (m *Manager) StartScheduler(ctx context.Context) {
	if m.db == nil {
		return
	}
	go func() {
		ticker := time.NewTicker(5 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				m.tickDueMonitors()
			}
		}
	}()
}

func (m *Manager) tickDueMonitors() {
	if m.db == nil {
		return
	}
	now := time.Now().Unix()
	rows, err := m.db.QueryContext(context.Background(),
		`SELECT id, project_id, name, suite_id, environment_id, requests_json, interval_sec, enabled, webhook_url, last_run_at, last_status, last_summary, created_at, updated_at
		 FROM monitors WHERE enabled = 1 AND (? - last_run_at) >= interval_sec`,
		now,
	)
	if err != nil {
		return
	}
	defer rows.Close()

	var due []*Monitor
	for rows.Next() {
		if mon, err := scanMonitor(rows); err == nil {
			due = append(due, mon)
		}
	}
	for _, mon := range due {
		if _, loaded := m.running.LoadOrStore(mon.ID, true); loaded {
			continue
		}
		go func(target *Monitor) {
			defer m.running.Delete(target.ID)
			m.executeMonitor(target)
		}(mon)
	}
}

func (m *Manager) executeMonitor(mon *Monitor) *MonitorRun {
	start := time.Now()
	details := make([]MonitorRunDetail, 0, len(mon.Requests))
	passed := 0
	failed := 0

	for _, spec := range mon.Requests {
		method := strings.ToUpper(strings.TrimSpace(spec.Method))
		if method == "" {
			method = "GET"
		}
		reqStart := time.Now()
		var bodyReader io.Reader
		if method != "GET" && method != "HEAD" && spec.Body != "" {
			bodyReader = strings.NewReader(spec.Body)
		}
		httpReq, err := http.NewRequest(method, spec.URL, bodyReader)
		detail := MonitorRunDetail{
			RequestID:   spec.ID,
			RequestName: spec.Name,
			Method:      method,
			URL:         spec.URL,
		}
		if err != nil {
			detail.Error = err.Error()
			detail.TimeMs = time.Since(reqStart).Milliseconds()
			failed++
			details = append(details, detail)
			continue
		}
		for k, v := range spec.Headers {
			httpReq.Header.Set(k, v)
		}
		if spec.Auth != nil {
			rawBody := []byte(spec.Body)
			switch strings.ToLower(spec.Auth.Type) {
			case "awsv4":
				if spec.Auth.AWSV4 != nil {
					_ = authscheme.SignAWSSigV4(httpReq, rawBody, *spec.Auth.AWSV4, time.Now())
				}
			case "oauth1":
				if spec.Auth.OAuth1 != nil {
					_ = authscheme.SignOAuth1(httpReq, rawBody, *spec.Auth.OAuth1, time.Now(), "")
				}
			case "hawk":
				if spec.Auth.Hawk != nil {
					_ = authscheme.SignHawk(httpReq, rawBody, *spec.Auth.Hawk, time.Now(), "")
				}
			}
		}
		reqClient := m.client
		var customTr *http.Transport
		if spec.VerifySSL != nil {
			if tlsCfg, terr := tlsconfig.Build(tlsconfig.Options{VerifySSL: spec.VerifySSL}); terr == nil {
				customTr = &http.Transport{TLSClientConfig: tlsCfg}
				reqClient = &http.Client{
					Timeout:   30 * time.Second,
					Transport: customTr,
				}
			}
		}
		resp, err := reqClient.Do(httpReq)
		if customTr != nil {
			customTr.CloseIdleConnections()
		}
		detail.TimeMs = time.Since(reqStart).Milliseconds()
		if err != nil {
			detail.Error = err.Error()
			failed++
		} else {
			var bodyBytes []byte
			if spec.BodyContains != "" {
				bodyBytes, _ = io.ReadAll(io.LimitReader(resp.Body, 2*1024*1024))
			} else {
				_, _ = io.Copy(io.Discard, resp.Body)
			}
			resp.Body.Close()
			detail.Status = resp.StatusCode
			statusOK := resp.StatusCode >= 200 && resp.StatusCode < 400
			if spec.ExpectedStatus > 0 {
				statusOK = resp.StatusCode == spec.ExpectedStatus
			}
			bodyOK := spec.BodyContains == "" || strings.Contains(string(bodyBytes), spec.BodyContains)
			latencyOK := spec.MaxLatencyMs <= 0 || detail.TimeMs <= spec.MaxLatencyMs

			if statusOK && bodyOK && latencyOK {
				detail.Passed = true
				passed++
			} else {
				var reasons []string
				if !statusOK {
					reasons = append(reasons, fmt.Sprintf("HTTP %d", resp.StatusCode))
				}
				if !bodyOK {
					reasons = append(reasons, fmt.Sprintf("body missing %q", spec.BodyContains))
				}
				if !latencyOK {
					reasons = append(reasons, fmt.Sprintf("latency %dms > %dms", detail.TimeMs, spec.MaxLatencyMs))
				}
				detail.Error = strings.Join(reasons, "; ")
				failed++
			}
		}
		details = append(details, detail)
	}

	status := "passed"
	if failed > 0 {
		status = "failed"
	}
	durationMs := time.Since(start).Milliseconds()
	ranAt := time.Now().Unix()
	detailsBytes, _ := json.Marshal(details)
	summary := fmt.Sprintf("%d/%d passed (%dms)", passed, len(mon.Requests), durationMs)

	runID, err := uuid.NewV7()
	if err != nil {
		runID = uuid.Must(uuid.NewRandom())
	}
	run := &MonitorRun{
		ID:             runID.String(),
		MonitorID:      mon.ID,
		Status:         status,
		TotalRequests:  len(mon.Requests),
		PassedRequests: passed,
		FailedRequests: failed,
		DurationMs:     durationMs,
		DetailsJSON:    string(detailsBytes),
		RanAt:          ranAt,
	}

	if m.db != nil {
		_, _ = m.db.ExecContext(context.Background(),
			`INSERT INTO monitor_runs (id, monitor_id, status, total_requests, passed_requests, failed_requests, duration_ms, details_json, ran_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			run.ID, run.MonitorID, run.Status, run.TotalRequests, run.PassedRequests, run.FailedRequests, run.DurationMs, run.DetailsJSON, run.RanAt,
		)
		_, _ = m.db.ExecContext(context.Background(),
			`UPDATE monitors SET last_run_at = ?, last_status = ?, last_summary = ?, updated_at = ? WHERE id = ?`,
			ranAt, status, summary, ranAt, mon.ID,
		)
	}

	if status == "failed" && strings.TrimSpace(mon.WebhookURL) != "" {
		payload, _ := json.Marshal(map[string]any{
			"monitor_id":   mon.ID,
			"monitor_name": mon.Name,
			"project_id":   mon.ProjectID,
			"status":       status,
			"summary":      summary,
			"run":          run,
		})
		_, _ = m.client.Post(mon.WebhookURL, "application/json", bytes.NewReader(payload))
	}

	if m.emit != nil {
		m.emit("monitor:run-completed", map[string]any{
			"monitor_id": mon.ID,
			"project_id": mon.ProjectID,
			"run":        run,
			"summary":    summary,
		})
	}

	return run
}
