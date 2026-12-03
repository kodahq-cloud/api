package domain

// UpdateInfo represents the result of checking for an application update via gRPC.
type UpdateInfo struct {
	UpdateAvailable bool   `json:"update_available"`
	CurrentVersion  string `json:"current_version"`
	LatestVersion   string `json:"latest_version"`
	Title           string `json:"title"`
	Changelog       string `json:"changelog"`
	ReleasedAt      string `json:"released_at"`
	DownloadID      string `json:"download_id"`
	FileName        string `json:"file_name"`
	DownloadURL     string `json:"download_url"`
	FileSizeBytes   int64  `json:"file_size_bytes"`
	ChecksumSHA256  string `json:"checksum_sha256"`
	PackageType     string `json:"package_type"`
	Platform        string `json:"platform"`
	Arch            string `json:"arch"`
}

// UpdateProgress represents real-time download/install progress emitted to the frontend.
type UpdateProgress struct {
	Status          string  `json:"status"` // "checking", "downloading", "verifying", "installing", "completed", "error"
	BytesDownloaded int64   `json:"bytes_downloaded"`
	TotalBytes      int64   `json:"total_bytes"`
	Percentage      float64 `json:"percentage"`
	Message         string  `json:"message"`
	Error           string  `json:"error,omitempty"`
}
