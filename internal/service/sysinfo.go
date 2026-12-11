package service

import (
	"fmt"
	"os"
	"os/exec"
	"runtime"
	"strconv"
	"strings"

	"github.com/kodahq-cloud/api/internal/version"
)

type feedbackSystemInfo struct {
	OS           string
	OSVersion    string
	LinuxDistro  string
	HardwareInfo string
	AppVersion   string
}

func collectFeedbackSystemInfo() feedbackSystemInfo {
	info := feedbackSystemInfo{
		OS:           runtime.GOOS,
		HardwareInfo: fmt.Sprintf("%s / %d CPU cores", runtime.GOARCH, runtime.NumCPU()),
		AppVersion:   version.CurrentVersion,
	}

	switch runtime.GOOS {
	case "linux":
		distro, ver := readLinuxOSRelease()
		info.LinuxDistro = distro
		if ver != "" {
			info.OSVersion = ver
		} else if data, err := os.ReadFile("/proc/sys/kernel/osrelease"); err == nil {
			info.OSVersion = strings.TrimSpace(string(data))
		}
		if ram := readLinuxTotalRAM(); ram != "" {
			info.HardwareInfo = info.HardwareInfo + " / " + ram
		}
	case "darwin":
		if out, err := exec.Command("sw_vers", "-productVersion").Output(); err == nil {
			info.OSVersion = strings.TrimSpace(string(out))
		}
	case "windows":
		if out, err := exec.Command("cmd", "/c", "ver").Output(); err == nil {
			info.OSVersion = strings.TrimSpace(string(out))
		}
	}

	return info
}

func readLinuxOSRelease() (distro string, versionID string) {
	data, err := os.ReadFile("/etc/os-release")
	if err != nil {
		return "", ""
	}
	var prettyName, name string
	for _, line := range strings.Split(string(data), "\n") {
		line = strings.TrimSpace(line)
		if strings.HasPrefix(line, "PRETTY_NAME=") {
			prettyName = strings.Trim(strings.TrimPrefix(line, "PRETTY_NAME="), `"`)
		} else if strings.HasPrefix(line, "NAME=") {
			name = strings.Trim(strings.TrimPrefix(line, "NAME="), `"`)
		} else if strings.HasPrefix(line, "VERSION_ID=") {
			versionID = strings.Trim(strings.TrimPrefix(line, "VERSION_ID="), `"`)
		}
	}
	if prettyName != "" {
		distro = prettyName
	} else {
		distro = name
	}
	return distro, versionID
}

func readLinuxTotalRAM() string {
	data, err := os.ReadFile("/proc/meminfo")
	if err != nil {
		return ""
	}
	for _, line := range strings.Split(string(data), "\n") {
		if strings.HasPrefix(line, "MemTotal:") {
			fields := strings.Fields(line)
			if len(fields) >= 2 {
				if kb, err := strconv.ParseFloat(fields[1], 64); err == nil {
					gb := kb / (1024 * 1024)
					return fmt.Sprintf("%.0f GB RAM", gb)
				}
			}
		}
	}
	return ""
}
