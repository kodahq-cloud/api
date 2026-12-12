package main

import (
	"context"
	"embed"
	"os"
	"runtime"

	"github.com/kodahq-cloud/api/internal/infrastructure/config"
	"github.com/kodahq-cloud/api/internal/infrastructure/logger"
	"github.com/kodahq-cloud/api/internal/service"
	"github.com/kodahq-cloud/api/internal/version"
	"time"

	"github.com/getsentry/sentry-go"
	"github.com/rs/zerolog/log"
	"github.com/wailsapp/wails/v3/pkg/application"
)

//go:embed all:frontend/dist
var assets embed.FS

//go:embed .env
var envFS embed.FS

func getEmbeddedEnv() []byte {
	if data, err := envFS.ReadFile(".env"); err == nil {
		return data
	}
	return nil
}

func init() {
	if runtime.GOOS == "linux" {
		// Prevent WebKitGTK / Wayland protocol error 71 and EGL/Zink crashes on WSL2
		// without forcing XWayland (GDK_BACKEND=x11 can hide the mouse cursor on WSLg).
		if os.Getenv("WEBKIT_DISABLE_DMABUF_RENDERER") == "" {
			_ = os.Setenv("WEBKIT_DISABLE_DMABUF_RENDERER", "1")
		}
		if os.Getenv("WSL_DISTRO_NAME") != "" {
			if os.Getenv("GDK_BACKEND") == "" {
				_ = os.Setenv("GDK_BACKEND", "x11")
			}
			if os.Getenv("XCURSOR_THEME") == "" {
				_ = os.Setenv("XCURSOR_THEME", "Adwaita")
			}
			if os.Getenv("XCURSOR_SIZE") == "" {
				_ = os.Setenv("XCURSOR_SIZE", "24")
			}
		}
	}
}

func main() {
	// Load configuration via Viper (embedded .env with runtime file override support)
	cfg, err := config.LoadConfig(".", getEmbeddedEnv())
	if err != nil {
		log.Fatal().Err(err).Msg("Failed to load configuration")
	}

	// Initialize Zerolog logger
	logApp := logger.InitLogger(cfg.AppEnv)
	logApp.Info().Str("env", cfg.AppEnv).Msg("Application initialized")

	// Initialize Sentry error and crash reporting if configured
	if cfg.SentryDSN != "" {
		if err := sentry.Init(sentry.ClientOptions{
			Dsn:         cfg.SentryDSN,
			Environment: cfg.AppEnv,
			Release:     "koda-api-desktop@" + version.CurrentVersion,
		}); err != nil {
			logApp.Warn().Err(err).Msg("Failed to initialize Sentry on desktop app")
		} else {
			logApp.Info().Msg("Sentry initialized successfully on desktop app")
			defer sentry.Flush(2 * time.Second)
		}
	}

	// Initialize dependencies using Google Wire
	app, err := InitializeApp(cfg)
	if err != nil {
		log.Fatal().Err(err).Msg("Failed to initialize application dependencies")
	}

	// Create application with options
	wailsApp := application.New(application.Options{
		Name:        "Koda API",
		Description: "Koda API - Unified API Development, Mocking & Testing Suite",
		Services: []application.Service{
			application.NewService(app),
		},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(assets),
		},
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: true,
		},
	})
	app.SetApplication(wailsApp)

	// Periodically report desktop presence for admin active/online analytics
	if app.UpdateHandler != nil {
		heartbeatCtx, stopHeartbeat := context.WithCancel(context.Background())
		defer stopHeartbeat()
		go func() {
			send := func() {
				ctx, cancel := context.WithTimeout(heartbeatCtx, 10*time.Second)
				defer cancel()
				_ = app.UpdateHandler.RecordDesktopHeartbeat(ctx)
			}
			send()
			ticker := time.NewTicker(2 * time.Minute)
			defer ticker.Stop()
			for {
				select {
				case <-heartbeatCtx.Done():
					return
				case <-ticker.C:
					send()
				}
			}
		}()
	}

	// Forward backend events (project updates, chat messages) to the frontend
	service.SetEventEmitter(func(name string, data any) {
		wailsApp.Event.Emit(name, data)
	})

	wailsApp.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:            "Koda API - Unified API Development, Mocking & Testing Suite",
		Width:            1024,
		Height:           768,
		MinWidth:         960,
		MinHeight:        600,
		StartState:       application.WindowStateMaximised,
		Frameless:        true,
		BackgroundColour: application.NewRGB(10, 15, 29),
		URL:              "/",
	})

	if err := wailsApp.Run(); err != nil {
		log.Fatal().Err(err).Msg("Application runtime error")
	}
}
