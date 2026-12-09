import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { CreateWorkspaceModal } from './CreateWorkspaceModal';

vi.mock('../../bindings/github.com/kodahq-cloud/api/app', () => ({
  CreateWorkspace: vi.fn().mockResolvedValue({
    id: 'ws-new-123',
    name: 'Acme Test Corp',
    type: 'pro',
    status: 'active',
    role: 'owner',
  }),
}));

describe('CreateWorkspaceModal Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders modal when open and submits workspace name', async () => {
    const { CreateWorkspace } = await import('../../bindings/github.com/kodahq-cloud/api/app');
    const onSuccess = vi.fn();
    const onClose = vi.fn();

    render(<CreateWorkspaceModal isOpen={true} onClose={onClose} onSuccess={onSuccess} />);

    expect(screen.getByText('Create New Workspace')).toBeInTheDocument();

    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Acme Test Corp' } });

    const submitBtn = screen.getByRole('button', { name: /create workspace/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(CreateWorkspace).toHaveBeenCalledWith('Acme Test Corp', 1);
      expect(onSuccess).toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('does not render when isOpen is false', () => {
    const { container } = render(
      <CreateWorkspaceModal isOpen={false} onClose={vi.fn()} onSuccess={vi.fn()} />
    );
    expect(container.firstChild).toBeNull();
  });
});
