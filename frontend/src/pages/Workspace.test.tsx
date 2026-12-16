import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Workspace } from './Workspace';

// Mock Wails bindings
vi.mock('../../bindings/github.com/kodahq-cloud/api/app', () => ({
  Logout: vi.fn().mockResolvedValue(undefined),
  GetLocalWorkspaces: vi.fn().mockResolvedValue([
    { id: 'ws-1', name: 'Alpha Workspace', status: 'active', role: 'owner' },
    { id: 'ws-2', name: 'Beta Workspace', status: 'active', role: 'member' },
  ]),
  PullWorkspaces: vi.fn().mockResolvedValue([
    { id: 'ws-1', name: 'Alpha Workspace', status: 'active', role: 'owner' },
    { id: 'ws-2', name: 'Beta Workspace', status: 'active', role: 'member' },
  ]),
  GetPlans: vi.fn().mockResolvedValue([
    {
      id: 'plan_pro',
      name: 'Pro',
      type: 'pro',
      min_seats: 1,
      max_seats: 100,
      pricings: [
        {
          id: 'plan_pro_monthly',
          plan_id: 'plan_pro',
          billing_period: 'monthly',
          duration_days: 30,
          original_price_per_seat: 180000,
          discounted_price_per_seat: 150000,
          discount_percentage: 16.67,
          currency: 'IDR',
        },
      ],
    },
  ]),
  GetEnvironments: vi.fn().mockResolvedValue([]),
  SaveEnvironment: vi.fn().mockResolvedValue({}),
  DeleteEnvironment: vi.fn().mockResolvedValue(undefined),
  GetFolders: vi.fn().mockResolvedValue([]),
  SaveFolder: vi.fn().mockResolvedValue({}),
  DeleteFolder: vi.fn().mockResolvedValue(undefined),
  GetRequests: vi.fn().mockResolvedValue([]),
  SaveRequest: vi.fn().mockResolvedValue({}),
  DeleteRequest: vi.fn().mockResolvedValue(undefined),
  GetRequestHistories: vi.fn().mockResolvedValue([]),
  SaveRequestHistory: vi.fn().mockResolvedValue({}),
  DeleteRequestHistory: vi.fn().mockResolvedValue(undefined),
  ClearRequestHistories: vi.fn().mockResolvedValue(undefined),
  CreateWorkspace: vi.fn().mockImplementation(async (name: string) => ({
    id: 'ws-created-1',
    name,
    status: 'active',
    role: 'owner',
  })),
  DowngradeToFree: vi.fn().mockResolvedValue({ id: 'usr-1', name: 'Alice Developer', email: 'alice@example.com', plan: 'free' }),
  CreateWorkspaceWithBilling: vi.fn().mockImplementation(async (name: string, seats: number, pm: string) => ({
    workspace: { id: 'ws-created-1', name, seats, status: 'active', role: 'owner' },
    invoice: { id: 'inv-1', seats, total_amount: seats * 150000 },
    payment: { reference: 'REF123', status_code: '00', va_number: '8888000123' },
  })),
  GetPaymentMethods: vi.fn().mockResolvedValue({
    response_code: '00',
    payment_fee: [
      { payment_method: 'BC', payment_name: 'BCA Virtual Account', total_fee: '1000' },
    ],
  }),
  CheckPaymentStatus: vi.fn().mockResolvedValue({
    invoice_id: 'inv-1',
    status: 'SUCCESS',
    is_paid: true,
  }),
  DeleteWorkspace: vi.fn().mockResolvedValue(undefined),
  LeaveWorkspace: vi.fn().mockResolvedValue(undefined),
  TriggerSync: vi.fn().mockResolvedValue(undefined),
  GetLocalProjects: vi.fn().mockResolvedValue([
    { id: 'proj-1', workspace_id: 'ws-1', name: 'User Service API', status: 'active', role: 'owner' },
  ]),
  PullProjects: vi.fn().mockResolvedValue([
    { id: 'proj-1', workspace_id: 'ws-1', name: 'User Service API', status: 'active', role: 'owner' },
  ]),
  CreateProject: vi.fn().mockResolvedValue({ id: 'p-1', name: 'New Project' }),
  UpdateProject: vi.fn().mockResolvedValue(undefined),
  ListInvitations: vi.fn().mockResolvedValue([]),
  AcceptInvitation: vi.fn().mockResolvedValue({}),
  RejectInvitation: vi.fn().mockResolvedValue(undefined),
  GetTeams: vi.fn().mockResolvedValue([
    {
      id: 'wu-1',
      user_id: 'usr-1',
      name: 'Alice Developer',
      email: 'alice@example.com',
      role: 'owner',
      status: 'active',
      projects: ['*'],
    },
  ]),
}));

describe('Workspace Component', () => {
  const mockUser = {
    id: 'usr-1',
    name: 'Alice Developer',
    email: 'alice@example.com',
    plan: 'pro',
  };

  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });


  it('renders initial workspaces and allows switching tab', async () => {
    render(<Workspace user={mockUser} onLogout={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getAllByText('Alpha Workspace').length).toBeGreaterThan(0);
    });

    const workspaceTab = screen.getByRole('button', { name: /workspace/i });
    fireEvent.click(workspaceTab);

    expect(screen.getByText('Teams & Access Management')).toBeInTheDocument();
  }, 15000);

  it('opens workspace switcher modal and creates new workspace', async () => {
    const { CreateWorkspace } = await import('../../bindings/github.com/kodahq-cloud/api/app');

    render(<Workspace user={mockUser} onLogout={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getAllByText('Alpha Workspace').length).toBeGreaterThan(0);
    });

    const switchBtn = screen.getByTitle('Click to switch workspace');
    fireEvent.click(switchBtn);

    expect(screen.getByText(/switch workspace/i)).toBeInTheDocument();

    const openCreateBtn = screen.getByRole('button', { name: /create new workspace/i });
    fireEvent.click(openCreateBtn);

    const textboxes = screen.getAllByRole('textbox');
    const input = textboxes[textboxes.length - 1];
    fireEvent.change(input, { target: { value: 'Gamma Workspace' } });

    const submitBtn = screen.getByRole('button', { name: /create workspace/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(CreateWorkspace).toHaveBeenCalledWith('Gamma Workspace');
    });
  });

  it('deletes workspace when delete button is clicked with password confirmation', async () => {
    const { DeleteWorkspace } = await import('../../bindings/github.com/kodahq-cloud/api/app');

    render(<Workspace user={mockUser} onLogout={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getAllByText('Alpha Workspace').length).toBeGreaterThan(0);
    });

    const switchBtn = screen.getByTitle('Click to switch workspace');
    fireEvent.click(switchBtn);

    const deleteBtns = screen.getAllByTitle('Delete Workspace');
    expect(deleteBtns.length).toBeGreaterThan(0);
    fireEvent.click(deleteBtns[0]);

    // Check confirmation modal opened
    expect(screen.getByText('Delete Workspace Permanently')).toBeInTheDocument();

    const passwordInput = screen.getByPlaceholderText(/enter your password/i);
    fireEvent.change(passwordInput, { target: { value: 'Secret123!' } });

    const confirmBtn = screen.getByRole('button', { name: /yes, delete permanently/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(DeleteWorkspace).toHaveBeenCalledWith('ws-1', 'Secret123!');
    });
  });

  it('renders blank state when there are no workspaces and opens CreateWorkspaceModal when clicked', async () => {
    const { GetLocalWorkspaces, PullWorkspaces } = await import('../../bindings/github.com/kodahq-cloud/api/app');
    (GetLocalWorkspaces as any).mockResolvedValueOnce([]);
    (PullWorkspaces as any).mockResolvedValueOnce([]);

    render(<Workspace user={mockUser} onLogout={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText('Create Your First Workspace')).toBeInTheDocument();
      expect(screen.getByText(/Starts on Free Plan/i)).toBeInTheDocument();
      expect(screen.queryByText(/2 Seats/i)).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /create new workspace/i }));
    await waitFor(() => {
      expect(screen.getByPlaceholderText(/e\.g\., Acme Innovations/i)).toBeInTheDocument();
    });
  });

  it('restores last opened workspace from storage on startup', async () => {
    localStorage.setItem('koda_api_last_ws_usr-1', 'ws-2');

    render(<Workspace user={mockUser} onLogout={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getAllByText('Beta Workspace').length).toBeGreaterThan(0);
    });

    localStorage.removeItem('koda_api_last_ws_usr-1');
  });

  it('opens Request view when clicking on a project and returns to projects on back', async () => {
    render(<Workspace user={mockUser} onLogout={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getAllByText('User Service API').length).toBeGreaterThan(0);
    });

    const projectCard = screen.getByText('User Service API');
    fireEvent.click(projectCard);

    await waitFor(() => {
      expect(screen.getByText(/Project is Empty|No Request Selected|Send/i)).toBeInTheDocument();
    });

    const backBtn = screen.getByRole('button', { name: /Home \(Projects Overview\)/i });
    fireEvent.click(backBtn);

    await waitFor(() => {
      expect(screen.getByText('Projects Overview')).toBeInTheDocument();
    });
  });

  describe('workspace subscription state', () => {
    const bindings = '../../bindings/github.com/kodahq-cloud/api/app';
    const original = [
      { id: 'ws-1', name: 'Alpha Workspace', status: 'active', role: 'owner' },
      { id: 'ws-2', name: 'Beta Workspace', status: 'active', role: 'member' },
    ];

    const withWorkspaces = async (list: any[]) => {
      const { GetLocalWorkspaces, PullWorkspaces } = await import(bindings);
      (GetLocalWorkspaces as any).mockResolvedValue(list);
      (PullWorkspaces as any).mockResolvedValue(list);
    };

    afterEach(async () => {
      await withWorkspaces(original);
    });

    it('shows the read-only banner with renew and switch to free actions for an expired Pro user', async () => {
      await withWorkspaces([
        {
          id: 'ws-1',
          name: 'Alpha Workspace',
          status: 'active',
          role: 'owner',
          type: 'pro',
        },
      ]);
      const expiredUser = {
        ...mockUser,
        plan: 'pro',
        subscription_end_at: new Date(Date.now() - 24 * 3600_000).toISOString(),
      };
      render(<Workspace user={expiredUser} onLogout={vi.fn()} />);
      const banner = await screen.findByTestId('workspace-readonly-banner');
      expect(banner.textContent?.length).toBeGreaterThan(0);
      const buttons = banner.querySelectorAll('button');
      expect(buttons.length).toBe(2);
    });

    it('does not show the banner for an active Pro workspace', async () => {
      await withWorkspaces([
        {
          id: 'ws-1',
          name: 'Alpha Workspace',
          status: 'active',
          role: 'owner',
          type: 'pro',
          subscription_end_at: new Date(Date.now() + 10 * 24 * 3600_000).toISOString(),
        },
      ]);
      render(<Workspace user={mockUser} onLogout={vi.fn()} />);
      await waitFor(() => {
        expect(screen.getAllByText('Alpha Workspace').length).toBeGreaterThan(0);
      });
      expect(screen.queryByTestId('workspace-readonly-banner')).not.toBeInTheDocument();
    });

    it('does not show the banner for a Free workspace even with an old end date', async () => {
      await withWorkspaces([
        {
          id: 'ws-1',
          name: 'Alpha Workspace',
          status: 'active',
          role: 'owner',
          type: 'free',
          subscription_end_at: '2020-01-01T00:00:00Z',
        },
      ]);
      render(<Workspace user={mockUser} onLogout={vi.fn()} />);
      await waitFor(() => {
        expect(screen.getAllByText('Alpha Workspace').length).toBeGreaterThan(0);
      });
      expect(screen.queryByTestId('workspace-readonly-banner')).not.toBeInTheDocument();
    });

    it('shows Switch to Free even when user is a member in the current workspace', async () => {
      await withWorkspaces([
        {
          id: 'ws-1',
          name: 'Alpha Workspace',
          status: 'active',
          role: 'member',
          type: 'pro',
        },
      ]);
      const expiredUser = {
        ...mockUser,
        plan: 'pro',
        subscription_end_at: new Date(Date.now() - 3600_000).toISOString(),
      };
      render(<Workspace user={expiredUser} onLogout={vi.fn()} />);
      const banner = await screen.findByTestId('workspace-readonly-banner');
      expect(banner.querySelectorAll('button').length).toBe(2);
    });
  });
});
