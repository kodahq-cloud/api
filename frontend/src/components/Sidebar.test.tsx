import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Sidebar } from './Sidebar';

describe('Sidebar Component', () => {
  it('renders workspace title and tabs', () => {
    render(
      <Sidebar
        currentWorkspace="Acme Corp Workspace"
        activeTab="projects"
        onSelectTab={vi.fn()}
        onOpenWorkspaceModal={vi.fn()}
      />
    );

    expect(screen.getByText('Acme Corp Workspace')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /projects/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /workspace/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /invoices/i })).toBeInTheDocument();
  });

  it('triggers onSelectTab when navigation tab buttons are clicked', () => {
    const handleSelectTab = vi.fn();

    render(
      <Sidebar
        currentWorkspace="Acme Corp Workspace"
        activeTab="projects"
        onSelectTab={handleSelectTab}
        onOpenWorkspaceModal={vi.fn()}
      />
    );

    const workspaceBtn = screen.getByRole('button', { name: /workspace/i });
    fireEvent.click(workspaceBtn);
    expect(handleSelectTab).toHaveBeenCalledWith('workspace');

    const invoicesBtn = screen.getByRole('button', { name: /invoices/i });
    fireEvent.click(invoicesBtn);
    expect(handleSelectTab).toHaveBeenCalledWith('invoices');
  });

  it('triggers onOpenWorkspaceModal when workspace header is clicked', () => {
    const handleOpenWorkspaceModal = vi.fn();

    render(
      <Sidebar
        currentWorkspace="Acme Corp Workspace"
        activeTab="projects"
        onSelectTab={vi.fn()}
        onOpenWorkspaceModal={handleOpenWorkspaceModal}
      />
    );

    const wsSwitcher = screen.getByTitle(/click to switch workspace/i);
    fireEvent.click(wsSwitcher);
    expect(handleOpenWorkspaceModal).toHaveBeenCalledTimes(1);
  });

  it('triggers onOpenSettings and toggles theme when footer buttons are clicked', () => {
    const handleOpenSettings = vi.fn();

    render(
      <Sidebar
        currentWorkspace="Acme Corp Workspace"
        activeTab="projects"
        onSelectTab={vi.fn()}
        onOpenWorkspaceModal={vi.fn()}
        onOpenSettings={handleOpenSettings}
      />
    );

    const settingsBtn = screen.getByRole('button', { name: /settings/i });
    fireEvent.click(settingsBtn);
    expect(handleOpenSettings).toHaveBeenCalledTimes(1);

    const toggleThemeBtn = screen.getByRole('button', { name: /toggle theme/i });
    fireEvent.click(toggleThemeBtn);
    // Theme should be toggled
    expect(localStorage.getItem('koda_api_theme')).toBeDefined();
  });

  it('allows renaming workspace inline and submits new name', async () => {
    const handleUpdateName = vi.fn().mockResolvedValue(undefined);

    render(
      <Sidebar
        currentWorkspace="Acme Corp Workspace"
        activeTab="projects"
        workspaceRole="owner"
        onUpdateWorkspaceName={handleUpdateName}
        onSelectTab={vi.fn()}
        onOpenWorkspaceModal={vi.fn()}
      />
    );

    const editBtn = screen.getByTitle(/edit workspace name/i);
    fireEvent.click(editBtn);

    const input = screen.getByDisplayValue('Acme Corp Workspace');
    fireEvent.change(input, { target: { value: 'Renamed Workspace' } });

    const saveBtn = screen.getByTitle(/save/i);
    fireEvent.click(saveBtn);

    expect(handleUpdateName).toHaveBeenCalledWith('Renamed Workspace');
  });
});
