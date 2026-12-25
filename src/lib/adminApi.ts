import type { AdminPermission, AdminRole } from '../types';
import { auth } from './firebase';

export async function adminFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in required for admin backend requests.');
  }
  const token = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}

export type AuditActionType =
  | 'verification_approved'
  | 'verification_rejected'
  | 'news_published'
  | 'news_deleted'
  | 'post_deleted'
  | 'comment_deleted'
  | 'message_deleted'
  | 'privilege_updated'
  | 'privilege_revoked'
  | 'forum_board_created'
  | 'forum_board_updated'
  | 'forum_board_deleted'
  | 'chat_room_created'
  | 'chat_room_updated'
  | 'chat_room_deleted';

export async function recordAdminAuditEvent(payload: {
  action: AuditActionType;
  targetType: string;
  targetId: string;
  targetLabel?: string;
  details?: string;
}): Promise<void> {
  try {
    await adminFetch('/api/admin/audit-logs', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  } catch {
    // Non-blocking audit hook so real-time Firestore actions complete smoothly
  }
}

export const PERMISSION_CATALOG: {
  key: AdminPermission;
  label: string;
  description: string;
}[] = [
  {
    key: 'create_forums',
    label: 'Create Forums',
    description: 'Create, lock, edit, and delete forum boards.',
  },
  {
    key: 'create_rooms',
    label: 'Create Chat Rooms',
    description: 'Create constituency rooms and control access scope.',
  },
  {
    key: 'moderate_content',
    label: 'Moderate Content',
    description: 'Review reports, resolve cases, and remove messages/posts.',
  },
  {
    key: 'publish_news',
    label: 'Publish News',
    description: 'Publish and delete official news briefings.',
  },
  {
    key: 'verify_voters',
    label: 'Verify Voters',
    description: 'Approve or reject member PVC verification submissions.',
  },
  {
    key: 'manage_settings',
    label: 'Manage Settings',
    description: 'Update banners, support contact, and platform toggles.',
  },
];

export interface AdminIdentity {
  uid: string;
  email: string;
  role: AdminRole;
  permissions: AdminPermission[];
  isSuperAdmin: boolean;
}

export interface AdminRoleRecord {
  id: number;
  uid: string;
  email: string;
  displayName: string | null;
  role: AdminRole;
  permissions: AdminPermission[];
  updatedByEmail: string | null;
  lastSeenAt: string;
}

export interface AdminOverview {
  auditLogsCount: number;
  openCasesCount: number;
  resolvedCasesCount: number;
  memberNotesCount: number;
  settingsCount: number;
  adminUsersCount: number;
}

export interface AdminAuditLog {
  id: number;
  actorUid: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  targetLabel: string | null;
  details: string | null;
  createdAt: string;
}

export interface ModerationCase {
  id: number;
  reportRefId: string | null;
  messageCollection: string;
  roomOrThreadId: string;
  messagePreview: string;
  reason: string;
  status: 'open' | 'investigating' | 'resolved' | 'dismissed';
  resolutionNote: string | null;
  resolvedByEmail: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminMemberNote {
  id: number;
  memberUid: string;
  memberName: string;
  note: string;
  authorEmail: string;
  createdAt: string;
}
