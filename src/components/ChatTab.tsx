import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Flag,
  Hash,
  Loader2,
  Lock,
  MessageCircle,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { INITIAL_SEED_CHAT_MESSAGES } from '../data/civicContent';
import { NIGERIAN_STATES } from '../data/nigeriaLocations';
import { formatRelativeTime, getInitials } from '../lib/constants';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { buildDmThreadId, roomSlugFromState } from '../lib/phoneHash';
import type { ChatMessage, DirectMessage, DmPeer, SyncedContact, UserPrivate, VerificationStatus } from '../types';
import { FindContactsModal } from './FindContactsModal';

interface ChatTabProps {
  currentUid: string | null;
  profile: UserPrivate | null;
  isVerified: boolean;
  isAdmin: boolean;
  onRequireVerify: (actionLabel: string) => void;
  initialDmPeer?: DmPeer | null;
  onClearInitialDmPeer?: () => void;
}

interface RoomDef {
  id: string;
  name: string;
  subtitle: string;
}

const FEATURED_ROOMS: RoomDef[] = [
  { id: 'general', name: 'General RCFian Room', subtitle: 'Nationwide member dialogue' },
  { id: 'lagos', name: 'Lagos Room', subtitle: 'Lagos State local updates' },
  { id: 'fct-abuja', name: 'Abuja (FCT) Room', subtitle: 'Federal Capital Territory' },
  { id: 'rivers', name: 'Rivers Room', subtitle: 'Rivers State community updates' },
  { id: 'kano', name: 'Kano Room', subtitle: 'Kano State community updates' },
];

const FEATURED_STATE_NAMES = new Set(['Lagos', 'FCT (Abuja)', 'Rivers', 'Kano']);
const REMAINING_STATES = NIGERIAN_STATES.filter((st) => !FEATURED_STATE_NAMES.has(st));

const REPORT_REASONS = [
  'Harassment or hate speech',
  'Election misinformation',
  'Spam or scam link',
  'Personal info exposure',
];

function getCreatedMs(val: ChatMessage['createdAt'] | DirectMessage['createdAt']): number {
  if (!val) return 0;
  if (typeof val === 'string') {
    const ms = new Date(val).getTime();
    return Number.isNaN(ms) ? 0 : ms;
  }
  if (typeof val === 'object' && 'toMillis' in val && typeof val.toMillis === 'function') {
    return val.toMillis();
  }
  return 0;
}

export function ChatTab({
  currentUid,
  profile,
  isVerified,
  isAdmin,
  onRequireVerify,
  initialDmPeer,
  onClearInitialDmPeer,
}: ChatTabProps) {
  const [mode, setMode] = useState<'rooms' | 'dms'>('rooms');
  const [activeRoom, setActiveRoom] = useState<RoomDef>(FEATURED_ROOMS[0]);

  // Searchable dropdown for remaining 33 Nigerian states
  const [stateDropdownOpen, setStateDropdownOpen] = useState(false);
  const [stateSearch, setStateSearch] = useState('');

  // Room messages
  const [roomMessages, setRoomMessages] = useState<ChatMessage[]>([]);
  const [loadingRoom, setLoadingRoom] = useState(true);

  // Direct messages
  const [dmMessages, setDmMessages] = useState<DirectMessage[]>([]);
  const [activePeer, setActivePeer] = useState<DmPeer | null>(null);
  const [loadingDms, setLoadingDms] = useState(false);

  // Persisted synced contacts
  const [syncedContacts, setSyncedContacts] = useState<SyncedContact[]>([]);
  const [contactsOpen, setContactsOpen] = useState(false);

  // Composer
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');

  // Report modal
  const [reportTarget, setReportTarget] = useState<{
    collection: 'chat_messages' | 'direct_messages';
    id: string;
    roomOrThreadId: string;
    preview: string;
  } | null>(null);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [submittingReport, setSubmittingReport] = useState(false);
  const [reportToast, setReportToast] = useState('');

  const bottomRef = useRef<HTMLDivElement | null>(null);

  // Real-time Firestore listener for chat_messages
  useEffect(() => {
    setLoadingRoom(true);
    const q = query(
      collection(db, 'chat_messages'),
      where('roomId', '==', activeRoom.id),
      limit(80)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: ChatMessage[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            roomId: String(data.roomId || activeRoom.id),
            roomName: String(data.roomName || activeRoom.name),
            senderId: String(data.senderId || ''),
            senderName: String(data.senderName || 'Member'),
            senderState: String(data.senderState || 'Nigeria'),
            text: String(data.text || ''),
            createdAt: data.createdAt,
            isSeed: false,
          };
        });
        rows.sort((a, b) => getCreatedMs(a.createdAt) - getCreatedMs(b.createdAt));
        setRoomMessages(rows);
        setLoadingRoom(false);
      },
      (err) => {
        setLoadingRoom(false);
        handleFirestoreError(err, OperationType.LIST, 'chat_messages');
      }
    );
    return unsub;
  }, [activeRoom.id, activeRoom.name]);

  // Real-time Firestore listener for direct_messages (strictly scoped to current user)
  useEffect(() => {
    if (!currentUid) {
      setDmMessages([]);
      return;
    }
    setLoadingDms(true);
    const q = query(
      collection(db, 'direct_messages'),
      where('participants', 'array-contains', currentUid),
      limit(120)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: DirectMessage[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            threadId: String(data.threadId || ''),
            participants: Array.isArray(data.participants) ? data.participants.map(String) : [],
            senderId: String(data.senderId || ''),
            senderName: String(data.senderName || 'Member'),
            senderState: String(data.senderState || 'Nigeria'),
            recipientId: String(data.recipientId || ''),
            recipientName: String(data.recipientName || 'Member'),
            text: String(data.text || ''),
            createdAt: data.createdAt,
          };
        });
        rows.sort((a, b) => getCreatedMs(a.createdAt) - getCreatedMs(b.createdAt));
        setDmMessages(rows);
        setLoadingDms(false);
      },
      (err) => {
        setLoadingDms(false);
        handleFirestoreError(err, OperationType.LIST, 'direct_messages');
      }
    );
    return unsub;
  }, [currentUid]);

  // Real-time Firestore listener for owner-private syncedContacts
  useEffect(() => {
    if (!currentUid) {
      setSyncedContacts([]);
      return;
    }
    const q = query(
      collection(db, 'users', currentUid, 'syncedContacts'),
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
        handleFirestoreError(err, OperationType.LIST, `users/${currentUid}/syncedContacts`);
      }
    );
    return unsub;
  }, [currentUid]);

  // Jump directly into a DM when opened from Profile → Contact Sync
  useEffect(() => {
    if (initialDmPeer) {
      setActivePeer(initialDmPeer);
      setMode('dms');
      onClearInitialDmPeer?.();
    }
  }, [initialDmPeer, onClearInitialDmPeer]);

  const filteredRemainingStates = useMemo(() => {
    const q = stateSearch.trim().toLowerCase();
    return REMAINING_STATES.filter((st) => st.toLowerCase().includes(q));
  }, [stateSearch]);

  const displayedRoomMessages = useMemo(() => {
    if (roomMessages.length > 0) return roomMessages;
    return INITIAL_SEED_CHAT_MESSAGES[activeRoom.id] || [];
  }, [roomMessages, activeRoom.id]);

  // Group direct messages into threads
  const dmThreads = useMemo(() => {
    if (!currentUid) return [];
    const map = new Map<string, { peer: DmPeer; lastMessage: DirectMessage }>();
    for (const msg of dmMessages) {
      const otherIsSender = msg.senderId !== currentUid;
      const peerId = otherIsSender ? msg.senderId : msg.recipientId;
      const peerName = otherIsSender ? msg.senderName : msg.recipientName;
      const peerState = otherIsSender ? msg.senderState : 'Member';
      map.set(msg.threadId, {
        peer: {
          uid: peerId,
          displayName: peerName,
          state: peerState,
          verificationStatus: 'verified',
        },
        lastMessage: msg,
      });
    }
    return Array.from(map.values()).sort(
      (a, b) => getCreatedMs(b.lastMessage.createdAt) - getCreatedMs(a.lastMessage.createdAt)
    );
  }, [dmMessages, currentUid]);

  const activeThreadId = currentUid && activePeer ? buildDmThreadId(currentUid, activePeer.uid) : null;
  const activeDmThreadMessages = useMemo(
    () => (activeThreadId ? dmMessages.filter((m) => m.threadId === activeThreadId) : []),
    [dmMessages, activeThreadId]
  );

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [displayedRoomMessages.length, activeDmThreadMessages.length, activeRoom.id, activeThreadId, mode]);

  async function handleSendRoomMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!isVerified || !profile) {
      onRequireVerify('send chat messages');
      return;
    }
    const text = draft.trim();
    if (!text) return;

    setSendError('');
    setSending(true);
    try {
      const msgRef = doc(collection(db, 'chat_messages'));
      await setDoc(msgRef, {
        id: msgRef.id,
        roomId: activeRoom.id,
        roomName: activeRoom.name,
        senderId: profile.uid,
        senderName: profile.fullName,
        senderState: profile.state,
        text,
        createdAt: serverTimestamp(),
      });
      setDraft('');
    } catch (err) {
      setSendError('Could not send message. Confirm your Verified Voter status.');
      handleFirestoreError(err, OperationType.CREATE, 'chat_messages');
    } finally {
      setSending(false);
    }
  }

  async function handleSendDm(e: React.FormEvent) {
    e.preventDefault();
    if (!isVerified || !profile || !activePeer || !currentUid) {
      onRequireVerify('send direct messages');
      return;
    }
    const text = draft.trim();
    if (!text) return;

    setSendError('');
    setSending(true);
    try {
      const participants = [currentUid, activePeer.uid].sort();
      const threadId = participants.join('_');
      const msgRef = doc(collection(db, 'direct_messages'));
      await setDoc(msgRef, {
        id: msgRef.id,
        threadId,
        participants,
        senderId: profile.uid,
        senderName: profile.fullName,
        senderState: profile.state,
        recipientId: activePeer.uid,
        recipientName: activePeer.displayName,
        text,
        createdAt: serverTimestamp(),
      });
      setDraft('');
    } catch (err) {
      setSendError('Could not send direct message. Confirm your Verified Voter status.');
      handleFirestoreError(err, OperationType.CREATE, 'direct_messages');
    } finally {
      setSending(false);
    }
  }

  async function handleInstantDelete(
    col: 'chat_messages' | 'direct_messages',
    messageId: string
  ) {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, col, messageId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${col}/${messageId}`);
    }
  }

  async function handleSubmitReport() {
    if (!reportTarget || !currentUid) {
      setReportTarget(null);
      onRequireVerify('report a message (sign in first)');
      return;
    }
    setSubmittingReport(true);
    try {
      const reportRef = doc(collection(db, 'message_reports'));
      await setDoc(reportRef, {
        id: reportRef.id,
        messageId: reportTarget.id,
        messageCollection: reportTarget.collection,
        roomOrThreadId: reportTarget.roomOrThreadId,
        messagePreview: reportTarget.preview.slice(0, 280),
        reporterId: currentUid,
        reason: reportReason,
        createdAt: serverTimestamp(),
      });
      setReportTarget(null);
      setReportToast('Report submitted for admin review.');
      window.setTimeout(() => setReportToast(''), 2800);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'message_reports');
    } finally {
      setSubmittingReport(false);
    }
  }

  function handleSelectStateRoom(stateName: string) {
    setActiveRoom({
      id: roomSlugFromState(stateName),
      name: `${stateName} Room`,
      subtitle: `${stateName} local state room`,
    });
    setMode('rooms');
    setStateDropdownOpen(false);
    setStateSearch('');
  }

  const isCustomStateRoom = !FEATURED_ROOMS.some((r) => r.id === activeRoom.id);

  return (
    <div className="space-y-4">
      {reportToast && (
        <div className="fixed bottom-20 md:bottom-6 right-4 z-50 px-4 py-2.5 rounded-xl bg-[#0b3d28] text-white text-xs font-semibold shadow-lg inline-flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-300" />
          <span>{reportToast}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Sidebar: Rooms / DMs / Contacts */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#111d17]">
                Community Chat
              </h1>
              <p className="text-xs text-[#52635a] mt-0.5">
                Real-time state rooms & private 1-on-1 DMs.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setContactsOpen(true)}
              className="min-h-[40px] px-3 rounded-xl bg-[#e7f4ee] border border-[#b7dfcb] text-[#006b40] text-xs font-semibold hover:bg-[#d7eee3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Users className="w-3.5 h-3.5" />
              <span>
                {syncedContacts.length > 0 ? `Sync Contacts (${syncedContacts.length})` : 'Sync Contacts'}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-2 p-1 bg-[#eef2f0] rounded-xl">
            <button
              type="button"
              onClick={() => setMode('rooms')}
              className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                mode === 'rooms' ? 'bg-white text-[#111d17] shadow-xs' : 'text-[#52635a]'
              }`}
            >
              State Rooms
            </button>
            <button
              type="button"
              onClick={() => setMode('dms')}
              className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                mode === 'dms' ? 'bg-white text-[#111d17] shadow-xs' : 'text-[#52635a]'
              }`}
            >
              Direct Messages
            </button>
          </div>

          {mode === 'rooms' ? (
            <div className="space-y-3">
              <div className="flex lg:flex-col gap-2 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0">
                {FEATURED_ROOMS.map((room) => {
                  const active = activeRoom.id === room.id;
                  return (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() => setActiveRoom(room)}
                      className={`text-left min-h-[48px] px-4 py-2.5 rounded-2xl border transition-colors shrink-0 lg:w-full ${
                        active
                          ? 'bg-[#008751] border-[#008751] text-white'
                          : 'bg-white border-[#dfe6e2] text-[#111d17] hover:border-[#b9c7c0]'
                      }`}
                    >
                      <div className="flex items-center gap-2 text-sm font-semibold whitespace-nowrap">
                        <Hash className="w-4 h-4 shrink-0 opacity-80" />
                        <span>{room.name}</span>
                      </div>
                      <p
                        className={`hidden lg:block text-xs mt-0.5 ${
                          active ? 'text-white/85' : 'text-[#52635a]'
                        }`}
                      >
                        {room.subtitle}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Searchable Dropdown for Remaining Nigerian States */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setStateDropdownOpen((o) => !o)}
                  className={`w-full min-h-[44px] px-4 rounded-xl border text-left text-xs font-semibold flex items-center justify-between gap-2 transition-colors ${
                    isCustomStateRoom
                      ? 'bg-[#e7f4ee] border-[#008751] text-[#006b40]'
                      : 'bg-white border-[#dfe6e2] text-[#111d17] hover:border-[#b9c7c0]'
                  }`}
                >
                  <span className="truncate">
                    {isCustomStateRoom
                      ? `Selected: ${activeRoom.name}`
                      : 'All Other Nigerian States (33)'}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 shrink-0 transition-transform ${
                      stateDropdownOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {stateDropdownOpen && (
                  <div className="absolute left-0 right-0 mt-2 z-20 bg-white border border-[#dfe6e2] rounded-2xl shadow-xl overflow-hidden">
                    <div className="p-2.5 border-b border-[#eef2f0] relative">
                      <Search className="w-3.5 h-3.5 text-[#52635a] absolute left-5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={stateSearch}
                        onChange={(e) => setStateSearch(e.target.value)}
                        placeholder="Search Nigerian state..."
                        className="w-full min-h-[38px] pl-8 pr-3 rounded-lg bg-[#f6f8f7] border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none"
                        autoFocus
                      />
                    </div>
                    <div className="max-h-56 overflow-y-auto py-1">
                      {filteredRemainingStates.length === 0 ? (
                        <p className="px-4 py-3 text-xs text-[#52635a]">No matching state</p>
                      ) : (
                        filteredRemainingStates.map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => handleSelectStateRoom(st)}
                            className="w-full text-left px-4 py-2.5 text-xs font-medium text-[#111d17] hover:bg-[#e7f4ee] hover:text-[#006b40] transition-colors flex items-center justify-between"
                          >
                            <span>{st} Room</span>
                            {activeRoom.id === roomSlugFromState(st) && (
                              <Check className="w-3.5 h-3.5 text-[#008751]" />
                            )}
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {!currentUid ? (
                <div className="bg-white border border-[#dfe6e2] rounded-2xl p-5 text-center space-y-2">
                  <p className="text-sm font-semibold text-[#111d17]">Sign in for Direct Messages</p>
                  <p className="text-xs text-[#52635a]">
                    Match contacts in memory and message verified members 1-on-1.
                  </p>
                </div>
              ) : dmThreads.length === 0 && syncedContacts.length === 0 && !activePeer ? (
                <div className="bg-white border border-[#dfe6e2] rounded-2xl p-5 text-center space-y-3">
                  <MessageCircle className="w-6 h-6 text-[#008751] mx-auto opacity-80" />
                  <p className="text-sm font-semibold text-[#111d17]">No 1-on-1 threads yet</p>
                  <button
                    type="button"
                    onClick={() => setContactsOpen(true)}
                    className="min-h-[40px] px-4 rounded-xl bg-[#008751] text-white text-xs font-semibold hover:bg-[#006b40]"
                  >
                    Sync Contacts
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  {activePeer && !dmThreads.some((t) => t.peer.uid === activePeer.uid) && (
                    <button
                      type="button"
                      onClick={() => setActivePeer(activePeer)}
                      className="w-full text-left p-3.5 rounded-2xl bg-[#008751] text-white"
                    >
                      <p className="text-sm font-semibold truncate">{activePeer.displayName}</p>
                      <p className="text-xs text-white/80">New 1-on-1 conversation</p>
                    </button>
                  )}
                  {dmThreads.map((thread) => {
                    const active = activePeer?.uid === thread.peer.uid;
                    return (
                      <button
                        key={thread.peer.uid}
                        type="button"
                        onClick={() => setActivePeer(thread.peer)}
                        className={`w-full text-left p-3.5 rounded-2xl border transition-colors ${
                          active
                            ? 'bg-[#008751] border-[#008751] text-white'
                            : 'bg-white border-[#dfe6e2] text-[#111d17] hover:border-[#b9c7c0]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold truncate">
                            {thread.peer.displayName}
                          </span>
                          <span
                            className={`text-[11px] shrink-0 ${
                              active ? 'text-white/80' : 'text-[#52635a]'
                            }`}
                          >
                            {formatRelativeTime(thread.lastMessage.createdAt)}
                          </span>
                        </div>
                        <p
                          className={`text-xs mt-1 truncate ${
                            active ? 'text-white/85' : 'text-[#52635a]'
                          }`}
                        >
                          {thread.lastMessage.text}
                        </p>
                      </button>
                    );
                  })}
                  {syncedContacts.some((c) => !dmThreads.some((t) => t.peer.uid === c.peerUid) && activePeer?.uid !== c.peerUid) && (
                    <div className="pt-2 space-y-2">
                      <p className="text-[11px] font-semibold text-[#52635a] px-1">
                        Synced Contacts
                      </p>
                      {syncedContacts
                        .filter((c) => !dmThreads.some((t) => t.peer.uid === c.peerUid) && activePeer?.uid !== c.peerUid)
                        .map((contact) => (
                          <button
                            key={contact.peerUid}
                            type="button"
                            onClick={() =>
                              setActivePeer({
                                uid: contact.peerUid,
                                displayName: contact.displayName,
                                state: contact.state,
                                verificationStatus: contact.verificationStatus,
                              })
                            }
                            className="w-full text-left p-3 rounded-2xl bg-white border border-[#dfe6e2] hover:border-[#008751]/50 transition-colors flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-sm font-semibold text-[#111d17] truncate">
                                  {contact.displayName}
                                </span>
                                {contact.verificationStatus === 'verified' && (
                                  <ShieldCheck className="w-3.5 h-3.5 text-[#008751] shrink-0" />
                                )}
                              </div>
                              <p className="text-[11px] text-[#52635a] truncate">
                                {contact.state} · Tap to message
                              </p>
                            </div>
                            <MessageCircle className="w-4 h-4 text-[#008751] shrink-0" />
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </aside>

        {/* Active Conversation Panel */}
        <section className="lg:col-span-8 bg-white border border-[#dfe6e2] rounded-2xl flex flex-col min-h-[540px] max-h-[74vh] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#dfe6e2] flex items-center justify-between gap-3">
            {mode === 'rooms' ? (
              <div className="min-w-0">
                <h2 className="font-display text-base font-bold text-[#111d17] truncate">
                  {activeRoom.name}
                </h2>
                <p className="text-xs text-[#52635a] truncate">{activeRoom.subtitle}</p>
              </div>
            ) : (
              <div className="min-w-0 flex items-center gap-3">
                {activePeer ? (
                  <>
                    <div className="w-9 h-9 rounded-full bg-[#e7f4ee] text-[#006b40] text-xs font-bold flex items-center justify-center shrink-0">
                      {getInitials(activePeer.displayName)}
                    </div>
                    <div className="min-w-0">
                      <h2 className="font-display text-base font-bold text-[#111d17] truncate">
                        {activePeer.displayName}
                      </h2>
                      <p className="text-xs text-[#52635a] truncate">
                        Private 1-on-1 Direct Message · {activePeer.state}
                      </p>
                    </div>
                  </>
                ) : (
                  <h2 className="font-display text-base font-bold text-[#111d17]">
                    Select a conversation
                  </h2>
                )}
              </div>
            )}
          </div>

          {/* Message Feed */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-[#f7faf8]">
            {mode === 'rooms' ? (
              loadingRoom ? (
                <div className="py-12 flex items-center justify-center gap-2 text-sm text-[#52635a]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#008751]" />
                  <span>Loading messages...</span>
                </div>
              ) : displayedRoomMessages.length === 0 ? (
                <div className="py-14 text-center space-y-1">
                  <p className="text-sm font-semibold text-[#111d17]">
                    Start the conversation in {activeRoom.name}
                  </p>
                  <p className="text-xs text-[#52635a]">
                    Verified Voters can share factual updates with members across this state.
                  </p>
                </div>
              ) : (
                displayedRoomMessages.map((msg) => {
                  const isMine = Boolean(currentUid && msg.senderId === currentUid);
                  return (
                    <div
                      key={msg.id}
                      className={`group flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                    >
                      <div className="flex items-center gap-1.5 text-[11px] text-[#52635a] mb-1 px-1">
                        <span className="font-semibold text-[#111d17]">
                          {isMine ? 'You' : msg.senderName}
                        </span>
                        <ShieldCheck
                          className="w-3.5 h-3.5 text-[#008751]"
                          aria-label="Verified Voter"
                        />
                        <span>{msg.senderState}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatRelativeTime(msg.createdAt)}</span>
                      </div>

                      <div className={`flex items-end gap-1.5 ${isMine ? 'flex-row-reverse' : 'flex-row'}`}>
                        <div
                          className={`max-w-[85%] sm:max-w-[440px] px-4 py-2.5 rounded-2xl text-sm leading-relaxed shadow-2xs ${
                            isMine
                              ? 'bg-[#008751] text-white rounded-br-md'
                              : 'bg-white border border-[#dfe6e2] text-[#111d17] rounded-bl-md'
                          }`}
                        >
                          {msg.text}
                        </div>

                        {!msg.isSeed && (
                          <div className="flex items-center gap-0.5 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                            {!isMine && (
                              <button
                                type="button"
                                aria-label="Report message"
                                onClick={() => {
                                  setReportReason(REPORT_REASONS[0]);
                                  setReportTarget({
                                    collection: 'chat_messages',
                                    id: msg.id,
                                    roomOrThreadId: msg.roomId,
                                    preview: msg.text,
                                  });
                                }}
                                className="w-7 h-7 rounded-lg text-[#52635a] hover:bg-amber-50 hover:text-amber-800 flex items-center justify-center"
                              >
                                <Flag className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {isAdmin && (
                              <button
                                type="button"
                                aria-label="Delete message immediately"
                                onClick={() => handleInstantDelete('chat_messages', msg.id)}
                                className="w-7 h-7 rounded-lg text-red-700 hover:bg-red-50 flex items-center justify-center"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )
            ) : loadingDms ? (
              <div className="py-12 flex items-center justify-center gap-2 text-sm text-[#52635a]">
                <Loader2 className="w-4 h-4 animate-spin text-[#008751]" />
                <span>Loading direct messages...</span>
              </div>
            ) : !activePeer ? (
              <div className="py-14 text-center space-y-3">
                <p className="text-sm font-semibold text-[#111d17]">
                  Choose a thread or match friends in your contacts
                </p>
                <button
                  type="button"
                  onClick={() => setContactsOpen(true)}
                  className="min-h-[42px] px-4 rounded-xl bg-[#008751] text-white text-xs font-semibold hover:bg-[#006b40]"
                >
                  Find Members in Contacts
                </button>
              </div>
            ) : activeDmThreadMessages.length === 0 ? (
              <div className="py-14 text-center text-xs text-[#52635a]">
                Send your first private message to {activePeer.displayName}.
              </div>
            ) : (
              activeDmThreadMessages.map((msg) => {
                const isMine = msg.senderId === currentUid;
                return (
                  <div
                    key={msg.id}
                    className={`group flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                  >
                    <div className="flex items-center gap-1.5 text-[11px] text-[#52635a] mb-1 px-1">
                      <span className="font-semibold text-[#111d17]">
                        {isMine ? 'You' : msg.senderName}
                      </span>
                      <ShieldCheck className="w-3.5 h-3.5 text-[#008751]" />
                      <span>{formatRelativeTime(msg.createdAt)}</span>
                    </div>
                    <div className={`flex items-end gap-1.5 ${isMine ? 'flex-row-reverse' : 'flex-row'}`}>
                      <div
                        className={`max-w-[85%] sm:max-w-[440px] px-4 py-2.5 rounded-2xl text-sm leading-relaxed ${
                          isMine
                            ? 'bg-[#008751] text-white rounded-br-md'
                            : 'bg-white border border-[#dfe6e2] text-[#111d17] rounded-bl-md'
                        }`}
                      >
                        {msg.text}
                      </div>
                      <div className="flex items-center gap-0.5 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                        {!isMine && (
                          <button
                            type="button"
                            aria-label="Report direct message"
                            onClick={() => {
                              setReportReason(REPORT_REASONS[0]);
                              setReportTarget({
                                collection: 'direct_messages',
                                id: msg.id,
                                roomOrThreadId: msg.threadId,
                                preview: msg.text,
                              });
                            }}
                            className="w-7 h-7 rounded-lg text-[#52635a] hover:bg-amber-50 hover:text-amber-800 flex items-center justify-center"
                          >
                            <Flag className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            aria-label="Delete message immediately"
                            onClick={() => handleInstantDelete('direct_messages', msg.id)}
                            className="w-7 h-7 rounded-lg text-red-700 hover:bg-red-50 flex items-center justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={bottomRef} />
          </div>

          {/* Composer (strictly gated to verified voters) */}
          <div className="p-4 border-t border-[#dfe6e2] bg-white">
            {sendError && (
              <div className="flex items-center gap-2 text-xs text-red-700 mb-2">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{sendError}</span>
              </div>
            )}
            {isVerified && (mode === 'rooms' || activePeer) ? (
              <form
                onSubmit={mode === 'rooms' ? handleSendRoomMessage : handleSendDm}
                className="flex items-center gap-2.5"
              >
                <input
                  type="text"
                  maxLength={1000}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={
                    mode === 'rooms'
                      ? `Message ${activeRoom.name}...`
                      : `Message ${activePeer?.displayName}...`
                  }
                  className="flex-1 min-h-[46px] px-4 rounded-xl border border-[#dfe6e2] text-sm focus:border-[#008751] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sending || !draft.trim()}
                  aria-label="Send message"
                  className="min-w-[46px] min-h-[46px] rounded-xl bg-[#008751] text-white flex items-center justify-center hover:bg-[#006b40] disabled:opacity-50 transition-colors"
                >
                  {sending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => onRequireVerify('send messages in chat')}
                className="w-full min-h-[46px] rounded-xl border border-[#dfe6e2] bg-[#f6f8f7] text-sm font-medium text-[#52635a] hover:bg-[#eef3f0] flex items-center justify-center gap-2 transition-colors"
              >
                <Lock className="w-4 h-4 text-[#008751]" />
                <span>
                  {!isVerified
                    ? 'Verified Voters only — tap to verify your account'
                    : 'Select a contact to start messaging'}
                </span>
              </button>
            )}
          </div>
        </section>
      </div>

      {/* Report Message Modal */}
      {reportTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setReportTarget(null)}
        >
          <div
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-[#dfe6e2] p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-[#111d17]">Report Message</h3>
                <p className="text-xs text-[#52635a] mt-0.5 line-clamp-2">
                  "{reportTarget.preview}"
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                aria-label="Close report modal"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#52635a] hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2">
              {REPORT_REASONS.map((reason) => (
                <button
                  key={reason}
                  type="button"
                  onClick={() => setReportReason(reason)}
                  className={`w-full text-left min-h-[42px] px-4 rounded-xl border text-xs font-semibold transition-colors ${
                    reportReason === reason
                      ? 'bg-amber-50 border-amber-400 text-amber-950'
                      : 'bg-white border-[#dfe6e2] text-[#35463e] hover:bg-slate-50'
                  }`}
                >
                  {reason}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={submittingReport}
              onClick={handleSubmitReport}
              className="w-full min-h-[46px] rounded-xl bg-[#008751] text-white text-sm font-semibold hover:bg-[#006b40] disabled:opacity-60 inline-flex items-center justify-center gap-2"
            >
              {submittingReport && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Submit Report</span>
            </button>
          </div>
        </div>
      )}

      {/* Privacy-First Persistent Contact Sync Modal */}
      <FindContactsModal
        open={contactsOpen}
        currentUid={currentUid}
        syncedContacts={syncedContacts}
        onClose={() => setContactsOpen(false)}
        onStartDm={(peer) => {
          setActivePeer(peer);
          setMode('dms');
        }}
      />
    </div>
  );
}
