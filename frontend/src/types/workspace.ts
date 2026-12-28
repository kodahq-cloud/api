export interface LocalWorkspace {
  id: string;
  name: string;
  type?: string;
  seats?: number;
  current_period_start?: string | null;
  subscription_end_at?: string | null;
  status: string;
  role?: string;
  dek_encrypted?: string;
  invite_key?: string;
  created_at?: string;
  updated_at?: string;
}

export interface LocalProject {
  id: string;
  workspace_id: string;
  name: string;
  description?: string;
  role?: string;
  status: string;
  created_at?: string;
  updated_at?: string;
}

export interface WorkspaceProps {
  user: any;
  onLogout: () => void;
  onUserUpdated?: (updatedUser: any) => void;
  updateInfo?: { has_update?: boolean; latest_version?: string } | null;
  isUpdateModalOpen?: boolean;
  onOpenUpdate?: () => void;
}
