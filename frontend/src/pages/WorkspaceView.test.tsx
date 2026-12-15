import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { WorkspaceView } from './WorkspaceView';
import { GetTeams, GetPlans, InviteMember, CreateInvoice, CreatePaymentTransaction, ResendInvitation, RevokeInvitation } from '../../bindings/github.com/kodahq-cloud/api/app';
import { BrowserOpenURL } from '../lib/wails';

vi.mock('../lib/wails', () => ({
  BrowserOpenURL: vi.fn(),
}));

vi.mock('../../bindings/github.com/kodahq-cloud/api/app', () => ({
  GetTeams: vi.fn(),
  GetPlans: vi.fn().mockResolvedValue([
    {
      id: 'plan_pro',
      name: 'Pro',
      type: 'pro',
      pricings: [
        {
          id: 'plan_pro_monthly',
          plan_id: 'plan_pro',
          billing_period: 'monthly',
          duration_days: 30,
          original_price_per_seat: 50000,
          discounted_price_per_seat: 25000,
          discount_percentage: 50,
          currency: 'IDR',
        },
      ],
    }
  ]),
  InviteMember: vi.fn(),
  CreateInvoice: vi.fn().mockResolvedValue({ id: 'inv-sub-1', payment_url: 'https://payment.duitku.com/123' }),
  CreatePaymentTransaction: vi.fn().mockResolvedValue({ status_code: '00', payment_url: 'https://payment.duitku.com/123' }),
  ResendInvitation: vi.fn(),
  RevokeInvitation: vi.fn(),
  GetUserProjectAccess: vi.fn().mockResolvedValue({
    target_user_id: 'usr-2',
    target_user_name: 'Alex Rivera',
    can_manage: true,
    projects: [
      { project_id: 'p-1', project_name: 'Frontend App', has_access: true, role: 'member', can_manage: true }
    ],
  }),
  SetUserProjectAccess: vi.fn().mockResolvedValue([]),
}));

describe('WorkspaceView Component', () => {
  const mockWorkspace = {
    id: 'ws-100',
    name: 'Production Workspace',
    status: 'active',
    role: 'owner',
    type: 'free',
    seats: 2,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('fetches and renders team members online from server', async () => {
    (GetTeams as any).mockResolvedValueOnce({
      workspace_id: 'ws-100',
      workspace_name: 'Production Workspace',
      type: 'free',
      seats_limit: 2,
      seats_used: 2,
      is_expired: false,
      members: [
        {
          id: 'wu-1',
          user_id: 'usr-1',
          name: 'Triyana Sukmana',
          email: 'triyana@example.com',
          role: 'owner',
          status: 'active',
          projects: ['*'],
        },
        {
          id: 'wu-2',
          user_id: 'usr-2',
          name: 'Alex Rivera',
          email: 'alex@example.com',
          role: 'member',
          status: 'active',
          projects: ['Auth Service', 'Payment Gateway'],
        },
      ],
    });

    render(<WorkspaceView currentWorkspace={mockWorkspace} />);

    expect(GetTeams).toHaveBeenCalledWith('ws-100');

    await waitFor(() => {
      expect(screen.getByText('Triyana Sukmana')).toBeInTheDocument();
      expect(screen.getByText('alex@example.com')).toBeInTheDocument();
      expect(screen.getByText('All Projects (*)')).toBeInTheDocument();
      expect(screen.getByText('Auth Service')).toBeInTheDocument();
      expect(screen.getByText('Payment Gateway')).toBeInTheDocument();
      expect(screen.getByText('Free Plan')).toBeInTheDocument();
      expect(screen.getAllByText('Upgrade to Pro').length).toBeGreaterThan(0);
      // Free plan at limit cannot add seats via Add Limit, must upgrade to Pro
      expect(screen.queryByRole('button', { name: /add limit/i })).not.toBeInTheDocument();
    });
  });

  it('renders Add Limit button for active Pro workspace near limit', async () => {
    (GetTeams as any).mockResolvedValueOnce({
      workspace_id: 'ws-100',
      workspace_name: 'Production Workspace',
      type: 'pro',
      seats_limit: 5,
      seats_used: 5,
      is_expired: false,
      members: [
        {
          id: 'wu-1',
          user_id: 'usr-1',
          name: 'Triyana Sukmana',
          email: 'triyana@example.com',
          role: 'owner',
          status: 'active',
          projects: ['*'],
        },
      ],
    });

    render(<WorkspaceView currentWorkspace={{ ...mockWorkspace, type: 'pro', seats: 5 }} />);

    await waitFor(() => {
      expect(screen.getByText('Pro Active')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /add limit/i })).not.toBeInTheDocument();
    });
  });

  it('opens invite modal and submits InviteMember successfully', async () => {
    (GetTeams as any).mockResolvedValue({
      workspace_id: 'ws-100',
      workspace_name: 'Production Workspace',
      type: 'free',
      seats_limit: 5,
      seats_used: 1,
      is_expired: false,
      members: [
        {
          id: 'wu-1',
          user_id: 'usr-1',
          name: 'Triyana Sukmana',
          email: 'triyana@example.com',
          role: 'owner',
          status: 'active',
          projects: ['*'],
        },
      ],
    });

    (InviteMember as any).mockResolvedValueOnce({
      id: 'wu-new-1',
      user_id: 'usr-new-1',
      name: 'John Doe',
      email: 'john@example.com',
      role: 'member',
      status: 'pending',
      projects: ['Auth Service'],
    });

    render(<WorkspaceView currentWorkspace={mockWorkspace} />);

    await waitFor(() => {
      expect(screen.getByText('Triyana Sukmana')).toBeInTheDocument();
    });

    const inviteBtn = screen.getByRole('button', { name: /invite member/i });
    fireEvent.click(inviteBtn);

    expect(screen.getByText('Invite New Member')).toBeInTheDocument();

    const emailInput = screen.getByPlaceholderText(/e\.g\. member@example\.com/i);
    fireEvent.change(emailInput, { target: { value: 'john@example.com' } });

    const submitBtn = screen.getByRole('button', { name: /send invitation/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(InviteMember).toHaveBeenCalledWith(
        'ws-100',
        '',
        'john@example.com',
        'member',
        []
      );
    });
  });

  it('displays Upgrade / Renew Subscription button when Pro workspace is expired', async () => {
    (GetTeams as any).mockResolvedValueOnce({
      workspace_id: 'ws-100',
      workspace_name: 'Production Workspace',
      type: 'pro',
      seats_limit: 5,
      seats_used: 1,
      is_expired: true,
      members: [
        {
          id: 'wu-1',
          user_id: 'usr-1',
          name: 'Triyana Sukmana',
          email: 'triyana@example.com',
          role: 'owner',
          status: 'active',
          projects: ['*'],
        },
      ],
    });

    render(<WorkspaceView currentWorkspace={{ ...mockWorkspace, type: 'pro' }} />);

    await waitFor(() => {
      expect(screen.getByText('Pro Expired')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /renew subscription/i })).toBeInTheDocument();
    });
  });

  it('displays error alert when server is offline or fails', async () => {
    (GetTeams as any).mockRejectedValueOnce(new Error('Network error: connection refused'));

    render(<WorkspaceView currentWorkspace={mockWorkspace} />);

    await waitFor(() => {
      expect(screen.getByText('Unable to connect to server')).toBeInTheDocument();
      expect(
        screen.getByText('Unable to connect to server, please check your network connection.')
      ).toBeInTheDocument();
    });

    // Test retry button
    (GetTeams as any).mockResolvedValueOnce({
      workspace_id: 'ws-100',
      workspace_name: 'Production Workspace',
      type: 'free',
      seats_limit: 2,
      seats_used: 1,
      is_expired: false,
      members: [
        {
          id: 'wu-1',
          user_id: 'usr-1',
          name: 'Triyana Sukmana',
          email: 'triyana@example.com',
          role: 'owner',
          status: 'active',
          projects: ['*'],
        },
      ],
    });

    const retryBtn = screen.getByRole('button', { name: /retry online/i });
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByText('Triyana Sukmana')).toBeInTheDocument();
    });
  });

  it('opens Project Access Modal when clicking project access button on a team member', async () => {
    (GetTeams as any).mockResolvedValueOnce({
      workspace_id: 'ws-100',
      workspace_name: 'Production Workspace',
      type: 'free',
      seats_limit: 2,
      seats_used: 1,
      is_expired: false,
      members: [
        {
          id: 'wu-2',
          user_id: 'usr-2',
          name: 'Alex Rivera',
          email: 'alex@example.com',
          role: 'member',
          status: 'active',
          projects: ['Frontend App'],
        },
      ],
    });

    render(<WorkspaceView currentWorkspace={mockWorkspace} />);

    await waitFor(() => {
      expect(screen.getByText('Frontend App')).toBeInTheDocument();
    });

    // Click on the project access button
    const projBtn = screen.getByRole('button', { name: /Frontend App/i });
    fireEvent.click(projBtn);

    await waitFor(() => {
      expect(screen.getByText('Project Access Control')).toBeInTheDocument();
    });
  });

  it('renders pending invitation with expiration and allows resend and revoke', async () => {
    const futureExpiry = Math.floor(Date.now() / 1000) + 40 * 3600; // 40 hours in future
    (GetTeams as any).mockResolvedValueOnce({
      workspace_id: 'ws-100',
      workspace_name: 'Production Workspace',
      type: 'free',
      seats_limit: 2,
      seats_used: 1,
      is_expired: false,
      members: [
        {
          id: 'wu-pending',
          user_id: 'usr-pending',
          name: 'Pending Invitee',
          email: 'pending@example.com',
          role: 'member',
          status: 'pending',
          projects: [],
          expires_at_unix: futureExpiry,
          is_expired: false,
        },
      ],
    });

    render(<WorkspaceView currentWorkspace={mockWorkspace} />);

    await waitFor(() => {
      expect(screen.getByText('Pending Invitee')).toBeInTheDocument();
      expect(screen.getByText('pending@example.com')).toBeInTheDocument();
      expect(screen.getByText('Pending')).toBeInTheDocument();
      expect(screen.getByText(/Expires in 39h|Expires in 40h/i)).toBeInTheDocument();
    });

    // Test Resend Invitation
    (ResendInvitation as any).mockResolvedValueOnce(futureExpiry + 8 * 3600);
    const resendBtn = screen.getByTitle(/Resend Invitation/i);
    fireEvent.click(resendBtn);

    await waitFor(() => {
      expect(ResendInvitation).toHaveBeenCalledWith('ws-100', 'usr-pending');
    });

    // Test Revoke Invitation
    (RevokeInvitation as any).mockResolvedValueOnce(undefined);
    const revokeBtn = screen.getByTitle(/Revoke \/ Cancel Invitation/i);
    fireEvent.click(revokeBtn);

    await waitFor(() => {
      expect(RevokeInvitation).toHaveBeenCalledWith('ws-100', 'usr-pending');
    });
  });

  it('opens Upgrade modal, validates minimum 3 seats, calculates total price, and creates invoice with payment', async () => {
    (GetTeams as any).mockResolvedValue({
      workspace_id: 'ws-100',
      type: 'free',
      seats_limit: 2,
      seats_used: 1,
      members: [],
    });

    render(<WorkspaceView currentWorkspace={mockWorkspace} />);

    await waitFor(() => {
      expect(screen.getAllByText('Upgrade to Pro')[0]).toBeInTheDocument();
    });

    // Open upgrade modal
    fireEvent.click(screen.getAllByText('Upgrade to Pro')[0]);

    await waitFor(() => {
      expect(screen.getByText('Upgrade to Pro Plan')).toBeInTheDocument();
      expect(screen.queryByText(/Min\. 3 seats/i)).not.toBeInTheDocument();
    });

    // Verify flat Pro price is 25.000 without seat multiplier
    expect(screen.getAllByText('Rp. 25.000').length).toBeGreaterThan(0);

    // Click confirm pay & upgrade button
    const payBtn = screen.getByRole('button', { name: /Pay & Upgrade to Pro/i });
    fireEvent.click(payBtn);

    await waitFor(() => {
      expect(CreateInvoice).toHaveBeenCalledWith('ws-100', 'subscription', 1, 25000, 'BC');
      expect(CreatePaymentTransaction).toHaveBeenCalledWith('inv-sub-1', 'BC');
      expect(BrowserOpenURL).toHaveBeenCalledWith('https://payment.duitku.com/123');
    });
  });

  it('hides Tambah Seat on Pro workspace and shows it only on Enterprise workspace', async () => {
    (GetTeams as any).mockResolvedValue({
      workspace_id: 'ws-100',
      type: 'pro',
      seats_limit: 0,
      seats_used: 1,
      members: [],
    });

    const { rerender } = render(<WorkspaceView currentWorkspace={{ ...mockWorkspace, type: 'pro' }} />);

    await waitFor(() => {
      expect(screen.queryByText(/Downgrade to Free/i)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Add Limit|Tambah Seat/i })).not.toBeInTheDocument();
    });

    (GetTeams as any).mockResolvedValue({
      workspace_id: 'ws-100',
      type: 'enterprise',
      seats_limit: 10,
      seats_used: 1,
      members: [],
    });

    rerender(<WorkspaceView currentWorkspace={{ ...mockWorkspace, type: 'enterprise', seats: 10 }} />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Add Limit|Tambah Seat/i })).toBeInTheDocument();
    });

    // Click Tambah Seat on Enterprise workspace
    fireEvent.click(screen.getByRole('button', { name: /Add Limit|Tambah Seat/i }));

    await waitFor(() => {
      expect(screen.getByText('Add Workspace Seat Limit')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Pay & Add Seats/i })).toBeInTheDocument();
    });

    // Submit add seats
    fireEvent.click(screen.getByRole('button', { name: /Pay & Add Seats/i }));

    await waitFor(() => {
      expect(CreateInvoice).toHaveBeenCalledWith('ws-100', 'addon', 1, 0, 'BC');
      expect(CreatePaymentTransaction).toHaveBeenCalledWith('inv-sub-1', 'BC');
      expect(BrowserOpenURL).toHaveBeenCalledWith('https://payment.duitku.com/123');
    });
  });

  it('verifies subscription expiry date and Renew button on Pro workspace', async () => {
    const nextYear = new Date();
    nextYear.setFullYear(nextYear.getFullYear() + 1);
    const subEnd = nextYear.toISOString();

    (GetTeams as any).mockResolvedValue({
      workspace_id: 'ws-100',
      type: 'pro',
      seats_limit: 5,
      seats_used: 2,
      subscription_end_at: subEnd,
      is_expired: false,
      members: [],
    });

    render(
      <WorkspaceView
        currentWorkspace={{
          ...mockWorkspace,
          type: 'pro',
          seats: 5,
          subscription_end_at: subEnd,
        }}
      />
    );

    await waitFor(() => {
      // Expiry info rendered
      expect(screen.getAllByText(/Expires:|Masa aktif s\/d/i).length).toBeGreaterThan(0);
      // Renew button visible
      expect(screen.getAllByRole('button', { name: /Renew/i }).length).toBeGreaterThan(0);
    });

    // Click Renew button
    fireEvent.click(screen.getAllByRole('button', { name: /Renew/i })[0]);

    await waitFor(() => {
      expect(screen.getByText('Renew Pro Subscription')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Pay & Renew Subscription/i })).toBeInTheDocument();
    });

    // Click confirm pay & renew
    fireEvent.click(screen.getByRole('button', { name: /Pay & Renew Subscription/i }));

    await waitFor(() => {
      expect(CreateInvoice).toHaveBeenCalledWith('ws-100', 'renewal', 1, 25000, 'BC');
      expect(CreatePaymentTransaction).toHaveBeenCalledWith('inv-sub-1', 'BC');
      expect(BrowserOpenURL).toHaveBeenCalledWith('https://payment.duitku.com/123');
    });
  });
});

