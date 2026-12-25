import React, { useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Hash,
  Loader2,
  Lock,
  MessagesSquare,
  Plus,
  Trash2,
  Unlock,
} from 'lucide-react';
import { recordAdminAuditEvent } from '../../lib/adminApi';
import { db } from '../../lib/firebase';
import type { ChatRoom, ForumBoard, ForumBoardScope, RoomAccessScope } from '../../types';

interface ForumsAndRoomsPanelProps {
  currentUid: string;
  canCreateForums: boolean;
  canCreateRooms: boolean;
  forumBoards: ForumBoard[];
  chatRooms: ChatRoom[];
  onRefresh: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

const BUILTIN_ROOM_NAMES = [
  { id: 'general', name: 'General RCFian Room', scope: 'All Members' },
  { id: 'isolo-lcda', name: 'Isolo Room', scope: 'Isolo LCDA Only' },
  { id: 'ejigbo-lcda', name: 'Ejigbo Room', scope: 'Ejigbo LCDA Only' },
  { id: 'admin-room', name: 'Admin Room', scope: 'Admins Only' },
  { id: 'play-gang', name: 'Isolo Wonu Ejigbo Play Gang', scope: 'All Members (Non-Political)' },
];

const FORUM_SCOPE_LABELS: Record<ForumBoardScope, string> = {
  all: 'All Members',
  verified: 'Verified Voters',
  isolo: 'Isolo LCDA Only',
  ejigbo: 'Ejigbo LCDA Only',
  admin: 'Admins Only',
};

const ROOM_SCOPE_LABELS: Record<RoomAccessScope, string> = {
  all: 'All Members',
  isolo: 'Isolo LCDA Only',
  ejigbo: 'Ejigbo LCDA Only',
  admin: 'Admins Only',
};

function slugifyId(input: string, prefix: string): string {
  const base = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${prefix}-${base || 'item'}-${suffix}`;
}

export function ForumsAndRoomsPanel({
  currentUid,
  canCreateForums,
  canCreateRooms,
  forumBoards,
  chatRooms,
  onRefresh,
  onNotice,
  onError,
}: ForumsAndRoomsPanelProps) {
  // Forum board form
  const [boardName, setBoardName] = useState('');
  const [boardDesc, setBoardDesc] = useState('');
  const [boardScope, setBoardScope] = useState<ForumBoardScope>('verified');
  const [boardLocked, setBoardLocked] = useState(false);
  const [savingBoard, setSavingBoard] = useState(false);
  const [confirmDeleteBoardId, setConfirmDeleteBoardId] = useState<string | null>(null);
  const [busyBoardId, setBusyBoardId] = useState<string | null>(null);

  // Chat room form
  const [roomName, setRoomName] = useState('');
  const [roomDesc, setRoomDesc] = useState('');
  const [roomScope, setRoomScope] = useState<RoomAccessScope>('all');
  const [savingRoom, setSavingRoom] = useState(false);
  const [confirmDeleteRoomId, setConfirmDeleteRoomId] = useState<string | null>(null);
  const [busyRoomId, setBusyRoomId] = useState<string | null>(null);

  async function handleCreateForumBoard(e: React.FormEvent) {
    e.preventDefault();
    if (!canCreateForums) return;
    const name = boardName.trim();
    const description = boardDesc.trim();
    if (name.length < 2 || description.length < 2) {
      onError('Enter a forum board name and short description.');
      return;
    }

    setSavingBoard(true);
    onError('');
    try {
      const id = slugifyId(name, 'board');
      await setDoc(doc(db, 'forum_boards', id), {
        id,
        name: name.slice(0, 80),
        description: description.slice(0, 240),
        accessScope: boardScope,
        locked: boardLocked,
        createdBy: currentUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await recordAdminAuditEvent({
        action: 'forum_board_created',
        targetType: 'forum_board',
        targetId: id,
        targetLabel: name,
        details: `Scope: ${FORUM_SCOPE_LABELS[boardScope]}${boardLocked ? ' (Locked)' : ''}`,
      });
      setBoardName('');
      setBoardDesc('');
      setBoardScope('verified');
      setBoardLocked(false);
      await onRefresh();
      onNotice(`Created forum board "${name}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to create forum board.');
    } finally {
      setSavingBoard(false);
    }
  }

  async function handleToggleBoardLock(board: ForumBoard) {
    if (!canCreateForums) return;
    setBusyBoardId(board.id);
    onError('');
    try {
      const nextLocked = !board.locked;
      await updateDoc(doc(db, 'forum_boards', board.id), {
        id: board.id,
        name: board.name,
        description: board.description,
        accessScope: board.accessScope,
        locked: nextLocked,
        updatedAt: serverTimestamp(),
      });
      await recordAdminAuditEvent({
        action: 'forum_board_updated',
        targetType: 'forum_board',
        targetId: board.id,
        targetLabel: board.name,
        details: nextLocked ? 'Locked board' : 'Unlocked board',
      });
      onNotice(`${nextLocked ? 'Locked' : 'Unlocked'} forum board "${board.name}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not update forum board.');
    } finally {
      setBusyBoardId(null);
    }
  }

  async function handleUpdateBoardScope(board: ForumBoard, nextScope: ForumBoardScope) {
    if (!canCreateForums) return;
    setBusyBoardId(board.id);
    onError('');
    try {
      await updateDoc(doc(db, 'forum_boards', board.id), {
        id: board.id,
        name: board.name,
        description: board.description,
        accessScope: nextScope,
        locked: board.locked,
        updatedAt: serverTimestamp(),
      });
      await recordAdminAuditEvent({
        action: 'forum_board_updated',
        targetType: 'forum_board',
        targetId: board.id,
        targetLabel: board.name,
        details: `Access changed to ${FORUM_SCOPE_LABELS[nextScope]}`,
      });
      onNotice(`Updated "${board.name}" access to ${FORUM_SCOPE_LABELS[nextScope]}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not update forum scope.');
    } finally {
      setBusyBoardId(null);
    }
  }

  async function handleDeleteBoard(board: ForumBoard) {
    if (!canCreateForums) return;
    setBusyBoardId(board.id);
    onError('');
    try {
      await deleteDoc(doc(db, 'forum_boards', board.id));
      await recordAdminAuditEvent({
        action: 'forum_board_deleted',
        targetType: 'forum_board',
        targetId: board.id,
        targetLabel: board.name,
      });
      setConfirmDeleteBoardId(null);
      await onRefresh();
      onNotice(`Deleted forum board "${board.name}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not delete forum board.');
    } finally {
      setBusyBoardId(null);
    }
  }

  async function handleCreateChatRoom(e: React.FormEvent) {
    e.preventDefault();
    if (!canCreateRooms) return;
    const name = roomName.trim();
    const subtitle = roomDesc.trim();
    if (name.length < 2 || subtitle.length < 2) {
      onError('Enter a chat room name and short description.');
      return;
    }

    setSavingRoom(true);
    onError('');
    try {
      const id = slugifyId(name, 'room');
      await setDoc(doc(db, 'chat_rooms', id), {
        id,
        name: name.slice(0, 80),
        subtitle: subtitle.slice(0, 160),
        accessScope: roomScope,
        createdBy: currentUid,
        createdAt: serverTimestamp(),
      });
      await recordAdminAuditEvent({
        action: 'chat_room_created',
        targetType: 'chat_room',
        targetId: id,
        targetLabel: name,
        details: `Access: ${ROOM_SCOPE_LABELS[roomScope]}`,
      });
      setRoomName('');
      setRoomDesc('');
      setRoomScope('all');
      await onRefresh();
      onNotice(`Created chat room "${name}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not create chat room.');
    } finally {
      setSavingRoom(false);
    }
  }

  async function handleUpdateRoomScope(room: ChatRoom, nextScope: RoomAccessScope) {
    if (!canCreateRooms) return;
    setBusyRoomId(room.id);
    onError('');
    try {
      await updateDoc(doc(db, 'chat_rooms', room.id), {
        id: room.id,
        name: room.name,
        subtitle: room.subtitle,
        accessScope: nextScope,
      });
      await recordAdminAuditEvent({
        action: 'chat_room_updated',
        targetType: 'chat_room',
        targetId: room.id,
        targetLabel: room.name,
        details: `Access changed to ${ROOM_SCOPE_LABELS[nextScope]}`,
      });
      onNotice(`Updated "${room.name}" access to ${ROOM_SCOPE_LABELS[nextScope]}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not update chat room scope.');
    } finally {
      setBusyRoomId(null);
    }
  }

  async function handleDeleteRoom(room: ChatRoom) {
    if (!canCreateRooms) return;
    setBusyRoomId(room.id);
    onError('');
    try {
      await deleteDoc(doc(db, 'chat_rooms', room.id));
      await recordAdminAuditEvent({
        action: 'chat_room_deleted',
        targetType: 'chat_room',
        targetId: room.id,
        targetLabel: room.name,
      });
      setConfirmDeleteRoomId(null);
      await onRefresh();
      onNotice(`Deleted chat room "${room.name}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not delete chat room.');
    } finally {
      setBusyRoomId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Custom Forum Boards */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <MessagesSquare className="w-4 h-4 text-[#008751]" />
          <h3 className="font-display text-sm font-bold text-[#111d17]">
            Forum Boards ({forumBoards.length})
          </h3>
        </div>

        {canCreateForums ? (
          <form
            onSubmit={handleCreateForumBoard}
            className="p-4 rounded-xl bg-[#f6f8f7] border border-[#e7eeea] space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={boardName}
                onChange={(e) => setBoardName(e.target.value)}
                placeholder="Forum board name (e.g. Isolo Youth Forum)"
                className="min-h-[40px] px-3 rounded-lg bg-white border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none"
              />
              <select
                value={boardScope}
                onChange={(e) => setBoardScope(e.target.value as ForumBoardScope)}
                aria-label="Forum board access privilege"
                className="min-h-[40px] px-3 rounded-lg bg-white border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none"
              >
                <option value="all">Access: All Members</option>
                <option value="verified">Access: Verified Voters Only</option>
                <option value="isolo">Access: Isolo LCDA Only</option>
                <option value="ejigbo">Access: Ejigbo LCDA Only</option>
                <option value="admin">Access: Admins Only</option>
              </select>
            </div>
            <input
              type="text"
              value={boardDesc}
              onChange={(e) => setBoardDesc(e.target.value)}
              placeholder="Short description of what members should discuss..."
              className="w-full min-h-[40px] px-3 rounded-lg bg-white border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs text-[#35463e] cursor-pointer">
                <input
                  type="checkbox"
                  checked={boardLocked}
                  onChange={(e) => setBoardLocked(e.target.checked)}
                  className="rounded border-[#cbd5d0] accent-[#008751]"
                />
                <span>Start locked (read-only for members)</span>
              </label>
              <button
                type="submit"
                disabled={savingBoard}
                className="min-h-[40px] px-4 rounded-xl bg-[#008751] text-white text-xs font-semibold hover:bg-[#006b40] inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {savingBoard ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>Create Forum</span>
              </button>
            </div>
          </form>
        ) : (
          <p className="text-xs text-[#52635a] bg-[#f6f8f7] rounded-xl p-3 border border-[#e7eeea]">
            You do not have the &ldquo;Create Forums&rdquo; privilege.
          </p>
        )}

        {forumBoards.length === 0 ? (
          <p className="text-xs text-[#52635a] py-4 text-center border border-dashed border-[#dfe6e2] rounded-xl">
            No custom forum boards created yet. Members can post in general topics.
          </p>
        ) : (
          <div className="divide-y divide-[#eef2f0] border border-[#dfe6e2] rounded-xl overflow-hidden">
            {forumBoards.map((board) => (
              <div
                key={board.id}
                className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-[#111d17]">{board.name}</span>
                    {board.locked && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-800">
                        <Lock className="w-2.5 h-2.5" /> Locked
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#52635a] mt-0.5">{board.description}</p>
                </div>

                {canCreateForums && (
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <select
                      value={board.accessScope}
                      disabled={busyBoardId === board.id}
                      onChange={(e) =>
                        handleUpdateBoardScope(board, e.target.value as ForumBoardScope)
                      }
                      aria-label={`Change access for ${board.name}`}
                      className="min-h-[34px] px-2.5 rounded-lg border border-[#dfe6e2] text-[11px] font-medium bg-white"
                    >
                      <option value="all">All Members</option>
                      <option value="verified">Verified Voters</option>
                      <option value="isolo">Isolo LCDA</option>
                      <option value="ejigbo">Ejigbo LCDA</option>
                      <option value="admin">Admins Only</option>
                    </select>
                    <button
                      type="button"
                      disabled={busyBoardId === board.id}
                      onClick={() => handleToggleBoardLock(board)}
                      title={board.locked ? 'Unlock board' : 'Lock board'}
                      className="min-w-[34px] min-h-[34px] rounded-lg border border-[#dfe6e2] text-[#35463e] hover:bg-slate-50 flex items-center justify-center"
                    >
                      {board.locked ? (
                        <Unlock className="w-3.5 h-3.5 text-[#008751]" />
                      ) : (
                        <Lock className="w-3.5 h-3.5" />
                      )}
                    </button>
                    {confirmDeleteBoardId === board.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={busyBoardId === board.id}
                          onClick={() => handleDeleteBoard(board)}
                          className="min-h-[34px] px-2.5 rounded-lg bg-red-600 text-white text-[11px] font-semibold"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteBoardId(null)}
                          className="min-h-[34px] px-2 rounded-lg border border-[#dfe6e2] text-[11px]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteBoardId(board.id)}
                        aria-label={`Delete board ${board.name}`}
                        className="min-w-[34px] min-h-[34px] rounded-lg border border-red-200 text-red-700 hover:bg-red-50 flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Chat Rooms */}
      <div className="space-y-3 pt-4 border-t border-[#eef2f0]">
        <div className="flex items-center gap-2">
          <Hash className="w-4 h-4 text-[#008751]" />
          <h3 className="font-display text-sm font-bold text-[#111d17]">
            Constituency Chat Rooms ({BUILTIN_ROOM_NAMES.length + chatRooms.length})
          </h3>
        </div>

        {canCreateRooms ? (
          <form
            onSubmit={handleCreateChatRoom}
            className="p-4 rounded-xl bg-[#f6f8f7] border border-[#e7eeea] space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder="Chat room name (e.g. Oke-Afa Ward Room)"
                className="min-h-[40px] px-3 rounded-lg bg-white border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none"
              />
              <select
                value={roomScope}
                onChange={(e) => setRoomScope(e.target.value as RoomAccessScope)}
                aria-label="Chat room access privilege"
                className="min-h-[40px] px-3 rounded-lg bg-white border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none"
              >
                <option value="all">Access: All Members</option>
                <option value="isolo">Access: Isolo LCDA Only</option>
                <option value="ejigbo">Access: Ejigbo LCDA Only</option>
                <option value="admin">Access: Admins Only</option>
              </select>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={roomDesc}
                onChange={(e) => setRoomDesc(e.target.value)}
                placeholder="Room subtitle / purpose..."
                className="flex-1 min-h-[40px] px-3 rounded-lg bg-white border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none"
              />
              <button
                type="submit"
                disabled={savingRoom}
                className="min-h-[40px] px-4 rounded-xl bg-[#008751] text-white text-xs font-semibold hover:bg-[#006b40] inline-flex items-center justify-center gap-1.5 disabled:opacity-60 shrink-0"
              >
                {savingRoom ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>Create Room</span>
              </button>
            </div>
          </form>
        ) : (
          <p className="text-xs text-[#52635a] bg-[#f6f8f7] rounded-xl p-3 border border-[#e7eeea]">
            You do not have the &ldquo;Create Chat Rooms&rdquo; privilege.
          </p>
        )}

        <div className="divide-y divide-[#eef2f0] border border-[#dfe6e2] rounded-xl overflow-hidden">
          {BUILTIN_ROOM_NAMES.map((r) => (
            <div key={r.id} className="p-3 bg-[#f6f8f7]/60 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#111d17]">{r.name}</p>
                <p className="text-[11px] text-[#52635a]">{r.scope} · Built-in</p>
              </div>
              <Lock className="w-3.5 h-3.5 text-[#7a8b82] shrink-0" />
            </div>
          ))}
          {chatRooms.map((room) => (
            <div
              key={room.id}
              className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#111d17]">{room.name}</p>
                <p className="text-[11px] text-[#52635a] mt-0.5">{room.subtitle}</p>
              </div>
              {canCreateRooms && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <select
                    value={room.accessScope}
                    disabled={busyRoomId === room.id}
                    onChange={(e) =>
                      handleUpdateRoomScope(room, e.target.value as RoomAccessScope)
                    }
                    aria-label={`Change access for ${room.name}`}
                    className="min-h-[34px] px-2.5 rounded-lg border border-[#dfe6e2] text-[11px] font-medium bg-white"
                  >
                    <option value="all">All Members</option>
                    <option value="isolo">Isolo LCDA</option>
                    <option value="ejigbo">Ejigbo LCDA</option>
                    <option value="admin">Admins Only</option>
                  </select>
                  {confirmDeleteRoomId === room.id ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={busyRoomId === room.id}
                        onClick={() => handleDeleteRoom(room)}
                        className="min-h-[34px] px-2.5 rounded-lg bg-red-600 text-white text-[11px] font-semibold"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteRoomId(null)}
                        className="min-h-[34px] px-2 rounded-lg border border-[#dfe6e2] text-[11px]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteRoomId(room.id)}
                      aria-label={`Delete room ${room.name}`}
                      className="min-w-[34px] min-h-[34px] rounded-lg border border-red-200 text-red-700 hover:bg-red-50 flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
