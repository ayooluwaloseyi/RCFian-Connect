import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  createAuditLog,
  createMemberNote,
  deleteMemberNote,
  deleteModerationCase,
  getAdminOverview,
  getPlatformSetting,
  listAuditLogs,
  listMemberNotes,
  listModerationCases,
  listPlatformSettings,
  updateModerationCase,
  upsertAdminUser,
  upsertModerationCaseFromReport,
  upsertPlatformSetting,
} from './src/db/adminQueries.ts';
import { requireAdmin, requireAuth, type AuthRequest } from './src/middleware/auth.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_SETTING_KEYS = new Set([
  'announcement_banner',
  'registration_open',
  'support_email',
  'moderation_notice',
]);

const ALLOWED_CASE_STATUSES = new Set(['open', 'investigating', 'resolved', 'dismissed']);

const ALLOWED_AUDIT_ACTIONS = new Set([
  'verification_approved',
  'verification_rejected',
  'news_published',
  'news_deleted',
  'post_deleted',
  'comment_deleted',
  'message_deleted',
  'case_updated',
  'case_deleted',
  'member_note_added',
  'member_note_deleted',
  'setting_updated',
]);

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '512kb' }));

  // Sync verified admin identity atomically on protected admin calls
  app.use('/api/admin', requireAuth, requireAdmin, async (req: AuthRequest, res, next) => {
    try {
      await upsertAdminUser(req.user!.uid, req.user!.email ?? '', 'admin');
      next();
    } catch (error) {
      console.error('Admin user sync failed:', error);
      res.status(500).json({ error: 'Admin backend temporarily unavailable.' });
    }
  });

  // Public non-sensitive platform announcement & config
  app.get('/api/public/config', async (_req, res) => {
    try {
      const [banner, regOpen, supportEmail] = await Promise.all([
        getPlatformSetting('announcement_banner'),
        getPlatformSetting('registration_open'),
        getPlatformSetting('support_email'),
      ]);
      res.json({
        announcementBanner: banner?.value ?? '',
        registrationOpen: regOpen ? regOpen.value !== 'false' : true,
        supportEmail: supportEmail?.value ?? '',
      });
    } catch (error) {
      console.error('Failed to load public config:', error);
      res.status(500).json({ error: 'Unable to load platform configuration.' });
    }
  });

  app.get('/api/admin/overview', async (_req, res) => {
    try {
      const overview = await getAdminOverview();
      res.json(overview);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Database request failed.';
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/admin/audit-logs', async (req, res) => {
    try {
      const limitParam = Number(req.query.limit ?? 60);
      const rows = await listAuditLogs(Number.isFinite(limitParam) ? limitParam : 60);
      res.json({ logs: rows });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Database request failed.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/admin/audit-logs', async (req: AuthRequest, res) => {
    try {
      const action = typeof req.body?.action === 'string' ? req.body.action.trim() : '';
      const targetType = typeof req.body?.targetType === 'string' ? req.body.targetType.trim() : '';
      const targetId = typeof req.body?.targetId === 'string' ? req.body.targetId.trim() : '';
      const targetLabel = typeof req.body?.targetLabel === 'string' ? req.body.targetLabel.trim() : undefined;
      const details = typeof req.body?.details === 'string' ? req.body.details.trim() : undefined;

      if (!ALLOWED_AUDIT_ACTIONS.has(action) || !targetType || !targetId) {
        res.status(400).json({ error: 'Invalid audit log payload.' });
        return;
      }

      const log = await createAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email ?? '',
        action,
        targetType,
        targetId,
        targetLabel,
        details,
      });
      res.status(201).json({ log });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Database request failed.';
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/admin/cases', async (req, res) => {
    try {
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const rows = await listModerationCases(status);
      res.json({ cases: rows });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Database request failed.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/admin/cases/sync-report', async (req, res) => {
    try {
      const reportRefId = typeof req.body?.reportRefId === 'string' ? req.body.reportRefId.trim() : '';
      const messageCollection = typeof req.body?.messageCollection === 'string' ? req.body.messageCollection.trim() : '';
      const roomOrThreadId = typeof req.body?.roomOrThreadId === 'string' ? req.body.roomOrThreadId.trim() : '';
      const messagePreview = typeof req.body?.messagePreview === 'string' ? req.body.messagePreview.trim() : '';
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';

      if (
        !reportRefId ||
        !['chat_messages', 'direct_messages', 'manual'].includes(messageCollection) ||
        !roomOrThreadId ||
        !reason
      ) {
        res.status(400).json({ error: 'Invalid moderation case payload.' });
        return;
      }

      const created = await upsertModerationCaseFromReport({
        reportRefId,
        messageCollection,
        roomOrThreadId,
        messagePreview: messagePreview || '(No preview)',
        reason,
      });
      res.status(201).json({ created: Boolean(created), moderationCase: created });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Database request failed.';
      res.status(500).json({ error: msg });
    }
  });

  app.patch('/api/admin/cases/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const status = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
      const resolutionNote = typeof req.body?.resolutionNote === 'string' ? req.body.resolutionNote.trim() : undefined;

      if (!Number.isInteger(id) || id <= 0 || !ALLOWED_CASE_STATUSES.has(status)) {
        res.status(400).json({ error: 'Invalid moderation case update.' });
        return;
      }

      const updated = await updateModerationCase({
        id,
        status,
        resolutionNote,
        resolvedByEmail: req.user!.email ?? '',
      });
      if (!updated) {
        res.status(404).json({ error: 'Moderation case not found.' });
        return;
      }

      await createAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email ?? '',
        action: 'case_updated',
        targetType: 'report',
        targetId: String(id),
        targetLabel: updated.reason,
        details: `Status set to ${status}${resolutionNote ? ` — ${resolutionNote}` : ''}`,
      });

      res.json({ moderationCase: updated });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Database request failed.';
      res.status(500).json({ error: msg });
    }
  });

  app.delete('/api/admin/cases/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid case ID.' });
        return;
      }

      const deleted = await deleteModerationCase(id);
      if (!deleted) {
        res.status(404).json({ error: 'Moderation case not found.' });
        return;
      }

      await createAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email ?? '',
        action: 'case_deleted',
        targetType: 'report',
        targetId: String(id),
        targetLabel: deleted.reason,
      });

      res.json({ deletedId: id });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Database request failed.';
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/admin/member-notes', async (req, res) => {
    try {
      const memberUid = typeof req.query.memberUid === 'string' && req.query.memberUid.trim()
        ? req.query.memberUid.trim()
        : undefined;
      const rows = await listMemberNotes(memberUid);
      res.json({ notes: rows });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Database request failed.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/admin/member-notes', async (req: AuthRequest, res) => {
    try {
      const memberUid = typeof req.body?.memberUid === 'string' ? req.body.memberUid.trim() : '';
      const memberName = typeof req.body?.memberName === 'string' ? req.body.memberName.trim() : '';
      const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';

      if (!memberUid || !memberName || note.length < 3) {
        res.status(400).json({ error: 'Provide member UID, name, and a note (at least 3 characters).' });
        return;
      }

      const created = await createMemberNote({
        memberUid,
        memberName,
        note,
        authorEmail: req.user!.email ?? '',
      });

      await createAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email ?? '',
        action: 'member_note_added',
        targetType: 'user',
        targetId: memberUid,
        targetLabel: memberName,
        details: note.slice(0, 180),
      });

      res.status(201).json({ note: created });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Database request failed.';
      res.status(500).json({ error: msg });
    }
  });

  app.delete('/api/admin/member-notes/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid note ID.' });
        return;
      }

      const deleted = await deleteMemberNote(id);
      if (!deleted) {
        res.status(404).json({ error: 'Note not found.' });
        return;
      }

      await createAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email ?? '',
        action: 'member_note_deleted',
        targetType: 'user',
        targetId: deleted.memberUid,
        targetLabel: deleted.memberName,
      });

      res.json({ deletedId: id });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Database request failed.';
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/admin/settings', async (_req, res) => {
    try {
      const rows = await listPlatformSettings();
      const map: Record<string, string> = {};
      for (const row of rows) {
        map[row.key] = row.value;
      }
      res.json({ settings: map, rows });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Database request failed.';
      res.status(500).json({ error: msg });
    }
  });

  app.put('/api/admin/settings', async (req: AuthRequest, res) => {
    try {
      const key = typeof req.body?.key === 'string' ? req.body.key.trim() : '';
      const value = typeof req.body?.value === 'string' ? req.body.value.trim() : '';

      if (!ALLOWED_SETTING_KEYS.has(key)) {
        res.status(400).json({ error: 'Unknown platform setting key.' });
        return;
      }

      const updated = await upsertPlatformSetting(key, value, req.user!.email ?? '');

      await createAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email ?? '',
        action: 'setting_updated',
        targetType: 'setting',
        targetId: key,
        targetLabel: key,
        details: value ? `Updated to "${value.slice(0, 120)}"` : 'Cleared value',
      });

      res.json({ setting: updated });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Database request failed.';
      res.status(500).json({ error: msg });
    }
  });

  // Frontend middleware / static serving
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output missing.');
      }
    });
  }

  const port = Number(process.env.PORT ?? 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`RCFian Connect server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
