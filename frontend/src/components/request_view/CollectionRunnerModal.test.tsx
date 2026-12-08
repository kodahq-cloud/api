import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CollectionRunnerModal } from './CollectionRunnerModal';
import { ApiFolder, ApiRequestItem } from '../../types/request';
import { ExecuteHttpRequest } from '../../../bindings/github.com/kodahq-cloud/api/app';

vi.mock('../../../bindings/github.com/kodahq-cloud/api/app', () => ({
  ExecuteHttpRequest: vi.fn().mockResolvedValue({
    status: 200,
    status_text: 'OK',
    body: '{}',
    headers: {},
    time_ms: 10,
    size_bytes: 2,
  }),
  GetTestSuites: vi.fn().mockResolvedValue([]),
  SaveTestSuite: vi.fn().mockImplementation(async (_projectId: string, suite: any) => suite),
  DeleteTestSuite: vi.fn().mockResolvedValue(undefined),
}));

const mockFolders: ApiFolder[] = [
  { id: 'f-auth', name: 'Auth', project_id: 'proj-1', sort: 1 },
  { id: 'f-prod', name: 'Products', project_id: 'proj-1', sort: 2 },
];

const mockRequests: ApiRequestItem[] = [
  {
    id: 'r-create',
    name: 'Create Product',
    method: 'POST',
    url: 'https://api.example.com/products',
    folderId: 'f-prod',
    params: [],
    headers: [],
    protocol: 'rest',
  },
  {
    id: 'r-get',
    name: 'Get Product',
    method: 'GET',
    url: 'https://api.example.com/products',
    folderId: 'f-prod',
    params: [],
    headers: [],
    protocol: 'rest',
  },
  {
    id: 'r-login',
    name: 'Login',
    method: 'POST',
    url: 'https://api.example.com/login',
    folderId: 'f-auth',
    params: [],
    headers: [],
    protocol: 'rest',
  },
];

describe('CollectionRunnerModal 3-column full screen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    });
  });

  it('builds custom run order from left sidebar without checkboxes and runs sequentially', async () => {
    render(
      <CollectionRunnerModal
        isOpen
        projectId="proj-1"
        projectName="Shop API"
        folders={mockFolders}
        requests={mockRequests}
        activeEnvironment={null}
        onClose={vi.fn()}
      />
    );

    // Only the header "Stop on non-2xx" checkbox exists (no checkboxes on request items)
    const checkboxes = screen.queryAllByRole('checkbox');
    expect(checkboxes).toHaveLength(1);
    expect(checkboxes[0].getAttribute('data-testid')).toBe('runner-stop-on-error-checkbox');

    // Build flow: Login -> Get Product -> Create Product -> Get Product (verify)
    fireEvent.click(screen.getByTestId('runner-add-req-r-login'));
    fireEvent.click(screen.getByTestId('runner-add-req-r-get'));
    fireEvent.click(screen.getByTestId('runner-add-req-r-create'));
    fireEvent.click(screen.getByTestId('runner-add-req-r-get'));

    fireEvent.click(screen.getByTestId('runner-start-btn'));

    await waitFor(() => {
      expect(ExecuteHttpRequest).toHaveBeenCalledTimes(4);
    });

    const calledIds = (ExecuteHttpRequest as any).mock.calls.map((c: any) => c[0].request_id);
    expect(calledIds).toEqual(['r-login', 'r-get', 'r-create', 'r-get']);
  });

  it('supports reordering, removing, adding folders, and clearing Run Order', () => {
    render(
      <CollectionRunnerModal
        isOpen
        projectId="proj-1"
        projectName="Shop API"
        folders={mockFolders}
        requests={mockRequests}
        activeEnvironment={null}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTestId('runner-add-folder-f-prod'));
    fireEvent.click(screen.getByTestId('runner-add-req-r-login'));

    // Move Login (index 2) to top (index 0)
    fireEvent.click(screen.getByTestId('runner-move-up-2'));
    fireEvent.click(screen.getByTestId('runner-move-up-1'));

    expect(screen.getByTestId('runner-queue-item-0').getAttribute('data-request-id')).toBe('r-login');
    expect(screen.getByTestId('runner-queue-item-1').getAttribute('data-request-id')).toBe('r-create');
    expect(screen.getByTestId('runner-queue-item-2').getAttribute('data-request-id')).toBe('r-get');

    // Remove middle item
    fireEvent.click(screen.getByTestId('runner-remove-1'));
    expect(screen.getAllByTestId(/^runner-queue-item-/)).toHaveLength(2);

    // Clear all
    fireEvent.click(screen.getByTestId('runner-clear-queue-btn'));
    expect(screen.queryAllByTestId(/^runner-queue-item-/)).toHaveLength(0);
  });

  it('filters left sidebar requests using search input', () => {
    render(
      <CollectionRunnerModal
        isOpen
        projectId="proj-1"
        projectName="Shop API"
        folders={mockFolders}
        requests={mockRequests}
        activeEnvironment={null}
        onClose={vi.fn()}
      />
    );

    fireEvent.change(screen.getByTestId('runner-search-input'), {
      target: { value: 'Login' },
    });

    expect(screen.getByTestId('runner-sidebar-req-r-login')).toBeTruthy();
    expect(screen.queryByTestId('runner-sidebar-req-r-create')).toBeNull();
  });

  it('starts graph nodes as pending (orange), turns 2xx green, turns non-2xx red and stops without running next requests', async () => {
    (ExecuteHttpRequest as any)
      .mockResolvedValueOnce({ status: 201, status_text: 'Created', body: '{}', headers: {}, time_ms: 12, size_bytes: 2 })
      .mockResolvedValueOnce({ status: 500, status_text: 'Error', body: '{}', headers: {}, time_ms: 8, size_bytes: 2 })
      .mockResolvedValueOnce({ status: 200, status_text: 'OK', body: '{}', headers: {}, time_ms: 5, size_bytes: 2 });

    render(
      <CollectionRunnerModal
        isOpen
        projectId="proj-1"
        projectName="Shop API"
        folders={mockFolders}
        requests={mockRequests}
        activeEnvironment={null}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTestId('runner-add-req-r-login'));
    fireEvent.click(screen.getByTestId('runner-add-req-r-get'));
    fireEvent.click(screen.getByTestId('runner-add-req-r-create'));

    // Initially all 3 nodes are pending (orange)
    expect(screen.getByTestId('runner-graph-node-0').getAttribute('data-status')).toBe('pending');
    expect(screen.getByTestId('runner-graph-node-1').getAttribute('data-status')).toBe('pending');
    expect(screen.getByTestId('runner-graph-node-2').getAttribute('data-status')).toBe('pending');

    fireEvent.click(screen.getByTestId('runner-start-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('runner-graph-node-1').getAttribute('data-status')).toBe('error');
    });

    // Stopped at step 2 (500): step 1 is success (green), step 2 is error (red), step 3 stayed pending (orange)
    expect(ExecuteHttpRequest).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('runner-graph-node-0').getAttribute('data-status')).toBe('success');
    expect(screen.getByTestId('runner-graph-node-1').getAttribute('data-status')).toBe('error');
    expect(screen.getByTestId('runner-graph-node-2').getAttribute('data-status')).toBe('pending');
  });

  it('edits a request inline and uses updated URL on run', async () => {
    (ExecuteHttpRequest as any).mockResolvedValue({
      status: 200,
      status_text: 'OK',
      body: '{}',
      headers: {},
      time_ms: 10,
      size_bytes: 2,
    });

    render(
      <CollectionRunnerModal
        isOpen
        projectId="proj-1"
        projectName="Shop API"
        folders={mockFolders}
        requests={mockRequests}
        activeEnvironment={null}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTestId('runner-add-req-r-login'));
    fireEvent.click(screen.getByTestId('runner-edit-0'));

    fireEvent.change(screen.getByTestId('runner-edit-url-input'), {
      target: { value: 'https://api.example.com/v2/login' },
    });
    fireEvent.click(screen.getByTestId('runner-edit-save-btn'));

    fireEvent.click(screen.getByTestId('runner-start-btn'));

    await waitFor(() => {
      expect(ExecuteHttpRequest).toHaveBeenCalledTimes(1);
    });
    expect((ExecuteHttpRequest as any).mock.calls[0][0].url).toBe('https://api.example.com/v2/login');
  });

  it('allows switching active environment from the dropdown', () => {
    const devEnv = {
      id: 'env-1',
      name: 'dev',
      color: '#3b82f6',
      variables: [{ id: 'v1', key: 'token', value: 'dev-token', enabled: true }],
    };
    const prodEnv = {
      id: 'env-2',
      name: 'prod',
      color: '#ef4444',
      variables: [{ id: 'v2', key: 'token', value: 'prod-token', enabled: true }],
    };
    const onSelectEnvironment = vi.fn();

    render(
      <CollectionRunnerModal
        isOpen
        projectId="proj-1"
        projectName="Shop API"
        folders={mockFolders}
        requests={mockRequests}
        environments={[devEnv, prodEnv]}
        activeEnvironment={devEnv}
        onSelectEnvironment={onSelectEnvironment}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTestId('runner-env-select'));
    fireEvent.click(screen.getByRole('option', { name: 'prod' }));

    expect(onSelectEnvironment).toHaveBeenCalledWith('env-2');
  });

  it('saves flow and supports sharing and importing flow JSON', () => {
    const { unmount } = render(
      <CollectionRunnerModal
        isOpen
        projectId="proj-save-test"
        projectName="Shop API"
        folders={mockFolders}
        requests={mockRequests}
        activeEnvironment={null}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTestId('runner-add-req-r-login'));
    fireEvent.click(screen.getByTestId('runner-add-req-r-get'));
    fireEvent.click(screen.getByTestId('runner-save-flow-btn'));

    // Share JSON
    fireEvent.click(screen.getByTestId('runner-share-btn'));
    fireEvent.click(screen.getByTestId('runner-share-copy-json-btn'));
    expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(1);
    const sharedJson = (navigator.clipboard.writeText as any).mock.calls[0][0];
    expect(sharedJson).toContain('"requestId": "r-login"');

    // Import shared flow into a fresh modal
    unmount();
    localStorage.clear();
    render(
      <CollectionRunnerModal
        isOpen
        projectId="proj-import-test"
        projectName="Shop API"
        folders={mockFolders}
        requests={mockRequests}
        activeEnvironment={null}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTestId('runner-share-btn'));
    fireEvent.change(screen.getByTestId('runner-import-flow-textarea'), {
      target: { value: sharedJson },
    });
    fireEvent.click(screen.getByTestId('runner-import-flow-btn'));

    expect(screen.getByTestId('runner-queue-item-0').getAttribute('data-request-id')).toBe('r-login');
    expect(screen.getByTestId('runner-queue-item-1').getAttribute('data-request-id')).toBe('r-get');
  });

  it('supports creating, switching, renaming, and deleting multiple test suites (Test 1, Test 2, etc.)', () => {
    render(
      <CollectionRunnerModal
        isOpen
        projectId="proj-suites"
        projectName="Shop API"
        folders={mockFolders}
        requests={mockRequests}
        activeEnvironment={null}
        onClose={vi.fn()}
      />
    );

    // Add Login to Test 1
    fireEvent.click(screen.getByTestId('runner-add-req-r-login'));
    expect(screen.getAllByTestId(/^runner-queue-item-/)).toHaveLength(1);

    // Create Test 2
    fireEvent.click(screen.getByTestId('runner-new-suite-btn'));
    expect(screen.queryAllByTestId(/^runner-queue-item-/)).toHaveLength(0);

    // Add Create Product & Get Product to Test 2
    fireEvent.click(screen.getByTestId('runner-add-req-r-create'));
    fireEvent.click(screen.getByTestId('runner-add-req-r-get'));
    expect(screen.getAllByTestId(/^runner-queue-item-/)).toHaveLength(2);

    // Rename Test 2 -> Product Flow
    fireEvent.click(screen.getByTestId('runner-rename-suite-btn'));
    fireEvent.change(screen.getByTestId('runner-rename-suite-input'), {
      target: { value: 'Product Flow' },
    });
    fireEvent.click(screen.getByTestId('runner-rename-suite-save-btn'));

    const select = screen.getByTestId('runner-suite-select') as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.text)).toEqual([
      'Test 1 (1)',
      'Product Flow (2)',
    ]);

    // Switch back to Test 1
    fireEvent.change(select, { target: { value: 'suite-1' } });
    expect(screen.getAllByTestId(/^runner-queue-item-/)).toHaveLength(1);
    expect(screen.getByTestId('runner-queue-item-0').getAttribute('data-request-id')).toBe('r-login');

    // Delete Test 1 -> falls back to Product Flow
    fireEvent.click(screen.getByTestId('runner-delete-suite-btn'));
    expect(screen.getAllByTestId(/^runner-queue-item-/)).toHaveLength(2);
  });
});
