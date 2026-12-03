import { ApiFolder, ApiRequestItem, Environment } from '../types/request';
import { generateUUID } from './uuid';

export type ConflictResolution = 'skip' | 'duplicate' | 'replace';

export interface ImportConflictItem {
  importedRequest: ApiRequestItem;
  existingRequest: ApiRequestItem;
  folderPath: string;
}

export interface ImportTargetLike {
  type: 'root' | 'existing_folder' | 'new_folder';
  folderId?: string;
  newFolderName?: string;
}

function buildFolderPath(folderId: string, allFolders: ApiFolder[]): string {
  if (!folderId) return 'Root';
  const map = new Map(allFolders.map((f) => [f.id, f]));
  const parts: string[] = [];
  const visited = new Set<string>();
  let currId: string | undefined = folderId;
  while (currId && !visited.has(currId)) {
    visited.add(currId);
    const f = map.get(currId);
    if (!f) break;
    parts.unshift(f.name);
    currId = f.parentId || (f as any).parent_id || undefined;
  }
  return parts.length > 0 ? parts.join(' / ') : 'Root';
}

/**
 * Resolves imported folders against existing folders at the chosen destination,
 * and detects request conflicts (same folder, same name, same method).
 */
export function resolveImportTargets(params: {
  importedFolders: ApiFolder[];
  importedRequests: ApiRequestItem[];
  existingFolders: ApiFolder[];
  existingRequests: ApiRequestItem[];
  projectId: string;
  collectionName?: string;
  targetOption?: ImportTargetLike;
}): {
  foldersToCreate: ApiFolder[];
  nonConflictingRequests: ApiRequestItem[];
  conflicts: ImportConflictItem[];
} {
  const {
    importedFolders,
    importedRequests,
    existingFolders,
    existingRequests,
    projectId,
    collectionName,
    targetOption,
  } = params;

  if (targetOption?.type === 'new_folder') {
    const folderName = targetOption.newFolderName?.trim() || collectionName || 'Imported Collection';
    const newFolderId = generateUUID();
    const wrapperFolder: ApiFolder = {
      id: newFolderId,
      name: folderName,
      project_id: projectId,
      sort: existingFolders.length,
    };

    const remappedFolders = importedFolders.map((f) => {
      const pid = f.parentId || (f as any).parent_id;
      if (!pid) {
        return { ...f, parentId: newFolderId, parent_id: newFolderId };
      }
      return f;
    });

    const remappedRequests = importedRequests.map((r) => {
      const fid = r.folderId || (r as any).folder_id;
      if (!fid) {
        return { ...r, folderId: newFolderId, folder_id: newFolderId };
      }
      return r;
    });

    return {
      foldersToCreate: [wrapperFolder, ...remappedFolders],
      nonConflictingRequests: remappedRequests,
      conflicts: [],
    };
  }

  const baseParentId =
    targetOption?.type === 'existing_folder' && targetOption.folderId ? targetOption.folderId : '';

  const folderIdMap = new Map<string, string>();
  const foldersToCreate: ApiFolder[] = [];
  const combinedFolders: ApiFolder[] = [...existingFolders];

  // Process folders top-down so parent mappings are resolved before children
  const remaining = [...importedFolders];
  let safetyCounter = remaining.length + 1;
  while (remaining.length > 0 && safetyCounter > 0) {
    safetyCounter--;
    const nextBatch: ApiFolder[] = [];
    let progressed = false;

    for (const f of remaining) {
      const oldParentId = f.parentId || (f as any).parent_id || '';
      const parentInImport = oldParentId && importedFolders.some((imp) => imp.id === oldParentId);
      if (parentInImport && !folderIdMap.has(oldParentId)) {
        nextBatch.push(f);
        continue;
      }

      progressed = true;
      const resolvedParentId = parentInImport ? folderIdMap.get(oldParentId)! : baseParentId;
      const normalizedName = f.name.trim().toLowerCase();

      const matchingExisting = combinedFolders.find(
        (ef) =>
          (ef.parentId || (ef as any).parent_id || '') === resolvedParentId &&
          ef.name.trim().toLowerCase() === normalizedName
      );

      if (matchingExisting) {
        folderIdMap.set(f.id, matchingExisting.id);
      } else {
        folderIdMap.set(f.id, f.id);
        const newFolder: ApiFolder = {
          ...f,
          parentId: resolvedParentId || undefined,
          parent_id: resolvedParentId,
        };
        foldersToCreate.push(newFolder);
        combinedFolders.push(newFolder);
      }
    }

    remaining.length = 0;
    remaining.push(...nextBatch);
    if (!progressed && remaining.length > 0) {
      // Break cycles or orphan parents by placing them under baseParentId
      for (const f of remaining) {
        folderIdMap.set(f.id, f.id);
        foldersToCreate.push({
          ...f,
          parentId: baseParentId || undefined,
          parent_id: baseParentId,
        });
      }
      break;
    }
  }

  const nonConflictingRequests: ApiRequestItem[] = [];
  const conflicts: ImportConflictItem[] = [];

  for (const r of importedRequests) {
    const oldFolderId = r.folderId || (r as any).folder_id || '';
    const resolvedFolderId = oldFolderId ? (folderIdMap.get(oldFolderId) ?? baseParentId) : baseParentId;

    const remappedReq: ApiRequestItem = {
      ...r,
      folderId: resolvedFolderId || undefined,
      folder_id: resolvedFolderId,
    };

    const normalizedName = r.name.trim().toLowerCase();
    const matchingExisting = existingRequests.find(
      (er) =>
        (er.folderId || (er as any).folder_id || '') === resolvedFolderId &&
        er.name.trim().toLowerCase() === normalizedName &&
        er.method === r.method
    );

    if (matchingExisting) {
      conflicts.push({
        importedRequest: remappedReq,
        existingRequest: matchingExisting,
        folderPath: buildFolderPath(resolvedFolderId, combinedFolders),
      });
    } else {
      nonConflictingRequests.push(remappedReq);
    }
  }

  return {
    foldersToCreate,
    nonConflictingRequests,
    conflicts,
  };
}

/**
 * Applies user conflict decisions (skip, duplicate, replace) to produce the final list of requests to upsert.
 */
export function applyConflictResolutions(
  nonConflictingRequests: ApiRequestItem[],
  conflicts: ImportConflictItem[],
  decisions: ConflictResolution[]
): ApiRequestItem[] {
  const result = [...nonConflictingRequests];

  conflicts.forEach((conflict, index) => {
    const decision = decisions[index] || 'skip';
    if (decision === 'skip') {
      return;
    }
    if (decision === 'duplicate') {
      result.push(conflict.importedRequest);
      return;
    }
    if (decision === 'replace') {
      result.push({
        ...conflict.importedRequest,
        id: conflict.existingRequest.id,
        sort: conflict.existingRequest.sort ?? conflict.importedRequest.sort,
      });
    }
  });

  return result;
}

/**
 * Merges imported environments with existing environments by name (case-insensitive)
 * so re-importing does not create duplicate environments.
 */
export function mergeImportedEnvironments(
  existingEnvironments: Environment[],
  importedEnvironments: Environment[],
  projectId: string
): Environment[] {
  const merged: Environment[] = [];

  for (const imp of importedEnvironments) {
    const existing = existingEnvironments.find(
      (e) => e.name.trim().toLowerCase() === imp.name.trim().toLowerCase()
    );
    if (!existing) {
      merged.push({ ...imp, project_id: projectId });
    } else {
      const varMap = new Map(
        existing.variables.map((v) => [v.key.trim().toLowerCase(), { ...v }])
      );
      for (const impVar of imp.variables || []) {
        const keyNorm = impVar.key.trim().toLowerCase();
        const prevVar = varMap.get(keyNorm);
        if (prevVar) {
          varMap.set(keyNorm, { ...prevVar, value: impVar.value, enabled: impVar.enabled });
        } else {
          varMap.set(keyNorm, { ...impVar });
        }
      }
      merged.push({
        ...existing,
        project_id: projectId,
        color: imp.color || existing.color,
        variables: Array.from(varMap.values()),
      });
    }
  }

  return merged;
}
