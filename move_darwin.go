//go:build darwin

package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// checkAndPromptMoveToApplications checks if the app is running from outside /Applications
// and prompts the user to move it there.
func checkAndPromptMoveToApplications(app *application.App) {
	if app == nil {
		return
	}
	execPath, err := os.Executable()
	if err != nil {
		return
	}

	// Resolve any symlinks
	realPath, err := filepath.EvalSymlinks(execPath)
	if err != nil {
		realPath = execPath
	}

	// Find the .app bundle directory
	appBundleIndex := strings.Index(realPath, ".app")
	if appBundleIndex == -1 {
		return
	}
	appBundlePath := realPath[:appBundleIndex+4]

	// Check if already located in /Applications or ~/Applications
	homeDir, _ := os.UserHomeDir()
	userApps := filepath.Join(homeDir, "Applications")

	if strings.HasPrefix(appBundlePath, "/Applications") || (homeDir != "" && strings.HasPrefix(appBundlePath, userApps)) {
		return
	}

	// Don't prompt if running during development or from temporary folders
	if strings.Contains(appBundlePath, "/tmp/") || strings.Contains(appBundlePath, "/var/folders/") {
		// When running from Finder on unapproved DMG/quarantine it might be App Translocation,
		// but still prompt so the user can install it permanently to /Applications.
	}

	appName := filepath.Base(appBundlePath)
	targetPath := filepath.Join("/Applications", appName)

	if !askButton(app, app.Dialog.Question(), "Move to Applications Folder?",
		fmt.Sprintf("Would you like to move %s to your Applications folder?", strings.TrimSuffix(appName, ".app")),
		"Move to Applications Folder", "Do Not Move") {
		return
	}

	// If destination already exists, prompt for overwrite or remove old
	if _, err := os.Stat(targetPath); err == nil {
		if !askButton(app, app.Dialog.Warning(), "Replace Existing Version?",
			fmt.Sprintf("An older version of %s already exists in the Applications folder. Do you want to replace it?", appName),
			"Replace", "Cancel") {
			return
		}
		_ = os.RemoveAll(targetPath)
	}

	// Move the application bundle using ditto or cp / mv
	// using AppleScript to allow admin privileges if required
	script := fmt.Sprintf(`do shell script "ditto '%s' '%s' && rm -rf '%s'" with prompt "Koda API requires permission to move itself to Applications." with administrator privileges`, appBundlePath, targetPath, appBundlePath)
	cmd := exec.Command("osascript", "-e", script)
	if err := cmd.Run(); err != nil {
		// Fallback to regular ditto without admin privileges
		fallbackCmd := exec.Command("ditto", appBundlePath, targetPath)
		if fallbackErr := fallbackCmd.Run(); fallbackErr != nil {
			app.Dialog.Error().
				SetTitle("Error Moving Application").
				SetMessage(fmt.Sprintf("Failed to move %s to /Applications: %v", appName, fallbackErr)).
				Show()
			return
		}
		_ = os.RemoveAll(appBundlePath)
	}

	// Relaunch the application from /Applications
	openCmd := exec.Command("open", targetPath)
	_ = openCmd.Start()

	// Quit current instance
	app.Quit()
}


// askButton shows a two-button dialog and blocks until the user picks one.
// It returns true when the confirm button was chosen.
func askButton(app *application.App, d *application.MessageDialog, title, message, confirm, cancel string) bool {
	result := make(chan bool, 1)
	d.SetTitle(title).SetMessage(message)
	yes := d.AddButton(confirm).OnClick(func() { result <- true })
	no := d.AddButton(cancel).OnClick(func() { result <- false })
	d.SetDefaultButton(yes)
	d.SetCancelButton(no)
	d.Show()
	return <-result
}
