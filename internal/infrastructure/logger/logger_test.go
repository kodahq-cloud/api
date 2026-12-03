package logger_test

import (
	"testing"

	"github.com/kodahq-cloud/api/internal/infrastructure/logger"
	"github.com/rs/zerolog"
)

func TestInitLogger(t *testing.T) {
	// Dev environment
	_ = logger.InitLogger("development")
	if zerolog.GlobalLevel() != zerolog.DebugLevel {
		t.Errorf("expected debug level in development, got %v", zerolog.GlobalLevel())
	}

	// Prod environment
	_ = logger.InitLogger("production")
	if zerolog.GlobalLevel() != zerolog.InfoLevel {
		t.Errorf("expected info level in production, got %v", zerolog.GlobalLevel())
	}
}
