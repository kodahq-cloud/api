import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { CommandPalette } from './CommandPalette';

describe('CommandPalette Component', () => {
  const mockWorkspaces = [
    { id: 'ws-1', name: 'Primary Workspace', role: 'owner', status: 'active' },
    { id: 'ws-2', name: 'Second Workspace', role: 'member', status: 'active' },
  ];

  const mockProjects = [
    { id: 'proj-1', workspace_id: 'ws-1', name: 'Auth Gateway Service', description: 'Authentication API', role: 'owner', status: 'active' },
    { id: 'proj-2', workspace_id: 'ws-1', name: 'Payment Microservice', description: 'Billing backend', role: 'admin', status: 'active' },
  ];

  it('renders command palette when open and lists options', () => {
    const handleClose = vi.fn();
    const handleSelectWorkspace = vi.fn();
    const handleSelectTab = vi.fn();
    const handleOpenSettings = vi.fn();

    render(
      <CommandPalette
        isOpen={true}
        onClose={handleClose}
        workspaces={mockWorkspaces}
        currentWorkspaceId="ws-1"
        onSelectWorkspace={handleSelectWorkspace}
        projects={mockProjects}
        onSelectTab={handleSelectTab}
        onOpenSettings={handleOpenSettings}
      />
    );

    expect(screen.getByPlaceholderText(/type a command/i)).toBeInTheDocument();
    expect(screen.getByText('Projects Overview')).toBeInTheDocument();
    expect(screen.getByText('Primary Workspace')).toBeInTheDocument();
    expect(screen.getByText('Auth Gateway Service')).toBeInTheDocument();
  });

  it('filters items based on user search query', () => {
    render(
      <CommandPalette
        isOpen={true}
        onClose={vi.fn()}
        workspaces={mockWorkspaces}
        currentWorkspaceId="ws-1"
        onSelectWorkspace={vi.fn()}
        projects={mockProjects}
        onSelectTab={vi.fn()}
        onOpenSettings={vi.fn()}
      />
    );

    const input = screen.getByPlaceholderText(/type a command/i);
    fireEvent.change(input, { target: { value: 'Payment' } });

    expect(screen.getByText('Payment Microservice')).toBeInTheDocument();
    expect(screen.queryByText('Auth Gateway Service')).not.toBeInTheDocument();
  });

  it('executes item action when clicked', () => {
    const handleSelectWorkspace = vi.fn();
    const handleClose = vi.fn();

    render(
      <CommandPalette
        isOpen={true}
        onClose={handleClose}
        workspaces={mockWorkspaces}
        currentWorkspaceId="ws-1"
        onSelectWorkspace={handleSelectWorkspace}
        projects={mockProjects}
        onSelectTab={vi.fn()}
        onOpenSettings={vi.fn()}
      />
    );

    const secondWsItem = screen.getByText('Second Workspace');
    fireEvent.click(secondWsItem);

    expect(handleSelectWorkspace).toHaveBeenCalledWith(mockWorkspaces[1]);
    expect(handleClose).toHaveBeenCalled();
  });

  it('navigates directly to selected project when a project is clicked', () => {
    const handleSelectProject = vi.fn();
    const handleClose = vi.fn();

    render(
      <CommandPalette
        isOpen={true}
        onClose={handleClose}
        workspaces={mockWorkspaces}
        currentWorkspaceId="ws-1"
        onSelectWorkspace={vi.fn()}
        projects={mockProjects}
        onSelectProject={handleSelectProject}
        onSelectTab={vi.fn()}
        onOpenSettings={vi.fn()}
      />
    );

    const projectItem = screen.getByText('Auth Gateway Service');
    fireEvent.click(projectItem);

    expect(handleSelectProject).toHaveBeenCalledWith(mockProjects[0]);
    expect(handleClose).toHaveBeenCalled();
  });
});

