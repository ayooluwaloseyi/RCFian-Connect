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

export async function upsertAdminUser(uid: string, email: string, role: 'admin' | 'member') {
  try {
    const [row] = await db
      .insert(adminUsers)
      .values({ uid, email, role, lastSeenAt: new Date() })
      .onConflictDoUpdate({
        target: adminUsers.uid,
        set: { email, role, lastSeenAt: new Date() },
      })
      .returning();
    return row;
  } catch (error) {
    throw sanitizeDbError('upsertAdminUser', error);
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

    return {
      auditLogsCount: Number(auditTotal?.value ?? 0),
      openCasesCount: Number(openCases?.value ?? 0),
      resolvedCasesCount: Number(resolvedCases?.value ?? 0),
      memberNotesCount: Number(notesTotal?.value ?? 0),
      settingsCount: Number(settingsTotal?.value ?? 0),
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
