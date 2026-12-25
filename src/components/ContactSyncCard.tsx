import { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  setDoc,
} from 'firebase/firestore';
import {
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  Users,
} from 'lucide-react';
import { formatRelativeTime, isValidNigerianPhone, normalizeNigerianPhone } from '../lib/constants';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { hashNormalizedPhone } from '../lib/phoneHash';
import type { DmPeer, SyncedContact, UserPrivate, VerificationStatus } from '../types';
import { FindContactsModal } from './FindContactsModal';

interface ContactSyncCardProps {
  profile: UserPrivate;
  onStartDm: (peer: DmPeer) => void;
}

export function ContactSyncCard({ profile, onStartDm }: ContactSyncCardProps) {
  const [discoverable, setDiscoverable] = useState<boolean | null>(null);
  const [toggling, setToggling] = useState(false);
  const [syncedContacts, setSyncedContacts] = useState<SyncedContact[]>([]);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [feedback, setFeedback] = useState('');

  const normalizedPhone = normalizeNigerianPhone(profile.phone);
  const validPhone = isValidNigerianPhone(normalizedPhone);

  useEffect(() => {
    let active = true;
    async function checkIndex() {
      if (!validPhone) {
        if (active) setDiscoverable(false);
        return;
      }
      try {
        const hash = await hashNormalizedPhone(normalizedPhone);
        const snap = await getDoc(doc(db, 'contact_hashes', hash));
        if (active) {
          setDiscoverable(snap.exists() && snap.data()?.uid === profile.uid);
        }
      } catch {
        if (active) setDiscoverable(false);
      }
    }
    checkIndex();
    return () => {
      active = false;
    };
  }, [normalizedPhone, validPhone, profile.uid]);

  useEffect(() => {
    const q = query(
      collection(db, 'users', profile.uid, 'syncedContacts'),
      limit(60)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: SyncedContact[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            peerUid: String(data.peerUid || d.id),
            displayName: String(data.displayName || 'Member'),
            state: String(data.state || 'Nigeria'),
            verificationStatus: (data.verificationStatus || 'unverified') as VerificationStatus,
            syncedAt: data.syncedAt,
          };
        });
        setSyncedContacts(rows);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `users/${profile.uid}/syncedContacts`);
      }
    );
    return unsub;
  }, [profile.uid]);

  async function handleToggleDiscoverable() {
    if (!validPhone) {
      setFeedback('Add a valid +234 phone number on your profile to enable contact discovery.');
      return;
    }
    setToggling(true);
    setFeedback('');
    try {
      const hash = await hashNormalizedPhone(normalizedPhone);
      const ref = doc(db, 'contact_hashes', hash);
      if (discoverable) {
        await deleteDoc(ref);
        setDiscoverable(false);
        setFeedback('Your phone hash has been removed from contact discovery.');
      } else {
        await setDoc(ref, {
          uid: profile.uid,
          displayName: profile.fullName.slice(0, 120),
          state: profile.state.slice(0, 40),
          verificationStatus: profile.verificationStatus,
        });
        setDiscoverable(true);
        setFeedback('Members with your saved number can now find you on RCFian Connect.');
      }
    } catch (err) {
      setFeedback('Could not update contact discovery setting.');
      handleFirestoreError(err, OperationType.WRITE, 'contact_hashes');
    } finally {
      setToggling(false);
    }
  }

  const latestSync = syncedContacts
    .map((c) => c.syncedAt)
    .find((t) => Boolean(t));

  return (
    <>
      <section className="bg-white border border-[#dfe6e2] rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-[#e7f4ee] text-[#008751] flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-[#111d17]">Contact Sync</h2>
              <p className="text-xs text-[#52635a] mt-0.5 leading-relaxed">
                {syncedContacts.length > 0
                  ? `${syncedContacts.length} synced member${syncedContacts.length === 1 ? '' : 's'}${latestSync ? ` · Last synced ${formatRelativeTime(latestSync)}` : ''}`
                  : 'Match phone contacts in memory using SHA-256 hashes without uploading raw address books.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSyncModalOpen(true)}
            className="min-h-[44px] px-4 rounded-xl bg-[#008751] text-white text-xs font-semibold hover:bg-[#006b40] inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Sync Contacts</span>
          </button>
        </div>

        <div className="pt-3 border-t border-[#eef2f0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-[#35463e]">
            {discoverable ? (
              <Eye className="w-4 h-4 text-[#008751] shrink-0" />
            ) : (
              <EyeOff className="w-4 h-4 text-[#52635a] shrink-0" />
            )}
            <span>
              {discoverable === null
                ? 'Checking phone discovery status...'
                : discoverable
                ? 'Discoverable by members who have your +234 number'
                : 'Hidden from contact sync discovery'}
            </span>
          </div>

          <button
            type="button"
            disabled={toggling || discoverable === null || !validPhone}
            onClick={handleToggleDiscoverable}
            className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-1.5 disabled:opacity-50 ${
              discoverable
                ? 'border-[#dfe6e2] text-[#35463e] hover:bg-slate-50'
                : 'border-[#008751] bg-[#e7f4ee] text-[#006b40] hover:bg-[#d7eee3]'
            }`}
          >
            {toggling && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{discoverable ? 'Pause Discovery' : 'Enable Discovery'}</span>
          </button>
        </div>

        {feedback && (
          <p className="text-xs font-medium text-[#006b40]">{feedback}</p>
        )}
      </section>

      <FindContactsModal
        open={syncModalOpen}
        currentUid={profile.uid}
        syncedContacts={syncedContacts}
        onClose={() => setSyncModalOpen(false)}
        onStartDm={(peer) => {
          setSyncModalOpen(false);
          onStartDm(peer);
        }}
      />
    </>
  );
}
