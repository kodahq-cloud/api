package config

import (
	"bytes"
	"fmt"

	"github.com/rs/zerolog/log"
	"github.com/spf13/viper"
)

// Config holds all application configuration parameters
type Config struct {
	AppEnv                    string `mapstructure:"APP_ENV"`
	AppVersion                string `mapstructure:"APP_VERSION"`
	GRPCServerAddr            string `mapstructure:"GRPC_SERVER_ADDR"`
	GRPCUseTLS                bool   `mapstructure:"GRPC_USE_TLS"`
	GRPCServerAddrFallback    string `mapstructure:"GRPC_SERVER_ADDR_FALLBACK"`
	GRPCUseTLSFallback        bool   `mapstructure:"GRPC_USE_TLS_FALLBACK"`
	GRPCTLSServerNameFallback string `mapstructure:"GRPC_TLS_SERVER_NAME_FALLBACK"`
	SentryDSN                 string `mapstructure:"SENTRY_DSN"`
}

// LoadConfig reads configuration from embedded bytes, .env file, or environment variables
func LoadConfig(path string, embeddedEnv ...[]byte) (*Config, error) {
	v := viper.New()
	v.AddConfigPath(path)
	v.SetConfigName(".env")
	v.SetConfigType("env")

	// Read environment variables automatically
	v.AutomaticEnv()

	// Set default values
	v.SetDefault("APP_ENV", "development")
	v.SetDefault("GRPC_SERVER_ADDR", "127.0.0.1:50051")
	v.SetDefault("GRPC_USE_TLS", false)
	v.SetDefault("GRPC_SERVER_ADDR_FALLBACK", "")
	v.SetDefault("GRPC_USE_TLS_FALLBACK", true)
	v.SetDefault("GRPC_TLS_SERVER_NAME_FALLBACK", "")
	v.SetDefault("SENTRY_DSN", "")

	var configFound bool
	if len(embeddedEnv) > 0 && len(embeddedEnv[0]) > 0 {
		if err := v.ReadConfig(bytes.NewReader(embeddedEnv[0])); err != nil {
			log.Warn().Err(err).Msg("Failed to parse embedded .env")
		} else {
			configFound = true
		}
	}

	if configFound {
		// Attempt to merge local .env if present (allows runtime override)
		if err := v.MergeInConfig(); err != nil {
			if _, ok := err.(viper.ConfigFileNotFoundError); !ok {
				return nil, fmt.Errorf("error reading config file: %w", err)
			}
		}
	} else {
		if err := v.ReadInConfig(); err != nil {
			if _, ok := err.(viper.ConfigFileNotFoundError); ok {
				log.Warn().Msg("No .env file found, using environment variables and defaults")
			} else {
				return nil, fmt.Errorf("error reading config file: %w", err)
			}
		}
	}

	var cfg Config
	if err := v.Unmarshal(&cfg); err != nil {
		return nil, fmt.Errorf("unable to decode into struct: %w", err)
	}

	return &cfg, nil
}
