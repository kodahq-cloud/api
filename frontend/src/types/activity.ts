export type ActivityEntityType = 'request' | 'folder' | 'environment' | 'collection';
export type ActivityAction = 'created' | 'updated' | 'deleted' | 'imported';

export interface ActivityItemChange {
  op: 'added' | 'removed' | 'changed';
  key: string;
  old?: string;
  new?: string;
  old_enabled?: boolean;
  new_enabled?: boolean;
}

export interface ActivityChange {
  field: string;
  old?: string;
  new?: string;
  old_type?: string;
  new_type?: string;
  items?: ActivityItemChange[];
  diff?: string;
  truncated?: boolean;
}

export interface ActivityDetails {
  changes?: ActivityChange[];
  deleted_folders?: number;
  deleted_requests?: number;
  folders?: number;
  requests?: number;
}

/** One history entry as returned by GetProjectActivities (already decrypted). */
export interface ProjectActivityItem {
  id: string;
  project_id: string;
  workspace_id: string;
  entity_type: string;
  entity_id?: string;
  action: string;
  entity_name?: string;
  details?: string;
  actor_id?: string;
  actor_name?: string;
  occurred_at: string;
  synced_at?: string;
}
