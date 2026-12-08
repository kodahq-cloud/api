import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ExportCollectionModal } from './ExportCollectionModal';
import { ApiFolder, ApiRequestItem, Environment } from '../../types/request';
import * as postmanUtils from '../../utils/postman';
import * as openApiUtils from '../../utils/openapi';

const mockFolders: ApiFolder[] = [
  { id: 'f-1', name: 'Users', project_id: 'p-1', sort: 1 },
  { id: 'f-2', name: 'Realtime', project_id: 'p-1', sort: 2 },
];

const mockRequests: ApiRequestItem[] = [
  {
    id: 'r-1',
    name: 'Get Users',
    method: 'GET',
    url: 'https://api.example.com/users',
    folder_id: 'f-1',
    params: [],
    headers: [{ id: 'h-1', key: 'Authorization', value: 'Bearer secret123', enabled: true }],
    protocol: 'rest',
  },
  {
    id: 'r-2',
    name: 'Stream Events',
    method: 'GET',
    url: 'wss://api.example.com/ws',
    folder_id: 'f-2',
    params: [],
    headers: [],
    protocol: 'websocket',
  },
];

const mockEnvs: Environment[] = [
  {
    id: 'env-1',
    name: 'Production',
    color: '#00d85e',
    variables: [{ id: 'v-1', key: 'TOKEN', value: 'prod-secret', enabled: true }],
  },
];

describe('ExportCollectionModal', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    });
  });

  it('toggles preview and masks sensitive values when sanitize checkbox is checked', () => {
    render(
      <ExportCollectionModal
        isOpen
        projectName="Test Project"
        folders={mockFolders}
        requests={mockRequests}
        environments={mockEnvs}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTestId('toggle-preview-btn'));
    const previewBefore = screen.getByTestId('export-preview-code').textContent || '';
    expect(previewBefore).toContain('Bearer secret123');

    fireEvent.click(screen.getByTestId('sanitize-secrets-checkbox'));
    const previewAfter = screen.getByTestId('export-preview-code').textContent || '';
    expect(previewAfter).not.toContain('Bearer secret123');
  });

  it('copies generated output to clipboard', async () => {
    render(
      <ExportCollectionModal
        isOpen
        projectName="Test Project"
        folders={mockFolders}
        requests={mockRequests}
        environments={mockEnvs}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTestId('copy-export-btn'));
    expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(1);
    const copiedText = (navigator.clipboard.writeText as any).mock.calls[0][0];
    expect(copiedText).toContain('Get Users');
  });

  it('shows warning for non-HTTP requests in OpenAPI format', () => {
    render(
      <ExportCollectionModal
        isOpen
        projectName="Test Project"
        folders={mockFolders}
        requests={mockRequests}
        environments={mockEnvs}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByText('OpenAPI 3.0 (JSON)'));
    expect(screen.getByText(/1 non-HTTP request\(s\)/i)).toBeTruthy();
  });

  it('supports selective export of specific requests', () => {
    render(
      <ExportCollectionModal
        isOpen
        projectName="Test Project"
        folders={mockFolders}
        requests={mockRequests}
        environments={mockEnvs}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTestId('export-scope-toggle'));
    fireEvent.click(screen.getByText('Deselect All'));
    fireEvent.click(screen.getByText('Get Users'));

    fireEvent.click(screen.getByTestId('toggle-preview-btn'));
    const preview = screen.getByTestId('export-preview-code').textContent || '';
    expect(preview).toContain('Get Users');
    expect(preview).not.toContain('Stream Events');
  });

  it('exports standalone Postman Environment JSON', () => {
    const downloadSpy = vi.spyOn(postmanUtils, 'downloadJsonFile').mockImplementation(() => {});
    const onClose = vi.fn();

    render(
      <ExportCollectionModal
        isOpen
        projectName="Test Project"
        folders={mockFolders}
        requests={mockRequests}
        environments={mockEnvs}
        onClose={onClose}
      />
    );

    fireEvent.click(screen.getByText('Postman Environment'));
    fireEvent.click(screen.getByTestId('confirm-export-btn'));

    expect(downloadSpy).toHaveBeenCalledTimes(1);
    expect(downloadSpy.mock.calls[0][0]).toBe('Production.postman_environment.json');
    expect(downloadSpy.mock.calls[0][1]).toContain('"_postman_variable_scope": "environment"');
    expect(onClose).toHaveBeenCalledTimes(1);

    // Round-trip import via parseAnyCollection
    const parsed = postmanUtils.parseAnyCollection(downloadSpy.mock.calls[0][1] as string, 'proj-1');
    expect(parsed.format).toBe('postman');
    expect(parsed.environment?.name).toBe('Production');
    expect(parsed.environment?.variables[0].key).toBe('TOKEN');
    expect(parsed.environment?.variables[0].value).toBe('prod-secret');
  });

  it('uses custom filename and OpenAPI metadata options when provided', () => {
    const downloadSpy = vi.spyOn(postmanUtils, 'downloadJsonFile').mockImplementation(() => {});

    render(
      <ExportCollectionModal
        isOpen
        projectName="Test Project"
        folders={mockFolders}
        requests={mockRequests}
        environments={mockEnvs}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByText('OpenAPI 3.0 (JSON)'));
    fireEvent.change(screen.getByTestId('export-filename-input'), {
      target: { value: 'custom-api' },
    });
    fireEvent.change(screen.getByTestId('openapi-version-input'), {
      target: { value: '2.4.0' },
    });
    fireEvent.change(screen.getByTestId('openapi-server-input'), {
      target: { value: 'https://staging.example.com' },
    });

    fireEvent.click(screen.getByTestId('confirm-export-btn'));

    expect(downloadSpy).toHaveBeenCalledTimes(1);
    expect(downloadSpy.mock.calls[0][0]).toBe('custom-api.openapi.json');
    const content = downloadSpy.mock.calls[0][1] as string;
    expect(content).toContain('"version": "2.4.0"');
    expect(content).toContain('https://staging.example.com');
  });

  it('marks folder checkbox as indeterminate when partially selected', () => {
    const twoReqFolders: ApiFolder[] = [{ id: 'f-1', name: 'Users', project_id: 'p-1', sort: 1 }];
    const twoReqs: ApiRequestItem[] = [
      mockRequests[0],
      {
        ...mockRequests[0],
        id: 'r-3',
        name: 'Create User',
        method: 'POST',
      },
    ];

    render(
      <ExportCollectionModal
        isOpen
        projectName="Test Project"
        folders={twoReqFolders}
        requests={twoReqs}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTestId('export-scope-toggle'));
    fireEvent.click(screen.getByText('Create User'));

    const checkboxes = screen.getAllByRole('checkbox') as HTMLInputElement[];
    // First checkbox in tree is the folder 'Users'
    const folderCheckbox = checkboxes.find((cb) => cb.indeterminate);
    expect(folderCheckbox).toBeDefined();
    expect(folderCheckbox?.indeterminate).toBe(true);
  });

  it('exports runnable cURL shell script and skips non-HTTP requests', () => {
    const downloadTextSpy = vi.spyOn(openApiUtils, 'downloadTextFile').mockImplementation(() => {});

    render(
      <ExportCollectionModal
        isOpen
        projectName="Test Project"
        folders={mockFolders}
        requests={mockRequests}
        environments={mockEnvs}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByText('cURL Script (.sh)'));
    fireEvent.click(screen.getByTestId('confirm-export-btn'));

    expect(downloadTextSpy).toHaveBeenCalledTimes(1);
    expect(downloadTextSpy.mock.calls[0][0]).toBe('Test Project.sh');
    const script = downloadTextSpy.mock.calls[0][1];
    expect(script).toContain('#!/usr/bin/env bash');
    expect(script).toContain('curl -X GET "https://api.example.com/users"');
    expect(script).not.toContain('Stream Events');
  });

  it('minifies JSON output when Minify JSON checkbox is checked', () => {
    render(
      <ExportCollectionModal
        isOpen
        projectName="Test Project"
        folders={mockFolders}
        requests={mockRequests}
        environments={mockEnvs}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTestId('toggle-preview-btn'));
    const pretty = screen.getByTestId('export-preview-code').textContent || '';
    expect(pretty).toContain('\n');

    fireEvent.click(screen.getByTestId('minify-json-checkbox'));
    const minified = screen.getByTestId('export-preview-code').textContent || '';
    expect(minified).not.toContain('\n');
  });

  it('filters selective export tree using search input', () => {
    render(
      <ExportCollectionModal
        isOpen
        projectName="Test Project"
        folders={mockFolders}
        requests={mockRequests}
        environments={mockEnvs}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTestId('export-scope-toggle'));
    expect(screen.getByText('Get Users')).toBeTruthy();
    expect(screen.getByText('Stream Events')).toBeTruthy();

    fireEvent.change(screen.getByTestId('export-scope-search'), {
      target: { value: 'Users' },
    });

    expect(screen.getByText('Get Users')).toBeTruthy();
    expect(screen.queryByText('Stream Events')).toBeNull();
  });
});
