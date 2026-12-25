import React, { useCallback, useEffect, useState } from 'react';
import {
  collection,
  getDocs,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  ClipboardList,
  Database,
  Flag,
  LayoutGrid,
  Loader2,
  Newspaper,
  NotebookPen,
  RefreshCw,
  Save,
  Settings,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  adminFetch,
  type AdminAuditLog,
  type AdminIdentity,
  type AdminMemberNote,
  type AdminOverview,
  type AdminRoleRecord,
  type ModerationCase,
} from '../lib/adminApi';
import { FORUM_TOPICS, NEWS_CATEGORIES, formatRelativeTime } from '../lib/constants';
import { db } from '../lib/firebase';
import type {
  AdminPermission,
  ChatRoom,
  ForumBoard,
  ForumBoardScope,
  ForumPost,
  ForumTopic,
  NewsArticle,
  NewsCategory,
  RoomAccessScope,
  UserPrivate,
  VerificationStatus,
} from '../types';
import { ContentManagerPanel } from './admin/ContentManagerPanel';
import { ForumsAndRoomsPanel } from './admin/ForumsAndRoomsPanel';
import { PrivilegesPanel } from './admin/PrivilegesPanel';

type BackendTab =
  | 'overview'
  | 'privileges'
  | 'structure'
  | 'content'
  | 'cases'
  | 'audit'
  | 'notes'
  | 'settings';

interface AdminBackendConsoleProps {
  adminEmail: string;
  currentUid: string;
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

export function AdminBackendConsole({ adminEmail, currentUid }: AdminBackendConsoleProps) {
  const [tab, setTab] = useState<BackendTab>('overview');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [notice, setNotice] = useState('');

  const [identity, setIdentity] = useState<AdminIdentity | null>(null);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [roleRecords, setRoleRecords] = useState<AdminRoleRecord[]>([]);
  const [logs, setLogs] = useState<AdminAuditLog[]>([]);
  const [cases, setCases] = useState<ModerationCase[]>([]);
  const [notes, setNotes] = useState<AdminMemberNote[]>([]);

  // Live Firestore collections managed by Super Admin
  const [members, setMembers] = useState<UserPrivate[]>([]);
  const [forumBoards, setForumBoards] = useState<ForumBoard[]>([]);
  const [chatRooms, setChatRooms] = useState<ChatRoom[]>([]);
  const [newsArticles, setNewsArticles] = useState<NewsArticle[]>([]);
  const [forumPosts, setForumPosts] = useState<ForumPost[]>([]);

  // Cases UI state
  const [caseFilter, setCaseFilter] = useState<'all' | ModerationCase['status']>('all');
  const [syncingReports, setSyncingReports] = useState(false);
  const [caseBusyId, setCaseBusyId] = useState<number | null>(null);
  const [resolutionDrafts, setResolutionDrafts] = useState<Record<number, string>>({});

  // Member notes UI state
  const [noteUid, setNoteUid] = useState('');
  const [noteName, setNoteName] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  // Settings UI state
  const [settingsForm, setSettingsForm] = useState({
    announcement_banner: '',
    registration_open: 'true',
    forum_posting_enabled: 'true',
    chat_enabled: 'true',
    support_email: '',
    moderation_notice: '',
  });
  const [savingSettingKey, setSavingSettingKey] = useState<string | null>(null);

  const isSuperAdmin = identity?.isSuperAdmin === true;
  const hasPerm = useCallback(
    (perm: AdminPermission) =>
      isSuperAdmin || Boolean(identity?.permissions?.includes(perm)),
    [identity, isSuperAdmin],
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const meRes = await adminFetch('/api/admin/me');
      if (!meRes.ok) {
        const body = await meRes.json().catch(() => ({}));
        throw new Error(body.error || `Admin API returned ${meRes.status}`);
      }
      const meData: AdminIdentity = await meRes.json();
      setIdentity(meData);

      const canModerate =
        meData.isSuperAdmin || meData.permissions.includes('moderate_content');

      const [ovRes, privRes, logRes, noteRes, setRes, caseRes] = await Promise.all([
        adminFetch('/api/admin/overview'),
        adminFetch('/api/admin/privileges'),
        adminFetch('/api/admin/audit-logs?limit=80'),
        adminFetch('/api/admin/member-notes'),
        adminFetch('/api/admin/settings'),
        canModerate ? adminFetch('/api/admin/cases') : Promise.resolve(null),
      ]);

      const [ovData, privData, logData, noteData, setData] = await Promise.all([
        ovRes.json(),
        privRes.json(),
        logRes.json(),
        noteRes.json(),
        setRes.json(),
      ]);

      setOverview(ovData);
      setRoleRecords(Array.isArray(privData.users) ? privData.users : []);
      setLogs(Array.isArray(logData.logs) ? logData.logs : []);
      setNotes(Array.isArray(noteData.notes) ? noteData.notes : []);

      if (caseRes && caseRes.ok) {
        const caseData = await caseRes.json();
        setCases(Array.isArray(caseData.cases) ? caseData.cases : []);
      }

      const map = setData?.settings || {};
      setSettingsForm({
        announcement_banner: String(map.announcement_banner || ''),
        registration_open: map.registration_open === 'false' ? 'false' : 'true',
        forum_posting_enabled: map.forum_posting_enabled === 'false' ? 'false' : 'true',
        chat_enabled: map.chat_enabled === 'false' ? 'false' : 'true',
        support_email: String(map.support_email || ''),
        moderation_notice: String(map.moderation_notice || ''),
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to reach admin backend API.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Real-time Firestore listeners for Super Admin directory, boards, rooms, news, and posts
  useEffect(() => {
    const unsubUsers = onSnapshot(
      query(
        collection(db, 'users'),
        where('verificationStatus', 'in', ['unverified', 'pending', 'verified', 'rejected']),
        limit(120),
      ),
      (snap) => {
        setMembers(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              uid: d.id,
              fullName: String(data.fullName || ''),
              email: String(data.email || ''),
              phone: String(data.phone || ''),
              state: String(data.state || ''),
              lga: String(data.lga || ''),
              verificationStatus: (data.verificationStatus || 'unverified') as VerificationStatus,
              role: data.role === 'admin' ? 'admin' : 'member',
              createdAt: data.createdAt,
            };
          }),
        );
      },
      () => {},
    );

    const unsubBoards = onSnapshot(
      query(
        collection(db, 'forum_boards'),
        where('accessScope', 'in', ['all', 'verified', 'isolo', 'ejigbo', 'admin']),
        limit(50),
      ),
      (snap) => {
        setForumBoards(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: String(data.id || d.id),
              name: String(data.name || ''),
              description: String(data.description || ''),
              accessScope: (data.accessScope || 'all') as ForumBoardScope,
              locked: Boolean(data.locked),
              createdBy: data.createdBy ? String(data.createdBy) : undefined,
              createdAt: data.createdAt,
              updatedAt: data.updatedAt,
            };
          }),
        );
      },
      () => {},
    );

    const unsubRooms = onSnapshot(
      query(
        collection(db, 'chat_rooms'),
        where('accessScope', 'in', ['all', 'isolo', 'ejigbo', 'admin']),
        limit(50),
      ),
      (snap) => {
        setChatRooms(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: String(data.id || d.id),
              name: String(data.name || ''),
              subtitle: String(data.subtitle || ''),
              accessScope: (data.accessScope || 'all') as RoomAccessScope,
              createdBy: data.createdBy ? String(data.createdBy) : undefined,
              createdAt: data.createdAt,
              isBuiltIn: false,
            };
          }),
        );
      },
      () => {},
    );

    const unsubNews = onSnapshot(
      query(
        collection(db, 'news_articles'),
        where('category', 'in', NEWS_CATEGORIES),
        limit(30),
      ),
      (snap) => {
        setNewsArticles(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: String(data.id || d.id),
              title: String(data.title || ''),
              summary: String(data.summary || ''),
              content: String(data.content || ''),
              category: data.category as NewsCategory,
              imageUrl: String(data.imageUrl || ''),
              createdAt: data.createdAt,
            };
          }),
        );
      },
      () => {},
    );

    const unsubPosts = onSnapshot(
      query(
        collection(db, 'forum_posts'),
        where('topic', 'in', FORUM_TOPICS),
        limit(40),
      ),
      (snap) => {
        setForumPosts(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: String(data.id || d.id),
              authorId: String(data.authorId || ''),
              authorName: String(data.authorName || 'Member'),
              authorState: String(data.authorState || ''),
              authorLga: String(data.authorLga || ''),
              topic: data.topic as ForumTopic,
              boardId: data.boardId ? String(data.boardId) : undefined,
              boardName: data.boardName ? String(data.boardName) : undefined,
              title: String(data.title || ''),
              body: String(data.body || ''),
              upvoteCount: Number(data.upvoteCount || 0),
              commentCount: Number(data.commentCount || 0),
              createdAt: data.createdAt,
            };
          }),
        );
      },
      () => {},
    );

    return () => {
      unsubUsers();
      unsubBoards();
      unsubRooms();
      unsubNews();
      unsubPosts();
    };
  }, []);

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
          : 'All current member reports are already synced.',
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
    { id: 'privileges', label: 'Privileges', Icon: ShieldCheck },
    { id: 'structure', label: 'Forums & Rooms', Icon: LayoutGrid },
    { id: 'content', label: 'News & Posts', Icon: Newspaper },
    { id: 'cases', label: 'Cases', Icon: Flag },
    { id: 'audit', label: 'Audit Logs', Icon: ClipboardList },
    { id: 'notes', label: 'Notes', Icon: NotebookPen },
    { id: 'settings', label: 'Settings', Icon: Settings },
  ];

  return (
    <section className="bg-white border border-[#dfe6e2] rounded-2xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Database className="w-5 h-5 text-[#008751]" />
            <h2 className="font-display text-lg font-bold text-[#111d17]">
              {isSuperAdmin ? 'Super Admin Control Center' : 'Admin Backend Console'}
            </h2>
            {identity && (
              <span className="px-2 py-0.5 rounded-md bg-[#111d17] text-white text-[10px] font-semibold uppercase tracking-wide">
                {identity.role.replace('_', ' ')}
              </span>
            )}
          </div>
          <p className="text-xs text-[#52635a] mt-1">
            Full control over privileges, forums, constituency chat rooms, news, moderation, and settings for{' '}
            <span className="font-mono-data">{adminEmail}</span>.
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
              className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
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
          Loading Super Admin control center...
        </div>
      ) : tab === 'overview' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-4 rounded-xl bg-[#f6f8f7] border border-[#e7eeea]">
              <p className="text-xs font-medium text-[#52635a]">Members</p>
              <p className="font-display text-2xl font-bold text-[#111d17] mt-1 tabular-nums">
                {members.length}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[#f6f8f7] border border-[#e7eeea]">
              <p className="text-xs font-medium text-[#52635a]">Admin Accounts</p>
              <p className="font-display text-2xl font-bold text-[#006b40] mt-1 tabular-nums">
                {overview?.adminUsersCount ?? roleRecords.length}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[#f6f8f7] border border-[#e7eeea]">
              <p className="text-xs font-medium text-[#52635a]">Forum Boards</p>
              <p className="font-display text-2xl font-bold text-[#111d17] mt-1 tabular-nums">
                {forumBoards.length}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[#f6f8f7] border border-[#e7eeea]">
              <p className="text-xs font-medium text-[#52635a]">Custom Rooms</p>
              <p className="font-display text-2xl font-bold text-[#111d17] mt-1 tabular-nums">
                {chatRooms.length}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[#f6f8f7] border border-[#e7eeea]">
              <p className="text-xs font-medium text-[#52635a]">Live News</p>
              <p className="font-display text-2xl font-bold text-[#111d17] mt-1 tabular-nums">
                {newsArticles.length}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[#f6f8f7] border border-[#e7eeea]">
              <p className="text-xs font-medium text-[#52635a]">Open Cases</p>
              <p className="font-display text-2xl font-bold text-red-700 mt-1 tabular-nums">
                {overview?.openCasesCount ?? 0}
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

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setTab('privileges')}
              className="min-h-[44px] px-4 rounded-xl bg-[#e7f4ee] border border-[#b7dfcb] text-[#006b40] text-xs font-semibold hover:bg-[#d7eee3] inline-flex items-center justify-center gap-2"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Manage Privileges</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('structure')}
              className="min-h-[44px] px-4 rounded-xl bg-[#008751] text-white text-xs font-semibold hover:bg-[#006b40] inline-flex items-center justify-center gap-2"
            >
              <LayoutGrid className="w-4 h-4" />
              <span>Create Forum or Room</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('content')}
              className="min-h-[44px] px-4 rounded-xl border border-[#dfe6e2] text-[#111d17] text-xs font-semibold hover:bg-slate-50 inline-flex items-center justify-center gap-2"
            >
              <Newspaper className="w-4 h-4 text-[#008751]" />
              <span>Publish News / Moderate</span>
            </button>
          </div>
        </div>
      ) : tab === 'privileges' ? (
        <PrivilegesPanel
          isSuperAdmin={isSuperAdmin}
          adminEmail={adminEmail}
          members={members}
          roleRecords={roleRecords}
          onRefresh={loadAll}
          onNotice={(msg) => {
            setErrorMsg('');
            setNotice(msg);
          }}
          onError={(msg) => {
            setNotice('');
            setErrorMsg(msg);
          }}
        />
      ) : tab === 'structure' ? (
        <ForumsAndRoomsPanel
          currentUid={currentUid}
          canCreateForums={hasPerm('create_forums')}
          canCreateRooms={hasPerm('create_rooms')}
          forumBoards={forumBoards}
          chatRooms={chatRooms}
          onRefresh={loadAll}
          onNotice={(msg) => {
            setErrorMsg('');
            setNotice(msg);
          }}
          onError={(msg) => {
            setNotice('');
            setErrorMsg(msg);
          }}
        />
      ) : tab === 'content' ? (
        <ContentManagerPanel
          canPublishNews={hasPerm('publish_news')}
          canModerateContent={hasPerm('moderate_content')}
          newsArticles={newsArticles}
          forumPosts={forumPosts}
          onNotice={(msg) => {
            setErrorMsg('');
            setNotice(msg);
          }}
          onError={(msg) => {
            setNotice('');
            setErrorMsg(msg);
          }}
        />
      ) : tab === 'cases' ? (
        !hasPerm('moderate_content') ? (
          <p className="text-xs text-[#52635a] bg-[#f6f8f7] rounded-xl p-4 border border-[#e7eeea]">
            You do not have the &ldquo;Moderate Content&rdquo; privilege.
          </p>
        ) : (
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
        )
      ) : tab === 'audit' ? (
        logs.length === 0 ? (
          <div className="py-10 text-center bg-[#f6f8f7] rounded-xl border border-[#e7eeea] text-sm text-[#52635a]">
            No admin audit entries recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-[#eef2f0] border border-[#dfe6e2] rounded-xl overflow-hidden">
            {logs.map((log) => (
              <div
                key={log.id}
                className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-data text-[11px] font-semibold px-2 py-0.5 rounded bg-[#e7f4ee] text-[#006b40]">
                      {log.action}
                    </span>
                    <span className="text-xs font-semibold text-[#111d17] truncate">
                      {log.targetLabel || log.targetId}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#52635a] mt-0.5">
                    By {log.actorEmail}
                    {log.details ? ` · ${log.details}` : ''}
                  </p>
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
          <form
            onSubmit={handleAddNote}
            className="p-4 rounded-xl bg-[#f6f8f7] border border-[#e7eeea] space-y-3"
          >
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
              placeholder="Write a private reviewer note (visible only to admins)..."
              className="w-full p-3 rounded-lg bg-white border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none resize-none"
            />
            <button
              type="submit"
              disabled={savingNote}
              className="min-h-[40px] px-4 rounded-xl bg-[#008751] text-white text-xs font-semibold hover:bg-[#006b40] disabled:opacity-60 inline-flex items-center gap-1.5"
            >
              {savingNote ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>Save Member Note</span>
            </button>
          </form>

          {notes.length === 0 ? (
            <p className="text-xs text-[#52635a] text-center py-6">
              No internal member notes yet.
            </p>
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
      ) : !hasPerm('manage_settings') ? (
        <p className="text-xs text-[#52635a] bg-[#f6f8f7] rounded-xl p-4 border border-[#e7eeea]">
          You do not have the &ldquo;Manage Settings&rdquo; privilege.
        </p>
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
                onClick={() =>
                  handleSaveSetting('announcement_banner', settingsForm.announcement_banner)
                }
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
                onClick={() =>
                  handleSaveSetting('moderation_notice', settingsForm.moderation_notice)
                }
                className="min-h-[42px] px-4 rounded-xl bg-[#008751] text-white text-xs font-semibold hover:bg-[#006b40] disabled:opacity-60"
              >
                Save
              </button>
            </div>
          </div>

          <div className="space-y-3 pt-2 border-t border-[#eef2f0]">
            {[
              {
                key: 'registration_open' as const,
                title: 'New Member Registration',
                onLabel: 'Open',
                offLabel: 'Paused',
                onAction: 'Pause Registration',
                offAction: 'Reopen Registration',
              },
              {
                key: 'forum_posting_enabled' as const,
                title: 'Forum Posting',
                onLabel: 'Enabled',
                offLabel: 'Paused',
                onAction: 'Pause Forum Posting',
                offAction: 'Enable Forum Posting',
              },
              {
                key: 'chat_enabled' as const,
                title: 'Real-Time Chat',
                onLabel: 'Enabled',
                offLabel: 'Paused',
                onAction: 'Pause Chat',
                offAction: 'Enable Chat',
              },
            ].map((toggle) => {
              const enabled = settingsForm[toggle.key] === 'true';
              return (
                <div key={toggle.key} className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-[#111d17]">{toggle.title}</p>
                    <p className="text-[11px] text-[#52635a]">
                      Currently {enabled ? toggle.onLabel : toggle.offLabel}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingSettingKey === toggle.key}
                    onClick={() =>
                      handleSaveSetting(toggle.key, enabled ? 'false' : 'true')
                    }
                    className="min-h-[40px] px-4 rounded-xl border border-[#dfe6e2] text-xs font-semibold text-[#111d17] hover:bg-slate-50"
                  >
                    {enabled ? toggle.onAction : toggle.offAction}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
