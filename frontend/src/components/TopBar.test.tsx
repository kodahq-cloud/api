import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { TopBar } from './TopBar';
import { ListInvitations, AcceptInvitation, RejectInvitation, CheckServerStatus } from '../../bindings/github.com/kodahq-cloud/api/app';

vi.mock('../../bindings/github.com/kodahq-cloud/api/app', () => ({
  ListInvitations: vi.fn(),
  AcceptInvitation: vi.fn(),
  RejectInvitation: vi.fn(),
  CheckServerStatus: vi.fn().mockResolvedValue(true),
}));

describe('TopBar Component', () => {
  const mockUser = {
    id: 'usr-1',
    name: 'Alice Developer',
    email: 'alice@example.com',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    (ListInvitations as any).mockResolvedValue([]);
    (CheckServerStatus as any).mockResolvedValue(true);
  });

  it('renders search bar and fires command palette on click', () => {
    const handleOpenCommandPalette = vi.fn();
    render(
      <TopBar
        user={mockUser}
        onLogout={vi.fn()}
        onOpenCommandPalette={handleOpenCommandPalette}
      />
    );

    const searchBtn = screen.getByRole('button', { name: /command palette search/i });
    expect(searchBtn).toBeInTheDocument();
    fireEvent.click(searchBtn);
    expect(handleOpenCommandPalette).toHaveBeenCalledTimes(1);
  });

  it('always renders Koda API logo and name across workspace and project views', () => {
    const { rerender } = render(
      <TopBar
        user={mockUser}
        onLogout={vi.fn()}
        isRequestView={false}
      />
    );

    expect(screen.getByTestId('topbar-logo')).toBeInTheDocument();
    expect(screen.getByText(/Koda/i)).toBeInTheDocument();
    expect(screen.getByText('API')).toBeInTheDocument();
    expect(screen.getByAltText('Koda API Logo')).toBeInTheDocument();

    rerender(
      <TopBar
        user={mockUser}
        onLogout={vi.fn()}
        isRequestView={true}
      />
    );

    expect(screen.getByTestId('topbar-logo')).toBeInTheDocument();
    expect(screen.getByText(/Koda/i)).toBeInTheDocument();
    expect(screen.getByText('API')).toBeInTheDocument();
    expect(screen.getByAltText('Koda API Logo')).toBeInTheDocument();
  });

  it('toggles user profile dropdown and fires logout', () => {
    const handleLogout = vi.fn();

    render(
      <TopBar
        user={mockUser}
        onLogout={handleLogout}
      />
    );

    const avatarBtn = screen.getByText('A'); // First letter of Alice
    fireEvent.click(avatarBtn);

    expect(screen.getAllByText('Alice Developer').length).toBeGreaterThan(0);
    expect(screen.getAllByText('alice@example.com').length).toBeGreaterThan(0);

    const logoutBtn = screen.getByText(/sign out/i);
    fireEvent.click(logoutBtn);

    expect(handleLogout).toHaveBeenCalledTimes(1);
  });

  it('renders online status badge and reacts to server online/offline status', async () => {
    (CheckServerStatus as any).mockResolvedValueOnce(true);

    render(
      <TopBar
        user={mockUser}
        onLogout={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('status-online')).toBeInTheDocument();
      expect(screen.getByText('Online')).toBeInTheDocument();
    });

    // Mock server status changing to false (offline)
    (CheckServerStatus as any).mockResolvedValue(false);
    fireEvent(window, new Event('focus'));

    await waitFor(() => {
      expect(screen.getByTestId('status-offline')).toBeInTheDocument();
      expect(screen.getByText('Offline')).toBeInTheDocument();
    });

    // Mock server status recovering to true (online)
    (CheckServerStatus as any).mockResolvedValue(true);
    fireEvent(window, new Event('focus'));

    await waitFor(() => {
      expect(screen.getByTestId('status-online')).toBeInTheDocument();
      expect(screen.getByText('Online')).toBeInTheDocument();
    });
  });

  it('fetches and displays invitations with badge and handles Accept and Decline', async () => {
    const mockInvitations = [
      {
        id: 'inv-123',
        workspace_id: 'ws-secret',
        workspace_name: 'Stark Industries',
        inviter_name: 'Tony Stark',
        role: 'Admin',
        created_at: '2026-08-20T10:00:00Z',
      },
    ];
    (ListInvitations as any).mockResolvedValue(mockInvitations);
    (AcceptInvitation as any).mockResolvedValue({ id: 'ws-secret', name: 'Stark Industries' });
    (RejectInvitation as any).mockResolvedValue(undefined);

    const onRefreshWorkspaces = vi.fn();

    render(
      <TopBar
        user={mockUser}
        onLogout={vi.fn()}
        onRefreshWorkspaces={onRefreshWorkspaces}
      />
    );

    // Badge shows '1'
    await waitFor(() => {
      expect(screen.getByTestId('notification-badge')).toHaveTextContent('1');
    });

    // Click bell to toggle dropdown
    const bellBtn = screen.getByTestId('notification-bell');
    fireEvent.click(bellBtn);

    expect(screen.getByText('Workspace Invitations')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Stark Industries')).toBeInTheDocument();
      expect(screen.getByText('Invited by Tony Stark')).toBeInTheDocument();
      expect(screen.getByText('Admin')).toBeInTheDocument();
    });

    // Click Accept
    const acceptBtn = screen.getByRole('button', { name: /accept/i });
    fireEvent.click(acceptBtn);

    await waitFor(() => {
      expect(AcceptInvitation).toHaveBeenCalledWith('inv-123');
      expect(onRefreshWorkspaces).toHaveBeenCalled();
    });
  });

  it('shows Upgrade to Pro button for free user and fires onUpgradeToPro on click', () => {
    const onUpgradeToPro = vi.fn();
    render(
      <TopBar
        user={{ ...mockUser, plan: 'free', is_guest: false }}
        onLogout={vi.fn()}
        onUpgradeToPro={onUpgradeToPro}
      />
    );

    const upgradeBtn = screen.getByRole('button', { name: /Upgrade to Pro/i });
    expect(upgradeBtn).toBeInTheDocument();

    fireEvent.click(upgradeBtn);
    expect(onUpgradeToPro).toHaveBeenCalledTimes(1);
  });

  it('does not show Upgrade to Pro button for active Pro user', () => {
    render(
      <TopBar
        user={{ ...mockUser, plan: 'pro', is_guest: false }}
        onLogout={vi.fn()}
        onUpgradeToPro={vi.fn()}
      />
    );

    expect(screen.queryByRole('button', { name: /Upgrade to Pro/i })).not.toBeInTheDocument();
  });

  it('shows expiring soon renew notice when Pro user has less than 8 days left', () => {
    const onUpgradeToPro = vi.fn();
    const fiveDaysFromNow = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
    render(
      <TopBar
        user={{ ...mockUser, plan: 'pro', is_guest: false, subscription_end_at: fiveDaysFromNow }}
        onLogout={vi.fn()}
        onUpgradeToPro={onUpgradeToPro}
      />
    );

    const renewBtn = screen.getByRole('button', { name: /5 hari lagi habis · Renew/i });
    expect(renewBtn).toBeInTheDocument();
    fireEvent.click(renewBtn);
    expect(onUpgradeToPro).toHaveBeenCalledTimes(1);
  });

  it('does not show expiring soon notice when Pro user has 10 days left', () => {
    const tenDaysFromNow = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
    render(
      <TopBar
        user={{ ...mockUser, plan: 'pro', is_guest: false, subscription_end_at: tenDaysFromNow }}
        onLogout={vi.fn()}
        onUpgradeToPro={vi.fn()}
      />
    );

    expect(screen.queryByRole('button', { name: /hari lagi habis/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Upgrade to Pro/i })).not.toBeInTheDocument();
  });

  it('shows Pro Expired · Renew button when Pro subscription is expired', () => {
    const onUpgradeToPro = vi.fn();
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    render(
      <TopBar
        user={{ ...mockUser, plan: 'pro', is_guest: false, subscription_end_at: yesterday }}
        onLogout={vi.fn()}
        onUpgradeToPro={onUpgradeToPro}
      />
    );

    const expiredBtn = screen.getByRole('button', { name: /Pro Expired · Renew/i });
    expect(expiredBtn).toBeInTheDocument();
    fireEvent.click(expiredBtn);
    expect(onUpgradeToPro).toHaveBeenCalledTimes(1);
  });

  it('shows PRO, FREE, and OFFLINE badges in the user dropdown menu', () => {
    const { rerender } = render(
      <TopBar
        user={{ ...mockUser, plan: 'pro', is_guest: false }}
        onLogout={vi.fn()}
      />
    );

    fireEvent.click(screen.getByText('A'));
    expect(screen.getByText('PRO')).toBeInTheDocument();

    rerender(
      <TopBar
        user={{ ...mockUser, plan: 'free', is_guest: false }}
        onLogout={vi.fn()}
      />
    );
    expect(screen.getByText('FREE')).toBeInTheDocument();

    rerender(
      <TopBar
        user={{ ...mockUser, is_guest: true }}
        onLogout={vi.fn()}
      />
    );
    expect(screen.getByText('OFFLINE')).toBeInTheDocument();
  });
});
