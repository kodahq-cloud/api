import { describe, it, expect } from 'vitest';
import {
  resolveImportTargets,
  applyConflictResolutions,
  mergeImportedEnvironments,
} from './importConflict';
import { ApiFolder, ApiRequestItem, Environment } from '../types/request';

describe('importConflict utilities', () => {
  const existingFolders: ApiFolder[] = [
    { id: 'ef-1', name: 'Auth', project_id: 'proj-1', sort: 0 },
    { id: 'ef-2', name: 'Config', project_id: 'proj-1', parentId: 'ef-1', sort: 1 },
  ];

  const existingRequests: ApiRequestItem[] = [
    {
      id: 'er-1',
      name: 'Login',
      method: 'POST',
      url: 'https://old.example.com/login',
      folderId: 'ef-1',
      folder_id: 'ef-1',
      params: [],
      headers: [],
      sort: 0,
    },
    {
      id: 'er-2',
      name: 'Get Config',
      method: 'GET',
      url: 'https://old.example.com/config',
      folderId: 'ef-2',
      folder_id: 'ef-2',
      params: [],
      headers: [],
      sort: 1,
    },
  ];

  it('reuses matching existing folders and detects conflicting requests', () => {
    const importedFolders: ApiFolder[] = [
      { id: 'imp-f1', name: 'Auth', project_id: 'proj-1', sort: 0 },
      { id: 'imp-f2', name: 'Config', project_id: 'proj-1', parentId: 'imp-f1', sort: 1 },
      { id: 'imp-f3', name: 'NewFolder', project_id: 'proj-1', sort: 2 },
    ];

    const importedRequests: ApiRequestItem[] = [
      {
        id: 'imp-r1',
        name: 'Login',
        method: 'POST',
        url: 'https://new.example.com/login',
        folderId: 'imp-f1',
        folder_id: 'imp-f1',
        params: [],
        headers: [],
      },
      {
        id: 'imp-r2',
        name: 'Get Config',
        method: 'GET',
        url: 'https://new.example.com/config',
        folderId: 'imp-f2',
        folder_id: 'imp-f2',
        params: [],
        headers: [],
      },
      {
        id: 'imp-r3',
        name: 'Create Item',
        method: 'POST',
        url: 'https://new.example.com/items',
        folderId: 'imp-f3',
        folder_id: 'imp-f3',
        params: [],
        headers: [],
      },
    ];

    const res = resolveImportTargets({
      importedFolders,
      importedRequests,
      existingFolders,
      existingRequests,
      projectId: 'proj-1',
      targetOption: { type: 'root' },
    });

    // Only NewFolder should be created
    expect(res.foldersToCreate).toHaveLength(1);
    expect(res.foldersToCreate[0].name).toBe('NewFolder');

    // Create Item has no conflict
    expect(res.nonConflictingRequests).toHaveLength(1);
    expect(res.nonConflictingRequests[0].name).toBe('Create Item');

    // Login and Get Config conflict
    expect(res.conflicts).toHaveLength(2);
    expect(res.conflicts[0].existingRequest.id).toBe('er-1');
    expect(res.conflicts[0].folderPath).toBe('Auth');
    expect(res.conflicts[1].existingRequest.id).toBe('er-2');
    expect(res.conflicts[1].folderPath).toBe('Auth / Config');
  });

  it('applies skip, duplicate, and replace decisions accurately', () => {
    const res = resolveImportTargets({
      importedFolders: [{ id: 'imp-f1', name: 'Auth', project_id: 'proj-1', sort: 0 }],
      importedRequests: [
        {
          id: 'imp-r1',
          name: 'Login',
          method: 'POST',
          url: 'https://new.example.com/login',
          folderId: 'imp-f1',
          params: [],
          headers: [],
        },
        {
          id: 'imp-r2',
          name: 'Get Config',
          method: 'GET',
          url: 'https://new.example.com/config',
          params: [],
          headers: [],
        },
      ],
      existingFolders,
      existingRequests: [
        existingRequests[0],
        { ...existingRequests[1], folderId: undefined, folder_id: '' },
      ],
      projectId: 'proj-1',
      targetOption: { type: 'root' },
    });

    const skipped = applyConflictResolutions(res.nonConflictingRequests, res.conflicts, ['skip', 'skip']);
    expect(skipped).toHaveLength(0);

    const duplicated = applyConflictResolutions(res.nonConflictingRequests, res.conflicts, ['duplicate', 'duplicate']);
    expect(duplicated).toHaveLength(2);
    expect(duplicated[0].id).toBe('imp-r1');

    const replaced = applyConflictResolutions(res.nonConflictingRequests, res.conflicts, ['replace', 'skip']);
    expect(replaced).toHaveLength(1);
    expect(replaced[0].id).toBe('er-1');
    expect(replaced[0].url).toBe('https://new.example.com/login');
  });

  it('merges imported environments by name without creating duplicates', () => {
    const existingEnvs: Environment[] = [
      {
        id: 'env-local-1',
        name: 'local',
        color: '#00d85e',
        variables: [
          { id: 'v1', key: 'url', value: 'http://old:5000', enabled: true },
          { id: 'v2', key: 'token', value: 'abc', enabled: true },
        ],
      },
    ];
    const importedEnvs: Environment[] = [
      {
        id: 'new-env-1',
        name: 'local',
        color: '#00d85e',
        variables: [{ id: 'nv1', key: 'url', value: 'http://localhost:5000/v1', enabled: true }],
      },
      {
        id: 'new-env-2',
        name: 'dev',
        color: '#fbbf24',
        variables: [{ id: 'nv2', key: 'url', value: 'https://dev.example.com', enabled: true }],
      },
    ];

    const merged = mergeImportedEnvironments(existingEnvs, importedEnvs, 'proj-1');
    expect(merged).toHaveLength(2);
    expect(merged[0].id).toBe('env-local-1');
    expect(merged[0].variables.find((v) => v.key === 'url')?.value).toBe('http://localhost:5000/v1');
    expect(merged[0].variables.find((v) => v.key === 'token')?.value).toBe('abc');
    expect(merged[1].id).toBe('new-env-2');
    expect(merged[1].name).toBe('dev');
  });
});
