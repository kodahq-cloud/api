//go:build !darwin

package main

import "github.com/wailsapp/wails/v3/pkg/application"

// checkAndPromptMoveToApplications is a no-op on non-macOS platforms
func checkAndPromptMoveToApplications(_ *application.App) {
}
