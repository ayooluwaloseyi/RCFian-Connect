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
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import {
  AlertCircle,
  BookOpen,
  Check,
  Clock,
  FileImage,
  Loader2,
  Plus,
  Search,
  Share2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { CIVIC_NEWS_ARTICLES } from '../data/civicContent';
import {
  ALLOWED_PVC_MIME_TYPES,
  MAX_PVC_FILE_BYTES,
  NEWS_CATEGORIES,
  formatRelativeTime,
} from '../lib/constants';
import { OperationType, db, handleFirestoreError, storage } from '../lib/firebase';
import type { NewsArticle, NewsCategory } from '../types';

interface NewsTabProps {
  isAdmin: boolean;
}

const CATEGORY_BADGE_STYLES: Record<NewsCategory, string> = {
  'INEC Updates': 'bg-[#e7f4ee] text-[#006b40] border-[#b7dfcb]',
  National: 'bg-slate-100 text-slate-800 border-slate-200',
  'State News': 'bg-emerald-50 text-emerald-800 border-emerald-200',
  'Voter Education': 'bg-amber-50 text-amber-900 border-amber-200',
};

function NewsImage({
  src,
  alt,
  className = '',
}: {
  src?: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`bg-gradient-to-br from-[#0b3d28] via-[#008751] to-[#199964] flex flex-col items-center justify-center text-white/90 p-6 ${className}`}
      >
        <BookOpen className="w-8 h-8 mb-2 opacity-80" />
        <span className="text-xs font-medium tracking-wide text-center max-w-[180px] opacity-90">
          RCFian Connect News
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
}

function estimateReadMinutes(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.min(30, Math.ceil(words / 200)));
}

function getCreatedMillis(val: NewsArticle['createdAt']): number {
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

export function NewsTab({ isAdmin }: NewsTabProps) {
  const [selectedCategory, setSelectedCategory] = useState<'All' | NewsCategory>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [firestoreNews, setFirestoreNews] = useState<NewsArticle[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeArticle, setActiveArticle] = useState<NewsArticle | null>(null);
  const [shareStatus, setShareStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Admin "+ Post News" sheet state
  const [composerOpen, setComposerOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [category, setCategory] = useState<NewsCategory>('INEC Updates');
  const [content, setContent] = useState('');
  const [source, setSource] = useState('RCFian Editorial Desk');
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState('');
  const [coverUrlInput, setCoverUrlInput] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [formError, setFormError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const q = query(
      collection(db, 'news_articles'),
      where('category', 'in', NEWS_CATEGORIES),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: NewsArticle[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            title: String(data.title || ''),
            summary: String(data.summary || ''),
            content: String(data.content || ''),
            category: data.category as NewsCategory,
            imageUrl: String(data.imageUrl || ''),
            imageStoragePath: data.imageStoragePath ? String(data.imageStoragePath) : undefined,
            source: data.source ? String(data.source) : 'RCFian Editorial Desk',
            readMinutes: data.readMinutes ? Number(data.readMinutes) : estimateReadMinutes(String(data.content || '')),
            createdAt: data.createdAt || new Date().toISOString(),
            isSeed: false,
          };
        });
        rows.sort((a, b) => getCreatedMillis(b.createdAt) - getCreatedMillis(a.createdAt));
        setFirestoreNews(rows);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        handleFirestoreError(err, OperationType.LIST, 'news_articles');
      }
    );
    return unsub;
  }, []);

  useEffect(() => {
    return () => {
      if (coverPreview) URL.revokeObjectURL(coverPreview);
    };
  }, [coverPreview]);

  useEffect(() => {
    setShareStatus('idle');
    setConfirmDeleteId(null);
  }, [activeArticle]);

  const articles = useMemo(() => {
    const combined = [...firestoreNews, ...CIVIC_NEWS_ARTICLES];
    const unique = new Map<string, NewsArticle>();
    for (const item of combined) {
      if (!unique.has(item.id)) unique.set(item.id, item);
    }
    const term = searchQuery.trim().toLowerCase();
    return Array.from(unique.values())
      .filter((a) => (selectedCategory === 'All' ? true : a.category === selectedCategory))
      .filter((a) => {
        if (!term) return true;
        return (
          a.title.toLowerCase().includes(term) ||
          a.summary.toLowerCase().includes(term) ||
          a.content.toLowerCase().includes(term) ||
          a.category.toLowerCase().includes(term)
        );
      })
      .sort((a, b) => getCreatedMillis(b.createdAt) - getCreatedMillis(a.createdAt));
  }, [firestoreNews, selectedCategory, searchQuery]);

  function handleCoverChange(e: React.ChangeEvent<HTMLInputElement>) {
    setFormError('');
    const file = e.target.files?.[0];
    if (!file) return;
    if (!ALLOWED_PVC_MIME_TYPES.includes(file.type)) {
      setFormError('Please select a JPEG, PNG, or WebP cover image.');
      return;
    }
    if (file.size > MAX_PVC_FILE_BYTES) {
      setFormError('Cover image must be 5 MB or smaller.');
      return;
    }
    if (coverPreview) URL.revokeObjectURL(coverPreview);
    setCoverFile(file);
    setCoverPreview(URL.createObjectURL(file));
    setCoverUrlInput('');
  }

  function resetComposer() {
    setTitle('');
    setSummary('');
    setCategory('INEC Updates');
    setContent('');
    setSource('RCFian Editorial Desk');
    setCoverFile(null);
    if (coverPreview) URL.revokeObjectURL(coverPreview);
    setCoverPreview('');
    setCoverUrlInput('');
    setFormError('');
  }

  async function handlePublishNews(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin) return;
    setFormError('');

    const cleanTitle = title.trim();
    const cleanSummary = summary.trim();
    const cleanContent = content.trim();
    const cleanUrl = coverUrlInput.trim();

    if (cleanTitle.length < 4) {
      setFormError('Headline must be at least 4 characters.');
      return;
    }
    if (cleanSummary.length < 10) {
      setFormError('Summary must be at least 10 characters.');
      return;
    }
    if (cleanContent.length < 20) {
      setFormError('Full article content must be at least 20 characters.');
      return;
    }
    if (!coverFile && !cleanUrl) {
      setFormError('Upload a cover image to Firebase Storage or enter a valid https:// image URL.');
      return;
    }
    if (!coverFile && cleanUrl && !/^https:\/\//i.test(cleanUrl)) {
      setFormError('Image URL must start with https://');
      return;
    }

    setPublishing(true);
    try {
      let imageUrl = cleanUrl;
      let imageStoragePath = '';

      if (coverFile) {
        const safeName = coverFile.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
        imageStoragePath = `news_covers/${Date.now()}_${safeName}`;
        const coverRef = ref(storage, imageStoragePath);
        try {
          await uploadBytes(coverRef, coverFile, { contentType: coverFile.type });
          imageUrl = await getDownloadURL(coverRef);
        } catch (storageErr) {
          const msg = storageErr instanceof Error ? storageErr.message : 'Upload failed.';
          setFormError(
            `Cover upload to Firebase Storage (${imageStoragePath}) failed: ${msg}. Deploy storage.rules in Firebase Storage or paste an https:// image URL.`
          );
          setPublishing(false);
          return;
        }
      }

      const articleRef = doc(collection(db, 'news_articles'));
      const payload: Record<string, unknown> = {
        id: articleRef.id,
        title: cleanTitle,
        summary: cleanSummary,
        content: cleanContent,
        category,
        imageUrl,
        source: source.trim() || 'RCFian Editorial Desk',
        readMinutes: estimateReadMinutes(cleanContent),
        createdAt: serverTimestamp(),
      };
      if (imageStoragePath) {
        payload.imageStoragePath = imageStoragePath;
      }

      await setDoc(articleRef, payload);
      resetComposer();
      setComposerOpen(false);
    } catch (err) {
      setFormError('Could not publish article. Confirm your admin email is verified and try again.');
      handleFirestoreError(err, OperationType.CREATE, 'news_articles');
    } finally {
      setPublishing(false);
    }
  }

  async function handleShare(article: NewsArticle) {
    const shareUrl = `${window.location.origin}${window.location.pathname}#news-${article.id}`;
    const sharePayload = {
      title: article.title,
      text: `${article.title} — ${article.summary}`,
      url: shareUrl,
    };

    try {
      if (typeof navigator.share === 'function') {
        await navigator.share(sharePayload);
        return;
      }
      await navigator.clipboard.writeText(`${article.title}\n${article.summary}\n${shareUrl}`);
      setShareStatus('copied');
      window.setTimeout(() => setShareStatus('idle'), 2600);
    } catch (err) {
      // Ignore user cancellation from native share sheet
      if (err instanceof Error && err.name === 'AbortError') return;
      try {
        await navigator.clipboard.writeText(`${article.title}\n${article.summary}\n${shareUrl}`);
        setShareStatus('copied');
        window.setTimeout(() => setShareStatus('idle'), 2600);
      } catch {
        setShareStatus('error');
      }
    }
  }

  async function handleDeleteArticle(article: NewsArticle) {
    if (!isAdmin || article.isSeed) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, 'news_articles', article.id));
      if (article.imageStoragePath) {
        try {
          await deleteObject(ref(storage, article.imageStoragePath));
        } catch {
          // Non-fatal if cover file was already removed
        }
      }
      setActiveArticle(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `news_articles/${article.id}`);
    } finally {
      setDeleting(false);
      setConfirmDeleteId(null);
    }
  }

  const featuredArticle = articles[0] || null;
  const secondaryArticles = articles.slice(1);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111d17]">
            News & Briefings
          </h1>
          <p className="text-sm text-[#52635a] mt-1">
            Verified INEC updates, national headlines, state news, and voter education.
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={() => {
              resetComposer();
              setComposerOpen(true);
            }}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#008751] text-white text-sm font-semibold hover:bg-[#006b40] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>+ Post News</span>
          </button>
        )}
      </div>

      {/* Search Bar */}
      <div className="relative">
        <Search className="w-4 h-4 text-[#52635a] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search headlines, topics, states, or voter guides..."
          aria-label="Search news articles"
          className="w-full min-h-[46px] pl-10 pr-10 rounded-xl bg-white border border-[#dfe6e2] text-sm focus:border-[#008751] focus:outline-none"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[#52635a] hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Horizontal Filter Chips */}
      <div
        className="flex items-center gap-2 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0"
        role="tablist"
        aria-label="Filter news by category"
      >
        {(['All', ...NEWS_CATEGORIES] as const).map((cat) => {
          const active = selectedCategory === cat;
          return (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSelectedCategory(cat)}
              className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 border ${
                active
                  ? 'bg-[#008751] border-[#008751] text-white'
                  : 'bg-white border-[#dfe6e2] text-[#52635a] hover:text-[#111d17] hover:border-[#b9c7c0]'
              }`}
            >
              {cat}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="py-16 flex items-center justify-center gap-2 text-sm text-[#52635a]">
          <Loader2 className="w-4 h-4 animate-spin text-[#008751]" />
          <span>Loading news briefings...</span>
        </div>
      ) : articles.length === 0 ? (
        <div className="bg-white border border-[#dfe6e2] rounded-2xl p-10 text-center space-y-2">
          <p className="font-display font-bold text-[#111d17]">No articles match your search</p>
          <p className="text-sm text-[#52635a]">
            Try clearing your search or selecting another category filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSelectedCategory('All');
            }}
            className="mt-3 min-h-[40px] px-4 rounded-xl border border-[#dfe6e2] text-xs font-semibold text-[#008751] hover:bg-[#e7f4ee] transition-colors"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <>
          {/* Featured Lead Card */}
          {featuredArticle && (
            <article
              onClick={() => setActiveArticle(featuredArticle)}
              className="group cursor-pointer bg-white border border-[#dfe6e2] rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch hover:border-[#008751]/50 transition-colors"
            >
              <div className="lg:col-span-7 relative min-h-[220px] sm:min-h-[290px] overflow-hidden">
                <NewsImage
                  src={featuredArticle.imageUrl}
                  alt={featuredArticle.title}
                  className="w-full h-full lg:absolute lg:inset-0 group-hover:scale-[1.02] transition-transform duration-300 ease-brand"
                />
              </div>
              <div className="lg:col-span-5 p-6 sm:p-7 flex flex-col justify-between gap-5">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold ${CATEGORY_BADGE_STYLES[featuredArticle.category]}`}
                    >
                      {featuredArticle.category}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs text-[#52635a]">
                      <Clock className="w-3.5 h-3.5" />
                      {formatRelativeTime(featuredArticle.createdAt)}
                    </span>
                  </div>
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-[#111d17] leading-snug text-balance">
                    {featuredArticle.title}
                  </h2>
                  <p className="text-sm text-[#52635a] leading-relaxed">
                    {featuredArticle.summary}
                  </p>
                </div>
                <div className="flex items-center justify-between pt-4 border-t border-[#eef2f0] text-xs">
                  <span className="font-medium text-[#52635a]">
                    {featuredArticle.source || 'RCFian Connect'}
                  </span>
                  <span className="font-semibold text-[#008751]">Read full article</span>
                </div>
              </div>
            </article>
          )}

          {/* Grid of News Cards */}
          {secondaryArticles.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {secondaryArticles.map((article) => (
                <article
                  key={article.id}
                  onClick={() => setActiveArticle(article)}
                  className="group cursor-pointer bg-white border border-[#dfe6e2] rounded-2xl overflow-hidden flex flex-col hover:border-[#008751]/50 transition-colors"
                >
                  <div className="aspect-[4/3] w-full overflow-hidden">
                    <NewsImage
                      src={article.imageUrl}
                      alt={article.title}
                      className="w-full h-full group-hover:scale-[1.03] transition-transform duration-300 ease-brand"
                    />
                  </div>
                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold whitespace-nowrap ${CATEGORY_BADGE_STYLES[article.category]}`}
                        >
                          {article.category}
                        </span>
                        <span className="text-xs text-[#52635a] whitespace-nowrap">
                          {formatRelativeTime(article.createdAt)}
                        </span>
                      </div>
                      <h3 className="font-display text-base font-bold text-[#111d17] leading-snug text-balance">
                        {article.title}
                      </h3>
                      <p className="text-sm text-[#52635a] leading-relaxed line-clamp-2">
                        {article.summary}
                      </p>
                    </div>
                    <div className="pt-3 border-t border-[#eef2f0] flex items-center justify-between text-xs text-[#52635a]">
                      <span className="truncate">{article.source || 'RCFian Connect'}</span>
                      <span className="tabular-nums shrink-0">
                        {article.readMinutes || estimateReadMinutes(article.content)} min read
                      </span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}

      {/* Full-Article Reader Modal with Native Share */}
      {activeArticle && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reader-title"
          onClick={() => setActiveArticle(null)}
        >
          <div
            className="w-full sm:max-w-2xl max-h-[92vh] flex flex-col bg-white rounded-t-3xl sm:rounded-2xl border border-[#dfe6e2] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 bg-white/95 backdrop-blur-md border-b border-[#dfe6e2] px-5 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold whitespace-nowrap ${CATEGORY_BADGE_STYLES[activeArticle.category]}`}
                >
                  {activeArticle.category}
                </span>
                <span className="text-xs text-[#52635a] truncate">
                  {formatRelativeTime(activeArticle.createdAt)}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleShare(activeArticle)}
                  className="min-h-[40px] px-3 rounded-xl border border-[#dfe6e2] text-xs font-semibold text-[#111d17] hover:bg-[#f6f8f7] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  {shareStatus === 'copied' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#008751]" />
                      <span className="text-[#006b40]">Link copied</span>
                    </>
                  ) : (
                    <>
                      <Share2 className="w-3.5 h-3.5 text-[#008751]" />
                      <span>Share</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveArticle(null)}
                  aria-label="Close article reader"
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#52635a] hover:bg-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              <div className="aspect-[16/9] w-full overflow-hidden">
                <NewsImage
                  src={activeArticle.imageUrl}
                  alt={activeArticle.title}
                  className="w-full h-full"
                />
              </div>
              <div className="p-6 sm:p-8 space-y-4">
                <div className="flex items-center gap-2 text-xs text-[#52635a]">
                  <span>{activeArticle.source || 'RCFian Connect'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {activeArticle.readMinutes || estimateReadMinutes(activeArticle.content)} min read
                  </span>
                </div>
                <h2
                  id="reader-title"
                  className="font-display text-2xl sm:text-3xl font-bold text-[#111d17] leading-tight text-balance"
                >
                  {activeArticle.title}
                </h2>
                <p className="text-base font-medium text-[#35463e] leading-relaxed">
                  {activeArticle.summary}
                </p>
                <div className="pt-2 space-y-4 text-[15px] text-[#35463e] leading-relaxed max-w-[65ch]">
                  {activeArticle.content.split(/\n{2,}/).map((para, i) => (
                    <p key={i} className="whitespace-pre-line">
                      {para}
                    </p>
                  ))}
                </div>

                {shareStatus === 'error' && (
                  <p className="text-xs text-red-700 pt-2">
                    Unable to share automatically. Copy the page URL from your browser bar.
                  </p>
                )}

                {isAdmin && !activeArticle.isSeed && (
                  <div className="pt-6 mt-6 border-t border-[#eef2f0] flex items-center justify-between gap-3">
                    {confirmDeleteId === activeArticle.id ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() => handleDeleteArticle(activeArticle)}
                          className="min-h-[40px] px-4 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-50 inline-flex items-center gap-1.5"
                        >
                          {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>Confirm Delete</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[40px] px-3 rounded-xl border border-[#dfe6e2] text-xs font-medium text-[#52635a]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(activeArticle.id)}
                        className="min-h-[40px] px-3.5 rounded-xl border border-red-200 text-red-700 bg-red-50/70 hover:bg-red-100 text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Article</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Admin "+ Post News" Composer Sheet */}
      {isAdmin && composerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="post-news-title"
          onClick={() => setComposerOpen(false)}
        >
          <form
            onSubmit={handlePublishNews}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-xl max-h-[92vh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-2xl border border-[#dfe6e2] shadow-2xl"
          >
            <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-md border-b border-[#dfe6e2] px-6 py-4 flex items-center justify-between gap-4">
              <div>
                <h2 id="post-news-title" className="font-display text-lg font-bold text-[#111d17]">
                  Post News Article
                </h2>
                <p className="text-xs text-[#52635a]">
                  Publishes to Firestore <span className="font-mono-data">news_articles</span> · Cover stored in Firebase Storage
                </p>
              </div>
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                aria-label="Close post news sheet"
                className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-xl text-[#52635a] hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {formError && (
                <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs leading-relaxed">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label htmlFor="news-title" className="block text-xs font-semibold text-[#111d17] mb-1.5">
                  Headline
                </label>
                <input
                  id="news-title"
                  type="text"
                  required
                  maxLength={180}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Enter a clear, factual headline..."
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#dfe6e2] text-sm focus:border-[#008751] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="news-category" className="block text-xs font-semibold text-[#111d17] mb-1.5">
                    Category
                  </label>
                  <select
                    id="news-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as NewsCategory)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-[#dfe6e2] bg-white text-sm focus:border-[#008751] focus:outline-none"
                  >
                    {NEWS_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="news-source" className="block text-xs font-semibold text-[#111d17] mb-1.5">
                    Source Desk
                  </label>
                  <input
                    id="news-source"
                    type="text"
                    maxLength={100}
                    value={source}
                    onChange={(e) => setSource(e.target.value)}
                    placeholder="RCFian Editorial Desk"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#dfe6e2] text-sm focus:border-[#008751] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="news-summary" className="block text-xs font-semibold text-[#111d17] mb-1.5">
                  Summary
                </label>
                <textarea
                  id="news-summary"
                  rows={2}
                  required
                  maxLength={400}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Brief 1–2 sentence overview displayed on the news card..."
                  className="w-full p-3.5 rounded-xl border border-[#dfe6e2] text-sm focus:border-[#008751] focus:outline-none resize-none"
                />
              </div>

              <div>
                <label htmlFor="news-content" className="block text-xs font-semibold text-[#111d17] mb-1.5">
                  Full Article Content
                </label>
                <textarea
                  id="news-content"
                  rows={6}
                  required
                  maxLength={8000}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Separate paragraphs with a blank line..."
                  className="w-full p-3.5 rounded-xl border border-[#dfe6e2] text-sm focus:border-[#008751] focus:outline-none resize-y"
                />
              </div>

              <div className="space-y-2.5">
                <span className="block text-xs font-semibold text-[#111d17]">
                  Cover Image (Firebase Storage)
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleCoverChange}
                  className="hidden"
                />
                {coverPreview ? (
                  <div className="border border-[#dfe6e2] rounded-2xl overflow-hidden bg-[#f6f8f7]">
                    <img
                      src={coverPreview}
                      alt="Cover preview"
                      className="w-full max-h-48 object-cover"
                    />
                    <div className="px-4 py-2.5 bg-white border-t border-[#dfe6e2] flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs text-[#111d17] truncate">
                        <FileImage className="w-4 h-4 text-[#008751] shrink-0" />
                        <span className="truncate">{coverFile?.name}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="text-xs font-semibold text-[#008751] hover:underline whitespace-nowrap"
                      >
                        Change
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full min-h-[120px] border-2 border-dashed border-[#c4d3cb] rounded-2xl bg-[#f6f8f7] hover:bg-[#eef4f1] hover:border-[#008751] transition-colors flex flex-col items-center justify-center p-4 text-center"
                  >
                    <Upload className="w-5 h-5 text-[#008751] mb-2" />
                    <span className="text-xs font-semibold text-[#111d17]">
                      Upload cover image (JPEG, PNG, WebP · max 5 MB)
                    </span>
                    <span className="text-[11px] text-[#52635a] mt-0.5 font-mono-data">
                      news_covers/{'{timestamp}_{file}'}
                    </span>
                  </button>
                )}

                {!coverFile && (
                  <input
                    type="url"
                    value={coverUrlInput}
                    onChange={(e) => setCoverUrlInput(e.target.value)}
                    placeholder="Or paste an https:// cover image URL"
                    aria-label="Fallback cover image URL"
                    className="w-full min-h-[40px] px-3.5 rounded-xl border border-[#dfe6e2] text-xs focus:border-[#008751] focus:outline-none"
                  />
                )}
              </div>

              <div className="pt-2 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setComposerOpen(false)}
                  className="min-h-[46px] px-5 rounded-xl border border-[#dfe6e2] text-sm font-medium text-[#111d17] hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={publishing}
                  className="flex-1 min-h-[46px] px-5 rounded-xl bg-[#008751] text-white text-sm font-semibold hover:bg-[#006b40] disabled:opacity-60 inline-flex items-center justify-center gap-2 transition-colors"
                >
                  {publishing && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Publish Article</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
