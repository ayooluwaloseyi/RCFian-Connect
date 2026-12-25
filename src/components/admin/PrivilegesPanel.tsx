import React, { useMemo, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  AlertCircle,
  Check,
  Loader2,
  Lock,
  Plus,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  PERMISSION_CATALOG,
  adminFetch,
  type AdminRoleRecord,
} from '../../lib/adminApi';
import { ADMIN_EMAIL, formatRelativeTime } from '../../lib/constants';
import { db } from '../../lib/firebase';
import type { AdminPermission, AdminRole, UserPrivate } from '../../types';
import { VerificationBadge } from '../VerificationBadge';

interface PrivilegesPanelProps {
  isSuperAdmin: boolean;
  adminEmail: string;
  members: UserPrivate[];
  roleRecords: AdminRoleRecord[];
  onRefresh: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

const DEFAULT_ADMIN_PERMISSIONS: AdminPermission[] = [
  'create_forums',
  'create_rooms',
  'moderate_content',
  'publish_news',
  'verify_voters',
];

const DEFAULT_MOD_PERMISSIONS: AdminPermission[] = ['moderate_content', 'verify_voters'];

const ROLE_BADGE_STYLES: Record<AdminRole, string> = {
  super_admin: 'bg-[#111d17] text-white border-[#111d17]',
  admin: 'bg-[#e7f4ee] text-[#006b40] border-[#b7dfcb]',
  moderator: 'bg-sky-50 text-sky-800 border-sky-200',
  member: 'bg-slate-100 text-slate-700 border-slate-200',
};

const ROLE_LABELS: Record<AdminRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  moderator: 'Moderator',
  member: 'Member',
};

export function PrivilegesPanel({
  isSuperAdmin,
  adminEmail,
  members,
  roleRecords,
  onRefresh,
  onNotice,
  onError,
}: PrivilegesPanelProps) {
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<{
    uid: string;
    email: string;
    displayName: string;
    role: 'admin' | 'moderator' | 'member';
    permissions: AdminPermission[];
  } | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [revokingUid, setRevokingUid] = useState<string | null>(null);
  const [modalError, setModalError] = useState('');

  const roleMap = useMemo(() => {
    const map = new Map<string, AdminRoleRecord>();
    for (const r of roleRecords) {
      map.set(r.uid, r);
    }
    return map;
  }, [roleRecords]);

  const filteredMembers = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return members;
    return members.filter(
      (m) =>
        m.fullName.toLowerCase().includes(term) ||
        m.email.toLowerCase().includes(term) ||
        m.lga.toLowerCase().includes(term) ||
        m.uid.toLowerCase().includes(term),
    );
  }, [members, search]);

  function openMemberEditor(member: UserPrivate) {
    const current = roleMap.get(member.uid);
    const role: 'admin' | 'moderator' | 'member' =
      current?.role === 'admin'
        ? 'admin'
        : current?.role === 'moderator'
          ? 'moderator'
          : 'member';
    setModalError('');
    setEditing({
      uid: member.uid,
      email: member.email,
      displayName: member.fullName,
      role,
      permissions:
        current?.permissions && current.permissions.length > 0
          ? current.permissions.filter((p) => p !== 'manage_privileges')
          : role === 'admin'
            ? [...DEFAULT_ADMIN_PERMISSIONS]
            : role === 'moderator'
              ? [...DEFAULT_MOD_PERMISSIONS]
              : [],
    });
  }

  function handleRolePreset(role: 'admin' | 'moderator' | 'member') {
    if (!editing) return;
    setEditing({
      ...editing,
      role,
      permissions:
        role === 'admin'
          ? [...DEFAULT_ADMIN_PERMISSIONS]
          : role === 'moderator'
            ? [...DEFAULT_MOD_PERMISSIONS]
            : [],
    });
  }

  function togglePermission(perm: AdminPermission) {
    if (!editing) return;
    const has = editing.permissions.includes(perm);
    setEditing({
      ...editing,
      permissions: has
        ? editing.permissions.filter((p) => p !== perm)
        : [...editing.permissions, perm],
    });
  }

  async function handleSaveRole(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    if (!isSuperAdmin) {
      setModalError('Only the Super Admin can change roles and privileges.');
      return;
    }
    const uid = editing.uid.trim();
    const email = editing.email.trim().toLowerCase();
    if (!uid || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) {
      setModalError('Enter a valid Firebase Member UID.');
      return;
    }
    if (!email || !email.includes('@')) {
      setModalError('Enter a valid member email address.');
      return;
    }
    if (email === ADMIN_EMAIL.toLowerCase()) {
      setModalError('The primary Super Admin role cannot be modified.');
      return;
    }

    setSaving(true);
    setModalError('');
    try {
      const res = await adminFetch(`/api/admin/privileges/${encodeURIComponent(uid)}`, {
        method: 'PUT',
        body: JSON.stringify({
          email,
          displayName: editing.displayName.trim(),
          role: editing.role,
          permissions: editing.role === 'member' ? [] : editing.permissions,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Could not save role privileges.');
      }

      if (editing.role === 'member') {
        await deleteDoc(doc(db, 'admins', uid)).catch(() => {});
      } else {
        await setDoc(doc(db, 'admins', uid), {
          uid,
          email,
          displayName: editing.displayName.trim() || email,
          role: editing.role,
          permissions: editing.permissions,
          updatedBy: adminEmail,
          updatedAt: serverTimestamp(),
        });
      }

      setEditing(null);
      setManualOpen(false);
      await onRefresh();
      onNotice(
        editing.role === 'member'
          ? `Revoked delegated privileges for ${editing.displayName || email}.`
          : `Updated ${editing.displayName || email} to ${ROLE_LABELS[editing.role]}.`,
      );
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Failed to update privileges.');
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickRevoke(record: AdminRoleRecord) {
    if (!isSuperAdmin) return;
    setRevokingUid(record.uid);
    onError('');
    try {
      const res = await adminFetch(`/api/admin/privileges/${encodeURIComponent(record.uid)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Failed to revoke role.');
      }
      await deleteDoc(doc(db, 'admins', record.uid)).catch(() => {});
      await onRefresh();
      onNotice(`Removed ${ROLE_LABELS[record.role]} privileges for ${record.displayName || record.email}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to revoke role.');
    } finally {
      setRevokingUid(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-sm font-bold text-[#111d17]">
            Roles &amp; Privileges Matrix
          </h3>
          <p className="text-xs text-[#52635a] mt-0.5">
            {isSuperAdmin
              ? 'Grant Admin or Moderator access and pick exact capabilities for each member.'
              : 'View active administrative roles. Only the Super Admin can edit privileges.'}
          </p>
        </div>
        {isSuperAdmin && (
          <button
            type="button"
            onClick={() => {
              setModalError('');
              setManualOpen(true);
              setEditing({
                uid: '',
                email: '',
                displayName: '',
                role: 'moderator',
                permissions: [...DEFAULT_MOD_PERMISSIONS],
              });
            }}
            className="min-h-[38px] px-3.5 rounded-xl bg-[#008751] text-white text-xs font-semibold hover:bg-[#006b40] inline-flex items-center justify-center gap-1.5 self-start sm:self-auto"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Grant Role by UID</span>
          </button>
        )}
      </div>

      {/* Active Privileged Accounts */}
      <div className="space-y-2.5">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#52635a]">
          Active Privileged Accounts ({roleRecords.length})
        </p>
        {roleRecords.length === 0 ? (
          <div className="p-4 rounded-xl bg-[#f6f8f7] border border-[#e7eeea] text-xs text-[#52635a]">
            Only the primary Super Admin account is active right now.
          </div>
        ) : (
          <div className="divide-y divide-[#eef2f0] border border-[#dfe6e2] rounded-xl overflow-hidden">
            {roleRecords.map((rec) => {
              const isPrimarySuper =
                rec.role === 'super_admin' ||
                rec.email.toLowerCase() === ADMIN_EMAIL.toLowerCase();
              return (
                <div
                  key={rec.uid}
                  className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${ROLE_BADGE_STYLES[rec.role]}`}
                      >
                        {ROLE_LABELS[rec.role]}
                      </span>
                      <span className="text-xs font-semibold text-[#111d17] truncate">
                        {rec.displayName || rec.email}
                      </span>
                      {isPrimarySuper && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[#52635a]">
                          <Lock className="w-3 h-3" /> Protected
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#52635a] font-mono-data truncate">
                      {rec.email} · Last active {formatRelativeTime(rec.lastSeenAt)}
                    </p>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {rec.permissions.map((perm) => {
                        const label =
                          PERMISSION_CATALOG.find((p) => p.key === perm)?.label ||
                          (perm === 'manage_privileges' ? 'Manage Privileges' : perm);
                        return (
                          <span
                            key={perm}
                            className="px-2 py-0.5 rounded bg-[#f6f8f7] border border-[#e7eeea] text-[10px] font-medium text-[#35463e]"
                          >
                            {label}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  {isSuperAdmin && !isPrimarySuper && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setModalError('');
                          setManualOpen(false);
                          setEditing({
                            uid: rec.uid,
                            email: rec.email,
                            displayName: rec.displayName || '',
                            role: rec.role === 'admin' ? 'admin' : 'moderator',
                            permissions: rec.permissions.filter((p) => p !== 'manage_privileges'),
                          });
                        }}
                        className="min-h-[36px] px-3 rounded-lg border border-[#dfe6e2] text-xs font-semibold text-[#111d17] hover:bg-slate-50"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={revokingUid === rec.uid}
                        onClick={() => handleQuickRevoke(rec)}
                        aria-label={`Revoke role for ${rec.email}`}
                        className="min-w-[36px] min-h-[36px] rounded-lg border border-red-200 text-red-700 hover:bg-red-50 flex items-center justify-center disabled:opacity-50"
                      >
                        {revokingUid === rec.uid ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Member Directory for assigning roles */}
      <div className="space-y-2.5 pt-2 border-t border-[#eef2f0]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#52635a]">
            Registered Members ({filteredMembers.length})
          </p>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#52635a] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, or LCDA..."
              className="w-full min-h-[38px] pl-8 pr-3 rounded-xl border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none"
            />
          </div>
        </div>

        {filteredMembers.length === 0 ? (
          <div className="p-6 text-center rounded-xl bg-[#f6f8f7] border border-[#e7eeea] text-xs text-[#52635a]">
            No members match your search.
          </div>
        ) : (
          <div className="divide-y divide-[#eef2f0] border border-[#dfe6e2] rounded-xl overflow-hidden max-h-96 overflow-y-auto">
            {filteredMembers.map((m) => {
              const roleRec = roleMap.get(m.uid);
              const isPrimarySuper = m.email.toLowerCase() === ADMIN_EMAIL.toLowerCase();
              const effectiveRole: AdminRole = isPrimarySuper
                ? 'super_admin'
                : roleRec?.role || 'member';
              return (
                <div
                  key={m.uid}
                  className="p-3 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-[#111d17] truncate">
                        {m.fullName}
                      </span>
                      <VerificationBadge status={m.verificationStatus} compact />
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold ${ROLE_BADGE_STYLES[effectiveRole]}`}
                      >
                        {ROLE_LABELS[effectiveRole]}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#52635a] truncate mt-0.5">
                      {m.email} · {m.lga || m.state}
                    </p>
                  </div>
                  {isSuperAdmin && !isPrimarySuper && (
                    <button
                      type="button"
                      onClick={() => openMemberEditor(m)}
                      className="min-h-[36px] px-3 rounded-lg border border-[#dfe6e2] text-xs font-semibold text-[#008751] hover:bg-[#e7f4ee] inline-flex items-center justify-center gap-1.5 shrink-0"
                    >
                      <Shield className="w-3.5 h-3.5" />
                      <span>Manage Access</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Role & Permissions Editor Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg border border-[#dfe6e2] shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#eef2f0] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-[#008751]" />
                <h3 className="font-display text-base font-bold text-[#111d17]">
                  {manualOpen ? 'Grant Role & Privileges' : 'Edit Member Privileges'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditing(null);
                  setManualOpen(false);
                }}
                aria-label="Close privileges editor"
                className="w-9 h-9 rounded-lg hover:bg-slate-100 flex items-center justify-center text-[#52635a]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveRole} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
              {modalError && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{modalError}</span>
                </div>
              )}

              {manualOpen ? (
                <div className="grid grid-cols-1 gap-3">
                  <div>
                    <label htmlFor="priv-uid" className="block text-xs font-semibold text-[#111d17] mb-1">
                      Firebase Member UID
                    </label>
                    <input
                      id="priv-uid"
                      type="text"
                      value={editing.uid}
                      onChange={(e) => setEditing({ ...editing, uid: e.target.value })}
                      placeholder="Paste member UID"
                      className="w-full min-h-[42px] px-3 rounded-xl border border-[#dfe6e2] text-xs font-mono-data focus:border-[#008751] focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="priv-email" className="block text-xs font-semibold text-[#111d17] mb-1">
                        Verified Email
                      </label>
                      <input
                        id="priv-email"
                        type="email"
                        value={editing.email}
                        onChange={(e) => setEditing({ ...editing, email: e.target.value })}
                        placeholder="member@example.com"
                        className="w-full min-h-[42px] px-3 rounded-xl border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="priv-name" className="block text-xs font-semibold text-[#111d17] mb-1">
                        Display Name
                      </label>
                      <input
                        id="priv-name"
                        type="text"
                        value={editing.displayName}
                        onChange={(e) => setEditing({ ...editing, displayName: e.target.value })}
                        placeholder="Optional name"
                        className="w-full min-h-[42px] px-3 rounded-xl border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-[#f6f8f7] border border-[#e7eeea]">
                  <p className="text-xs font-semibold text-[#111d17]">
                    {editing.displayName || editing.email}
                  </p>
                  <p className="text-[11px] font-mono-data text-[#52635a] mt-0.5">
                    {editing.email} · {editing.uid}
                  </p>
                </div>
              )}

              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-[#111d17]">Assigned Role</span>
                <div className="grid grid-cols-3 gap-2">
                  {(['member', 'moderator', 'admin'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => handleRolePreset(r)}
                      className={`min-h-[40px] rounded-xl border text-xs font-semibold transition-colors ${
                        editing.role === r
                          ? 'bg-[#008751] border-[#008751] text-white'
                          : 'bg-white border-[#dfe6e2] text-[#52635a] hover:text-[#111d17]'
                      }`}
                    >
                      {ROLE_LABELS[r]}
                    </button>
                  ))}
                </div>
              </div>

              {editing.role !== 'member' && (
                <div className="space-y-2">
                  <span className="block text-xs font-semibold text-[#111d17]">
                    Granular Privileges
                  </span>
                  <div className="space-y-2">
                    {PERMISSION_CATALOG.map((item) => {
                      const checked = editing.permissions.includes(item.key);
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => togglePermission(item.key)}
                          className={`w-full text-left p-3 rounded-xl border flex items-start gap-3 transition-colors ${
                            checked
                              ? 'bg-[#e7f4ee]/60 border-[#008751]/50'
                              : 'bg-white border-[#dfe6e2] hover:bg-[#f6f8f7]'
                          }`}
                        >
                          <span
                            className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 mt-0.5 ${
                              checked
                                ? 'bg-[#008751] border-[#008751] text-white'
                                : 'bg-white border-[#cbd5d0]'
                            }`}
                          >
                            {checked && <Check className="w-3.5 h-3.5" />}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#111d17]">{item.label}</p>
                            <p className="text-[11px] text-[#52635a]">{item.description}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#eef2f0]">
                <button
                  type="button"
                  onClick={() => {
                    setEditing(null);
                    setManualOpen(false);
                  }}
                  className="min-h-[42px] px-4 rounded-xl border border-[#dfe6e2] text-xs font-semibold text-[#52635a] hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[42px] px-5 rounded-xl bg-[#008751] text-white text-xs font-semibold hover:bg-[#006b40] inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Privileges</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
