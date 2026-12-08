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

	// Find the .app bundle directory by walking path components from executable upward
	appBundlePath, ok := findAppBundlePath(realPath)
	if !ok {
		return
	}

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
	// using AppleScript to allow admin privileges if required.
	// Pass paths via argv and quote them with AppleScript's `quoted form of`
	// to prevent command/AppleScript injection from special characters in paths.
	script := `on run argv
	set srcPath to item 1 of argv
	set dstPath to item 2 of argv
	do shell script "ditto " & quoted form of srcPath & " " & quoted form of dstPath & " && rm -rf " & quoted form of srcPath with prompt "Koda API requires permission to move itself to Applications." with administrator privileges
end run`
	cmd := exec.Command("osascript", "-e", script, "--", appBundlePath, targetPath)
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

// findAppBundlePath walks up from an executable path to locate the enclosing .app bundle directory.
func findAppBundlePath(execPath string) (string, bool) {
	cur := filepath.Clean(execPath)
	for {
		if strings.HasSuffix(filepath.Base(cur), ".app") {
			return cur, true
		}
		parent := filepath.Dir(cur)
		if parent == cur {
			return "", false
		}
		cur = parent
	}
}
