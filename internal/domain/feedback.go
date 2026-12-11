package domain

type FeedbackMessage struct {
	ID         string `json:"id"`
	FeedbackID string `json:"feedback_id"`
	SenderType string `json:"sender_type"`
	SenderID   string `json:"sender_id"`
	SenderName string `json:"sender_name"`
	Message    string `json:"message"`
	CreatedAt  string `json:"created_at"`
}

type Feedback struct {
	ID           string            `json:"id"`
	UserID       string            `json:"user_id"`
	Subject      string            `json:"subject"`
	Status       string            `json:"status"`
	OS           string            `json:"os"`
	OSVersion    string            `json:"os_version"`
	LinuxDistro  string            `json:"linux_distro"`
	HardwareInfo string            `json:"hardware_info"`
	AppVersion   string            `json:"app_version"`
	LastMessage  string            `json:"last_message"`
	MessageCount int               `json:"message_count"`
	CreatedAt    string            `json:"created_at"`
	UpdatedAt    string            `json:"updated_at"`
	Messages     []FeedbackMessage `json:"messages"`
}

type FeedbackListResponse struct {
	Feedbacks  []*Feedback `json:"feedbacks"`
	Total      int64       `json:"total"`
	Page       int         `json:"page"`
	Limit      int         `json:"limit"`
	TotalPages int         `json:"total_pages"`
}

type CreateFeedbackRequest struct {
	Subject      string `json:"subject"`
	Message      string `json:"message"`
	OS           string `json:"os"`
	OSVersion    string `json:"os_version"`
	LinuxDistro  string `json:"linux_distro"`
	HardwareInfo string `json:"hardware_info"`
	AppVersion   string `json:"app_version"`
}
