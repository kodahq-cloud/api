import { create } from 'zustand';
import { toKaScript } from '../utils/scriptPrefix';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'QUERY' | 'DELETE' | 'HEAD' | 'OPTIONS';
export type RequestProtocol = 'rest' | 'graphql' | 'grpc' | 'websocket';

export interface KeyValuePair {
  id: string;
  key: string;
  value: string;
  description?: string;
  enabled: boolean;
}

export interface ApiRequestItem {
  id: string;
  name: string;
  protocol?: RequestProtocol;
  type?: string;
  method: HttpMethod;
  url: string;
  folderId?: string;
  folder_id?: string;
  sort?: number;
  params: KeyValuePair[];
  pathParams?: KeyValuePair[];
  headers: KeyValuePair[];
  authType?: 'none' | 'bearer' | 'basic' | 'apikey' | 'oauth2';
  authData?: Record<string, any>;
  auth?: any;
  bodyType?: 'none' | 'json' | 'form-data' | 'x-www-form-urlencoded' | 'raw' | 'binary' | 'graphql';
  bodyContent?: string;
  body?: any;
  preRequestScript?: string;
  testScript?: string;
  isDraft?: boolean;
}

export const getRequestComparableSnapshot = (req: ApiRequestItem): string => {
  return JSON.stringify({
    name: req.name || '',
    protocol: req.protocol || req.type || 'rest',
    method: req.method || 'GET',
    url: req.url || '',
    folderId: req.folderId || req.folder_id || '',
    params: (req.params || []).map((p) => ({ key: p.key || '', value: p.value || '', enabled: p.enabled ?? true })),
    pathParams: (req.pathParams || []).map((p) => ({ key: p.key || '', value: p.value || '', enabled: p.enabled ?? true, description: p.description || '' })),
    headers: (req.headers || []).map((h) => ({ key: h.key || '', value: h.value || '', enabled: h.enabled ?? true })),
    authType: req.authType || req.auth?.type || 'none',
    authData: req.authData || {},
    auth: req.auth || {},
    bodyType: req.bodyType || req.body?.type || 'none',
    bodyContent: req.bodyContent || req.body?.raw || req.body?.json || '',
    body: req.body || {},
    preRequestScript: toKaScript(req.preRequestScript),
    testScript: toKaScript(req.testScript),
  });
};

interface RequestStoreState {
  // Pristine snapshots saved in SQLite: map of reqId -> JSON string
  pristineSnapshots: Record<string, string>;
  pristineEntities: Record<string, ApiRequestItem>;
  
  // Method to register or refresh pristine snapshot from database
  setPristineSnapshot: (reqId: string, req: ApiRequestItem) => void;
  setPristineSnapshots: (requests: ApiRequestItem[]) => void;
  
  // Method to check if a current request has actual changes compared to pristine state
  isRequestDirty: (req: ApiRequestItem) => boolean;

  // Retrieve original pristine entity for reverting
  getPristineRequest: (reqId: string) => ApiRequestItem | undefined;
  
  // Clean pristine record when deleted
  removePristineSnapshot: (reqId: string) => void;

  // Single untouched tab ID tracking in Zustand store
  untouchedTabId: string | null;
  setUntouchedTab: (tabId: string | null) => void;
  clearUntouchedTab: (tabId?: string) => void;

  // Entity highlight and navigation requested from Chat or other components
  requestedEntityTarget: { id: string; type: 'request' | 'folder'; timestamp: number } | null;
  requestEntityFocus: (id: string, type: 'request' | 'folder') => void;
  clearEntityFocus: () => void;
}

export const useRequestStore = create<RequestStoreState>((set, get) => ({
  pristineSnapshots: {},
  pristineEntities: {},
  untouchedTabId: null,
  requestedEntityTarget: null,

  requestEntityFocus: (id: string, type: 'request' | 'folder') => {
    set({ requestedEntityTarget: { id, type, timestamp: Date.now() } });
  },

  clearEntityFocus: () => {
    set({ requestedEntityTarget: null });
  },

  setPristineSnapshot: (reqId: string, req: ApiRequestItem) => {
    const snapshot = getRequestComparableSnapshot(req);
    set((state) => ({
      pristineSnapshots: {
        ...state.pristineSnapshots,
        [reqId]: snapshot,
      },
      pristineEntities: {
        ...state.pristineEntities,
        [reqId]: JSON.parse(JSON.stringify(req)),
      },
    }));
  },

  setPristineSnapshots: (requests: ApiRequestItem[]) => {
    const snapshots: Record<string, string> = {};
    const entities: Record<string, ApiRequestItem> = {};
    requests.forEach((r) => {
      snapshots[r.id] = getRequestComparableSnapshot(r);
      entities[r.id] = JSON.parse(JSON.stringify(r));
    });
    set({ pristineSnapshots: snapshots, pristineEntities: entities });
  },

  isRequestDirty: (req: ApiRequestItem) => {
    if (!req || !req.id) return false;
    const pristine = get().pristineSnapshots[req.id];
    // If not yet recorded as pristine, compare against initial state or consider pristine if never edited
    if (!pristine) return false;
    const current = getRequestComparableSnapshot(req);
    return current !== pristine;
  },

  getPristineRequest: (reqId: string) => {
    const entity = get().pristineEntities[reqId];
    return entity ? JSON.parse(JSON.stringify(entity)) : undefined;
  },

  removePristineSnapshot: (reqId: string) => {
    set((state) => {
      const nextSnaps = { ...state.pristineSnapshots };
      delete nextSnaps[reqId];
      const nextEntities = { ...state.pristineEntities };
      delete nextEntities[reqId];
      return { pristineSnapshots: nextSnaps, pristineEntities: nextEntities };
    });
  },

  setUntouchedTab: (tabId: string | null) => {
    set({ untouchedTabId: tabId });
  },

  clearUntouchedTab: (tabId?: string) => {
    set((state) => {
      if (!tabId || state.untouchedTabId === tabId) {
        return { untouchedTabId: null };
      }
      return state;
    });
  },
}));

