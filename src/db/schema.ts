import { pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const adminUsers = pgTable('admin_users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  role: text('role').notNull().default('member'),
  permissions: text('permissions').notNull().default('[]'),
  updatedByEmail: text('updated_by_email'),
  lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
});

export const adminAuditLogs = pgTable('admin_audit_logs', {
  id: serial('id').primaryKey(),
  actorUid: text('actor_uid').notNull(),
  actorEmail: text('actor_email').notNull(),
  action: text('action').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id').notNull(),
  targetLabel: text('target_label'),
  details: text('details'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const moderationCases = pgTable('moderation_cases', {
  id: serial('id').primaryKey(),
  reportRefId: text('report_ref_id').unique(),
  messageCollection: text('message_collection').notNull(),
  roomOrThreadId: text('room_or_thread_id').notNull(),
  messagePreview: text('message_preview').notNull(),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('open'),
  resolutionNote: text('resolution_note'),
  resolvedByEmail: text('resolved_by_email'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const adminMemberNotes = pgTable('admin_member_notes', {
  id: serial('id').primaryKey(),
  memberUid: text('member_uid').notNull(),
  memberName: text('member_name').notNull(),
  note: text('note').notNull(),
  authorEmail: text('author_email').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const platformSettings = pgTable('platform_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedByEmail: text('updated_by_email').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});
