package domain

// Invoice represents an invoice entity fetched directly online from the server
type Invoice struct {
	ID            string  `json:"id"`
	UserID        string  `json:"user_id,omitempty"`
	WorkspaceID   string  `json:"workspace_id"`
	PlanID        string  `json:"plan_id,omitempty"`
	PlanPricingID string   `json:"plan_pricing_id,omitempty"`
	BillingPeriod string   `json:"billing_period,omitempty"`
	Product       string   `json:"product,omitempty"`
	Products      []string `json:"products,omitempty"`
	Type          string   `json:"type"`
	Seats         int     `json:"seats"`
	Price         float64 `json:"price"`
	TotalAmount   float64 `json:"total_amount"`
	PeriodStart   *string `json:"period_start,omitempty"`
	PeriodEnd     *string `json:"period_end,omitempty"`
	Status         string  `json:"status"`
	PaymentMethod  string  `json:"payment_method,omitempty"`
	VoucherCode    string  `json:"voucher_code,omitempty"`
	DiscountAmount float64 `json:"discount_amount"`
	PaidAt         *string `json:"paid_at,omitempty"`
	CreatedAt     string  `json:"created_at"`
	UpdatedAt     string  `json:"updated_at"`
}

// InvoiceListResponse represents paginated invoices response from server
type InvoiceListResponse struct {
	Invoices   []*Invoice `json:"invoices"`
	Total      int        `json:"total"`
	Page       int        `json:"page"`
	Limit      int        `json:"limit"`
	TotalPages int        `json:"total_pages"`
}

// PaymentFeeItem represents a normalized payment method channel across any payment gateway
type PaymentFeeItem struct {
	Provider       string `json:"provider,omitempty"`
	PaymentMethod  string `json:"payment_method"`
	PaymentName    string `json:"payment_name"`
	PaymentImage   string `json:"payment_image"`
	TotalFee       string `json:"total_fee"`
	GroupID        string `json:"group_id,omitempty"`
	GroupName      string `json:"group_name,omitempty"`
	GroupSortOrder int    `json:"group_sort_order,omitempty"`
	SortOrder      int    `json:"sort_order,omitempty"`
	MinAmount      int64  `json:"min_amount,omitempty"`
}

// PaymentMethodResponse represents the response with payment methods from Duitku
type PaymentMethodResponse struct {
	ResponseCode    string            `json:"response_code"`
	ResponseMessage string            `json:"response_message"`
	PaymentFee      []*PaymentFeeItem `json:"payment_fee"`
}

// PaymentTransactionResponse represents the result of initiating a Duitku payment
type PaymentTransactionResponse struct {
	Reference     string `json:"reference"`
	PaymentURL    string `json:"payment_url"`
	VANumber      string `json:"va_number"`
	QRString      string `json:"qr_string"`
	Amount        string `json:"amount"`
	StatusCode    string `json:"status_code"`
	StatusMessage string `json:"status_message"`
}

// PaymentStatusResponse represents transaction status checked with Duitku
type PaymentStatusResponse struct {
	InvoiceID     string `json:"invoice_id"`
	Status        string `json:"status"`
	Amount        string `json:"amount"`
	StatusCode    string `json:"status_code"`
	StatusMessage string `json:"status_message"`
	IsPaid        bool   `json:"is_paid"`
}

// CreateWorkspaceWithBillingResult represents the combined result of creating a workspace, generating invoice, and initiating payment
type CreateWorkspaceWithBillingResult struct {
	Workspace *Workspace                  `json:"workspace"`
	Invoice   *Invoice                    `json:"invoice"`
	Payment   *PaymentTransactionResponse `json:"payment"`
}

// PlanPricing represents a billing period pricing option for a subscription plan
type PlanPricing struct {
	ID                     string  `json:"id"`
	PlanID                 string  `json:"plan_id"`
	BillingPeriod          string  `json:"billing_period"`
	DurationDays           int     `json:"duration_days"`
	OriginalPricePerSeat   float64 `json:"original_price_per_seat"`
	DiscountedPricePerSeat float64 `json:"discounted_price_per_seat"`
	DiscountPercentage     float64 `json:"discount_percentage"`
	Currency               string  `json:"currency"`
}

// Plan represents a master subscription plan with its billing pricing options
type Plan struct {
	ID            string        `json:"id"`
	Product       string        `json:"product,omitempty"`
	Products      []string      `json:"products,omitempty"`
	Name          string        `json:"name"`
	Type          string        `json:"type"`
	MinSeats      int           `json:"min_seats"`
	MaxSeats      int           `json:"max_seats"`
	IncludedSeats int           `json:"included_seats"`
	Features      []string      `json:"features"`
	Pricings      []PlanPricing `json:"pricings"`
}

// VoucherValidation represents the result of validating a voucher code for a plan
type VoucherValidation struct {
	Valid          bool    `json:"valid"`
	Message        string  `json:"message"`
	VoucherID      string  `json:"voucher_id,omitempty"`
	Code           string  `json:"code,omitempty"`
	Description    string  `json:"description,omitempty"`
	DiscountType   string  `json:"discount_type,omitempty"`
	DiscountValue  float64 `json:"discount_value,omitempty"`
	OriginalAmount float64 `json:"original_amount"`
	DiscountAmount float64 `json:"discount_amount"`
	FinalAmount    float64 `json:"final_amount"`
	TrialDays      int     `json:"trial_days,omitempty"`
}
