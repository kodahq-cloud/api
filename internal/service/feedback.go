package service

import (
	"context"
	"errors"
	"strings"

	"github.com/kodahq-cloud/api/internal/domain"
)

func (s *auth) CreateFeedback(ctx context.Context, subject, message string) (*domain.Feedback, error) {
	if s.currentUser != nil && s.currentUser.IsGuest {
		return nil, errors.New("feedback is only available for logged-in accounts")
	}
	trimmedSubject := strings.TrimSpace(subject)
	trimmedMessage := strings.TrimSpace(message)
	if trimmedSubject == "" || trimmedMessage == "" {
		return nil, errors.New("subject and message are required")
	}

	sysInfo := collectFeedbackSystemInfo()
	req := domain.CreateFeedbackRequest{
		Subject:      trimmedSubject,
		Message:      trimmedMessage,
		OS:           sysInfo.OS,
		OSVersion:    sysInfo.OSVersion,
		LinuxDistro:  sysInfo.LinuxDistro,
		HardwareInfo: sysInfo.HardwareInfo,
		AppVersion:   sysInfo.AppVersion,
	}

	return withAuthRetryVal(s, ctx, func(tok string) (*domain.Feedback, error) {
		return s.client.CreateFeedback(ctx, tok, req)
	})
}

func (s *auth) ListMyFeedbacks(ctx context.Context, status string, page, limit int) (*domain.FeedbackListResponse, error) {
	if page < 1 {
		page = 1
	}
	if limit < 1 || limit > 20 {
		limit = 20
	}
	if s.currentUser != nil && s.currentUser.IsGuest {
		return &domain.FeedbackListResponse{
			Feedbacks:  []*domain.Feedback{},
			Page:       1,
			Limit:      20,
			TotalPages: 1,
		}, nil
	}
	return withAuthRetryVal(s, ctx, func(tok string) (*domain.FeedbackListResponse, error) {
		return s.client.ListMyFeedbacks(ctx, tok, status, page, limit)
	})
}

func (s *auth) GetFeedbackDetail(ctx context.Context, feedbackID string) (*domain.Feedback, error) {
	if strings.TrimSpace(feedbackID) == "" {
		return nil, errors.New("feedback id is required")
	}
	return withAuthRetryVal(s, ctx, func(tok string) (*domain.Feedback, error) {
		return s.client.GetFeedbackDetail(ctx, tok, feedbackID)
	})
}

func (s *auth) ReplyFeedback(ctx context.Context, feedbackID, message string) (*domain.Feedback, error) {
	if strings.TrimSpace(feedbackID) == "" {
		return nil, errors.New("feedback id is required")
	}
	trimmedMessage := strings.TrimSpace(message)
	if trimmedMessage == "" {
		return nil, errors.New("message is required")
	}
	return withAuthRetryVal(s, ctx, func(tok string) (*domain.Feedback, error) {
		return s.client.ReplyFeedback(ctx, tok, feedbackID, trimmedMessage)
	})
}
