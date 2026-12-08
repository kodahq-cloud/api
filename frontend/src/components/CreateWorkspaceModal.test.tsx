import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CreateWorkspaceModal } from './CreateWorkspaceModal';

vi.mock('../../bindings/github.com/kodahq-cloud/api/app', () => ({
  GetLocalWorkspaces: vi.fn().mockResolvedValue([]),
  GetPlans: vi.fn().mockResolvedValue([
    {
      id: 'plan_free',
      name: 'Free',
      type: 'free',
      original_price_per_seat: 0,
      discounted_price_per_seat: 0,
      discount_percentage: 0,
      min_seats: 1,
      max_seats: 2,
      included_seats: 2,
      currency: 'IDR',
      billing_period: 'monthly',
    },
    {
      id: 'plan_pro',
      name: 'Pro',
      type: 'pro',
      original_price_per_seat: 180000,
      discounted_price_per_seat: 150000,
      discount_percentage: 16.67,
      min_seats: 1,
      max_seats: 100,
      included_seats: 1,
      currency: 'IDR',
      billing_period: 'monthly',
    },
  ]),
  CreateWorkspace: vi.fn().mockResolvedValue({
    id: 'ws-free-123',
    name: 'Free Workspace',
    seats: 2,
    status: 'active',
    role: 'owner',
  }),
  GetPaymentMethods: vi.fn().mockResolvedValue({
    response_code: '00',
    response_message: 'SUCCESS',
    payment_fee: [
      { payment_method: 'BC', payment_name: 'BCA Virtual Account', total_fee: '1000' },
      { payment_method: 'M2', payment_name: 'Mandiri Virtual Account', total_fee: '1000' },
      { payment_method: 'SP', payment_name: 'QRIS', total_fee: '750' },
    ],
  }),
  CreateWorkspaceWithBilling: vi.fn().mockResolvedValue({
    workspace: {
      id: 'ws-new-123',
      name: 'Acme Test Corp',
      seats: 10,
      status: 'active',
      role: 'owner',
    },
    invoice: {
      id: 'inv-test-999',
      seats: 10,
      total_amount: 1500000,
    },
    payment: {
      reference: 'REF-12345',
      va_number: '888800012345',
      amount: '1501000',
      status_code: '00',
      status_message: 'SUCCESS',
    },
  }),
  CheckPaymentStatus: vi.fn().mockResolvedValue({
    invoice_id: 'inv-test-999',
    status: 'SUCCESS',
    is_paid: true,
  }),
}));

describe('CreateWorkspaceModal Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders modal with default 5 seats and calculates correct billing simulation', async () => {
    render(<CreateWorkspaceModal isOpen={true} onClose={vi.fn()} onSuccess={vi.fn()} />);

    expect(screen.getByText('Create New Workspace')).toBeInTheDocument();
    expect(screen.getByText('Billing Details')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getAllByText(/5 Seats/i).length).toBeGreaterThan(0);
    });

    // 5 seats * 150,000 = 750,000 + 1,000 BCA fee = 751,000
    await waitFor(() => {
      expect(screen.getByText(/Rp\s*751\.000/i)).toBeInTheDocument();
    });
  });

  it('updates seat count and updates billing simulation live', async () => {
    render(<CreateWorkspaceModal isOpen={true} onClose={vi.fn()} onSuccess={vi.fn()} />);

    // Click 10 quick seat preset
    const tenSeatBtn = screen.getByRole('button', { name: '10' });
    fireEvent.click(tenSeatBtn);

    await waitFor(() => {
      expect(screen.getAllByText(/10 Seats/i).length).toBeGreaterThan(0);
    });

    // 10 * 150,000 = 1,500,000 + 1,000 fee = 1,501,000
    await waitFor(() => {
      expect(screen.getByText(/Rp\s*1\.501\.000/i)).toBeInTheDocument();
    });
  });

  it('submits form, transitions to payment instructions, and verifies status', async () => {
    const { CreateWorkspaceWithBilling, CheckPaymentStatus } = await import('../../bindings/github.com/kodahq-cloud/api/app');
    const onSuccess = vi.fn();

    render(<CreateWorkspaceModal isOpen={true} onClose={vi.fn()} onSuccess={onSuccess} />);

    await waitFor(() => {
      expect(screen.getByText('Pro')).toBeInTheDocument();
    });

    const input = screen.getByPlaceholderText(/e\.g\., Acme Innovations/i);
    fireEvent.change(input, { target: { value: 'Acme Test Corp' } });

    // Select 10 seats
    const tenSeatBtn = screen.getByRole('button', { name: '10' });
    fireEvent.click(tenSeatBtn);

    const submitBtn = screen.getByRole('button', { name: /create workspace & pay/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(CreateWorkspaceWithBilling).toHaveBeenCalledWith('Acme Test Corp', 10, 'BC', 150000);
    });

    // Step 2: Payment instructions rendered
    await waitFor(() => {
      expect(screen.getByText('Payment Instructions')).toBeInTheDocument();
      expect(screen.getByText('888800012345')).toBeInTheDocument();
    });

    // Click Check Status
    const checkBtn = screen.getByRole('button', { name: /check payment status/i });
    fireEvent.click(checkBtn);

    await waitFor(() => {
      expect(CheckPaymentStatus).toHaveBeenCalledWith('inv-test-999');
    });

    // Success banner shown
    await waitFor(() => {
      expect(screen.getByText(/Payment Verified & Workspace Activated!/i)).toBeInTheDocument();
    });

    // Click Done
    const doneBtn = screen.getByRole('button', { name: /done/i });
    fireEvent.click(doneBtn);

    expect(onSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'ws-new-123',
        name: 'Acme Test Corp',
      })
    );
  });

  it('selects Free Plan and creates workspace directly without payment step', async () => {
    const { CreateWorkspace } = await import('../../bindings/github.com/kodahq-cloud/api/app');
    const onSuccess = vi.fn();

    render(<CreateWorkspaceModal isOpen={true} onClose={vi.fn()} onSuccess={onSuccess} />);

    // Click Free Plan Card (name is "Free" from DB)
    const freePlanCard = await screen.findByText(/^free$/i);
    fireEvent.click(freePlanCard);

    const input = screen.getByPlaceholderText(/e\.g\., Acme Innovations/i);
    fireEvent.change(input, { target: { value: 'Free Workspace' } });

    const submitBtn = screen.getByRole('button', { name: /create free workspace/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(CreateWorkspace).toHaveBeenCalledWith('Free Workspace');
    });

    expect(onSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'ws-free-123',
        name: 'Free Workspace',
      })
    );
  });

  it('rejects selecting Free Plan if user already has an active Free workspace', async () => {
    const { GetLocalWorkspaces } = await import('../../bindings/github.com/kodahq-cloud/api/app');
    (GetLocalWorkspaces as any).mockResolvedValueOnce([
      {
        id: 'ws-existing-free',
        name: 'Existing Free WS',
        type: 'free',
        role: 'owner',
        status: 'active',
      },
    ]);

    render(<CreateWorkspaceModal isOpen={true} onClose={vi.fn()} onSuccess={vi.fn()} />);

    // Free limit badge should be displayed
    await waitFor(() => {
      expect(screen.getByText(/Max 1 Free WS|Maks 1 Akun/i)).toBeInTheDocument();
    });

    // Try clicking Free plan
    const freePlanCard = screen.getByText(/^free$/i);
    fireEvent.click(freePlanCard);

    // Error alert message should be displayed
    await waitFor(() => {
      expect(
        screen.getByText(/Maximum 1 Free workspace allowed per account|Maksimal 1 Ruang Kerja Gratis per akun/i)
      ).toBeInTheDocument();
    });
  });
});
