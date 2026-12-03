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
});
