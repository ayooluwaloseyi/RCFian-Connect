import { count, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  adminAuditLogs,
  adminMemberNotes,
  adminUsers,
  moderationCases,
  platformSettings,
} from './schema.ts';

function sanitizeDbError(label: string, error: unknown): Error {
  console.error(`Database error (${label}):`, error);
  return new Error('Database request failed. Please try again later.', { cause: error });
}

export type StoredAdminRole = 'super_admin' | 'admin' | 'moderator' | 'member';

export function parsePermissionsJson(raw?: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export async function getAdminUserByUid(uid: string) {
  try {
    const [row] = await db
      .select()
      .from(adminUsers)
      .where(eq(adminUsers.uid, uid))
      .limit(1);
    return row ?? null;
  } catch (error) {
    throw sanitizeDbError('getAdminUserByUid', error);
  }
}

export async function listAdminUsers() {
  try {
    const rows = await db
      .select()
      .from(adminUsers)
      .orderBy(desc(adminUsers.lastSeenAt))
      .limit(150);
    return rows.map((row) => ({
      ...row,
      permissions: parsePermissionsJson(row.permissions),
    }));
  } catch (error) {
    throw sanitizeDbError('listAdminUsers', error);
  }
}

export async function upsertAdminUser(
  uid: string,
  email: string,
  role: StoredAdminRole,
  options?: { displayName?: string; permissions?: string[]; updatedByEmail?: string },
) {
  try {
    const existing = await getAdminUserByUid(uid);
    const nextPermissions = options?.permissions
      ? JSON.stringify(Array.from(new Set(options.permissions)))
      : existing?.permissions ?? '[]';
    const nextRole: StoredAdminRole =
      existing && existing.role === 'super_admin' ? 'super_admin' : role;
    const [row] = await db
      .insert(adminUsers)
      .values({
        uid: uid.slice(0, 128),
        email: email.slice(0, 180),
        displayName: options?.displayName ? options.displayName.slice(0, 120) : null,
        role: nextRole,
        permissions: nextPermissions,
        updatedByEmail: options?.updatedByEmail ? options.updatedByEmail.slice(0, 180) : null,
        lastSeenAt: new Date(),
      })
      .onConflictDoUpdate({
        target: adminUsers.uid,
        set: {
          email: email.slice(0, 180),
          ...(options?.displayName !== undefined
            ? { displayName: options.displayName ? options.displayName.slice(0, 120) : null }
            : {}),
          role: nextRole,
          ...(options?.permissions !== undefined ? { permissions: nextPermissions } : {}),
          ...(options?.updatedByEmail !== undefined
            ? { updatedByEmail: options.updatedByEmail.slice(0, 180) }
            : {}),
          lastSeenAt: new Date(),
        },
      })
      .returning();
    return {
      ...row,
      permissions: parsePermissionsJson(row.permissions),
    };
  } catch (error) {
    throw sanitizeDbError('upsertAdminUser', error);
  }
}

export async function upsertAdminRole(input: {
  uid: string;
  email: string;
  displayName?: string;
  role: StoredAdminRole;
  permissions: string[];
  updatedByEmail: string;
}) {
  return upsertAdminUser(input.uid, input.email, input.role, {
    displayName: input.displayName,
    permissions: input.permissions,
    updatedByEmail: input.updatedByEmail,
  });
}

export async function deleteAdminRole(uid: string) {
  try {
    const [row] = await db
      .delete(adminUsers)
      .where(eq(adminUsers.uid, uid))
      .returning();
    return row ?? null;
  } catch (error) {
    throw sanitizeDbError('deleteAdminRole', error);
  }
}

export async function getAdminOverview() {
  try {
    const [auditTotal] = await db.select({ value: count() }).from(adminAuditLogs);
    const [openCases] = await db
      .select({ value: count() })
      .from(moderationCases)
      .where(eq(moderationCases.status, 'open'));
    const [resolvedCases] = await db
      .select({ value: count() })
      .from(moderationCases)
      .where(eq(moderationCases.status, 'resolved'));
    const [notesTotal] = await db.select({ value: count() }).from(adminMemberNotes);
    const [settingsTotal] = await db.select({ value: count() }).from(platformSettings);
    const [adminsTotal] = await db.select({ value: count() }).from(adminUsers);

    return {
      auditLogsCount: Number(auditTotal?.value ?? 0),
      openCasesCount: Number(openCases?.value ?? 0),
      resolvedCasesCount: Number(resolvedCases?.value ?? 0),
      memberNotesCount: Number(notesTotal?.value ?? 0),
      settingsCount: Number(settingsTotal?.value ?? 0),
      adminUsersCount: Number(adminsTotal?.value ?? 0),
    };
  } catch (error) {
    throw sanitizeDbError('getAdminOverview', error);
  }
}

export async function listAuditLogs(limitCount = 60) {
  try {
    const safeLimit = Math.min(Math.max(limitCount, 1), 150);
    return await db
      .select()
      .from(adminAuditLogs)
      .orderBy(desc(adminAuditLogs.createdAt))
      .limit(safeLimit);
  } catch (error) {
    throw sanitizeDbError('listAuditLogs', error);
  }
}

export async function createAuditLog(input: {
  actorUid: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  targetLabel?: string;
  details?: string;
}) {
  try {
    const [row] = await db
      .insert(adminAuditLogs)
      .values({
        actorUid: input.actorUid.slice(0, 128),
        actorEmail: input.actorEmail.slice(0, 180),
        action: input.action.slice(0, 80),
        targetType: input.targetType.slice(0, 60),
        targetId: input.targetId.slice(0, 160),
        targetLabel: input.targetLabel ? input.targetLabel.slice(0, 180) : null,
        details: input.details ? input.details.slice(0, 800) : null,
      })
      .returning();
    return row;
  } catch (error) {
    throw sanitizeDbError('createAuditLog', error);
  }
}

export async function listModerationCases(status?: string) {
  try {
    if (status && ['open', 'investigating', 'resolved', 'dismissed'].includes(status)) {
      return await db
        .select()
        .from(moderationCases)
        .where(eq(moderationCases.status, status))
        .orderBy(desc(moderationCases.updatedAt))
        .limit(100);
    }
    return await db
      .select()
      .from(moderationCases)
      .orderBy(desc(moderationCases.updatedAt))
      .limit(100);
  } catch (error) {
    throw sanitizeDbError('listModerationCases', error);
  }
}

export async function upsertModerationCaseFromReport(input: {
  reportRefId: string;
  messageCollection: string;
  roomOrThreadId: string;
  messagePreview: string;
  reason: string;
}) {
  try {
    const [row] = await db
      .insert(moderationCases)
      .values({
        reportRefId: input.reportRefId.slice(0, 128),
        messageCollection: input.messageCollection.slice(0, 40),
        roomOrThreadId: input.roomOrThreadId.slice(0, 260),
        messagePreview: input.messagePreview.slice(0, 320),
        reason: input.reason.slice(0, 300),
        status: 'open',
        updatedAt: new Date(),
      })
      .onConflictDoNothing({ target: moderationCases.reportRefId })
      .returning();
    return row ?? null;
  } catch (error) {
    throw sanitizeDbError('upsertModerationCaseFromReport', error);
  }
}

export async function updateModerationCase(input: {
  id: number;
  status: string;
  resolutionNote?: string;
  resolvedByEmail: string;
}) {
  try {
    const [row] = await db
      .update(moderationCases)
      .set({
        status: input.status,
        resolutionNote: input.resolutionNote ? input.resolutionNote.slice(0, 600) : null,
        resolvedByEmail: input.resolvedByEmail.slice(0, 180),
        updatedAt: new Date(),
      })
      .where(eq(moderationCases.id, input.id))
      .returning();
    return row ?? null;
  } catch (error) {
    throw sanitizeDbError('updateModerationCase', error);
  }
}

export async function deleteModerationCase(id: number) {
  try {
    const [row] = await db
      .delete(moderationCases)
      .where(eq(moderationCases.id, id))
      .returning();
    return row ?? null;
  } catch (error) {
    throw sanitizeDbError('deleteModerationCase', error);
  }
}

export async function listMemberNotes(memberUid?: string) {
  try {
    if (memberUid) {
      return await db
        .select()
        .from(adminMemberNotes)
        .where(eq(adminMemberNotes.memberUid, memberUid))
        .orderBy(desc(adminMemberNotes.createdAt))
        .limit(50);
    }
    return await db
      .select()
      .from(adminMemberNotes)
      .orderBy(desc(adminMemberNotes.createdAt))
      .limit(80);
  } catch (error) {
    throw sanitizeDbError('listMemberNotes', error);
  }
}

export async function createMemberNote(input: {
  memberUid: string;
  memberName: string;
  note: string;
  authorEmail: string;
}) {
  try {
    const [row] = await db
      .insert(adminMemberNotes)
      .values({
        memberUid: input.memberUid.slice(0, 128),
        memberName: input.memberName.slice(0, 120),
        note: input.note.slice(0, 1000),
        authorEmail: input.authorEmail.slice(0, 180),
      })
      .returning();
    return row;
  } catch (error) {
    throw sanitizeDbError('createMemberNote', error);
  }
}

export async function deleteMemberNote(id: number) {
  try {
    const [row] = await db
      .delete(adminMemberNotes)
      .where(eq(adminMemberNotes.id, id))
      .returning();
    return row ?? null;
  } catch (error) {
    throw sanitizeDbError('deleteMemberNote', error);
  }
}

export async function listPlatformSettings() {
  try {
    return await db.select().from(platformSettings).orderBy(platformSettings.key);
  } catch (error) {
    throw sanitizeDbError('listPlatformSettings', error);
  }
}

export async function getPlatformSetting(key: string) {
  try {
    const [row] = await db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, key))
      .limit(1);
    return row ?? null;
  } catch (error) {
    throw sanitizeDbError('getPlatformSetting', error);
  }
}

export async function upsertPlatformSetting(key: string, value: string, updatedByEmail: string) {
  try {
    const [row] = await db
      .insert(platformSettings)
      .values({
        key: key.slice(0, 80),
        value: value.slice(0, 1000),
        updatedByEmail: updatedByEmail.slice(0, 180),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: {
          value: value.slice(0, 1000),
          updatedByEmail: updatedByEmail.slice(0, 180),
          updatedAt: new Date(),
        },
      })
      .returning();
    return row;
  } catch (error) {
    throw sanitizeDbError('upsertPlatformSetting', error);
  }
}
