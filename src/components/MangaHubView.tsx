import { ArrowLeft, BookOpen, ChevronLeft, ChevronRight, Download, Loader2, Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { koraApi } from '../lib/api';
import type { MangaChapter, MangaItem } from '../types/kora';
import { ResilientImage } from './ResilientImage';

interface MangaHubViewProps {
  initialManga?: MangaItem | null;
  onClearInitialManga?: () => void;
}

const MANGA_TAGS = ['Tous', 'Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Horror', 'Romance', 'Sci-Fi'];

export function MangaHubView({ initialManga = null, onClearInitialManga }: MangaHubViewProps) {
  const [query, setQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState('Tous');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<MangaItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedManga, setSelectedManga] = useState<MangaItem | null>(initialManga);
  const [chapters, setChapters] = useState<MangaChapter[]>([]);
  const [loadingChapters, setLoadingChapters] = useState(false);

  const [activeChapter, setActiveChapter] = useState<MangaChapter | null>(null);
  const [qualityMode, setQualityMode] = useState<'saver' | 'hd'>('saver');
  const [pages, setPages] = useState<string[]>([]);
  const [loadingPages, setLoadingPages] = useState(false);
  const [readerError, setReaderError] = useState<string | null>(null);
  const [downloadingChapterId, setDownloadingChapterId] = useState<string | null>(null);
  const [downloadFeedback, setDownloadFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);

  const loadCatalog = useCallback(async (searchTerm = '', tag = 'Tous', pageNum = 1, append = false) => {
    if (append) {
      setLoadingMore(true);
    } else {
      setLoading(true);
    }
    try {
      const res = await koraApi.getMangaCatalog(searchTerm, tag, pageNum);
      const fetched = res.items ?? [];
      setHasMore(fetched.length >= 12);
      setItems((prev) => {
        if (!append) return fetched;
        const seen = new Set(prev.map((m) => m.id));
        return [...prev, ...fetched.filter((m) => !seen.has(m.id))];
      });
    } catch {
      if (!append) setItems([]);
      setHasMore(false);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog('', 'Tous', 1, false);
  }, [loadCatalog]);

  const openMangaDetails = useCallback(async (manga: MangaItem) => {
    setSelectedManga(manga);
    setActiveChapter(null);
    setPages([]);
    setReaderError(null);
    setDownloadFeedback(null);
    setLoadingChapters(true);
    try {
      const res = await koraApi.getMangaChapters(manga.id);
      setChapters(res.chapters);
    } catch {
      setChapters([]);
    } finally {
      setLoadingChapters(false);
    }
  }, []);

  useEffect(() => {
    if (initialManga) {
      void openMangaDetails(initialManga);
    }
  }, [initialManga, openMangaDetails]);

  const openChapterReader = useCallback(
    async (chapter: MangaChapter, qualityOverride?: 'saver' | 'hd') => {
      const targetQuality = qualityOverride ?? qualityMode;
      setActiveChapter(chapter);
      setPages([]);
      setReaderError(null);
      setLoadingPages(true);
      try {
        const res = await koraApi.getMangaChapterPages(chapter.id, targetQuality);
        setPages(res.pages);
      } catch (err) {
        setReaderError(err instanceof Error ? err.message : 'Impossible de charger les pages.');
      } finally {
        setLoadingPages(false);
      }
    },
    [qualityMode]
  );

  const handleDownloadFullChapter = async (
    chapter: MangaChapter,
    qualityOverride?: 'saver' | 'hd'
  ) => {
    if (!selectedManga || downloadingChapterId) return;
    const targetQuality = qualityOverride ?? qualityMode;
    setDownloadingChapterId(chapter.id);
    setDownloadFeedback(null);
    try {
      const downloadUrl = koraApi.getMangaChapterDownloadUrl(
        chapter.id,
        selectedManga.title,
        chapter.chapter,
        targetQuality
      );
      const res = await fetch(downloadUrl);
      if (!res.ok) {
        const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errPayload.error || 'Téléchargement du chapitre indisponible.');
      }
      const blob = await res.blob();
      if (blob.size === 0) {
        throw new Error('Archive vide reçue depuis le serveur.');
      }
      const blobUrl = URL.createObjectURL(blob);
      const cleanBase = `${selectedManga.title}-ch${chapter.chapter}`
        .replace(/[^\w.\-\s\u00C0-\u017F]/g, '_')
        .replace(/\s+/g, '_');
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `${cleanBase}.cbz`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 8000);
      setDownloadFeedback({
        type: 'ok',
        text: `Chapitre ${chapter.chapter} (${chapter.pagesCount} pages) enregistré en .cbz sur votre appareil.`,
      });
    } catch (err) {
      setDownloadFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Échec du téléchargement du chapitre complet.',
      });
    } finally {
      setDownloadingChapterId(null);
    }
  };

  if (activeChapter && selectedManga) {
    const currentIdx = chapters.findIndex((c) => c.id === activeChapter.id);
    const prevChapter = currentIdx > 0 ? chapters[currentIdx - 1] : null;
    const nextChapter = currentIdx >= 0 && currentIdx < chapters.length - 1 ? chapters[currentIdx + 1] : null;

    return (
      <section className="mx-auto max-w-4xl px-4 py-6 sm:px-8">
        <div className="sticky top-16 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#16181F]/95 px-4 py-3 backdrop-blur-md">
          <button
            type="button"
            onClick={() => {
              setActiveChapter(null);
              setPages([]);
            }}
            className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 text-xs font-semibold text-zinc-100 hover:border-[#14E3A2]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Chapitres</span>
          </button>

          <div className="min-w-0 flex-1 text-center">
            <p className="truncate text-sm font-bold text-white">{selectedManga.title}</p>
            <p className="truncate text-[11px] text-zinc-400 font-mono-nums">
              Chapitre {activeChapter.chapter} · {activeChapter.language.toUpperCase()} · {pages.length} pages
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const nextQuality = qualityMode === 'saver' ? 'hd' : 'saver';
                setQualityMode(nextQuality);
                void openChapterReader(activeChapter, nextQuality);
              }}
              className={`min-h-[36px] rounded-lg border px-2.5 text-xs font-semibold ${
                qualityMode === 'hd'
                  ? 'border-[#14E3A2] bg-[#14E3A2]/15 text-[#14E3A2]'
                  : 'border-white/15 bg-white/5 text-zinc-200'
              }`}
            >
              {qualityMode === 'hd' ? 'HD' : 'Éco'}
            </button>
            {prevChapter && (
              <button
                type="button"
                onClick={() => void openChapterReader(prevChapter)}
                aria-label="Chapitre précédent"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-zinc-200 hover:border-[#14E3A2]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            )}
            {nextChapter && (
              <button
                type="button"
                onClick={() => void openChapterReader(nextChapter)}
                aria-label="Chapitre suivant"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-zinc-200 hover:border-[#14E3A2]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleDownloadFullChapter(activeChapter)}
              disabled={pages.length === 0 || downloadingChapterId === activeChapter.id}
              className="flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#14E3A2] px-3 text-xs font-bold text-[#090A0D] disabled:opacity-50 whitespace-nowrap"
            >
              {downloadingChapterId === activeChapter.id ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>{downloadingChapterId === activeChapter.id ? 'Préparation...' : 'Tout télécharger (.cbz)'}</span>
            </button>
          </div>
        </div>

        {downloadFeedback && (
          <div
            className={`mt-3 rounded-xl border px-4 py-2.5 text-xs font-medium ${
              downloadFeedback.type === 'ok'
                ? 'border-[#14E3A2]/40 bg-[#14E3A2]/10 text-[#A5F6DA]'
                : 'border-red-500/40 bg-red-500/10 text-red-300'
            }`}
          >
            {downloadFeedback.text}
          </div>
        )}

        <div className="mt-5 space-y-2">
          {loadingPages ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-white/10 bg-[#16181F] py-20 text-zinc-300">
              <Loader2 className="h-7 w-7 animate-spin text-[#14E3A2]" />
              <p className="mt-3 text-xs">Chargement des planches via MangaDex...</p>
            </div>
          ) : readerError ? (
            <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-6 text-center text-xs text-red-200">
              {readerError}
            </div>
          ) : (
            pages.map((src, idx) => (
              <div key={`${activeChapter.id}-${idx}`} className="overflow-hidden rounded-lg bg-[#090A0D]">
                <img
                  src={src}
                  alt={`${selectedManga.title} - Page ${idx + 1}`}
                  loading={idx < 3 ? 'eager' : 'lazy'}
                  className="mx-auto w-full max-w-3xl object-contain"
                />
              </div>
            ))
          )}
        </div>
      </section>
    );
  }

  if (selectedManga) {
    return (
      <section className="mx-auto max-w-6xl px-4 py-6 sm:px-8">
        <button
          type="button"
          onClick={() => {
            setSelectedManga(null);
            setChapters([]);
            onClearInitialManga?.();
          }}
          className="flex min-h-[40px] items-center gap-1.5 rounded-full border border-white/15 bg-[#16181F] px-4 text-xs font-semibold text-zinc-200 hover:border-[#14E3A2]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Retour au catalogue Manga</span>
        </button>

        <div className="mt-5 flex flex-col gap-6 rounded-2xl border border-white/10 bg-[#16181F] p-5 sm:flex-row sm:p-6">
          <div className="w-40 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#0D0E12]">
            <ResilientImage
              src={selectedManga.coverUrl}
              alt={selectedManga.title}
              fallbackTitle={selectedManga.title}
              className="aspect-[2/3] w-full object-cover"
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#14E3A2] font-semibold">
              <BookOpen className="h-4 w-4" />
              <span>MangaDex · Lecture intégrée KORA</span>
            </div>
            <h1 className="mt-1.5 text-2xl font-bold text-white">{selectedManga.title}</h1>
            <p className="mt-1 text-xs text-zinc-400 font-mono-nums">
              {selectedManga.year} · {selectedManga.tags.join(' · ')}
            </p>
            <p className="mt-3 text-sm leading-relaxed text-zinc-300">{selectedManga.description}</p>
          </div>
        </div>

        <div className="mt-6 rounded-2xl border border-white/10 bg-[#16181F] p-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-3">
            <h2 className="text-base font-bold text-white">Chapitres disponibles ({chapters.length})</h2>
            <span className="text-xs text-zinc-400">FR prioritaire & EN · Archive .cbz complète</span>
          </div>

          {downloadFeedback && (
            <div
              className={`mt-3 rounded-xl border px-4 py-2.5 text-xs font-medium ${
                downloadFeedback.type === 'ok'
                  ? 'border-[#14E3A2]/40 bg-[#14E3A2]/10 text-[#A5F6DA]'
                  : 'border-red-500/40 bg-red-500/10 text-red-300'
              }`}
            >
              {downloadFeedback.text}
            </div>
          )}

          {loadingChapters ? (
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-14 animate-pulse rounded-xl bg-[#0D0E12]" />
              ))}
            </div>
          ) : chapters.length === 0 ? (
            <p className="py-10 text-center text-xs text-zinc-400">
              Aucun chapitre hébergé directement disponible pour ce titre sur MangaDex.
            </p>
          ) : (
            <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {chapters.map((ch) => {
                const isDownloadingThis = downloadingChapterId === ch.id;
                return (
                  <div
                    key={ch.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0D0E12] px-3.5 py-2.5 transition-colors hover:border-[#14E3A2]/60"
                  >
                    <button
                      type="button"
                      onClick={() => void openChapterReader(ch)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate text-sm font-semibold text-white">
                        Chapitre {ch.chapter}
                        {ch.title && !ch.title.startsWith('Chapitre') ? ` — ${ch.title}` : ''}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-zinc-400 font-mono-nums">
                        {ch.language.toUpperCase()} · {ch.pagesCount} pages
                        {ch.scanlationGroup ? ` · ${ch.scanlationGroup}` : ''}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDownloadFullChapter(ch);
                      }}
                      disabled={Boolean(downloadingChapterId)}
                      title={`Télécharger le chapitre ${ch.chapter} complet (.cbz)`}
                      aria-label={`Télécharger chapitre ${ch.chapter} complet`}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#14E3A2]/35 bg-[#14E3A2]/10 text-[#14E3A2] hover:bg-[#14E3A2] hover:text-[#090A0D] disabled:opacity-50"
                    >
                      {isDownloadingThis ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Download className="h-4 w-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void openChapterReader(ch)}
                      aria-label={`Lire chapitre ${ch.chapter}`}
                      className="flex h-9 w-7 shrink-0 items-center justify-center text-zinc-400 hover:text-[#14E3A2]"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-7xl px-4 py-6 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <h1 className="text-xl font-bold text-white sm:text-3xl">Manga · Lecteur Intégré</h1>
          <p className="mt-1 text-xs text-zinc-400 sm:text-sm">
            Catalogue francophone et international connecté en direct à MangaDex avec lecture des chapitres dans KORA.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            void loadCatalog(query, selectedTag, 1);
          }}
          className="flex w-full items-center gap-2 sm:w-auto"
        >
          <div className="relative flex-1 sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher un manga..."
              className="h-10 w-full rounded-full border border-white/10 bg-[#16181F] pr-3 pl-9 text-xs text-white placeholder-zinc-500 focus:border-[#14E3A2] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="h-10 shrink-0 rounded-full bg-[#14E3A2] px-4 text-xs font-bold text-[#090A0D]"
          >
            Chercher
          </button>
        </form>
      </div>

      <div className="no-scrollbar mt-4 flex items-center gap-2 overflow-x-auto pb-1">
        {MANGA_TAGS.map((tag) => {
          const active = selectedTag === tag;
          return (
            <button
              key={tag}
              type="button"
              onClick={() => {
                setSelectedTag(tag);
                setPage(1);
                void loadCatalog(query, tag, 1);
              }}
              className={`min-h-[36px] shrink-0 rounded-lg border px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'border-[#14E3A2] bg-[#14E3A2] text-[#090A0D]'
                  : 'border-white/10 bg-[#16181F] text-zinc-200 hover:border-[#14E3A2]'
              }`}
            >
              {tag}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="mt-6 grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div key={idx} className="aspect-[2/3] animate-pulse rounded-xl bg-[#16181F]" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-white/10 bg-[#16181F] p-10 text-center">
          <p className="text-sm font-medium text-zinc-200">Aucun manga trouvé pour cette recherche.</p>
        </div>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 md:gap-4">
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => void openMangaDetails(item)}
                className="group flex flex-col text-left"
              >
                <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl border border-white/10 bg-[#16181F]">
                  <ResilientImage
                    src={item.coverUrl}
                    alt={item.title}
                    fallbackTitle={item.title}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent p-2 pt-6">
                    <span className="inline-block rounded bg-[#14E3A2] px-1.5 py-0.5 text-[10px] font-extrabold text-[#090A0D]">
                      FR / MangaDex
                    </span>
                  </div>
                </div>
                <h3 className="mt-2 line-clamp-2 text-xs font-semibold text-zinc-100 group-hover:text-[#14E3A2]">
                  {item.title}
                </h3>
              </button>
            ))}
          </div>

          {hasMore && (
            <div className="mt-6 flex items-center justify-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => {
                  const next = page + 1;
                  setPage(next);
                  void loadCatalog(query, selectedTag, next, true);
                }}
                className="flex min-h-[40px] items-center gap-2 rounded-full border border-[#14E3A2]/40 bg-[#14E3A2]/10 px-6 text-xs font-bold text-[#14E3A2] hover:bg-[#14E3A2]/20 disabled:opacity-50"
              >
                {loadingMore ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                <span>{loadingMore ? 'Chargement...' : `Charger plus de mangas (${items.length} affichés)`}</span>
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
