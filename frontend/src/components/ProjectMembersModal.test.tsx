import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { ProjectMembersModal } from './ProjectMembersModal';
import * as AppBindings from '../../bindings/github.com/kodahq-cloud/api/app';

vi.mock('../../bindings/github.com/kodahq-cloud/api/app', () => ({
  GetProjectMembers: vi.fn(),
  SetProjectMembers: vi.fn(),
}));

describe('ProjectMembersModal', () => {
  const mockMembers = [
    {
      user_id: 'usr-1',
      name: 'Owner User',
      email: 'owner@example.com',
      workspace_role: 'owner',
      has_access: true,
      project_role: 'owner',
      can_manage: false,
    },
    {
      user_id: 'usr-2',
      name: 'Bob Member',
      email: 'bob@example.com',
      workspace_role: 'member',
      has_access: true,
      project_role: 'member',
      can_manage: true,
    },
    {
      user_id: 'usr-3',
      name: 'Alice Viewer',
      email: 'alice@example.com',
      workspace_role: 'member',
      has_access: false,
      project_role: 'read_only',
      can_manage: true,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders loading state and displays members when loaded', async () => {
    vi.mocked(AppBindings.GetProjectMembers).mockResolvedValueOnce({
      project_id: 'p-1',
      project_name: 'Core API',
      can_manage: true,
      members: mockMembers as any,
    } as any);

    render(
      <ProjectMembersModal
        isOpen={true}
        onClose={vi.fn()}
        workspaceId="ws-1"
        projectId="p-1"
        projectName="Core API"
        currentUserRole="owner"
      />
    );

    expect(screen.getByText(/Manage Project Members/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Owner User')).toBeInTheDocument();
      expect(screen.getByText('Bob Member')).toBeInTheDocument();
      expect(screen.getByText('Alice Viewer')).toBeInTheDocument();
    });
  });

  it('allows toggling access and changing roles, then saves changes', async () => {
    vi.mocked(AppBindings.GetProjectMembers).mockResolvedValueOnce({
      project_id: 'p-1',
      project_name: 'Core API',
      can_manage: true,
      members: mockMembers as any,
    } as any);
    vi.mocked(AppBindings.SetProjectMembers).mockResolvedValueOnce([] as any);

    const handleSuccess = vi.fn();
    const handleClose = vi.fn();

    render(
      <ProjectMembersModal
        isOpen={true}
        onClose={handleClose}
        workspaceId="ws-1"
        projectId="p-1"
        projectName="Core API"
        currentUserRole="owner"
        onSuccess={handleSuccess}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Bob Member')).toBeInTheDocument();
    });

    // Toggle Bob Member's access checkbox
    const checkboxes = screen.getAllByRole('checkbox');
    // Checkbox 1 is Bob (index 1 since Owner is index 0)
    fireEvent.click(checkboxes[1]);

    // Click Save Changes
    const saveBtn = screen.getByText('Save Changes');
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(AppBindings.SetProjectMembers).toHaveBeenCalledTimes(1);
      expect(handleSuccess).toHaveBeenCalledTimes(1);
      expect(handleClose).toHaveBeenCalledTimes(1);
    });
  });

  it('filters members by search query', async () => {
    vi.mocked(AppBindings.GetProjectMembers).mockResolvedValueOnce({
      project_id: 'p-1',
      project_name: 'Core API',
      can_manage: true,
      members: mockMembers as any,
    } as any);

    render(
      <ProjectMembersModal
        isOpen={true}
        onClose={vi.fn()}
        workspaceId="ws-1"
        projectId="p-1"
        projectName="Core API"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Bob Member')).toBeInTheDocument();
    });

    const searchInput = screen.getByPlaceholderText(/Search team member/i);
    fireEvent.change(searchInput, { target: { value: 'Alice' } });

    expect(screen.getByText('Alice Viewer')).toBeInTheDocument();
    expect(screen.queryByText('Bob Member')).not.toBeInTheDocument();
  });
});
