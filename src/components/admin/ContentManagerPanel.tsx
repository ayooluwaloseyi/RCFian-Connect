import React, { useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { Loader2, Newspaper, Plus, Trash2 } from 'lucide-react';
import { recordAdminAuditEvent } from '../../lib/adminApi';
import { NEWS_CATEGORIES, formatRelativeTime } from '../../lib/constants';
import { db } from '../../lib/firebase';
import type { ForumPost, NewsArticle, NewsCategory } from '../../types';

interface ContentManagerPanelProps {
  canPublishNews: boolean;
  canModerateContent: boolean;
  newsArticles: NewsArticle[];
  forumPosts: ForumPost[];
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

const DEFAULT_COVER_IMAGE =
  '/assets/aistudio/Gemini_Generated_Image_3782a1358fe067f7_93494c0b.jpeg';

function isSafeImageUrl(url: string): boolean {
  if (!url) return true;
  if (url.startsWith('/')) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function ContentManagerPanel({
  canPublishNews,
  canModerateContent,
  newsArticles,
  forumPosts,
  onNotice,
  onError,
}: ContentManagerPanelProps) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<NewsCategory>('INEC Updates');
  const [summary, setSummary] = useState('');
  const [content, setContent] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [publishing, setPublishing] = useState(false);

  const [confirmDeleteNewsId, setConfirmDeleteNewsId] = useState<string | null>(null);
  const [confirmDeletePostId, setConfirmDeletePostId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function handlePublishNews(e: React.FormEvent) {
    e.preventDefault();
    if (!canPublishNews) return;
    if (title.trim().length < 4) {
      onError('Headline must be at least 4 characters.');
      return;
    }
    if (summary.trim().length < 10) {
      onError('Summary must be at least 10 characters.');
      return;
    }
    if (content.trim().length < 20) {
      onError('Article content must be at least 20 characters.');
      return;
    }
    const cleanImg = imageUrl.trim() || DEFAULT_COVER_IMAGE;
    if (!isSafeImageUrl(cleanImg)) {
      onError('Image URL must start with https://, http://, or /.');
      return;
    }

    setPublishing(true);
    onError('');
    try {
      const ref = doc(collection(db, 'news_articles'));
      await setDoc(ref, {
        id: ref.id,
        title: title.trim().slice(0, 180),
        summary: summary.trim().slice(0, 400),
        content: content.trim().slice(0, 8000),
        category,
        imageUrl: cleanImg.slice(0, 2000),
        source: 'RCFian Connect Desk',
        readMinutes: Math.max(1, Math.min(20, Math.ceil(content.trim().split(/\s+/).length / 180))),
        createdAt: serverTimestamp(),
      });
      await recordAdminAuditEvent({
        action: 'news_published',
        targetType: 'news_article',
        targetId: ref.id,
        targetLabel: title.trim(),
        details: `Published under ${category}`,
      });
      setTitle('');
      setSummary('');
      setContent('');
      setImageUrl('');
      onNotice(`Published "${title.trim()}" to News.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to publish news article.');
    } finally {
      setPublishing(false);
    }
  }

  async function handleDeleteNews(article: NewsArticle) {
    if (!canPublishNews) return;
    setBusyId(article.id);
    onError('');
    try {
      await deleteDoc(doc(db, 'news_articles', article.id));
      await recordAdminAuditEvent({
        action: 'news_deleted',
        targetType: 'news_article',
        targetId: article.id,
        targetLabel: article.title,
      });
      setConfirmDeleteNewsId(null);
      onNotice(`Deleted news article "${article.title}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not delete article.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeletePost(post: ForumPost) {
    if (!canModerateContent) return;
    setBusyId(post.id);
    onError('');
    try {
      await deleteDoc(doc(db, 'forum_posts', post.id));
      await recordAdminAuditEvent({
        action: 'post_deleted',
        targetType: 'forum_post',
        targetId: post.id,
        targetLabel: post.title,
      });
      setConfirmDeletePostId(null);
      onNotice(`Deleted forum post "${post.title}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not delete forum post.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Quick Publish News */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Newspaper className="w-4 h-4 text-[#008751]" />
          <h3 className="font-display text-sm font-bold text-[#111d17]">
            Publish News Briefing
          </h3>
        </div>

        {canPublishNews ? (
          <form
            onSubmit={handlePublishNews}
            className="p-4 rounded-xl bg-[#f6f8f7] border border-[#e7eeea] space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Headline"
                className="sm:col-span-2 min-h-[40px] px-3 rounded-lg bg-white border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none"
              />
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as NewsCategory)}
                aria-label="News category"
                className="min-h-[40px] px-3 rounded-lg bg-white border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none"
              >
                {NEWS_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="text"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Short summary (at least 10 characters)"
              className="w-full min-h-[40px] px-3 rounded-lg bg-white border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none"
            />
            <textarea
              rows={3}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Full briefing content (at least 20 characters)..."
              className="w-full p-3 rounded-lg bg-white border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none resize-y"
            />
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="Optional cover image URL (https://...)"
                className="flex-1 min-h-[40px] px-3 rounded-lg bg-white border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none"
              />
              <button
                type="submit"
                disabled={publishing}
                className="min-h-[40px] px-4 rounded-xl bg-[#008751] text-white text-xs font-semibold hover:bg-[#006b40] inline-flex items-center justify-center gap-1.5 disabled:opacity-60 shrink-0"
              >
                {publishing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>Publish News</span>
              </button>
            </div>
          </form>
        ) : (
          <p className="text-xs text-[#52635a] bg-[#f6f8f7] rounded-xl p-3 border border-[#e7eeea]">
            You do not have the &ldquo;Publish News&rdquo; privilege.
          </p>
        )}

        <div className="divide-y divide-[#eef2f0] border border-[#dfe6e2] rounded-xl overflow-hidden">
          {newsArticles.length === 0 ? (
            <p className="p-4 text-xs text-[#52635a] text-center">
              No live news articles published yet.
            </p>
          ) : (
            newsArticles.slice(0, 15).map((art) => (
              <div key={art.id} className="p-3 bg-white flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#111d17] truncate">{art.title}</p>
                  <p className="text-[11px] text-[#52635a] mt-0.5">
                    {art.category} · {formatRelativeTime(art.createdAt)}
                  </p>
                </div>
                {canPublishNews && (
                  confirmDeleteNewsId === art.id ? (
                    <div className="inline-flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === art.id}
                        onClick={() => handleDeleteNews(art)}
                        className="min-h-[32px] px-2.5 rounded-lg bg-red-600 text-white text-[11px] font-semibold"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteNewsId(null)}
                        className="min-h-[32px] px-2 rounded-lg border border-[#dfe6e2] text-[11px]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteNewsId(art.id)}
                      aria-label={`Delete news ${art.title}`}
                      className="min-w-[34px] min-h-[34px] rounded-lg border border-red-200 text-red-700 hover:bg-red-50 flex items-center justify-center shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Recent Forum Posts moderation */}
      <div className="space-y-3 pt-4 border-t border-[#eef2f0]">
        <h3 className="font-display text-sm font-bold text-[#111d17]">
          Recent Forum Threads ({forumPosts.length})
        </h3>
        <div className="divide-y divide-[#eef2f0] border border-[#dfe6e2] rounded-xl overflow-hidden">
          {forumPosts.length === 0 ? (
            <p className="p-4 text-xs text-[#52635a] text-center">
              No live forum threads posted yet.
            </p>
          ) : (
            forumPosts.slice(0, 20).map((post) => (
              <div key={post.id} className="p-3 bg-white flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#111d17] truncate">{post.title}</p>
                  <p className="text-[11px] text-[#52635a] mt-0.5 truncate">
                    {post.boardName || post.topic} · {post.authorName} ·{' '}
                    {formatRelativeTime(post.createdAt)}
                  </p>
                </div>
                {canModerateContent && (
                  confirmDeletePostId === post.id ? (
                    <div className="inline-flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === post.id}
                        onClick={() => handleDeletePost(post)}
                        className="min-h-[32px] px-2.5 rounded-lg bg-red-600 text-white text-[11px] font-semibold"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeletePostId(null)}
                        className="min-h-[32px] px-2 rounded-lg border border-[#dfe6e2] text-[11px]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeletePostId(post.id)}
                      aria-label={`Delete post ${post.title}`}
                      className="min-w-[34px] min-h-[34px] rounded-lg border border-red-200 text-red-700 hover:bg-red-50 flex items-center justify-center shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
