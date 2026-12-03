package domain

type ChatMention struct {
	ID         string `json:"id"`
	Type       string `json:"type"` // "user" | "request" | "folder"
	TargetID   string `json:"target_id"`
	TargetName string `json:"target_name"`
	Display    string `json:"display"`
}

type ChatMessage struct {
	ID         string         `json:"id"`
	ProjectID  string         `json:"project_id"`
	SenderID   string         `json:"sender_id"`
	SenderName string         `json:"sender_name"`
	Content    string         `json:"content"` // Plaintext content (decrypted by desktop layer)
	Mentions   []*ChatMention `json:"mentions"`
	CreatedAt  string         `json:"created_at"`
}

type ChatMessagesPage struct {
	Messages   []*ChatMessage `json:"messages"`
	NextCursor string         `json:"next_cursor"`
	HasMore    bool           `json:"has_more"`
}
