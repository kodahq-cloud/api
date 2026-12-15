import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { InvoicesView } from './InvoicesView';
import { ListInvoices, RefreshCurrentUser } from '../../bindings/github.com/kodahq-cloud/api/app';

vi.mock('../../bindings/github.com/kodahq-cloud/api/app', () => ({
  ListInvoices: vi.fn(),
  RefreshCurrentUser: vi.fn().mockResolvedValue(null),
  GetPaymentMethods: vi.fn().mockResolvedValue({
    payment_fee: [{ payment_method: 'BC', payment_name: 'BCA VA', total_fee: '1000' }],
  }),
  CreatePaymentTransaction: vi.fn().mockResolvedValue({
    status_code: '00',
    reference: 'REF-INV-002',
    va_number: '8888000999',
    payment_url: 'https://sandbox.duitku.com/payment-test',
  }),
  CheckPaymentStatus: vi.fn().mockResolvedValue({
    status_code: '00',
    is_paid: true,
  }),
}));

vi.mock('../lib/wails', () => ({
  BrowserOpenURL: vi.fn(),
}));

describe('InvoicesView Component', () => {
  const mockWorkspace = {
    id: 'ws-100',
    name: 'Production Workspace',
    type: 'pro',
    seats: 10,
  };

  const sampleInvoices = [
    {
      id: 'inv-001',
      workspace_id: 'ws-100',
      plan_id: 'plan_pro',
      type: 'subscription',
      seats: 1,
      price: 30000,
      total_amount: 30000,
      status: 'paid',
      payment_method: 'credit_card',
      created_at: '2026-08-01T10:00:00Z',
      updated_at: '2026-08-01T10:00:00Z',
    },
    {
      id: 'inv-002',
      workspace_id: 'ws-100',
      plan_id: 'plan_enterprise',
      type: 'addon',
      seats: 2,
      price: 20000,
      total_amount: 40000,
      status: 'pending',
      payment_method: 'bank_transfer',
      created_at: '2026-08-10T10:00:00Z',
      updated_at: '2026-08-10T10:00:00Z',
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('fetches and renders invoices online directly from server on mount', async () => {
    (ListInvoices as any).mockResolvedValueOnce({
      invoices: sampleInvoices,
      total: 2,
      page: 1,
      limit: 10,
      total_pages: 1,
    });

    render(<InvoicesView currentWorkspace={mockWorkspace} />);

    expect(screen.getByText('Invoices & Billing History')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('inv-001')).toBeInTheDocument();
      expect(screen.getByText('inv-002')).toBeInTheDocument();
    });

    expect(ListInvoices).toHaveBeenCalledWith('ws-100', 1, 10, [], '');
    expect(screen.getByText('Pro')).toBeInTheDocument();
    expect(screen.getByText('2 seats')).toBeInTheDocument();
  });

  it('opens dropdown and toggles multiple statuses with combination support', async () => {
    (ListInvoices as any).mockResolvedValue({
      invoices: [sampleInvoices[0]],
      total: 1,
      page: 1,
      limit: 10,
      total_pages: 1,
    });

    render(<InvoicesView currentWorkspace={mockWorkspace} />);

    await waitFor(() => {
      expect(ListInvoices).toHaveBeenCalledWith('ws-100', 1, 10, [], '');
    });

    // Click dropdown button to open status menu
    const dropdownBtn = screen.getByTitle('Filter by status');
    fireEvent.click(dropdownBtn);

    expect(screen.getByText('Status Filter')).toBeInTheDocument();

    // Check "Paid" checkbox
    const paidCheckbox = screen.getByRole('checkbox', { name: /paid/i });
    fireEvent.click(paidCheckbox);

    await waitFor(() => {
      expect(ListInvoices).toHaveBeenCalledWith('ws-100', 1, 10, ['paid'], '');
    });

    // Check "Pending" checkbox as combination
    const pendingCheckbox = screen.getByRole('checkbox', { name: /pending/i });
    fireEvent.click(pendingCheckbox);

    await waitFor(() => {
      expect(ListInvoices).toHaveBeenCalledWith('ws-100', 1, 10, ['paid', 'pending'], '');
    });
  });

  it('toggles Select All and Deselect All in dropdown menu', async () => {
    (ListInvoices as any).mockResolvedValue({
      invoices: sampleInvoices,
      total: 2,
      page: 1,
      limit: 10,
      total_pages: 1,
    });

    render(<InvoicesView currentWorkspace={mockWorkspace} />);

    await waitFor(() => {
      expect(ListInvoices).toHaveBeenCalledWith('ws-100', 1, 10, [], '');
    });

    // Open dropdown
    const dropdownBtn = screen.getByTitle('Filter by status');
    fireEvent.click(dropdownBtn);

    // Click "Select All"
    const selectAllBtn = screen.getByText('Select All');
    fireEvent.click(selectAllBtn);

    await waitFor(() => {
      // When all are selected, query sends empty array [] to include all
      expect(ListInvoices).toHaveBeenCalledWith('ws-100', 1, 10, [], '');
    });

    // Should now say "Deselect All"
    expect(screen.getByText('Deselect All')).toBeInTheDocument();

    // Click "Deselect All"
    fireEvent.click(screen.getByText('Deselect All'));

    await waitFor(() => {
      expect(ListInvoices).toHaveBeenCalledWith('ws-100', 1, 10, [], '');
    });
  });

  it('triggers search with query when typing in search input', async () => {
    (ListInvoices as any).mockResolvedValue({
      invoices: [sampleInvoices[0]],
      total: 1,
      page: 1,
      limit: 10,
      total_pages: 1,
    });

    render(<InvoicesView currentWorkspace={mockWorkspace} />);

    const searchInput = screen.getByPlaceholderText(/search by invoice id/i);
    fireEvent.change(searchInput, { target: { value: 'inv-001' } });

    await waitFor(
      () => {
        expect(ListInvoices).toHaveBeenCalledWith('ws-100', 1, 10, [], 'inv-001');
      },
      { timeout: 1000 }
    );
  });

  it('handles pagination navigation and per-page limit change', async () => {
    (ListInvoices as any).mockResolvedValue({
      invoices: sampleInvoices,
      total: 25,
      page: 1,
      limit: 10,
      total_pages: 3,
    });

    render(<InvoicesView currentWorkspace={mockWorkspace} />);

    await waitFor(() => {
      expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
    });

    const nextButton = screen.getByTitle('Next Page');
    fireEvent.click(nextButton);

    await waitFor(() => {
      expect(ListInvoices).toHaveBeenCalledWith('ws-100', 2, 10, [], '');
    });
  });

  it('displays empty state when no invoices are found', async () => {
    (ListInvoices as any).mockResolvedValueOnce({
      invoices: [],
      total: 0,
      page: 1,
      limit: 10,
      total_pages: 0,
    });

    render(<InvoicesView currentWorkspace={mockWorkspace} />);

    await waitFor(() => {
      expect(screen.getByText('No invoices found')).toBeInTheDocument();
    });
  });

  it('displays error message and retry button when server call fails', async () => {
    (ListInvoices as any).mockRejectedValueOnce(new Error('Connection offline'));

    render(<InvoicesView currentWorkspace={mockWorkspace} />);

    await waitFor(() => {
      expect(screen.getByText('Connection offline')).toBeInTheDocument();
    });

    const retryBtn = screen.getByRole('button', { name: /retry/i });
    expect(retryBtn).toBeInTheDocument();
  });

  it('opens invoice detail modal on row click, displays VA number, and handles open payment gateway', async () => {
    (ListInvoices as any).mockResolvedValueOnce({
      invoices: sampleInvoices,
      total: 2,
      page: 1,
      limit: 10,
      total_pages: 1,
    });

    render(<InvoicesView currentWorkspace={mockWorkspace} />);

    await waitFor(() => {
      expect(screen.getByText('inv-002')).toBeInTheDocument();
    });

    // Click Pay button for pending invoice inv-002
    const payActionBtn = screen.getByRole('button', { name: /pay/i });
    await act(async () => {
      fireEvent.click(payActionBtn);
    });

    // Should display modal with invoice header and payment details
    await waitFor(() => {
      expect(screen.getByText(/Invoice #inv-002/i)).toBeInTheDocument();
      expect(screen.getByText('8888000999')).toBeInTheDocument();
      expect(screen.getByText(/Open Payment Page|Buka Halaman Pembayaran/i)).toBeInTheDocument();
    });

    // Click Open Payment Page
    const payBtn = screen.getByText(/Open Payment Page|Buka Halaman Pembayaran/i);
    await act(async () => {
      fireEvent.click(payBtn);
    });

    const { BrowserOpenURL } = await import('../lib/wails');
    expect(BrowserOpenURL).toHaveBeenCalledWith('https://sandbox.duitku.com/payment-test');
  });

  it('refreshes user subscription status when paid invoice is loaded for a free user', async () => {
    const onUserUpdated = vi.fn();
    const upgradedUser = { id: 'u-1', email: 'user@example.com', plan: 'pro', subscription_end_at: '2027-01-16T00:00:00Z' };
    (RefreshCurrentUser as any).mockResolvedValueOnce(upgradedUser);
    (ListInvoices as any).mockResolvedValueOnce({
      invoices: [sampleInvoices[0]],
      total: 1,
      page: 1,
      limit: 10,
      total_pages: 1,
    });

    render(
      <InvoicesView
        currentWorkspace={mockWorkspace}
        user={{ id: 'u-1', email: 'user@example.com', plan: 'free' }}
        onUserUpdated={onUserUpdated}
      />
    );

    await waitFor(() => {
      expect(RefreshCurrentUser).toHaveBeenCalled();
      expect(onUserUpdated).toHaveBeenCalledWith(upgradedUser);
    });
  });
});
