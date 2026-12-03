import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { ProjectAccessModal } from './ProjectAccessModal';
import { GetUserProjectAccess, SetUserProjectAccess } from '../../bindings/github.com/kodahq-cloud/api/app';

vi.mock('../../bindings/github.com/kodahq-cloud/api/app', () => ({
  GetUserProjectAccess: vi.fn(),
  SetUserProjectAccess: vi.fn(),
}));

describe('ProjectAccessModal Component', () => {
  const mockTargetMember = {
    id: 'wu-2',
    user_id: 'usr-2',
    name: 'Alex Rivera',
    email: 'alex@example.com',
    role: 'member',
    status: 'active',
    projects: ['Frontend App'],
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders project access list and toggles permissions', async () => {
    (GetUserProjectAccess as any).mockResolvedValueOnce({
      target_user_id: 'usr-2',
      target_user_name: 'Alex Rivera',
      target_user_role: 'member',
      can_manage: true,
      projects: [
        {
          project_id: 'p-1',
          project_name: 'Frontend App',
          project_description: 'Web dashboard',
          has_access: true,
          role: 'member',
          can_manage: true,
        },
        {
          project_id: 'p-2',
          project_name: 'Backend API',
          project_description: 'Go gRPC service',
          has_access: false,
          role: 'member',
          can_manage: true,
        },
      ],
    });

    (SetUserProjectAccess as any).mockResolvedValueOnce([
      {
        project_id: 'p-1',
        project_name: 'Frontend App',
        has_access: true,
        role: 'admin',
        can_manage: true,
      },
      {
        project_id: 'p-2',
        project_name: 'Backend API',
        has_access: true,
        role: 'member',
        can_manage: true,
      },
    ]);

    const onClose = vi.fn();
    const onSuccess = vi.fn();
    const onShowToast = vi.fn();

    render(
      <ProjectAccessModal
        isOpen={true}
        onClose={onClose}
        workspaceId="ws-100"
        targetMember={mockTargetMember as any}
        currentUserRole="owner"
        onSuccess={onSuccess}
        onShowToast={onShowToast}
      />
    );

    expect(GetUserProjectAccess).toHaveBeenCalledWith('ws-100', 'usr-2');

    await waitFor(() => {
      expect(screen.getByText('Frontend App')).toBeInTheDocument();
      expect(screen.getByText('Backend API')).toBeInTheDocument();
    });

    // Toggle Backend API checkbox to grant access
    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes[0]).toBeChecked();
    expect(checkboxes[1]).not.toBeChecked();

    fireEvent.click(checkboxes[1]);
    expect(checkboxes[1]).toBeChecked();

    // Change role on Frontend App to 'admin'
    const selects = screen.getAllByRole('combobox');
    fireEvent.change(selects[0], { target: { value: 'admin' } });
    expect(selects[0]).toHaveValue('admin');

    // Click Save Changes
    const saveBtn = screen.getByRole('button', { name: /save changes/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(SetUserProjectAccess).toHaveBeenCalled();
      expect(onShowToast).toHaveBeenCalledWith('Project access updated for Alex Rivera', 'success');
      expect(onSuccess).toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('shows view only mode when user cannot manage', async () => {
    (GetUserProjectAccess as any).mockResolvedValueOnce({
      target_user_id: 'usr-admin',
      target_user_name: 'Admin User',
      target_user_role: 'admin',
      can_manage: false,
      projects: [
        {
          project_id: 'p-1',
          project_name: 'Frontend App',
          has_access: true,
          role: 'member',
          can_manage: false,
        },
      ],
    });

    const adminMember = {
      id: 'wu-admin',
      user_id: 'usr-admin',
      name: 'Admin User',
      email: 'admin@example.com',
      role: 'admin',
      status: 'active',
      projects: ['Frontend App'],
    };

    render(
      <ProjectAccessModal
        isOpen={true}
        onClose={vi.fn()}
        workspaceId="ws-100"
        targetMember={adminMember as any}
        currentUserRole="admin"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Frontend App')).toBeInTheDocument();
      expect(screen.getByText('View Only')).toBeInTheDocument();
    });

    // Checkbox should be disabled
    const checkbox = screen.getByRole('checkbox');
    expect(checkbox).toBeDisabled();

    // Save Changes button should not be shown for non-manageable overall
    expect(screen.queryByRole('button', { name: /save changes/i })).not.toBeInTheDocument();
  });
});
