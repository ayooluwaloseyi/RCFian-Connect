import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertCircle,
  Check,
  ExternalLink,
  ImageOff,
  Loader2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { recordAdminAuditEvent } from '../lib/adminApi';
import {
  REJECTION_PRESETS,
  formatRelativeTime,
  isValidNigerianPhone,
  normalizeNigerianPhone,
} from '../lib/constants';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { hashNormalizedPhone } from '../lib/phoneHash';
import type { UserPrivate, VerificationStatus } from '../types';
import { VerificationBadge } from './VerificationBadge';

interface AdminQueuePanelProps {
  adminEmail: string;
}

const QUEUE_TABS: { id: VerificationStatus; label: string }[] = [
  { id: 'pending', label: 'Pending' },
  { id: 'verified', label: 'Verified' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'unverified', label: 'Unverified' },
];

export function AdminQueuePanel({ adminEmail }: AdminQueuePanelProps) {
  const [statusFilter, setStatusFilter] = useState<VerificationStatus>('pending');
  const [members, setMembers] = useState<UserPrivate[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionUid, setActionUid] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  // Reject dialog state
  const [rejectTarget, setRejectTarget] = useState<UserPrivate | null>(null);
  const [selectedChip, setSelectedChip] = useState('');
  const [customReason, setCustomReason] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setErrorMsg('');
    const q = query(
      collection(db, 'users'),
      where('verificationStatus', '==', statusFilter),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: UserPrivate[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            uid: d.id,
            fullName: String(data.fullName || ''),
            email: String(data.email || ''),
            phone: String(data.phone || ''),
            state: String(data.state || ''),
            lga: String(data.lga || ''),
            vin: data.vin ? String(data.vin) : undefined,
            pvcStoragePath: data.pvcStoragePath ? String(data.pvcStoragePath) : undefined,
            pvcUrl: data.pvcUrl ? String(data.pvcUrl) : undefined,
            verificationStatus: (data.verificationStatus || 'unverified') as VerificationStatus,
            rejectionReason: data.rejectionReason ? String(data.rejectionReason) : undefined,
            role: data.role === 'admin' ? 'admin' : 'member',
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
            reviewedAt: data.reviewedAt,
            reviewedBy: data.reviewedBy ? String(data.reviewedBy) : undefined,
          };
        });
        setMembers(rows);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        setErrorMsg('Unable to load verification queue. Confirm your admin email is verified.');
        handleFirestoreError(err, OperationType.LIST, 'users');
      }
    );
    return unsub;
  }, [statusFilter]);

  async function handleApprove(member: UserPrivate) {
    setErrorMsg('');
    setActionUid(member.uid);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', member.uid), {
        verificationStatus: 'verified',
        rejectionReason: '',
        reviewedAt: serverTimestamp(),
        reviewedBy: adminEmail,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'publicProfiles', member.uid), {
        displayName: member.fullName,
        state: member.state,
        lga: member.lga,
        verificationStatus: 'verified',
        updatedAt: serverTimestamp(),
      });
      const normPhone = normalizeNigerianPhone(member.phone);
      if (isValidNigerianPhone(normPhone)) {
        const phoneHash = await hashNormalizedPhone(normPhone);
        const hashRef = doc(db, 'contact_hashes', phoneHash);
        const hashSnap = await getDoc(hashRef);
        if (hashSnap.exists() && hashSnap.data()?.uid === member.uid) {
          batch.update(hashRef, {
            uid: member.uid,
            displayName: member.fullName.slice(0, 120),
            state: member.state.slice(0, 40),
            verificationStatus: 'verified',
          });
        }
      }
      await batch.commit();
      void recordAdminAuditEvent({
        action: 'verification_approved',
        targetType: 'user',
        targetId: member.uid,
        targetLabel: member.fullName,
        details: `${member.state} · ${member.lga}`,
      });
    } catch (err) {
      setErrorMsg(`Failed to approve ${member.fullName}.`);
      handleFirestoreError(err, OperationType.UPDATE, `users/${member.uid}`);
    } finally {
      setActionUid(null);
    }
  }

  async function handleConfirmReject() {
    if (!rejectTarget) return;
    const reason = (customReason.trim() || selectedChip).trim();
    if (reason.length < 3) {
      setErrorMsg('Select a preset reason chip or enter a custom rejection reason.');
      return;
    }

    setErrorMsg('');
    setActionUid(rejectTarget.uid);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', rejectTarget.uid), {
        verificationStatus: 'rejected',
        rejectionReason: reason,
        reviewedAt: serverTimestamp(),
        reviewedBy: adminEmail,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'publicProfiles', rejectTarget.uid), {
        displayName: rejectTarget.fullName,
        state: rejectTarget.state,
        lga: rejectTarget.lga,
        verificationStatus: 'rejected',
        updatedAt: serverTimestamp(),
      });
      const normPhone = normalizeNigerianPhone(rejectTarget.phone);
      if (isValidNigerianPhone(normPhone)) {
        const phoneHash = await hashNormalizedPhone(normPhone);
        const hashRef = doc(db, 'contact_hashes', phoneHash);
        const hashSnap = await getDoc(hashRef);
        if (hashSnap.exists() && hashSnap.data()?.uid === rejectTarget.uid) {
          batch.update(hashRef, {
            uid: rejectTarget.uid,
            displayName: rejectTarget.fullName.slice(0, 120),
            state: rejectTarget.state.slice(0, 40),
            verificationStatus: 'rejected',
          });
        }
      }
      await batch.commit();
      void recordAdminAuditEvent({
        action: 'verification_rejected',
        targetType: 'user',
        targetId: rejectTarget.uid,
        targetLabel: rejectTarget.fullName,
        details: reason,
      });
      setRejectTarget(null);
      setSelectedChip('');
      setCustomReason('');
    } catch (err) {
      setErrorMsg(`Failed to reject ${rejectTarget.fullName}.`);
      handleFirestoreError(err, OperationType.UPDATE, `users/${rejectTarget.uid}`);
    } finally {
      setActionUid(null);
    }
  }

  return (
    <section className="bg-white border border-[#dfe6e2] rounded-2xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#008751]" />
            <h2 className="font-display text-lg font-bold text-[#111d17]">
              Admin Verification Queue
            </h2>
          </div>
          <p className="text-xs text-[#52635a] mt-1">
            Private reviewer console for <span className="font-mono-data">{adminEmail}</span>.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {QUEUE_TABS.map((tab) => {
          const active = statusFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#008751] text-white'
                  : 'bg-[#f6f8f7] border border-[#dfe6e2] text-[#52635a] hover:text-[#111d17]'
              }`}
            >
              {tab.label}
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

      {loading ? (
        <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#52635a]">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading submissions...
        </div>
      ) : members.length === 0 ? (
        <div className="py-10 text-center bg-[#f6f8f7] rounded-xl border border-[#e7eeea]">
          <p className="text-sm font-semibold text-[#111d17]">No {statusFilter} submissions</p>
          <p className="text-xs text-[#52635a] mt-1">
            New PVC uploads appear here automatically in real time.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[#eef2f0] border border-[#dfe6e2] rounded-2xl overflow-hidden">
          {members.map((member) => {
            const busy = actionUid === member.uid;
            return (
              <div key={member.uid} className="p-4 sm:p-5 bg-white space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-base font-bold text-[#111d17]">
                        {member.fullName}
                      </h3>
                      <VerificationBadge status={member.verificationStatus} compact />
                    </div>
                    <p className="text-xs text-[#52635a]">
                      {member.state} · {member.lga} · Updated {formatRelativeTime(member.updatedAt)}
                    </p>
                    <p className="text-xs font-mono-data text-[#35463e] break-all">
                      {member.email} · {member.phone}
                    </p>
                    {member.vin && (
                      <p className="text-xs font-mono-data text-[#111d17]">
                        VIN: <span className="font-semibold tracking-wider">{member.vin}</span>
                      </p>
                    )}
                    {member.rejectionReason && member.verificationStatus === 'rejected' && (
                      <p className="text-xs text-red-700 pt-1">
                        Reason: {member.rejectionReason}
                      </p>
                    )}
                  </div>

                  {member.pvcUrl ? (
                    <button
                      type="button"
                      onClick={() => setPreviewUrl(member.pvcUrl || null)}
                      className="w-full sm:w-32 h-24 rounded-xl overflow-hidden border border-[#dfe6e2] bg-[#f6f8f7] relative group shrink-0"
                    >
                      <img
                        src={member.pvcUrl}
                        alt={`PVC upload for ${member.fullName}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute inset-0 bg-black/0 group-hover:bg-black/35 transition-colors flex items-center justify-center">
                        <ExternalLink className="w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                      </span>
                    </button>
                  ) : (
                    <div className="w-full sm:w-32 h-20 rounded-xl border border-dashed border-[#dfe6e2] bg-[#f6f8f7] flex flex-col items-center justify-center text-[#52635a] shrink-0">
                      <ImageOff className="w-4 h-4 mb-1 opacity-70" />
                      <span className="text-[11px]">No PVC photo</span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={busy || member.verificationStatus === 'verified'}
                    onClick={() => handleApprove(member)}
                    className="min-h-[42px] px-4 rounded-xl bg-[#008751] text-white text-xs font-semibold hover:bg-[#006b40] disabled:opacity-45 inline-flex items-center gap-1.5 transition-colors"
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    <span>Approve</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setRejectTarget(member);
                      setSelectedChip(REJECTION_PRESETS[0]);
                      setCustomReason('');
                      setErrorMsg('');
                    }}
                    className="min-h-[42px] px-4 rounded-xl border border-red-200 text-red-700 bg-red-50/60 hover:bg-red-100 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Reject</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Reject Reason Modal with 4 Preset Chips + Custom Reason */}
      {rejectTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setRejectTarget(null)}
        >
          <div
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-[#dfe6e2] p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-[#111d17]">
                  Reject Verification
                </h3>
                <p className="text-xs text-[#52635a] mt-0.5">
                  For {rejectTarget.fullName} ({rejectTarget.state})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                aria-label="Close rejection dialog"
                className="min-w-[44px] min-h-[44px] -mt-2 -mr-2 flex items-center justify-center rounded-xl text-[#52635a] hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#111d17]">Quick Reason Presets</p>
              <div className="flex flex-wrap gap-2">
                {REJECTION_PRESETS.map((preset) => {
                  const active = selectedChip === preset && !customReason.trim();
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setSelectedChip(preset);
                        setCustomReason('');
                      }}
                      className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors text-left ${
                        active
                          ? 'bg-red-600 border-red-600 text-white'
                          : 'bg-white border-[#dfe6e2] text-[#35463e] hover:border-red-300'
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label htmlFor="custom-reject-reason" className="block text-xs font-semibold text-[#111d17] mb-1.5">
                Custom Reason (overrides preset)
              </label>
              <textarea
                id="custom-reject-reason"
                rows={3}
                maxLength={500}
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
                placeholder="Write a clear explanation so the member knows how to fix their upload..."
                className="w-full p-3 rounded-xl border border-[#dfe6e2] text-sm focus:border-red-500 focus:outline-none resize-none"
              />
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="flex-1 min-h-[44px] rounded-xl border border-[#dfe6e2] text-sm font-medium text-[#111d17] hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionUid === rejectTarget.uid || (!customReason.trim() && !selectedChip)}
                onClick={handleConfirmReject}
                className="flex-1 min-h-[44px] rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-700 disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {actionUid === rejectTarget.uid && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Confirm Reject</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen PVC Preview */}
      {previewUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewUrl(null)}
        >
          <button
            type="button"
            onClick={() => setPreviewUrl(null)}
            aria-label="Close preview"
            className="fixed top-4 right-4 min-w-[44px] min-h-[44px] rounded-full bg-white text-[#111d17] flex items-center justify-center shadow-lg"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={previewUrl}
            alt="Full-size PVC submission"
            referrerPolicy="no-referrer"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[85vh] rounded-xl object-contain bg-white"
          />
        </div>
      )}
    </section>
  );
}
