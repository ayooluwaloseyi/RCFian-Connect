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

export async function recordAdminAuditEvent(payload: {
  action:
    | 'verification_approved'
    | 'verification_rejected'
    | 'news_published'
    | 'news_deleted'
    | 'post_deleted'
    | 'comment_deleted'
    | 'message_deleted';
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

export interface AdminOverview {
  auditLogsCount: number;
  openCasesCount: number;
  resolvedCasesCount: number;
  memberNotesCount: number;
  settingsCount: number;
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
