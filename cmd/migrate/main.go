package main

import (
	"flag"
	"fmt"
	"os"
	"path/filepath"

	"github.com/kodahq-cloud/api/database/migration"
	"github.com/kodahq-cloud/api/internal/infrastructure/config"
	"github.com/kodahq-cloud/api/internal/infrastructure/logger"

	"github.com/rs/zerolog/log"
)

func main() {
	steps := flag.Int("steps", 1, "Number of migration steps to rollback (for down command)")
	version := flag.Int("version", 0, "Specific migration version to force (for force command)")
	flag.Parse()

	action := "up"
	if flag.NArg() > 0 {
		action = flag.Arg(0)
	}

	cfg, err := config.LoadConfig(".")
	if err != nil {
		log.Fatal().Err(err).Msg("Failed to load app configuration")
	}

	logger.InitLogger(cfg.AppEnv)

	userHome, err := os.UserHomeDir()
	if err != nil {
		userHome = "."
	}
	dbDir := filepath.Join(userHome, ".koda-api")
	if err := os.MkdirAll(dbDir, 0700); err != nil {
		log.Fatal().Err(err).Msg("Failed to create database directory")
	}
	dbPath := filepath.Join(dbDir, "app.db")

	switch action {
	case "up":
		fmt.Println("Running app SQLite database migrations (UP)...")
		if err := migration.MigrateUp(dbPath); err != nil {
			log.Fatal().Err(err).Msg("App SQLite database migration (UP) failed")
		}
		fmt.Println("App SQLite database migrations (UP) completed successfully.")
	case "down":
		fmt.Printf("Running app SQLite database migrations (DOWN, steps=%d)...\n", *steps)
		if err := migration.MigrateDown(dbPath, *steps); err != nil {
			log.Fatal().Err(err).Msg("App SQLite database migration (DOWN) failed")
		}
		fmt.Println("App SQLite database migrations (DOWN) completed successfully.")
	case "reset":
		fmt.Println("Resetting app SQLite database migrations (DOWN all -> UP)...")
		if err := migration.MigrateReset(dbPath); err != nil {
			log.Fatal().Err(err).Msg("App SQLite database migration (RESET) failed")
		}
		fmt.Println("App SQLite database migrations (RESET) completed successfully.")
	case "force":
		if *version <= 0 {
			log.Fatal().Msg("Please specify a valid migration version using -version=<version>")
		}
		fmt.Printf("Forcing app SQLite database migration version to %d...\n", *version)
		if err := migration.MigrateForce(dbPath, *version); err != nil {
			log.Fatal().Err(err).Msg("App SQLite database migration (FORCE) failed")
		}
		fmt.Println("App SQLite database migration version forced successfully.")
	default:
		fmt.Fprintf(os.Stderr, "Unknown migration action: '%s'. Valid actions are 'up', 'down', 'reset', or 'force'.\n", action)
		os.Exit(1)
	}
}
