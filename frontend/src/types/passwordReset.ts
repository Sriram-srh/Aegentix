export type PasswordResetStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'COMPLETED'
  | 'EXPIRED';

export interface PasswordResetRequestOut {
  id: number;
  user_id: number;
  username: string;
  user_role: string;
  status: PasswordResetStatus;
  reason: string | null;
  created_at: string;
  reviewed_by: number | null;
  reviewed_by_username: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  token_expires_at: string | null;
  token_used_at: string | null;
}

export interface ApprovePasswordResetResponse {
  request: PasswordResetRequestOut;
  reset_token: string;
  reset_path: string;
  expires_at: string;
}

export interface NotificationOut {
  id: number;
  type: string;
  title: string;
  message: string;
  link: string | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface NotificationListResponse {
  items: NotificationOut[];
  unread_count: number;
}
