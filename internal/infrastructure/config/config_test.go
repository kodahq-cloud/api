package config_test

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/kodahq-cloud/api/internal/infrastructure/config"
)

func TestLoadConfig_DefaultsAndEnvFile(t *testing.T) {
	// 1. Without .env file (Defaults)
	cfg, err := config.LoadConfig(t.TempDir())
	if err != nil {
		t.Fatalf("expected LoadConfig without env file to succeed: %v", err)
	}
	if cfg.AppEnv != "development" {
		t.Errorf("expected default AppEnv 'development', got '%s'", cfg.AppEnv)
	}
	if cfg.GRPCServerAddr != "127.0.0.1:50051" {
		t.Errorf("expected default GRPCServerAddr '127.0.0.1:50051', got '%s'", cfg.GRPCServerAddr)
	}

	if cfg.GRPCUseTLS != false {
		t.Errorf("expected default GRPCUseTLS 'false', got '%v'", cfg.GRPCUseTLS)
	}

	// 2. With .env file
	tempDir := t.TempDir()
	envContent := "APP_ENV=production\nGRPC_SERVER_ADDR=192.168.1.100:50051\nGRPC_USE_TLS=true\n"
	if err := os.WriteFile(filepath.Join(tempDir, ".env"), []byte(envContent), 0644); err != nil {
		t.Fatalf("failed to write .env: %v", err)
	}

	cfgProd, err := config.LoadConfig(tempDir)
	if err != nil {
		t.Fatalf("expected LoadConfig with .env to succeed: %v", err)
	}
	if cfgProd.AppEnv != "production" || cfgProd.GRPCServerAddr != "192.168.1.100:50051" || !cfgProd.GRPCUseTLS {
		t.Errorf("unexpected config: %+v", cfgProd)
	}

	// 3. With embedded .env bytes (no file on disk)
	embeddedEnv := []byte("APP_ENV=staging\nGRPC_SERVER_ADDR=grpc.staging.com:443\nGRPC_USE_TLS=true\n")
	cfgEmbedded, err := config.LoadConfig(t.TempDir(), embeddedEnv)
	if err != nil {
		t.Fatalf("expected LoadConfig with embedded env to succeed: %v", err)
	}
	if cfgEmbedded.AppEnv != "staging" || cfgEmbedded.GRPCServerAddr != "grpc.staging.com:443" || !cfgEmbedded.GRPCUseTLS {
		t.Errorf("unexpected config from embedded: %+v", cfgEmbedded)
	}

	// 4. Embedded .env with local file override
	overrideDir := t.TempDir()
	overrideContent := "GRPC_SERVER_ADDR=custom.local:50051\n"
	if err := os.WriteFile(filepath.Join(overrideDir, ".env"), []byte(overrideContent), 0644); err != nil {
		t.Fatalf("failed to write override .env: %v", err)
	}
	cfgOverridden, err := config.LoadConfig(overrideDir, embeddedEnv)
	if err != nil {
		t.Fatalf("expected LoadConfig with override to succeed: %v", err)
	}
	// AppEnv should remain from embedded, but GRPCServerAddr should be overridden
	if cfgOverridden.AppEnv != "staging" {
		t.Errorf("expected AppEnv 'staging', got '%s'", cfgOverridden.AppEnv)
	}
	if cfgOverridden.GRPCServerAddr != "custom.local:50051" {
		t.Errorf("expected GRPCServerAddr 'custom.local:50051', got '%s'", cfgOverridden.GRPCServerAddr)
	}
	if !cfgOverridden.GRPCUseTLS {
		t.Errorf("expected GRPCUseTLS 'true' from embedded, got false")
	}
}
