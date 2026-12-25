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
  Flag,
  Hash,
  Loader2,
  Lock,
  MessageCircle,
  Plus,
  Send,
  ShieldCheck,
  Smile,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { INITIAL_SEED_CHAT_MESSAGES } from '../data/civicContent';
import { formatRelativeTime, getInitials } from '../lib/constants';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { buildDmThreadId, roomSlugFromState } from '../lib/phoneHash';
import type {
  ChatMessage,
  ChatRoom,
  DirectMessage,
  DmPeer,
  RoomAccessScope,
  SyncedContact,
  UserPrivate,
  VerificationStatus,
} from '../types';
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

const BUILTIN_CONSTITUENCY_ROOMS: ChatRoom[] = [
  {
    id: 'general',
    name: 'General RCFian Room',
    subtitle: 'Privileged for all members · Oshodi-Isolo II',
    accessScope: 'all',
    isBuiltIn: true,
  },
  {
    id: 'isolo-lcda',
    name: 'Isolo Room',
    subtitle: 'Privileged for Isolo LCDA only',
    accessScope: 'isolo',
    isBuiltIn: true,
  },
  {
    id: 'ejigbo-lcda',
    name: 'Ejigbo Room',
    subtitle: 'Privileged for Ejigbo LCDA only',
    accessScope: 'ejigbo',
    isBuiltIn: true,
  },
  {
    id: 'admin-room',
    name: 'Admin Room',
    subtitle: 'Privileged to Admins Only',
    accessScope: 'admin',
    isBuiltIn: true,
  },
  {
    id: 'play-gang',
    name: 'Isolo Wonu Ejigbo Play Gang',
    subtitle: 'For all non-political discussions',
    accessScope: 'all',
    isBuiltIn: true,
  },
];

const SCOPE_LABELS: Record<RoomAccessScope, string> = {
  all: 'All Members',
  isolo: 'Isolo LCDA Only',
  ejigbo: 'Ejigbo LCDA Only',
  admin: 'Admins Only',
};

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
  const [customRooms, setCustomRooms] = useState<ChatRoom[]>([]);
  const [activeRoomId, setActiveRoomId] = useState<string>('general');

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

  // Admin Create Room modal
  const [createRoomOpen, setCreateRoomOpen] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomSubtitle, setNewRoomSubtitle] = useState('');
  const [newRoomScope, setNewRoomScope] = useState<RoomAccessScope>('all');
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [roomFormError, setRoomFormError] = useState('');
  const [confirmDeleteRoomId, setConfirmDeleteRoomId] = useState<string | null>(null);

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

  const lgaLower = (profile?.lga || '').toLowerCase();

  function canAccessRoom(room: ChatRoom): boolean {
    if (isAdmin) return true;
    if (room.accessScope === 'all') return true;
    if (room.accessScope === 'admin') return false;
    if (room.accessScope === 'isolo') return isVerified && lgaLower.includes('isolo');
    if (room.accessScope === 'ejigbo') return isVerified && lgaLower.includes('ejigbo');
    return false;
  }

  function canPostInRoom(room: ChatRoom): boolean {
    if (room.accessScope === 'admin') return isAdmin;
    if (isAdmin) return true;
    if (!isVerified) return false;
    if (room.accessScope === 'isolo') return lgaLower.includes('isolo');
    if (room.accessScope === 'ejigbo') return lgaLower.includes('ejigbo');
    return true;
  }

  // Real-time Firestore listener for admin-created custom constituency rooms
  useEffect(() => {
    const allowedScopes: RoomAccessScope[] = isAdmin
      ? ['all', 'isolo', 'ejigbo', 'admin']
      : ['all', 'isolo', 'ejigbo'];
    const q = query(
      collection(db, 'chat_rooms'),
      where('accessScope', 'in', allowedScopes),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: ChatRoom[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            name: String(data.name || 'Constituency Room'),
            subtitle: String(data.subtitle || 'Oshodi-Isolo Constituency II'),
            accessScope: (data.accessScope || 'all') as RoomAccessScope,
            createdBy: data.createdBy ? String(data.createdBy) : undefined,
            createdAt: data.createdAt,
            isBuiltIn: false,
          };
        });
        setCustomRooms(rows);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'chat_rooms');
      }
    );
    return unsub;
  }, [isAdmin]);

  const visibleRooms = useMemo(() => {
    const combined = [...BUILTIN_CONSTITUENCY_ROOMS, ...customRooms];
    return isAdmin ? combined : combined.filter((r) => r.accessScope !== 'admin');
  }, [customRooms, isAdmin]);

  const activeRoom = useMemo(() => {
    return visibleRooms.find((r) => r.id === activeRoomId) || visibleRooms[0];
  }, [visibleRooms, activeRoomId]);

  const activeRoomAccessible = canAccessRoom(activeRoom);
  const activeRoomCanPost = canPostInRoom(activeRoom);

  // Real-time Firestore listener for chat_messages (only when user has privilege to read)
  useEffect(() => {
    if (!activeRoomAccessible) {
      setRoomMessages([]);
      setLoadingRoom(false);
      return;
    }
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
            senderState: String(data.senderState || 'Oshodi-Isolo II'),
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
  }, [activeRoom.id, activeRoom.name, activeRoomAccessible]);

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
            senderState: String(data.senderState || 'Oshodi-Isolo II'),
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
    const q = query(collection(db, 'users', currentUid, 'syncedContacts'), limit(60));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: SyncedContact[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            peerUid: String(data.peerUid || d.id),
            displayName: String(data.displayName || 'Member'),
            state: String(data.state || 'Lagos'),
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

  useEffect(() => {
    if (initialDmPeer) {
      setActivePeer(initialDmPeer);
      setMode('dms');
      onClearInitialDmPeer?.();
    }
  }, [initialDmPeer, onClearInitialDmPeer]);

  const displayedRoomMessages = useMemo(() => {
    if (!activeRoomAccessible) return [];
    if (roomMessages.length > 0) return roomMessages;
    return INITIAL_SEED_CHAT_MESSAGES[activeRoom.id] || [];
  }, [roomMessages, activeRoom.id, activeRoomAccessible]);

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

  const activeThreadId =
    currentUid && activePeer ? buildDmThreadId(currentUid, activePeer.uid) : null;
  const activeDmThreadMessages = useMemo(
    () => (activeThreadId ? dmMessages.filter((m) => m.threadId === activeThreadId) : []),
    [dmMessages, activeThreadId]
  );

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [displayedRoomMessages.length, activeDmThreadMessages.length, activeRoom.id, activeThreadId, mode]);

  async function handleCreateRoom(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin || !currentUid) return;
    const name = newRoomName.trim();
    const subtitle = newRoomSubtitle.trim();
    if (name.length < 2) {
      setRoomFormError('Enter a room name (at least 2 characters).');
      return;
    }
    if (subtitle.length < 2) {
      setRoomFormError('Enter a short room description.');
      return;
    }
    setRoomFormError('');
    setCreatingRoom(true);
    try {
      const baseSlug = roomSlugFromState(name).slice(0, 44) || 'room';
      const roomId = `${baseSlug}-${Date.now().toString(36).slice(-4)}`;
      await setDoc(doc(db, 'chat_rooms', roomId), {
        id: roomId,
        name: name.slice(0, 80),
        subtitle: subtitle.slice(0, 160),
        accessScope: newRoomScope,
        createdBy: currentUid,
        createdAt: serverTimestamp(),
      });
      setNewRoomName('');
      setNewRoomSubtitle('');
      setNewRoomScope('all');
      setCreateRoomOpen(false);
      setActiveRoomId(roomId);
      setMode('rooms');
      setReportToast(`Created room "${name}"`);
      window.setTimeout(() => setReportToast(''), 2800);
    } catch (err) {
      setRoomFormError('Could not create room. Ensure your admin email is verified.');
      handleFirestoreError(err, OperationType.CREATE, 'chat_rooms');
    } finally {
      setCreatingRoom(false);
    }
  }

  async function handleDeleteCustomRoom(roomId: string) {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'chat_rooms', roomId));
      setConfirmDeleteRoomId(null);
      if (activeRoomId === roomId) {
        setActiveRoomId('general');
      }
      setReportToast('Custom room removed');
      window.setTimeout(() => setReportToast(''), 2400);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `chat_rooms/${roomId}`);
    }
  }

  async function handleSendRoomMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!activeRoomCanPost) {
      if (!isVerified && !isAdmin) onRequireVerify('send messages in chat');
      return;
    }
    const text = draft.trim();
    if (!text) return;
    const senderId = currentUid || profile?.uid;
    if (!senderId) {
      onRequireVerify('send messages in chat');
      return;
    }

    setSendError('');
    setSending(true);
    try {
      const msgRef = doc(collection(db, 'chat_messages'));
      await setDoc(msgRef, {
        id: msgRef.id,
        roomId: activeRoom.id,
        roomName: activeRoom.name.slice(0, 80),
        senderId,
        senderName: (profile?.fullName || (isAdmin ? 'Admin' : 'Member')).slice(0, 120),
        senderState: (profile?.lga || profile?.state || 'Oshodi-Isolo II').slice(0, 40),
        text: text.slice(0, 1000),
        createdAt: serverTimestamp(),
      });
      setDraft('');
    } catch (err) {
      setSendError('Could not send message. Verify your access privilege for this room.');
      handleFirestoreError(err, OperationType.CREATE, 'chat_messages');
    } finally {
      setSending(false);
    }
  }

  async function handleSendDm(e: React.FormEvent) {
    e.preventDefault();
    if (!isVerified || !profile || !currentUid) {
      onRequireVerify('send direct messages');
      return;
    }
    if (!activePeer) return;
    const text = draft.trim();
    if (!text) return;

    setSendError('');
    setSending(true);
    try {
      const threadId = buildDmThreadId(currentUid, activePeer.uid);
      const participants = [currentUid, activePeer.uid].sort();
      const msgRef = doc(collection(db, 'direct_messages'));
      await setDoc(msgRef, {
        id: msgRef.id,
        threadId,
        participants,
        senderId: currentUid,
        senderName: profile.fullName.slice(0, 120),
        senderState: (profile.lga || profile.state).slice(0, 40),
        recipientId: activePeer.uid,
        recipientName: activePeer.displayName.slice(0, 120),
        text: text.slice(0, 1000),
        createdAt: serverTimestamp(),
      });
      setDraft('');
    } catch (err) {
      setSendError('Could not send direct message.');
      handleFirestoreError(err, OperationType.CREATE, 'direct_messages');
    } finally {
      setSending(false);
    }
  }

  async function handleDeleteMessage(
    collectionName: 'chat_messages' | 'direct_messages',
    messageId: string
  ) {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, collectionName, messageId));
      setReportToast('Message deleted');
      window.setTimeout(() => setReportToast(''), 2200);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${collectionName}/${messageId}`);
    }
  }

  async function handleSubmitReport() {
    if (!reportTarget || !currentUid) {
      setReportToast('Sign in to report a message');
      window.setTimeout(() => setReportToast(''), 2400);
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
      setReportToast('Report submitted for admin review');
      window.setTimeout(() => setReportToast(''), 2800);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'message_reports');
    } finally {
      setSubmittingReport(false);
    }
  }

  function getRoomIcon(room: ChatRoom) {
    if (room.id === 'play-gang') return Smile;
    if (room.accessScope === 'admin') return ShieldCheck;
    if (!canAccessRoom(room)) return Lock;
    return Hash;
  }

  return (
    <div className="space-y-4">
      {reportToast && (
        <div className="fixed bottom-20 md:bottom-6 right-4 z-50 px-4 py-2.5 rounded-xl bg-[#0b3d28] text-white text-xs font-semibold shadow-lg inline-flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-300" />
          <span>{reportToast}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Sidebar: Constituency Rooms / DMs / Contacts */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#111d17]">
                Constituency Chat
              </h1>
              <p className="text-xs text-[#52635a] mt-0.5">
                Oshodi-Isolo Constituency II rooms & 1-on-1 DMs.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setContactsOpen(true)}
              className="min-h-[40px] px-3 rounded-xl bg-[#e7f4ee] border border-[#b7dfcb] text-[#006b40] text-xs font-semibold hover:bg-[#d7eee3] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Users className="w-3.5 h-3.5" />
              <span>
                {syncedContacts.length > 0 ? `Sync (${syncedContacts.length})` : 'Sync Contacts'}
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
              Constituency Rooms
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
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setRoomFormError('');
                    setCreateRoomOpen(true);
                  }}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-[#111d17] text-white text-xs font-semibold hover:bg-[#1e3127] inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create Room</span>
                </button>
              )}

              <div className="flex lg:flex-col gap-2 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0">
                {visibleRooms.map((room) => {
                  const active = activeRoom.id === room.id;
                  const locked = !canAccessRoom(room);
                  const RoomIcon = getRoomIcon(room);
                  return (
                    <div
                      key={room.id}
                      className={`flex items-center gap-1 rounded-2xl border transition-colors shrink-0 lg:w-full ${
                        active
                          ? 'bg-[#008751] border-[#008751] text-white'
                          : 'bg-white border-[#dfe6e2] text-[#111d17] hover:border-[#b9c7c0]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveRoomId(room.id)}
                        className="flex-1 text-left min-h-[48px] px-4 py-2.5 min-w-0"
                      >
                        <div className="flex items-center gap-2 text-sm font-semibold whitespace-nowrap">
                          <RoomIcon className="w-4 h-4 shrink-0 opacity-85" />
                          <span className="truncate">{room.name}</span>
                          {locked && (
                            <span
                              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                active
                                  ? 'bg-white/20 text-white'
                                  : 'bg-amber-50 text-amber-800 border border-amber-200'
                              }`}
                            >
                              Restricted
                            </span>
                          )}
                        </div>
                        <p
                          className={`hidden lg:block text-xs mt-0.5 truncate ${
                            active ? 'text-white/85' : 'text-[#52635a]'
                          }`}
                        >
                          {room.subtitle}
                        </p>
                      </button>

                      {isAdmin && !room.isBuiltIn && (
                        confirmDeleteRoomId === room.id ? (
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomRoom(room.id)}
                            className="mr-2 px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-[10px] font-bold shrink-0"
                          >
                            Confirm
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteRoomId(room.id)}
                            aria-label={`Delete ${room.name}`}
                            className={`mr-1.5 min-w-[34px] min-h-[34px] rounded-xl flex items-center justify-center shrink-0 ${
                              active
                                ? 'text-white/85 hover:bg-white/15'
                                : 'text-red-600 hover:bg-red-50'
                            }`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {!currentUid ? (
                <div className="bg-white border border-[#dfe6e2] rounded-2xl p-5 text-center space-y-2">
                  <p className="text-sm font-semibold text-[#111d17]">Sign in for Direct Messages</p>
                  <p className="text-xs text-[#52635a]">
                    Sync contacts in memory and message verified members 1-on-1.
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
                  {syncedContacts.some(
                    (c) =>
                      !dmThreads.some((t) => t.peer.uid === c.peerUid) &&
                      activePeer?.uid !== c.peerUid
                  ) && (
                    <div className="pt-2 space-y-2">
                      <p className="text-[11px] font-semibold text-[#52635a] px-1">
                        Synced Contacts
                      </p>
                      {syncedContacts
                        .filter(
                          (c) =>
                            !dmThreads.some((t) => t.peer.uid === c.peerUid) &&
                            activePeer?.uid !== c.peerUid
                        )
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
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-base font-bold text-[#111d17] truncate">
                    {activeRoom.name}
                  </h2>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#e7f4ee] text-[#006b40] border border-[#b7dfcb]">
                    {SCOPE_LABELS[activeRoom.accessScope]}
                  </span>
                </div>
                <p className="text-xs text-[#52635a] truncate mt-0.5">{activeRoom.subtitle}</p>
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
              !activeRoomAccessible ? (
                <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center px-6 space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 flex items-center justify-center">
                    <Lock className="w-6 h-6" />
                  </div>
                  <h3 className="font-display text-base font-bold text-[#111d17]">
                    {activeRoom.accessScope === 'admin'
                      ? 'Admins Only'
                      : activeRoom.accessScope === 'isolo'
                      ? 'Isolo LCDA Members Only'
                      : 'Ejigbo LCDA Members Only'}
                  </h3>
                  <p className="text-xs text-[#52635a] max-w-sm leading-relaxed">
                    {activeRoom.accessScope === 'admin'
                      ? 'This private room is reserved strictly for verified administrators.'
                      : activeRoom.accessScope === 'isolo'
                      ? 'Only verified members registered under Isolo LCDA (or administrators) can view and post in this room.'
                      : 'Only verified members registered under Ejigbo LCDA (or administrators) can view and post in this room.'}
                  </p>
                  {!isVerified && activeRoom.accessScope !== 'admin' && (
                    <button
                      type="button"
                      onClick={() => onRequireVerify('access LCDA constituency rooms')}
                      className="min-h-[40px] px-4 rounded-xl bg-[#008751] text-white text-xs font-semibold hover:bg-[#006b40]"
                    >
                      Verify Voter Status
                    </button>
                  )}
                </div>
              ) : loadingRoom ? (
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
                    {activeRoom.id === 'play-gang'
                      ? 'Share non-political gist, sports, music, and friendly updates.'
                      : 'Verified constituency members can share updates here.'}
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
                          className={`max-w-[82%] sm:max-w-[70%] px-4 py-2.5 rounded-2xl text-sm leading-relaxed break-words shadow-2xs ${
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
                                onClick={() =>
                                  setReportTarget({
                                    collection: 'chat_messages',
                                    id: msg.id,
                                    roomOrThreadId: msg.roomId,
                                    preview: msg.text,
                                  })
                                }
                                aria-label="Report message"
                                className="min-w-[30px] min-h-[30px] rounded-lg text-[#52635a] hover:bg-slate-200 flex items-center justify-center"
                              >
                                <Flag className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => handleDeleteMessage('chat_messages', msg.id)}
                                aria-label="Delete message"
                                className="min-w-[30px] min-h-[30px] rounded-lg text-red-600 hover:bg-red-50 flex items-center justify-center"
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
            ) : !activePeer ? (
              <div className="py-16 text-center space-y-2">
                <Users className="w-7 h-7 text-[#008751] mx-auto opacity-75" />
                <p className="text-sm font-semibold text-[#111d17]">
                  Choose a thread or sync your contacts
                </p>
                <p className="text-xs text-[#52635a]">
                  Matches are checked in memory using normalized +234 hashes.
                </p>
              </div>
            ) : loadingDms ? (
              <div className="py-12 flex items-center justify-center gap-2 text-sm text-[#52635a]">
                <Loader2 className="w-4 h-4 animate-spin text-[#008751]" />
                <span>Loading direct messages...</span>
              </div>
            ) : activeDmThreadMessages.length === 0 ? (
              <div className="py-14 text-center space-y-1">
                <p className="text-sm font-semibold text-[#111d17]">
                  Say hello to {activePeer.displayName}
                </p>
                <p className="text-xs text-[#52635a]">
                  Messages here are private to the two of you.
                </p>
              </div>
            ) : (
              activeDmThreadMessages.map((msg) => {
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
                      <ShieldCheck className="w-3.5 h-3.5 text-[#008751]" />
                      <span>{formatRelativeTime(msg.createdAt)}</span>
                    </div>
                    <div className={`flex items-end gap-1.5 ${isMine ? 'flex-row-reverse' : 'flex-row'}`}>
                      <div
                        className={`max-w-[82%] sm:max-w-[70%] px-4 py-2.5 rounded-2xl text-sm leading-relaxed break-words shadow-2xs ${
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
                            onClick={() =>
                              setReportTarget({
                                collection: 'direct_messages',
                                id: msg.id,
                                roomOrThreadId: msg.threadId,
                                preview: msg.text,
                              })
                            }
                            aria-label="Report direct message"
                            className="min-w-[30px] min-h-[30px] rounded-lg text-[#52635a] hover:bg-slate-200 flex items-center justify-center"
                          >
                            <Flag className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => handleDeleteMessage('direct_messages', msg.id)}
                            aria-label="Delete direct message"
                            className="min-w-[30px] min-h-[30px] rounded-lg text-red-600 hover:bg-red-50 flex items-center justify-center"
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

          {sendError && (
            <div className="px-4 py-2 bg-red-50 border-t border-red-200 text-red-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{sendError}</span>
            </div>
          )}

          {/* Composer */}
          <div className="p-3 sm:p-4 bg-white border-t border-[#dfe6e2]">
            {mode === 'rooms' && !activeRoomAccessible ? (
              <div className="w-full min-h-[46px] rounded-xl border border-amber-200 bg-amber-50 text-xs font-semibold text-amber-900 flex items-center justify-center gap-2">
                <Lock className="w-4 h-4" />
                <span>Restricted to {SCOPE_LABELS[activeRoom.accessScope]}</span>
              </div>
            ) : mode === 'dms' && !activePeer ? (
              <p className="text-center text-xs text-[#52635a] py-2">
                Select a member from Direct Messages or Sync Contacts to start messaging.
              </p>
            ) : (mode === 'rooms' ? activeRoomCanPost : isVerified) ? (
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
                  className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#f6f8f7] border border-[#dfe6e2] text-sm focus:bg-white focus:border-[#008751] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sending || !draft.trim()}
                  aria-label="Send message"
                  className="min-w-[46px] min-h-[46px] rounded-xl bg-[#008751] text-white hover:bg-[#006b40] disabled:opacity-50 flex items-center justify-center transition-colors shrink-0"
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
                <span>Verify your PVC to send messages</span>
              </button>
            )}
          </div>
        </section>
      </div>

      {/* Admin Create Room Modal */}
      {createRoomOpen && isAdmin && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setCreateRoomOpen(false)}
        >
          <form
            onSubmit={handleCreateRoom}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-[#dfe6e2] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[#111d17]">
                  Create Constituency Room
                </h2>
                <p className="text-xs text-[#52635a] mt-0.5">
                  Oshodi-Isolo Constituency II
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateRoomOpen(false)}
                aria-label="Close create room modal"
                className="min-w-[40px] min-h-[40px] -mt-1 -mr-1 rounded-xl text-[#52635a] hover:bg-slate-100 flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {roomFormError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{roomFormError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="new-room-name" className="block text-xs font-semibold text-[#111d17]">
                Room Name
              </label>
              <input
                id="new-room-name"
                type="text"
                maxLength={80}
                value={newRoomName}
                onChange={(e) => setNewRoomName(e.target.value)}
                placeholder="e.g. Ilasamaja Ward Room"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#dfe6e2] text-sm focus:border-[#008751] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="new-room-subtitle" className="block text-xs font-semibold text-[#111d17]">
                Description
              </label>
              <input
                id="new-room-subtitle"
                type="text"
                maxLength={160}
                value={newRoomSubtitle}
                onChange={(e) => setNewRoomSubtitle(e.target.value)}
                placeholder="e.g. Local updates for Ward members"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#dfe6e2] text-sm focus:border-[#008751] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-[#111d17]">Access Privilege</p>
              <div className="grid grid-cols-2 gap-2">
                {(['all', 'isolo', 'ejigbo', 'admin'] as RoomAccessScope[]).map((scope) => (
                  <button
                    key={scope}
                    type="button"
                    onClick={() => setNewRoomScope(scope)}
                    className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold transition-colors ${
                      newRoomScope === scope
                        ? 'bg-[#008751] border-[#008751] text-white'
                        : 'bg-white border-[#dfe6e2] text-[#35463e] hover:bg-slate-50'
                    }`}
                  >
                    {SCOPE_LABELS[scope]}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={creatingRoom}
              className="w-full min-h-[46px] rounded-xl bg-[#008751] text-white text-sm font-semibold hover:bg-[#006b40] disabled:opacity-60 inline-flex items-center justify-center gap-2"
            >
              {creatingRoom && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Create Room</span>
            </button>
          </form>
        </div>
      )}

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
                <h2 className="font-display text-lg font-bold text-[#111d17]">Report Message</h2>
                <p className="text-xs text-[#52635a] mt-0.5 line-clamp-2">
                  &ldquo;{reportTarget.preview}&rdquo;
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                aria-label="Close report modal"
                className="min-w-[40px] min-h-[40px] -mt-1 -mr-1 rounded-xl text-[#52635a] hover:bg-slate-100 flex items-center justify-center"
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
