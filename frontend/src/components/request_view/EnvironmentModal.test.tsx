import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { EnvironmentModal } from './EnvironmentModal';
import { WorkspaceAccessProvider } from '../../contexts/WorkspaceAccess';
import { SaveEnvironment } from '../../../bindings/github.com/kodahq-cloud/api/app';

vi.mock('../../../bindings/github.com/kodahq-cloud/api/app', () => ({
  SaveEnvironment: vi.fn().mockResolvedValue({}),
  DeleteEnvironment: vi.fn().mockResolvedValue(undefined),
}));

const envs = [
  {
    id: 'env-1',
    name: 'Production',
    color: '#00d85e',
    variables: [{ id: 'v-1', key: 'base_url', value: 'https://api.example.com', enabled: true }],
  },
];

const renderModal = (readOnly: boolean, onClose = vi.fn()) =>
  render(
    <WorkspaceAccessProvider readOnly={readOnly}>
      <EnvironmentModal
        isOpen
        onClose={onClose}
        environments={envs as any}
        setEnvironments={vi.fn()}
        selectedEnvId="env-1"
        setSelectedEnvId={vi.fn()}
        selectedProject={{ id: 'proj-1', workspace_id: 'ws-1', name: 'P', status: 'active' } as any}
      />
    </WorkspaceAccessProvider>
  );

describe('EnvironmentModal read-only', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('keeps the editor enabled for a writable workspace', () => {
    renderModal(false);
    expect(screen.getByTestId('environment-editor-lock')).not.toBeDisabled();
    expect(screen.getByRole('button', { name: /Add Env/i })).not.toBeDisabled();
  });

  it('locks the editor and Add Env when read-only, but lets the user browse environments', () => {
    renderModal(true);
    expect(screen.getByTestId('environment-editor-lock')).toBeDisabled();
    expect(screen.getByRole('button', { name: /Add Env/i })).toBeDisabled();
    // The environment list stays usable for viewing
    expect(screen.getByRole('button', { name: /Production/i })).not.toBeDisabled();
  });

  it('closes without saving when read-only', () => {
    const onClose = vi.fn();
    renderModal(true, onClose);
    fireEvent.click(screen.getByRole('button', { name: /Done/i }));
    expect(onClose).toHaveBeenCalled();
    expect(SaveEnvironment).not.toHaveBeenCalled();
  });
});
