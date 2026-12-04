import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ProjectsView } from './ProjectsView';
import { LocalProject, LocalWorkspace } from './Workspace';
import { WorkspaceAccessProvider } from '../contexts/WorkspaceAccess';

vi.mock('../../bindings/github.com/kodahq-cloud/api/app', () => ({
  GetProjectMembers: vi.fn().mockResolvedValue({
    project_id: 'proj-1',
    project_name: 'Alpha API',
    can_manage: true,
    members: [],
  }),
  SetProjectMembers: vi.fn().mockResolvedValue([]),
}));

describe('ProjectsView Component', () => {
  const mockWorkspaceOwner: LocalWorkspace = {
    id: 'ws-1',
    name: 'Main Workspace',
    role: 'owner',
    status: 'active',
  };

  const mockWorkspaceMember: LocalWorkspace = {
    id: 'ws-2',
    name: 'Member Workspace',
    role: 'member',
    status: 'active',
  };

  const mockProjects: LocalProject[] = [
    {
      id: 'proj-1',
      workspace_id: 'ws-1',
      name: 'Alpha API',
      description: 'Alpha payment microservice',
      role: 'owner',
      status: 'active',
      created_at: '2026-08-15T00:00:00Z',
      updated_at: '2026-08-15T00:00:00Z',
    },
    {
      id: 'proj-2',
      workspace_id: 'ws-1',
      name: 'Beta Service',
      description: 'Beta analytics engine',
      role: 'admin',
      status: 'active',
      created_at: '2026-08-15T00:00:00Z',
      updated_at: '2026-08-15T00:00:00Z',
    },
    {
      id: 'proj-3',
      workspace_id: 'ws-1',
      name: 'Gamma Microservice',
      description: 'Gamma notification worker',
      role: 'member',
      status: 'active',
      created_at: '2026-08-15T00:00:00Z',
      updated_at: '2026-08-15T00:00:00Z',
    },
  ];

  it('renders list of projects correctly', () => {
    render(
      <ProjectsView
        projects={mockProjects}
        currentWorkspace={mockWorkspaceOwner}
      />
    );

    expect(screen.getByText('Alpha API')).toBeInTheDocument();
    expect(screen.getByText('Beta Service')).toBeInTheDocument();
    expect(screen.getByText('Gamma Microservice')).toBeInTheDocument();
    expect(screen.getByText('Alpha payment microservice')).toBeInTheDocument();
  });

  it('filters projects by search query', () => {
    render(
      <ProjectsView
        projects={mockProjects}
        currentWorkspace={mockWorkspaceOwner}
      />
    );

    const searchInput = screen.getByPlaceholderText(/search projects/i);
    fireEvent.change(searchInput, { target: { value: 'Alpha' } });

    expect(screen.getByText('Alpha API')).toBeInTheDocument();
    expect(screen.queryByText('Beta Service')).not.toBeInTheDocument();
    expect(screen.queryByText('Gamma Microservice')).not.toBeInTheDocument();
  });

  it('shows Create New Project button for workspace Owner/Admin, hides for Member', () => {
    const { rerender } = render(
      <ProjectsView
        projects={mockProjects}
        currentWorkspace={mockWorkspaceOwner}
      />
    );

    expect(screen.getByText(/new project/i)).toBeInTheDocument();

    rerender(
      <ProjectsView
        projects={mockProjects}
        currentWorkspace={mockWorkspaceMember}
      />
    );

    expect(screen.queryByText(/new project/i)).not.toBeInTheDocument();
  });

  it('opens and submits Create Project modal successfully', async () => {
    const handleCreate = vi.fn().mockResolvedValue(undefined);

    render(
      <ProjectsView
        projects={mockProjects}
        currentWorkspace={mockWorkspaceOwner}
        onCreateProject={handleCreate}
      />
    );

    const createBtn = screen.getByRole('button', { name: /create new project/i });
    fireEvent.click(createBtn);

    expect(screen.getAllByText(/create new project/i).length).toBeGreaterThan(0);

    const nameInput = screen.getByPlaceholderText(/e\.g\. identity service api/i);
    const descInput = screen.getByPlaceholderText(/summary of api endpoints/i);

    fireEvent.change(nameInput, { target: { value: 'Delta Service' } });
    fireEvent.change(descInput, { target: { value: 'Delta microservice desc' } });

    const submitBtn = screen.getByText('Create Project');
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(handleCreate).toHaveBeenCalledWith('Delta Service', 'Delta microservice desc');
    });
  });

  it('opens and submits Edit Project modal when edit is clicked in menu', async () => {
    const handleUpdate = vi.fn().mockResolvedValue(undefined);

    render(
      <ProjectsView
        projects={mockProjects}
        currentWorkspace={mockWorkspaceOwner}
        onUpdateProject={handleUpdate}
      />
    );

    const actionButtons = screen.getAllByTitle(/project actions/i);
    expect(actionButtons.length).toBeGreaterThan(0);

    fireEvent.click(actionButtons[0]);

    const editMenuBtn = screen.getByRole('button', { name: /edit project/i });
    fireEvent.click(editMenuBtn);

    expect(screen.getByText('Edit Project')).toBeInTheDocument();

    const nameInput = screen.getByDisplayValue('Alpha API');
    fireEvent.change(nameInput, { target: { value: 'Alpha API Renamed' } });

    const saveBtn = screen.getByRole('button', { name: /save changes/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(handleUpdate).toHaveBeenCalledWith(
        'proj-1',
        'Alpha API Renamed',
        'Alpha payment microservice'
      );
    });
  });

  it('duplicates project when duplicate option is clicked in menu', async () => {
    const handleCreate = vi.fn().mockResolvedValue(undefined);

    render(
      <ProjectsView
        projects={mockProjects}
        currentWorkspace={mockWorkspaceOwner}
        onCreateProject={handleCreate}
      />
    );

    const actionButtons = screen.getAllByTitle(/project actions/i);
    fireEvent.click(actionButtons[0]);

    const duplicateBtn = screen.getByRole('button', { name: /duplicate/i });
    fireEvent.click(duplicateBtn);

    await waitFor(() => {
      expect(handleCreate).toHaveBeenCalledWith('Copy of Alpha API', 'Alpha payment microservice');
    });
  });

  it('filters projects when clicking filter pills', () => {
    render(
      <ProjectsView
        projects={mockProjects}
        currentWorkspace={mockWorkspaceOwner}
      />
    );

    // Click Admin filter pill
    const adminPill = screen.getByRole('button', { name: /admin/i });
    fireEvent.click(adminPill);

    expect(screen.getByText('Beta Service')).toBeInTheDocument();
    expect(screen.queryByText('Alpha API')).not.toBeInTheDocument();
    expect(screen.queryByText('Gamma Microservice')).not.toBeInTheDocument();
  });

  it('opens Manage Members modal when Manage Members option is clicked in menu', async () => {
    render(
      <ProjectsView
        projects={mockProjects}
        currentWorkspace={mockWorkspaceOwner}
      />
    );

    const actionButtons = screen.getAllByTitle(/project actions/i);
    fireEvent.click(actionButtons[0]);

    const manageMembersBtn = screen.getByRole('button', { name: /manage members/i });
    fireEvent.click(manageMembersBtn);

    await waitFor(() => {
      expect(screen.getByText(/Manage Project Members/i)).toBeInTheDocument();
    });
  });

  it('shows empty state when no projects match filter', () => {
    render(
      <ProjectsView
        projects={[]}
        currentWorkspace={mockWorkspaceOwner}
      />
    );

    expect(screen.getAllByText(/no projects found/i).length).toBeGreaterThan(0);
  });

  it('disables create project and project clicking when workspace is inactive or expired', () => {
    const mockInactiveWorkspace: LocalWorkspace = {
      id: 'ws-inactive',
      name: 'Inactive Workspace',
      role: 'owner',
      status: 'inactive',
    };

    const handleCreate = vi.fn();
    render(
      <ProjectsView
        projects={mockProjects}
        currentWorkspace={mockInactiveWorkspace}
        onCreateProject={handleCreate}
      />
    );

    // Warning banner should be rendered
    expect(screen.getByText(/Ruang kerja ini tidak aktif atau kedaluwarsa|This workspace is inactive or expired/i)).toBeInTheDocument();

    // Create New Project button is disabled
    const createBtn = screen.getByRole('button', { name: /create new project/i });
    expect(createBtn).toBeDisabled();

    // Click project card
    const projectCard = screen.getByText('Alpha API');
    fireEvent.click(projectCard);

    // Should not trigger create or open modals
    expect(handleCreate).not.toHaveBeenCalled();
    expect(screen.queryByText('Edit Project')).not.toBeInTheDocument();
  });

  it('opens confirmation modal and deletes project on confirm', async () => {
    const handleDelete = vi.fn().mockResolvedValue(undefined);
    render(
      <ProjectsView
        projects={mockProjects}
        currentWorkspace={mockWorkspaceOwner}
        onDeleteProject={handleDelete}
      />
    );

    // Find and click the menu button on the first project card
    const menuButtons = screen.getAllByRole('button').filter((btn) =>
      btn.querySelector('span')?.textContent?.includes('more_vert')
    );
    expect(menuButtons.length).toBeGreaterThan(0);
    fireEvent.click(menuButtons[0]);

    // Click "Delete Project" option
    const deleteOption = screen.getByText('Delete Project');
    expect(deleteOption).toBeInTheDocument();
    fireEvent.click(deleteOption);

    // Confirmation modal should appear with project name
    expect(screen.getByText(/Are you sure you want to delete/i)).toBeInTheDocument();

    // Confirm deletion
    const confirmDeleteBtn = screen.getAllByRole('button').find((b) =>
      b.textContent?.includes('Delete Project') && b.getAttribute('type') === 'submit'
    );
    expect(confirmDeleteBtn).toBeDefined();
    if (confirmDeleteBtn) {
      fireEvent.click(confirmDeleteBtn);
    }

    await waitFor(() => {
      expect(handleDelete).toHaveBeenCalledWith('proj-1');
    });
  });

  it('keeps projects viewable but blocks create and project actions when the workspace is read-only', () => {
    const onOpenProject = vi.fn();
    const onCreateProject = vi.fn();
    render(
      <WorkspaceAccessProvider readOnly>
        <ProjectsView
          projects={mockProjects}
          currentWorkspace={mockWorkspaceOwner}
          onOpenProject={onOpenProject}
          onCreateProject={onCreateProject}
        />
      </WorkspaceAccessProvider>
    );

    const createBtn = screen.getByRole('button', { name: /Create New Project/i });
    expect(createBtn).toBeDisabled();
    fireEvent.click(createBtn);
    expect(onCreateProject).not.toHaveBeenCalled();

    // No card action menu: every project shows a locked, disabled actions button
    expect(screen.queryByTitle('Project actions')).not.toBeInTheDocument();

    // Viewing still works: a project can be opened
    fireEvent.click(screen.getByText('Alpha API'));
    expect(onOpenProject).toHaveBeenCalledTimes(1);
  });
});
