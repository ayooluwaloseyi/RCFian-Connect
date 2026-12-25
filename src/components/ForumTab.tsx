import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertCircle,
  ArrowBigUp,
  ArrowLeft,
  Loader2,
  Lock,
  MapPin,
  MessageSquare,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { INITIAL_SEED_FORUM_POSTS } from '../data/civicContent';
import { NIGERIAN_STATES } from '../data/nigeriaLocations';
import { FORUM_TOPICS, formatRelativeTime, getInitials } from '../lib/constants';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import type {
  ForumBoard,
  ForumBoardScope,
  ForumComment,
  ForumPost,
  ForumTopic,
  UserPrivate,
} from '../types';
import { VerificationBadge } from './VerificationBadge';

interface ForumTabProps {
  profile: UserPrivate | null;
  isVerified: boolean;
  isAdmin: boolean;
  onRequireVerify: (actionLabel: string) => void;
}

type SortMode = 'latest' | 'upvoted';

function getMillis(val: ForumPost['createdAt'] | ForumComment['createdAt']): number {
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

export function ForumTab({ profile, isVerified, isAdmin, onRequireVerify }: ForumTabProps) {
  const [selectedState, setSelectedState] = useState<string>('All Nigeria');
  const [selectedTopic, setSelectedTopic] = useState<'All' | ForumTopic>('All');
  const [sortMode, setSortMode] = useState<SortMode>('latest');
  const [searchQuery, setSearchQuery] = useState('');

  const [posts, setPosts] = useState<ForumPost[]>([]);
  const [boards, setBoards] = useState<ForumBoard[]>([]);
  const [selectedBoardId, setSelectedBoardId] = useState<string>('all');
  const [upvotedPostIds, setUpvotedPostIds] = useState<Set<string>>(new Set());
  const [loadingPosts, setLoadingPosts] = useState(true);

  // Screen views: feed | detail | composer
  const [composerOpen, setComposerOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newTopic, setNewTopic] = useState<ForumTopic>('Elections');
  const [newBoardId, setNewBoardId] = useState<string>('');
  const [newBody, setNewBody] = useState('');
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState('');

  // Thread detail screen state
  const [activePostId, setActivePostId] = useState<string | null>(null);
  const [comments, setComments] = useState<ForumComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [sendingComment, setSendingComment] = useState(false);
  const [commentError, setCommentError] = useState('');

  // Inline delete confirmation states (no window.confirm)
  const [confirmDeletePostId, setConfirmDeletePostId] = useState<string | null>(null);
  const [confirmDeleteCommentId, setConfirmDeleteCommentId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Live subscription to forum_posts
  useEffect(() => {
    const q = query(
      collection(db, 'forum_posts'),
      where('topic', 'in', FORUM_TOPICS),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const livePosts: ForumPost[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            authorId: String(data.authorId || ''),
            authorName: String(data.authorName || 'Member'),
            authorState: String(data.authorState || 'Nigeria'),
            authorLga: String(data.authorLga || ''),
            topic: data.topic as ForumTopic,
            boardId: data.boardId ? String(data.boardId) : undefined,
            boardName: data.boardName ? String(data.boardName) : undefined,
            title: String(data.title || ''),
            body: String(data.body || ''),
            upvoteCount: Number(data.upvoteCount || 0),
            commentCount: Number(data.commentCount || 0),
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
            isSeed: false,
          };
        });
        setPosts(livePosts);
        setLoadingPosts(false);
      },
      (err) => {
        setLoadingPosts(false);
        handleFirestoreError(err, OperationType.LIST, 'forum_posts');
      }
    );
    return unsub;
  }, []);

  // Live subscription to admin-created custom forum boards
  useEffect(() => {
    const allowedScopes: ForumBoardScope[] = isAdmin
      ? ['all', 'verified', 'isolo', 'ejigbo', 'admin']
      : ['all', 'verified', 'isolo', 'ejigbo'];
    const q = query(
      collection(db, 'forum_boards'),
      where('accessScope', 'in', allowedScopes),
      limit(50),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: ForumBoard[] = snap.docs.map((d) => {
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
        });
        setBoards(rows);
      },
      () => {},
    );
    return unsub;
  }, [isAdmin]);

  // Load current user's upvotes from forum_upvotes (one upvote per user per post)
  const currentUid = profile?.uid;
  useEffect(() => {
    if (!currentUid) {
      setUpvotedPostIds(new Set());
      return;
    }
    const q = query(
      collection(db, 'forum_upvotes'),
      where('userId', '==', currentUid),
      limit(200)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const ids = new Set<string>();
        snap.docs.forEach((d) => {
          const data = d.data();
          if (data.postId) ids.add(String(data.postId));
        });
        setUpvotedPostIds(ids);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'forum_upvotes');
      }
    );
    return unsub;
  }, [currentUid]);

  const allPosts = useMemo(
    () => (posts.length > 0 ? posts : INITIAL_SEED_FORUM_POSTS),
    [posts]
  );

  const activePost = useMemo(
    () => (activePostId ? allPosts.find((p) => p.id === activePostId) || null : null),
    [activePostId, allPosts]
  );

  // Load live comments for the open thread from forum_comments
  useEffect(() => {
    if (!activePost || activePost.isSeed) {
      setComments([]);
      setLoadingComments(false);
      return;
    }
    setLoadingComments(true);
    const q = query(
      collection(db, 'forum_comments'),
      where('postId', '==', activePost.id),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: ForumComment[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            postId: String(data.postId || activePost.id),
            authorId: String(data.authorId || ''),
            authorName: String(data.authorName || 'Member'),
            authorState: String(data.authorState || ''),
            body: String(data.body || ''),
            createdAt: data.createdAt,
          };
        });
        rows.sort((a, b) => getMillis(a.createdAt) - getMillis(b.createdAt));
        setComments(rows);
        setLoadingComments(false);
      },
      (err) => {
        setLoadingComments(false);
        handleFirestoreError(err, OperationType.LIST, 'forum_comments');
      }
    );
    return unsub;
  }, [activePost]);

  const displayedPosts = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    const filtered = allPosts.filter((p) => {
      if (selectedBoardId !== 'all' && p.boardId !== selectedBoardId) return false;
      if (selectedState !== 'All Nigeria' && p.authorState !== selectedState) return false;
      if (selectedTopic !== 'All' && p.topic !== selectedTopic) return false;
      if (!term) return true;
      return (
        p.title.toLowerCase().includes(term) ||
        p.body.toLowerCase().includes(term) ||
        p.authorState.toLowerCase().includes(term) ||
        p.authorName.toLowerCase().includes(term)
      );
    });

    return [...filtered].sort((a, b) => {
      if (sortMode === 'upvoted') {
        if (b.upvoteCount !== a.upvoteCount) return b.upvoteCount - a.upvoteCount;
      }
      return getMillis(b.createdAt) - getMillis(a.createdAt);
    });
  }, [allPosts, selectedBoardId, selectedState, selectedTopic, searchQuery, sortMode]);

  async function handleCreatePost(e: React.FormEvent) {
    e.preventDefault();
    if ((!isVerified && !isAdmin) || !profile) {
      onRequireVerify('create a forum post');
      return;
    }
    setPostError('');
    if (newTitle.trim().length < 4) {
      setPostError('Title must be at least 4 characters.');
      return;
    }
    if (newBody.trim().length < 10) {
      setPostError('Post body must be at least 10 characters.');
      return;
    }

    const chosenBoard = newBoardId ? boards.find((b) => b.id === newBoardId) : undefined;
    if (chosenBoard?.locked && !isAdmin) {
      setPostError('This forum board is currently locked by administrators.');
      return;
    }

    setPosting(true);
    try {
      const postRef = doc(collection(db, 'forum_posts'));
      const payload: Record<string, unknown> = {
        id: postRef.id,
        authorId: profile.uid,
        authorName: profile.fullName,
        authorState: profile.state,
        authorLga: profile.lga,
        topic: newTopic,
        title: newTitle.trim(),
        body: newBody.trim(),
        upvoteCount: 0,
        commentCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (chosenBoard) {
        payload.boardId = chosenBoard.id;
        payload.boardName = chosenBoard.name.slice(0, 80);
      }
      await setDoc(postRef, payload);
      setNewTitle('');
      setNewBody('');
      setComposerOpen(false);
    } catch (err) {
      setPostError('Could not publish post. Confirm your access privileges and try again.');
      handleFirestoreError(err, OperationType.CREATE, 'forum_posts');
    } finally {
      setPosting(false);
    }
  }

  async function handleToggleUpvote(post: ForumPost) {
    if (!isVerified || !profile) {
      onRequireVerify('upvote forum discussions');
      return;
    }
    if (post.isSeed) {
      onRequireVerify('create a live discussion to test upvotes (sample posts are read-only)');
      return;
    }

    const upvoteId = `${post.id}_${profile.uid}`;
    const alreadyUpvoted = upvotedPostIds.has(post.id);
    const batch = writeBatch(db);
    const upvoteRef = doc(db, 'forum_upvotes', upvoteId);
    const postRef = doc(db, 'forum_posts', post.id);

    if (alreadyUpvoted) {
      batch.delete(upvoteRef);
      batch.update(postRef, {
        upvoteCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(upvoteRef, {
        postId: post.id,
        userId: profile.uid,
        createdAt: serverTimestamp(),
      });
      batch.update(postRef, {
        upvoteCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `forum_upvotes/${upvoteId}`);
    }
  }

  async function handleAddComment(e: React.FormEvent) {
    e.preventDefault();
    if (!isVerified || !profile) {
      onRequireVerify('comment on forum discussions');
      return;
    }
    if (!activePost || activePost.isSeed) return;
    if (!commentText.trim()) return;

    setCommentError('');
    setSendingComment(true);
    try {
      const batch = writeBatch(db);
      const commentRef = doc(collection(db, 'forum_comments'));
      const postRef = doc(db, 'forum_posts', activePost.id);
      batch.set(commentRef, {
        id: commentRef.id,
        postId: activePost.id,
        authorId: profile.uid,
        authorName: profile.fullName,
        authorState: profile.state,
        body: commentText.trim(),
        createdAt: serverTimestamp(),
      });
      batch.update(postRef, {
        commentCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setCommentText('');
    } catch (err) {
      setCommentError('Failed to post comment. Confirm your Verified Voter status.');
      handleFirestoreError(err, OperationType.CREATE, 'forum_comments');
    } finally {
      setSendingComment(false);
    }
  }

  async function handleDeletePost(post: ForumPost) {
    if (!isAdmin || post.isSeed) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, 'forum_posts', post.id));
      setConfirmDeletePostId(null);
      if (activePostId === post.id) setActivePostId(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `forum_posts/${post.id}`);
    } finally {
      setDeleting(false);
    }
  }

  async function handleDeleteComment(comment: ForumComment) {
    if (!isAdmin || !activePost || activePost.isSeed) return;
    setDeleting(true);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'forum_comments', comment.id));
      if (activePost.commentCount > 0) {
        batch.update(doc(db, 'forum_posts', activePost.id), {
          commentCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setConfirmDeleteCommentId(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `forum_comments/${comment.id}`);
    } finally {
      setDeleting(false);
    }
  }

  // Dedicated Thread Detail Screen
  if (activePost) {
    const upvoted = upvotedPostIds.has(activePost.id);
    return (
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setActivePostId(null);
              setCommentError('');
              setConfirmDeletePostId(null);
              setConfirmDeleteCommentId(null);
            }}
            className="min-h-[42px] px-3.5 rounded-xl bg-white border border-[#dfe6e2] text-sm font-semibold text-[#111d17] hover:bg-slate-50 inline-flex items-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Forum</span>
          </button>

          {isAdmin && !activePost.isSeed && (
            confirmDeletePostId === activePost.id ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => handleDeletePost(activePost)}
                  className="min-h-[40px] px-3.5 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Confirm Delete</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeletePostId(null)}
                  className="min-h-[40px] px-3 rounded-xl border border-[#dfe6e2] bg-white text-xs font-medium text-[#52635a]"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeletePostId(activePost.id)}
                className="min-h-[40px] px-3.5 rounded-xl border border-red-200 text-red-700 bg-red-50 hover:bg-red-100 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Post</span>
              </button>
            )
          )}
        </div>

        <article className="bg-white border border-[#dfe6e2] rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-full bg-[#e7f4ee] text-[#006b40] text-sm font-bold flex items-center justify-center shrink-0">
                {getInitials(activePost.authorName)}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-sm text-[#111d17]">
                    {activePost.authorName}
                  </span>
                  <VerificationBadge status="verified" compact />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#52635a] mt-1">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#f2f6f4] border border-[#dfe6e2] text-[#35463e] font-medium">
                    <MapPin className="w-3 h-3 text-[#008751]" />
                    {activePost.authorState}
                  </span>
                  {activePost.authorLga && <span>{activePost.authorLga}</span>}
                  <span aria-hidden="true">·</span>
                  <span>{formatRelativeTime(activePost.createdAt)}</span>
                </div>
              </div>
            </div>
            <span className="text-xs font-semibold text-[#006b40]">{activePost.topic}</span>
          </div>

          <h1 className="font-display text-2xl font-bold text-[#111d17] leading-snug text-balance">
            {activePost.title}
          </h1>
          <p className="text-[15px] text-[#35463e] leading-relaxed whitespace-pre-line">
            {activePost.body}
          </p>

          <div className="pt-4 border-t border-[#eef2f0] flex items-center gap-4">
            <button
              type="button"
              onClick={() => handleToggleUpvote(activePost)}
              className={`min-h-[42px] px-4 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold transition-colors tabular-nums border ${
                upvoted
                  ? 'bg-[#e7f4ee] border-[#b7dfcb] text-[#006b40]'
                  : 'bg-white border-[#dfe6e2] text-[#52635a] hover:text-[#111d17]'
              }`}
            >
              <ArrowBigUp className={`w-4 h-4 ${upvoted ? 'fill-current' : ''}`} />
              <span>{activePost.upvoteCount}</span>
              <span>{upvoted ? 'Upvoted' : 'Upvote'}</span>
            </button>

            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#52635a] tabular-nums">
              <MessageSquare className="w-4 h-4" />
              <span>{activePost.commentCount}</span>
              <span>Comments</span>
            </span>
          </div>
        </article>

        {/* Comments List */}
        <section className="bg-white border border-[#dfe6e2] rounded-2xl p-6 space-y-5">
          <h2 className="font-display text-base font-bold text-[#111d17]">
            Replies ({activePost.isSeed ? 0 : comments.length})
          </h2>

          {activePost.isSeed ? (
            <div className="p-4 rounded-xl bg-[#f6f8f7] border border-[#dfe6e2] text-xs text-[#52635a]">
              This is a starter sample thread. Publish a live discussion once verified to collect live comments and upvotes.
            </div>
          ) : loadingComments ? (
            <div className="py-8 flex items-center justify-center gap-2 text-sm text-[#52635a]">
              <Loader2 className="w-4 h-4 animate-spin text-[#008751]" />
              <span>Loading replies...</span>
            </div>
          ) : comments.length === 0 ? (
            <p className="text-sm text-[#52635a] py-4 text-center">
              No comments yet. Verified voters can share the first reply.
            </p>
          ) : (
            <div className="space-y-3">
              {comments.map((comment) => (
                <div
                  key={comment.id}
                  className="bg-[#f7faf8] border border-[#e3ebe7] rounded-xl p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-[#111d17]">{comment.authorName}</span>
                      <VerificationBadge status="verified" compact />
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-[#dfe6e2] text-[11px] font-medium text-[#35463e]">
                        {comment.authorState}
                      </span>
                      <span className="text-[#52635a]">{formatRelativeTime(comment.createdAt)}</span>
                    </div>

                    {isAdmin && (
                      confirmDeleteCommentId === comment.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={deleting}
                            onClick={() => handleDeleteComment(comment)}
                            className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-semibold hover:bg-red-700"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteCommentId(null)}
                            className="px-2 py-1 rounded-lg border border-[#dfe6e2] bg-white text-[11px] text-[#52635a]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCommentId(comment.id)}
                          aria-label="Delete comment"
                          className="min-h-[30px] px-2.5 rounded-lg text-red-700 hover:bg-red-50 text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Delete</span>
                        </button>
                      )
                    )}
                  </div>
                  <p className="text-sm text-[#35463e] leading-relaxed whitespace-pre-line">
                    {comment.body}
                  </p>
                </div>
              ))}
            </div>
          )}

          <div className="pt-3 border-t border-[#eef2f0]">
            {commentError && (
              <p className="text-xs text-red-700 mb-2">{commentError}</p>
            )}
            {isVerified && !activePost.isSeed ? (
              <form onSubmit={handleAddComment} className="flex items-center gap-2.5">
                <input
                  type="text"
                  maxLength={1200}
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Write a constructive reply..."
                  className="flex-1 min-h-[46px] px-4 rounded-xl border border-[#dfe6e2] text-sm focus:border-[#008751] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sendingComment || !commentText.trim()}
                  aria-label="Post reply"
                  className="min-w-[46px] min-h-[46px] rounded-xl bg-[#008751] text-white flex items-center justify-center hover:bg-[#006b40] disabled:opacity-50 transition-colors"
                >
                  {sendingComment ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => onRequireVerify('comment on forum discussions')}
                className="w-full min-h-[46px] rounded-xl border border-[#dfe6e2] bg-[#f6f8f7] text-sm font-medium text-[#52635a] hover:bg-[#eef3f0] inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Lock className="w-4 h-4 text-[#008751]" />
                <span>
                  {activePost.isSeed
                    ? 'Publish a live discussion to reply'
                    : 'Verified Voters only — tap to verify'}
                </span>
              </button>
            )}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111d17]">
            Community Forum
          </h1>
          <p className="text-sm text-[#52635a] mt-1">
            State and national member discussions. Posting, upvoting, and commenting require Verified Voter status.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (!isVerified) onRequireVerify('create a forum post');
            else setComposerOpen(true);
          }}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#008751] text-white text-sm font-semibold hover:bg-[#006b40] transition-colors whitespace-nowrap shrink-0"
        >
          {isVerified ? <Plus className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
          <span>New Post</span>
        </button>
      </div>

      {!isVerified && (
        <div className="bg-white border border-[#dfe6e2] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#e7f4ee] text-[#008751] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-[#111d17]">Read-only preview</p>
              <p className="text-xs text-[#52635a]">
                Verify your PVC to post threads, cast your upvote, and reply to neighbors.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onRequireVerify('participate in the forum')}
            className="min-h-[40px] px-4 rounded-xl border border-[#008751] text-[#008751] text-xs font-semibold hover:bg-[#e7f4ee] transition-colors whitespace-nowrap shrink-0"
          >
            Verify Account
          </button>
        </div>
      )}

      {/* Search + State Filter + Sort Controls */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="relative md:col-span-5">
          <Search className="w-4 h-4 text-[#52635a] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search discussions or authors..."
            className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-white border border-[#dfe6e2] text-sm focus:border-[#008751] focus:outline-none"
          />
        </div>

        <div className="md:col-span-4">
          <select
            aria-label="Filter by state"
            value={selectedState}
            onChange={(e) => setSelectedState(e.target.value)}
            className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-[#dfe6e2] text-sm font-medium text-[#111d17] focus:border-[#008751] focus:outline-none"
          >
            <option value="All Nigeria">All Nigeria (36 States + FCT)</option>
            {NIGERIAN_STATES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3 grid grid-cols-2 p-1 bg-[#eef2f0] rounded-xl min-h-[44px]">
          <button
            type="button"
            onClick={() => setSortMode('latest')}
            className={`text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              sortMode === 'latest'
                ? 'bg-white text-[#111d17] shadow-xs'
                : 'text-[#52635a] hover:text-[#111d17]'
            }`}
          >
            Latest
          </button>
          <button
            type="button"
            onClick={() => setSortMode('upvoted')}
            className={`text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              sortMode === 'upvoted'
                ? 'bg-white text-[#111d17] shadow-xs'
                : 'text-[#52635a] hover:text-[#111d17]'
            }`}
          >
            Most Upvoted
          </button>
        </div>
      </div>

      {/* Custom Forum Boards Bar (when Super Admin creates custom forums) */}
      {boards.length > 0 && (
        <div
          className="flex items-center gap-1.5 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0"
          role="tablist"
          aria-label="Filter forum by board"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedBoardId === 'all'}
            onClick={() => setSelectedBoardId('all')}
            className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 border ${
              selectedBoardId === 'all'
                ? 'bg-[#111d17] border-[#111d17] text-white'
                : 'bg-white border-[#dfe6e2] text-[#52635a] hover:text-[#111d17]'
            }`}
          >
            All Forums
          </button>
          {boards.map((board) => {
            const active = selectedBoardId === board.id;
            return (
              <button
                key={board.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedBoardId(board.id)}
                className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 border inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-[#111d17] border-[#111d17] text-white'
                    : 'bg-white border-[#dfe6e2] text-[#52635a] hover:text-[#111d17]'
                }`}
              >
                {board.locked && <Lock className="w-3 h-3" />}
                <span>{board.name}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Topic Filter Chips */}
      <div
        className="flex items-center gap-1.5 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0"
        role="tablist"
        aria-label="Filter forum by topic"
      >
        {(['All', ...FORUM_TOPICS] as const).map((topic) => {
          const active = selectedTopic === topic;
          return (
            <button
              key={topic}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSelectedTopic(topic)}
              className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 border ${
                active
                  ? 'bg-[#008751] border-[#008751] text-white'
                  : 'bg-white border-[#dfe6e2] text-[#52635a] hover:text-[#111d17]'
              }`}
            >
              {topic}
            </button>
          );
        })}
      </div>

      {loadingPosts ? (
        <div className="py-12 flex items-center justify-center gap-2 text-sm text-[#52635a]">
          <Loader2 className="w-4 h-4 animate-spin text-[#008751]" />
          <span>Loading discussions...</span>
        </div>
      ) : displayedPosts.length === 0 ? (
        <div className="bg-white border border-[#dfe6e2] rounded-2xl p-10 text-center space-y-2">
          <p className="font-display font-bold text-[#111d17]">No discussions found</p>
          <p className="text-sm text-[#52635a]">
            No threads match {selectedState === 'All Nigeria' ? 'your filters' : selectedState}. Try clearing filters or posting the first update.
          </p>
          <button
            type="button"
            onClick={() => {
              setSelectedState('All Nigeria');
              setSelectedTopic('All');
              setSearchQuery('');
            }}
            className="mt-2 min-h-[40px] px-4 rounded-xl border border-[#dfe6e2] text-xs font-semibold text-[#008751] hover:bg-[#e7f4ee]"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {displayedPosts.map((post) => {
            const upvoted = upvotedPostIds.has(post.id);
            return (
              <article
                key={post.id}
                className="bg-white border border-[#dfe6e2] rounded-2xl p-5 sm:p-6 hover:border-[#b9c7c0] transition-colors"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-[#e7f4ee] text-[#006b40] text-xs font-bold flex items-center justify-center shrink-0">
                      {getInitials(post.authorName)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[#111d17] truncate">
                          {post.authorName}
                        </span>
                        <VerificationBadge status="verified" compact />
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#52635a] mt-1">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#f2f6f4] border border-[#dfe6e2] text-[#35463e] font-medium">
                          <MapPin className="w-3 h-3 text-[#008751]" />
                          {post.authorState}
                        </span>
                        <span>{formatRelativeTime(post.createdAt)}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className="text-xs font-semibold text-[#006b40] whitespace-nowrap">
                      {post.topic}
                    </span>
                    {post.boardName && (
                      <span className="text-[10px] font-medium text-[#52635a] bg-[#f2f6f4] border border-[#dfe6e2] px-2 py-0.5 rounded">
                        {post.boardName}
                      </span>
                    )}
                  </div>
                </div>

                <h2
                  onClick={() => setActivePostId(post.id)}
                  className="font-display text-lg font-bold text-[#111d17] cursor-pointer hover:text-[#008751] transition-colors mb-2 text-balance"
                >
                  {post.title}
                </h2>
                <p
                  onClick={() => setActivePostId(post.id)}
                  className="text-sm text-[#35463e] leading-relaxed cursor-pointer line-clamp-3"
                >
                  {post.body}
                </p>

                <div className="mt-4 pt-3.5 border-t border-[#eef2f0] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleUpvote(post)}
                      className={`min-h-[40px] px-3.5 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold transition-colors tabular-nums border ${
                        upvoted
                          ? 'bg-[#e7f4ee] border-[#b7dfcb] text-[#006b40]'
                          : 'bg-white border-transparent text-[#52635a] hover:bg-slate-100 hover:text-[#111d17]'
                      }`}
                    >
                      <ArrowBigUp className={`w-4 h-4 ${upvoted ? 'fill-current' : ''}`} />
                      <span>{post.upvoteCount}</span>
                      <span>Upvote</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActivePostId(post.id)}
                      className="min-h-[40px] px-3.5 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold text-[#52635a] hover:bg-slate-100 hover:text-[#111d17] transition-colors tabular-nums"
                    >
                      <MessageSquare className="w-4 h-4" />
                      <span>{post.commentCount}</span>
                      <span>Comments</span>
                    </button>
                  </div>

                  {isAdmin && !post.isSeed && (
                    confirmDeletePostId === post.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() => handleDeletePost(post)}
                          className="min-h-[34px] px-3 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeletePostId(null)}
                          className="min-h-[34px] px-2.5 rounded-lg border border-[#dfe6e2] text-xs text-[#52635a]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeletePostId(post.id)}
                        className="min-h-[36px] px-3 rounded-xl text-red-700 hover:bg-red-50 text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    )
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Thread Composer Screen */}
      {composerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="forum-composer-title"
          onClick={() => setComposerOpen(false)}
        >
          <form
            onSubmit={handleCreatePost}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-[#dfe6e2] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 id="forum-composer-title" className="font-display text-lg font-bold text-[#111d17]">
                  Start a Forum Thread
                </h2>
                <p className="text-xs text-[#52635a]">
                  Posting as <span className="font-semibold text-[#111d17]">{profile?.fullName}</span> · {profile?.state}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                aria-label="Close composer"
                className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-xl text-[#52635a] hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {postError && (
              <div className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{postError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="forum-topic" className="block text-xs font-semibold text-[#111d17] mb-1.5">
                  Topic
                </label>
                <select
                  id="forum-topic"
                  value={newTopic}
                  onChange={(e) => setNewTopic(e.target.value as ForumTopic)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-[#dfe6e2] bg-white text-sm focus:border-[#008751] focus:outline-none"
                >
                  {FORUM_TOPICS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              {boards.length > 0 && (
                <div>
                  <label htmlFor="forum-board" className="block text-xs font-semibold text-[#111d17] mb-1.5">
                    Forum Board
                  </label>
                  <select
                    id="forum-board"
                    value={newBoardId}
                    onChange={(e) => setNewBoardId(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-[#dfe6e2] bg-white text-sm focus:border-[#008751] focus:outline-none"
                  >
                    <option value="">General Forum</option>
                    {boards
                      .filter((b) => !b.locked || isAdmin)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                  </select>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="forum-title" className="block text-xs font-semibold text-[#111d17] mb-1.5">
                Thread Title
              </label>
              <input
                id="forum-title"
                type="text"
                required
                maxLength={160}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Share a factual local report or discussion topic..."
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#dfe6e2] text-sm focus:border-[#008751] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="forum-body" className="block text-xs font-semibold text-[#111d17] mb-1.5">
                Details
              </label>
              <textarea
                id="forum-body"
                rows={5}
                required
                maxLength={3000}
                value={newBody}
                onChange={(e) => setNewBody(e.target.value)}
                placeholder="Include LGA, polling unit, or helpful context for fellow voters."
                className="w-full p-3.5 rounded-xl border border-[#dfe6e2] text-sm focus:border-[#008751] focus:outline-none resize-none"
              />
            </div>

            <button
              type="submit"
              disabled={posting}
              className="w-full min-h-[48px] rounded-xl bg-[#008751] text-white text-sm font-semibold hover:bg-[#006b40] disabled:opacity-60 inline-flex items-center justify-center gap-2 transition-colors"
            >
              {posting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Publish Thread</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
