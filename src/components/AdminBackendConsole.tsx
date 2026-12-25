import React, { useCallback, useEffect, useState } from 'react';
import { collection, getDocs, limit, query } from 'firebase/firestore';
import {
  AlertCircle,
  ClipboardList,
  Database,
  Flag,
  Loader2,
  NotebookPen,
  RefreshCw,
  Save,
  Settings,
  Trash2,
} from 'lucide-react';
import {
  adminFetch,
  type AdminAuditLog,
  type AdminMemberNote,
  type AdminOverview,
  type ModerationCase,
} from '../lib/adminApi';
import { formatRelativeTime } from '../lib/constants';
import { db } from '../lib/firebase';

type BackendTab = 'overview' | 'cases' | 'audit' | 'notes' | 'settings';

interface AdminBackendConsoleProps {
  adminEmail: string;
}

const CASE_STATUS_OPTIONS: ModerationCase['status'][] = [
  'open',
  'investigating',
  'resolved',
  'dismissed',
];

const CASE_STATUS_STYLES: Record<ModerationCase['status'], string> = {
  open: 'bg-red-50 text-red-700 border-red-200',
  investigating: 'bg-amber-50 text-amber-800 border-amber-200',
  resolved: 'bg-[#e7f4ee] text-[#006b40] border-[#b7dfcb]',
  dismissed: 'bg-slate-100 text-slate-700 border-slate-200',
};

export function AdminBackendConsole({ adminEmail }: AdminBackendConsoleProps) {
  const [tab, setTab] = useState<BackendTab>('overview');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [notice, setNotice] = useState('');

  // Overview
  const [overview, setOverview] = useState<AdminOverview | null>(null);

  // Audit logs
  const [logs, setLogs] = useState<AdminAuditLog[]>([]);

  // Moderation cases
  const [cases, setCases] = useState<ModerationCase[]>([]);
  const [caseFilter, setCaseFilter] = useState<'all' | ModerationCase['status']>('all');
  const [syncingReports, setSyncingReports] = useState(false);
  const [caseBusyId, setCaseBusyId] = useState<number | null>(null);
  const [resolutionDrafts, setResolutionDrafts] = useState<Record<number, string>>({});

  // Member notes
  const [notes, setNotes] = useState<AdminMemberNote[]>([]);
  const [noteUid, setNoteUid] = useState('');
  const [noteName, setNoteName] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  // Settings
  const [settingsForm, setSettingsForm] = useState({
    announcement_banner: '',
    registration_open: 'true',
    support_email: '',
    moderation_notice: '',
  });
  const [savingSettingKey, setSavingSettingKey] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [ovRes, logRes, caseRes, noteRes, setRes] = await Promise.all([
        adminFetch('/api/admin/overview'),
        adminFetch('/api/admin/audit-logs?limit=60'),
        adminFetch('/api/admin/cases'),
        adminFetch('/api/admin/member-notes'),
        adminFetch('/api/admin/settings'),
      ]);

      if (!ovRes.ok) {
        const body = await ovRes.json().catch(() => ({}));
        throw new Error(body.error || `Admin API returned ${ovRes.status}`);
      }

      const [ovData, logData, caseData, noteData, setData] = await Promise.all([
        ovRes.json(),
        logRes.json(),
        caseRes.json(),
        noteRes.json(),
        setRes.json(),
      ]);

      setOverview(ovData);
      setLogs(Array.isArray(logData.logs) ? logData.logs : []);
      setCases(Array.isArray(caseData.cases) ? caseData.cases : []);
      setNotes(Array.isArray(noteData.notes) ? noteData.notes : []);

      const map = setData?.settings || {};
      setSettingsForm({
        announcement_banner: String(map.announcement_banner || ''),
        registration_open: map.registration_open === 'false' ? 'false' : 'true',
        support_email: String(map.support_email || ''),
        moderation_notice: String(map.moderation_notice || ''),
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to reach admin backend API.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleSyncReports() {
    setSyncingReports(true);
    setErrorMsg('');
    setNotice('');
    try {
      const snap = await getDocs(query(collection(db, 'message_reports'), limit(50)));
      let added = 0;
      for (const d of snap.docs) {
        const data = d.data();
        const res = await adminFetch('/api/admin/cases/sync-report', {
          method: 'POST',
          body: JSON.stringify({
            reportRefId: String(data.id || d.id),
            messageCollection: String(data.messageCollection || 'chat_messages'),
            roomOrThreadId: String(data.roomOrThreadId || 'general'),
            messagePreview: String(data.messagePreview || ''),
            reason: String(data.reason || 'Reported message'),
          }),
        });
        if (res.ok) {
          const json = await res.json();
          if (json.created) added += 1;
        }
      }
      await loadAll();
      setNotice(
        added > 0
          ? `Imported ${added} new moderation case${added === 1 ? '' : 's'} from reports.`
          : 'All current member reports are already synced.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to sync reports.');
    } finally {
      setSyncingReports(false);
    }
  }

  async function handleUpdateCase(caseId: number, status: ModerationCase['status']) {
    setCaseBusyId(caseId);
    setErrorMsg('');
    setNotice('');
    try {
      const res = await adminFetch(`/api/admin/cases/${caseId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          resolutionNote: resolutionDrafts[caseId] || undefined,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Could not update case.');
      }
      await loadAll();
      setNotice(`Case #${caseId} marked as ${status}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update case.');
    } finally {
      setCaseBusyId(null);
    }
  }

  async function handleDeleteCase(caseId: number) {
    setCaseBusyId(caseId);
    setErrorMsg('');
    try {
      const res = await adminFetch(`/api/admin/cases/${caseId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Could not delete case.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not delete case.');
    } finally {
      setCaseBusyId(null);
    }
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!noteUid.trim() || !noteName.trim() || noteBody.trim().length < 3) {
      setErrorMsg('Enter member UID, full name, and a note (at least 3 characters).');
      return;
    }
    setSavingNote(true);
    setErrorMsg('');
    setNotice('');
    try {
      const res = await adminFetch('/api/admin/member-notes', {
        method: 'POST',
        body: JSON.stringify({
          memberUid: noteUid.trim(),
          memberName: noteName.trim(),
          note: noteBody.trim(),
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Failed to save member note.');
      }
      setNoteUid('');
      setNoteName('');
      setNoteBody('');
      await loadAll();
      setNotice('Internal member note saved.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save member note.');
    } finally {
      setSavingNote(false);
    }
  }

  async function handleDeleteNote(id: number) {
    setErrorMsg('');
    try {
      const res = await adminFetch(`/api/admin/member-notes/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete note.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete note.');
    }
  }

  async function handleSaveSetting(key: keyof typeof settingsForm, value: string) {
    setSavingSettingKey(key);
    setErrorMsg('');
    setNotice('');
    try {
      const res = await adminFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ key, value }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Failed to update setting.');
      }
      await loadAll();
      setNotice(`Saved setting "${key}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update setting.');
    } finally {
      setSavingSettingKey(null);
    }
  }

  const visibleCases =
    caseFilter === 'all' ? cases : cases.filter((c) => c.status === caseFilter);

  const navItems: { id: BackendTab; label: string; Icon: typeof Database }[] = [
    { id: 'overview', label: 'Overview', Icon: Database },
    { id: 'cases', label: 'Moderation Cases', Icon: Flag },
    { id: 'audit', label: 'Audit Logs', Icon: ClipboardList },
    { id: 'notes', label: 'Member Notes', Icon: NotebookPen },
    { id: 'settings', label: 'Settings', Icon: Settings },
  ];

  return (
    <section className="bg-white border border-[#dfe6e2] rounded-2xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Database className="w-5 h-5 text-[#008751]" />
            <h2 className="font-display text-lg font-bold text-[#111d17]">
              Admin Backend Console
            </h2>
          </div>
          <p className="text-xs text-[#52635a] mt-1">
            Authenticated backend operations for <span className="font-mono-data">{adminEmail}</span>.
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={loadAll}
          className="min-h-[38px] px-3.5 rounded-xl border border-[#dfe6e2] text-xs font-semibold text-[#111d17] hover:bg-slate-50 inline-flex items-center justify-center gap-1.5 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#008751] ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {navItems.map(({ id, label, Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#008751] text-white'
                  : 'bg-[#f6f8f7] border border-[#dfe6e2] text-[#52635a] hover:text-[#111d17]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {notice && (
        <p className="text-xs font-semibold text-[#006b40] bg-[#e7f4ee] border border-[#b7dfcb] rounded-xl px-3.5 py-2.5">
          {notice}
        </p>
      )}

      {loading && !overview ? (
        <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#52635a]">
          <Loader2 className="w-4 h-4 animate-spin text-[#008751]" />
          Loading admin backend records...
        </div>
      ) : tab === 'overview' ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-xl bg-[#f6f8f7] border border-[#e7eeea]">
            <p className="text-xs font-medium text-[#52635a]">Open Cases</p>
            <p className="font-display text-2xl font-bold text-[#111d17] mt-1 tabular-nums">
              {overview?.openCasesCount ?? 0}
            </p>
          </div>
          <div className="p-4 rounded-xl bg-[#f6f8f7] border border-[#e7eeea]">
            <p className="text-xs font-medium text-[#52635a]">Resolved Cases</p>
            <p className="font-display text-2xl font-bold text-[#006b40] mt-1 tabular-nums">
              {overview?.resolvedCasesCount ?? 0}
            </p>
          </div>
          <div className="p-4 rounded-xl bg-[#f6f8f7] border border-[#e7eeea]">
            <p className="text-xs font-medium text-[#52635a]">Audit Entries</p>
            <p className="font-display text-2xl font-bold text-[#111d17] mt-1 tabular-nums">
              {overview?.auditLogsCount ?? 0}
            </p>
          </div>
          <div className="p-4 rounded-xl bg-[#f6f8f7] border border-[#e7eeea]">
            <p className="text-xs font-medium text-[#52635a]">Internal Notes</p>
            <p className="font-display text-2xl font-bold text-[#111d17] mt-1 tabular-nums">
              {overview?.memberNotesCount ?? 0}
            </p>
          </div>
        </div>
      ) : tab === 'cases' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['all', ...CASE_STATUS_OPTIONS] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setCaseFilter(status)}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold capitalize border transition-colors ${
                    caseFilter === status
                      ? 'bg-[#111d17] border-[#111d17] text-white'
                      : 'bg-white border-[#dfe6e2] text-[#52635a] hover:text-[#111d17]'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={syncingReports}
              onClick={handleSyncReports}
              className="min-h-[38px] px-3.5 rounded-xl bg-[#e7f4ee] border border-[#b7dfcb] text-[#006b40] text-xs font-semibold hover:bg-[#d7eee3] inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              {syncingReports ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>Sync Member Reports</span>
            </button>
          </div>

          {visibleCases.length === 0 ? (
            <div className="py-10 text-center bg-[#f6f8f7] rounded-xl border border-[#e7eeea] text-sm text-[#52635a]">
              No moderation cases in this view.
            </div>
          ) : (
            <div className="space-y-3">
              {visibleCases.map((item) => (
                <div
                  key={item.id}
                  className="p-4 rounded-xl border border-[#dfe6e2] bg-white space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono-data text-xs font-semibold text-[#52635a]">
                          #{item.id}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold capitalize ${CASE_STATUS_STYLES[item.status]}`}
                        >
                          {item.status}
                        </span>
                        <span className="text-xs font-semibold text-[#111d17]">
                          {item.reason}
                        </span>
                      </div>
                      <p className="text-xs text-[#52635a] mt-1">
                        {item.messageCollection} · {item.roomOrThreadId} · Updated{' '}
                        {formatRelativeTime(item.updatedAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={caseBusyId === item.id}
                      onClick={() => handleDeleteCase(item.id)}
                      aria-label={`Delete case ${item.id}`}
                      className="min-w-[36px] min-h-[36px] rounded-lg border border-red-200 text-red-700 hover:bg-red-50 flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <p className="text-xs text-[#35463e] bg-[#f6f8f7] rounded-lg p-2.5 border border-[#eef2f0]">
                    {item.messagePreview}
                  </p>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={resolutionDrafts[item.id] ?? item.resolutionNote ?? ''}
                      onChange={(e) =>
                        setResolutionDrafts((prev) => ({
                          ...prev,
                          [item.id]: e.target.value,
                        }))
                      }
                      placeholder="Add resolution note..."
                      className="flex-1 min-h-[38px] px-3 rounded-lg border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {CASE_STATUS_OPTIONS.map((st) => (
                        <button
                          key={st}
                          type="button"
                          disabled={caseBusyId === item.id || item.status === st}
                          onClick={() => handleUpdateCase(item.id, st)}
                          className="min-h-[38px] px-2.5 rounded-lg border border-[#dfe6e2] text-[11px] font-semibold capitalize text-[#111d17] hover:bg-[#e7f4ee] hover:border-[#008751]/40 disabled:opacity-45"
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : tab === 'audit' ? (
        logs.length === 0 ? (
          <div className="py-10 text-center bg-[#f6f8f7] rounded-xl border border-[#e7eeea] text-sm text-[#52635a]">
            No admin audit entries recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-[#eef2f0] border border-[#dfe6e2] rounded-xl overflow-hidden">
            {logs.map((log) => (
              <div key={log.id} className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-data text-[11px] font-semibold px-2 py-0.5 rounded bg-[#e7f4ee] text-[#006b40]">
                      {log.action}
                    </span>
                    <span className="text-xs font-semibold text-[#111d17] truncate">
                      {log.targetLabel || log.targetId}
                    </span>
                  </div>
                  {log.details && (
                    <p className="text-xs text-[#52635a] mt-1">{log.details}</p>
                  )}
                </div>
                <span className="text-[11px] text-[#52635a] whitespace-nowrap shrink-0">
                  {formatRelativeTime(log.createdAt)}
                </span>
              </div>
            ))}
          </div>
        )
      ) : tab === 'notes' ? (
        <div className="space-y-4">
          <form onSubmit={handleAddNote} className="p-4 rounded-xl bg-[#f6f8f7] border border-[#e7eeea] space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={noteUid}
                onChange={(e) => setNoteUid(e.target.value)}
                placeholder="Member UID"
                className="min-h-[40px] px-3 rounded-lg bg-white border border-[#dfe6e2] text-xs font-mono-data focus:border-[#008751] focus:outline-none"
              />
              <input
                type="text"
                value={noteName}
                onChange={(e) => setNoteName(e.target.value)}
                placeholder="Member Full Name"
                className="min-h-[40px] px-3 rounded-lg bg-white border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none"
              />
            </div>
            <textarea
              rows={2}
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              placeholder="Write a private reviewer note (visible only to admin)..."
              className="w-full p-3 rounded-lg bg-white border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none resize-none"
            />
            <button
              type="submit"
              disabled={savingNote}
              className="min-h-[40px] px-4 rounded-xl bg-[#008751] text-white text-xs font-semibold hover:bg-[#006b40] disabled:opacity-60 inline-flex items-center gap-1.5"
            >
              {savingNote ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>Save Member Note</span>
            </button>
          </form>

          {notes.length === 0 ? (
            <p className="text-xs text-[#52635a] text-center py-6">No internal member notes yet.</p>
          ) : (
            <div className="divide-y divide-[#eef2f0] border border-[#dfe6e2] rounded-xl overflow-hidden">
              {notes.map((n) => (
                <div key={n.id} className="p-3.5 bg-white flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#111d17]">
                      {n.memberName}{' '}
                      <span className="font-mono-data font-normal text-[#52635a]">
                        ({n.memberUid})
                      </span>
                    </p>
                    <p className="text-xs text-[#35463e] mt-1 leading-relaxed">{n.note}</p>
                    <p className="text-[11px] text-[#52635a] mt-1">
                      Added {formatRelativeTime(n.createdAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteNote(n.id)}
                    aria-label="Delete member note"
                    className="min-w-[34px] min-h-[34px] rounded-lg border border-red-200 text-red-700 hover:bg-red-50 flex items-center justify-center shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="setting-banner" className="block text-xs font-semibold text-[#111d17]">
              Announcement Banner
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="setting-banner"
                type="text"
                value={settingsForm.announcement_banner}
                onChange={(e) =>
                  setSettingsForm((s) => ({ ...s, announcement_banner: e.target.value }))
                }
                placeholder="Optional site-wide notice..."
                className="flex-1 min-h-[42px] px-3 rounded-xl border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none"
              />
              <button
                type="button"
                disabled={savingSettingKey === 'announcement_banner'}
                onClick={() => handleSaveSetting('announcement_banner', settingsForm.announcement_banner)}
                className="min-h-[42px] px-4 rounded-xl bg-[#008751] text-white text-xs font-semibold hover:bg-[#006b40] disabled:opacity-60"
              >
                Save
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="setting-support" className="block text-xs font-semibold text-[#111d17]">
              Support Email
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="setting-support"
                type="email"
                value={settingsForm.support_email}
                onChange={(e) =>
                  setSettingsForm((s) => ({ ...s, support_email: e.target.value }))
                }
                placeholder="support@example.org"
                className="flex-1 min-h-[42px] px-3 rounded-xl border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none"
              />
              <button
                type="button"
                disabled={savingSettingKey === 'support_email'}
                onClick={() => handleSaveSetting('support_email', settingsForm.support_email)}
                className="min-h-[42px] px-4 rounded-xl bg-[#008751] text-white text-xs font-semibold hover:bg-[#006b40] disabled:opacity-60"
              >
                Save
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="setting-mod" className="block text-xs font-semibold text-[#111d17]">
              Moderation Notice
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="setting-mod"
                type="text"
                value={settingsForm.moderation_notice}
                onChange={(e) =>
                  setSettingsForm((s) => ({ ...s, moderation_notice: e.target.value }))
                }
                placeholder="Keep discussions respectful and verified."
                className="flex-1 min-h-[42px] px-3 rounded-xl border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none"
              />
              <button
                type="button"
                disabled={savingSettingKey === 'moderation_notice'}
                onClick={() => handleSaveSetting('moderation_notice', settingsForm.moderation_notice)}
                className="min-h-[42px] px-4 rounded-xl bg-[#008751] text-white text-xs font-semibold hover:bg-[#006b40] disabled:opacity-60"
              >
                Save
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#eef2f0]">
            <div>
              <p className="text-xs font-semibold text-[#111d17]">New Member Registration</p>
              <p className="text-[11px] text-[#52635a]">
                Currently {settingsForm.registration_open === 'true' ? 'Open' : 'Paused'}
              </p>
            </div>
            <button
              type="button"
              disabled={savingSettingKey === 'registration_open'}
              onClick={() =>
                handleSaveSetting(
                  'registration_open',
                  settingsForm.registration_open === 'true' ? 'false' : 'true'
                )
              }
              className="min-h-[40px] px-4 rounded-xl border border-[#dfe6e2] text-xs font-semibold text-[#111d17] hover:bg-slate-50"
            >
              {settingsForm.registration_open === 'true' ? 'Pause Registration' : 'Reopen Registration'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
