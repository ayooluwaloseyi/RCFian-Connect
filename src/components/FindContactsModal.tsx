import React, { useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  Check,
  Loader2,
  MessageCircle,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { formatRelativeTime, isValidNigerianPhone, normalizeNigerianPhone } from '../lib/constants';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { hashNormalizedPhone, parseVcfContacts, type ParsedContact } from '../lib/phoneHash';
import type { DmPeer, SyncedContact, VerificationStatus } from '../types';
import { VerificationBadge } from './VerificationBadge';

interface ContactMatchResult {
  contactName: string;
  normalizedPhone: string;
  member: DmPeer | null;
}

interface FindContactsModalProps {
  open: boolean;
  currentUid: string | null;
  syncedContacts?: SyncedContact[];
  onClose: () => void;
  onStartDm: (peer: DmPeer) => void;
}

interface ContactPickerNavigator extends Navigator {
  contacts?: {
    select: (
      properties: string[],
      options?: { multiple?: boolean }
    ) => Promise<{ name?: string[]; tel?: string[] }[]>;
  };
}

export function FindContactsModal({
  open,
  currentUid,
  syncedContacts = [],
  onClose,
  onStartDm,
}: FindContactsModalProps) {
  const [manualInput, setManualInput] = useState('');
  const [matching, setMatching] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [results, setResults] = useState<ContactMatchResult[]>([]);
  const [statusMessage, setStatusMessage] = useState('');
  const [copiedPhone, setCopiedPhone] = useState<string | null>(null);
  const vcfRef = useRef<HTMLInputElement | null>(null);

  const supportsWebContacts = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    return 'contacts' in navigator && typeof (navigator as ContactPickerNavigator).contacts?.select === 'function';
  }, []);

  if (!open) return null;

  async function runContactSync(parsed: ParsedContact[]) {
    if (parsed.length === 0) {
      setStatusMessage('No valid Nigerian phone numbers found to sync.');
      setResults([]);
      return;
    }

    setMatching(true);
    setStatusMessage('');
    try {
      const checked: ContactMatchResult[] = [];
      const toPersist: DmPeer[] = [];
      const seenUids = new Set<string>();

      for (const entry of parsed.slice(0, 50)) {
        const hash = await hashNormalizedPhone(entry.normalizedPhone);
        const snap = await getDoc(doc(db, 'contact_hashes', hash));
        if (snap.exists()) {
          const data = snap.data();
          const uid = String(data.uid || '');
          if (uid && uid !== currentUid) {
            const peer: DmPeer = {
              uid,
              displayName: String(data.displayName || entry.name),
              state: String(data.state || 'Nigeria'),
              verificationStatus: (data.verificationStatus || 'unverified') as VerificationStatus,
            };
            checked.push({
              contactName: entry.name,
              normalizedPhone: entry.normalizedPhone,
              member: peer,
            });
            if (!seenUids.has(uid)) {
              seenUids.add(uid);
              toPersist.push(peer);
            }
            continue;
          }
        }
        checked.push({
          contactName: entry.name,
          normalizedPhone: entry.normalizedPhone,
          member: null,
        });
      }

      if (currentUid && toPersist.length > 0) {
        const batch = writeBatch(db);
        for (const peer of toPersist) {
          const ref = doc(collection(db, 'users', currentUid, 'syncedContacts'), peer.uid);
          batch.set(ref, {
            peerUid: peer.uid,
            displayName: peer.displayName.slice(0, 120),
            state: peer.state.slice(0, 40),
            verificationStatus: peer.verificationStatus,
            syncedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }

      setResults(checked);
      const matchedCount = toPersist.length;
      setStatusMessage(
        matchedCount > 0
          ? `Synced ${checked.length} contact${checked.length === 1 ? '' : 's'} · ${matchedCount} registered member${matchedCount === 1 ? '' : 's'} saved to your synced list.`
          : `Checked ${checked.length} contact${checked.length === 1 ? '' : 's'} in memory · no registered matches yet. Invite them below.`
      );
    } catch (err) {
      setStatusMessage('Sign in first to sync contacts with registered members.');
      handleFirestoreError(err, OperationType.WRITE, currentUid ? `users/${currentUid}/syncedContacts` : 'contact_hashes');
    } finally {
      setMatching(false);
    }
  }

  async function handlePickDeviceContacts() {
    setStatusMessage('');
    const nav = navigator as ContactPickerNavigator;
    if (!nav.contacts?.select) {
      setStatusMessage(
        'Native contact picker is supported on Android Chrome. Use .vcf import or enter numbers below on this device.'
      );
      return;
    }

    try {
      const picked = await nav.contacts.select(['name', 'tel'], { multiple: true });
      const normalizedList: ParsedContact[] = [];
      const seen = new Set<string>();
      for (const item of picked) {
        const name = item.name?.[0]?.trim() || 'Saved Contact';
        for (const rawTel of item.tel || []) {
          const normalized = normalizeNigerianPhone(rawTel);
          if (isValidNigerianPhone(normalized) && !seen.has(normalized)) {
            seen.add(normalized);
            normalizedList.push({ name, normalizedPhone: normalized });
          }
        }
      }
      await runContactSync(normalizedList);
    } catch {
      setStatusMessage('Contacts permission was cancelled or unavailable.');
    }
  }

  async function handleVcfUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatusMessage('');
    try {
      const text = await file.text();
      const parsed = parseVcfContacts(text);
      await runContactSync(parsed);
    } catch {
      setStatusMessage('Could not read vCard file. Export a standard .vcf contacts file.');
    } finally {
      e.target.value = '';
    }
  }

  async function handleManualCheck(e: React.FormEvent) {
    e.preventDefault();
    const lines = manualInput
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const parsed: ParsedContact[] = [];
    const seen = new Set<string>();
    for (const line of lines) {
      const normalized = normalizeNigerianPhone(line);
      if (isValidNigerianPhone(normalized) && !seen.has(normalized)) {
        seen.add(normalized);
        parsed.push({ name: normalized, normalizedPhone: normalized });
      }
    }
    await runContactSync(parsed);
  }

  async function handleRefreshSyncedStatuses() {
    if (!currentUid || syncedContacts.length === 0) return;
    setRefreshing(true);
    setStatusMessage('');
    try {
      const batch = writeBatch(db);
      let updatedCount = 0;
      for (const contact of syncedContacts.slice(0, 50)) {
        const profSnap = await getDoc(doc(db, 'publicProfiles', contact.peerUid));
        if (profSnap.exists()) {
          const data = profSnap.data();
          const nextName = String(data.displayName || contact.displayName).slice(0, 120);
          const nextState = String(data.state || contact.state).slice(0, 40);
          const nextStatus = (data.verificationStatus || contact.verificationStatus) as VerificationStatus;
          batch.update(doc(db, 'users', currentUid, 'syncedContacts', contact.peerUid), {
            peerUid: contact.peerUid,
            displayName: nextName,
            state: nextState,
            verificationStatus: nextStatus,
            syncedAt: serverTimestamp(),
          });
          updatedCount += 1;
        }
      }
      if (updatedCount > 0) {
        await batch.commit();
      }
      setStatusMessage(`Refreshed verification status for ${updatedCount} synced member${updatedCount === 1 ? '' : 's'}.`);
    } catch (err) {
      setStatusMessage('Unable to refresh synced contacts right now.');
      handleFirestoreError(err, OperationType.UPDATE, `users/${currentUid}/syncedContacts`);
    } finally {
      setRefreshing(false);
    }
  }

  async function handleClearSyncedContacts() {
    if (!currentUid || syncedContacts.length === 0) return;
    setClearing(true);
    setStatusMessage('');
    try {
      const batch = writeBatch(db);
      for (const contact of syncedContacts.slice(0, 100)) {
        batch.delete(doc(db, 'users', currentUid, 'syncedContacts', contact.peerUid));
      }
      await batch.commit();
      setResults([]);
      setStatusMessage('Cleared your saved synced contacts list.');
    } catch (err) {
      setStatusMessage('Unable to clear synced contacts right now.');
      handleFirestoreError(err, OperationType.DELETE, `users/${currentUid}/syncedContacts`);
    } finally {
      setClearing(false);
    }
  }

  async function handleInvite(entry: ContactMatchResult) {
    const inviteText = `Join me on RCFian Connect for verified Nigerian news updates, forums, and state chat rooms: ${window.location.origin}`;
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({
          title: 'Join RCFian Connect',
          text: inviteText,
          url: window.location.origin,
        });
        return;
      }
      await navigator.clipboard.writeText(inviteText);
      setCopiedPhone(entry.normalizedPhone);
      window.setTimeout(() => setCopiedPhone(null), 2400);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      try {
        await navigator.clipboard.writeText(inviteText);
        setCopiedPhone(entry.normalizedPhone);
        window.setTimeout(() => setCopiedPhone(null), 2400);
      } catch {
        setStatusMessage('Unable to open share sheet automatically.');
      }
    }
  }

  const matched = results.filter((r) => r.member !== null);
  const unmatched = results.filter((r) => r.member === null);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="find-contacts-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[90vh] flex flex-col bg-white rounded-t-3xl sm:rounded-2xl border border-[#dfe6e2] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 px-6 py-4 border-b border-[#dfe6e2] flex items-center justify-between gap-3">
          <div>
            <h2 id="find-contacts-title" className="font-display text-lg font-bold text-[#111d17]">
              Contact Sync
            </h2>
            <p className="text-xs text-[#52635a]">
              Numbers are normalized to <span className="font-mono-data">+234</span> and hashed in memory only.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close contact sync"
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-xl text-[#52635a] hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          <div className="p-3.5 rounded-xl bg-[#e7f4ee] border border-[#b7dfcb] text-xs text-[#0b3d28] leading-relaxed flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#008751] shrink-0 mt-0.5" />
            <span>
              Raw address books and unmatched phone numbers are never uploaded or stored. Only matched member profiles are saved privately to your synced list.
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              disabled={matching}
              onClick={handlePickDeviceContacts}
              className="min-h-[48px] px-4 rounded-xl bg-[#008751] text-white text-xs font-semibold hover:bg-[#006b40] disabled:opacity-60 inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Smartphone className="w-4 h-4 shrink-0" />
              <span>{supportsWebContacts ? 'Sync Device Contacts' : 'Android Contact Picker'}</span>
            </button>

            <input
              ref={vcfRef}
              type="file"
              accept=".vcf,text/vcard"
              onChange={handleVcfUpload}
              className="hidden"
            />
            <button
              type="button"
              disabled={matching}
              onClick={() => vcfRef.current?.click()}
              className="min-h-[48px] px-4 rounded-xl border border-[#dfe6e2] bg-white text-[#111d17] text-xs font-semibold hover:bg-slate-50 inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Upload className="w-4 h-4 text-[#008751] shrink-0" />
              <span>Import .vcf Card</span>
            </button>
          </div>

          <form onSubmit={handleManualCheck} className="space-y-2.5">
            <label htmlFor="manual-phone-check" className="block text-xs font-semibold text-[#111d17]">
              Or sync Nigerian numbers directly (in memory)
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#52635a] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="manual-phone-check"
                  type="text"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder="0803 123 4567, +234809..."
                  className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-[#dfe6e2] text-xs font-mono-data focus:border-[#008751] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={matching || !manualInput.trim()}
                className="min-h-[44px] px-4 rounded-xl bg-[#111d17] text-white text-xs font-semibold hover:bg-[#1e3127] disabled:opacity-50 whitespace-nowrap"
              >
                {matching ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Sync'}
              </button>
            </div>
          </form>

          {statusMessage && (
            <p className="text-xs font-medium text-[#52635a]">{statusMessage}</p>
          )}

          {/* Persisted Synced Contacts List */}
          {currentUid && syncedContacts.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#006b40]">
                  Saved Synced Members ({syncedContacts.length})
                </h3>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={refreshing || clearing}
                    onClick={handleRefreshSyncedStatuses}
                    className="min-h-[32px] px-2.5 rounded-lg border border-[#dfe6e2] text-[11px] font-semibold text-[#35463e] hover:bg-slate-50 inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                  <button
                    type="button"
                    disabled={clearing || refreshing}
                    onClick={handleClearSyncedContacts}
                    className="min-h-[32px] px-2.5 rounded-lg border border-red-200 text-[11px] font-semibold text-red-700 hover:bg-red-50 inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Clear</span>
                  </button>
                </div>
              </div>

              <div className="divide-y divide-[#eef2f0] border border-[#dfe6e2] rounded-xl overflow-hidden">
                {syncedContacts.map((contact) => (
                  <div
                    key={contact.peerUid}
                    className="p-3.5 bg-white flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-semibold text-[#111d17] truncate">
                          {contact.displayName}
                        </span>
                        <VerificationBadge status={contact.verificationStatus} compact />
                      </div>
                      <p className="text-xs text-[#52635a] truncate">
                        {contact.state}
                        {contact.syncedAt ? ` · Synced ${formatRelativeTime(contact.syncedAt)}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onStartDm({
                          uid: contact.peerUid,
                          displayName: contact.displayName,
                          state: contact.state,
                          verificationStatus: contact.verificationStatus,
                        });
                        onClose();
                      }}
                      className="min-h-[38px] px-3.5 rounded-xl bg-[#008751] text-white text-xs font-semibold hover:bg-[#006b40] inline-flex items-center gap-1.5 shrink-0"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Message</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Just-Matched Session Preview (when signed out or before list refreshes) */}
          {!currentUid && matched.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold text-[#006b40]">
                Registered Members ({matched.length})
              </h3>
              <div className="divide-y divide-[#eef2f0] border border-[#dfe6e2] rounded-xl overflow-hidden">
                {matched.map((item) => (
                  <div
                    key={item.normalizedPhone}
                    className="p-3.5 bg-white flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-semibold text-[#111d17] truncate">
                          {item.member?.displayName}
                        </span>
                        {item.member && (
                          <VerificationBadge status={item.member.verificationStatus} compact />
                        )}
                      </div>
                      <p className="text-xs text-[#52635a] truncate">
                        {item.member?.state} · <span className="font-mono-data">{item.normalizedPhone}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (item.member) {
                          onStartDm(item.member);
                          onClose();
                        }
                      }}
                      className="min-h-[38px] px-3.5 rounded-xl bg-[#008751] text-white text-xs font-semibold hover:bg-[#006b40] inline-flex items-center gap-1.5 shrink-0"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Message</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {unmatched.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold text-[#52635a]">
                Invite to RCFian Connect ({unmatched.length})
              </h3>
              <div className="divide-y divide-[#eef2f0] border border-[#dfe6e2] rounded-xl overflow-hidden">
                {unmatched.map((item) => {
                  const copied = copiedPhone === item.normalizedPhone;
                  return (
                    <div
                      key={item.normalizedPhone}
                      className="p-3.5 bg-white flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#111d17] truncate">
                          {item.contactName}
                        </p>
                        <p className="text-xs font-mono-data text-[#52635a]">
                          {item.normalizedPhone}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleInvite(item)}
                        className="min-h-[38px] px-3.5 rounded-xl border border-[#dfe6e2] text-[#111d17] text-xs font-semibold hover:bg-slate-50 inline-flex items-center gap-1.5 shrink-0"
                      >
                        {copied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#008751]" />
                            <span className="text-[#006b40]">Copied</span>
                          </>
                        ) : (
                          <>
                            {typeof navigator !== 'undefined' && typeof navigator.share === 'function' ? (
                              <Share2 className="w-3.5 h-3.5 text-[#008751]" />
                            ) : (
                              <UserPlus className="w-3.5 h-3.5 text-[#008751]" />
                            )}
                            <span>Invite</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
