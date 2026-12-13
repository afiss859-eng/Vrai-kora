import { ArrowLeft, BookOpen, CheckSquare, ChevronLeft, ChevronRight, Download, Loader2, Search, Square, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  const [langMode, setLangMode] = useState<'fr-priority' | 'fr' | 'all'>('fr-priority');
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
  const [selectedChapterIds, setSelectedChapterIds] = useState<string[]>([]);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number; label: string } | null>(null);
  const batchCancelRef = useRef(false);
  const [downloadFeedback, setDownloadFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);

  const loadCatalog = useCallback(
    async (searchTerm = '', tag = 'Tous', pageNum = 1, append = false, langOverride?: 'fr-priority' | 'fr' | 'all') => {
      const targetLang = langOverride ?? langMode;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      try {
        const res = await koraApi.getMangaCatalog(searchTerm, tag, pageNum, targetLang);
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
    },
    [langMode]
  );

  useEffect(() => {
    void loadCatalog('', 'Tous', 1, false, langMode);
  }, [loadCatalog, langMode]);

  const loadChaptersForManga = useCallback(
    async (mangaId: string, langOverride?: 'fr-priority' | 'fr' | 'all') => {
      const targetLang = langOverride ?? langMode;
      setLoadingChapters(true);
      try {
        const res = await koraApi.getMangaChapters(mangaId, targetLang);
        setChapters(res.chapters);
        setSelectedChapterIds([]);
      } catch {
        setChapters([]);
      } finally {
        setLoadingChapters(false);
      }
    },
    [langMode]
  );

  const openMangaDetails = useCallback(
    async (manga: MangaItem) => {
      setSelectedManga(manga);
      setActiveChapter(null);
      setPages([]);
      setReaderError(null);
      setDownloadFeedback(null);
      await loadChaptersForManga(manga.id, langMode);
    },
    [loadChaptersForManga, langMode]
  );

  useEffect(() => {
    if (initialManga) {
      void openMangaDetails(initialManga);
    }
  }, [initialManga, openMangaDetails]);

  const frenchChapters = useMemo(
    () => chapters.filter((c) => c.language.toLowerCase().startsWith('fr')),
    [chapters]
  );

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

  const downloadChapterArchive = async (
    chapter: MangaChapter,
    targetQuality: 'saver' | 'hd'
  ): Promise<void> => {
    if (!selectedManga) return;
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
    const cleanBase = `${selectedManga.title}-ch${chapter.chapter}-${chapter.language.toUpperCase()}`
      .replace(/[^\w.\-\s\u00C0-\u017F]/g, '_')
      .replace(/\s+/g, '_');
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = `${cleanBase}.cbz`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 8000);
  };

  const handleDownloadFullChapter = async (
    chapter: MangaChapter,
    qualityOverride?: 'saver' | 'hd'
  ) => {
    if (!selectedManga || downloadingChapterId || batchProgress) return;
    const targetQuality = qualityOverride ?? qualityMode;
    setDownloadingChapterId(chapter.id);
    setDownloadFeedback(null);
    try {
      await downloadChapterArchive(chapter, targetQuality);
      setDownloadFeedback({
        type: 'ok',
        text: `Chapitre ${chapter.chapter} (${chapter.language.toUpperCase()} · ${chapter.pagesCount} pages) enregistré en .cbz.`,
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

  const handleBatchDownloadChapters = async (targetChapters: MangaChapter[]) => {
    if (!selectedManga || targetChapters.length === 0 || batchProgress || downloadingChapterId) return;
    batchCancelRef.current = false;
    setDownloadFeedback(null);
    let completed = 0;

    try {
      for (let i = 0; i < targetChapters.length; i += 1) {
        if (batchCancelRef.current) break;
        const ch = targetChapters[i];
        setDownloadingChapterId(ch.id);
        setBatchProgress({
          current: i + 1,
          total: targetChapters.length,
          label: `Chapitre ${ch.chapter} (${ch.language.toUpperCase()})`,
        });
        await downloadChapterArchive(ch, qualityMode);
        completed += 1;
      }

      setDownloadFeedback({
        type: 'ok',
        text: batchCancelRef.current
          ? `Téléchargement interrompu après ${completed} chapitre(s).`
          : `${completed} chapitre(s) enregistré(s) en .cbz sur votre appareil (VF prioritaire).`,
      });
      setSelectedChapterIds([]);
    } catch (err) {
      setDownloadFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? `${err.message} (${completed} chapitre(s) déjà enregistrés)`
            : 'Erreur lors du téléchargement par lot.',
      });
    } finally {
      setDownloadingChapterId(null);
      setBatchProgress(null);
    }
  };

  const toggleChapterSelection = (chapterId: string) => {
    setSelectedChapterIds((prev) =>
      prev.includes(chapterId) ? prev.filter((id) => id !== chapterId) : [...prev, chapterId]
    );
  };

  if (activeChapter && selectedManga) {
    const currentIdx = chapters.findIndex((c) => c.id === activeChapter.id);
    const prevChapter = currentIdx > 0 ? chapters[currentIdx - 1] : null;
    const nextChapter = currentIdx >= 0 && currentIdx < chapters.length - 1 ? chapters[currentIdx + 1] : null;

    return (
      <section className="mx-auto max-w-4xl px-4 py-6 sm:px-8">
        <div className="sticky top-14 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#131214]/95 px-4 py-3 backdrop-blur-md md:top-20">
          <button
            type="button"
            onClick={() => {
              setActiveChapter(null);
              setPages([]);
            }}
            className="flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-[#1C1A1E] px-3 text-xs font-semibold text-[#F4EFE6] hover:border-[#FF5533] whitespace-nowrap"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Chapitres</span>
          </button>

          <div className="min-w-0 flex-1 text-center">
            <p className="truncate font-display text-sm font-bold text-[#F4EFE6]">{selectedManga.title}</p>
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
              className={`min-h-[36px] shrink-0 rounded-lg border px-2.5 text-xs font-semibold whitespace-nowrap ${
                qualityMode === 'hd'
                  ? 'border-[#FF5533] bg-[#FF5533]/15 text-[#FF6F52]'
                  : 'border-white/10 bg-[#1C1A1E] text-zinc-200'
              }`}
            >
              {qualityMode === 'hd' ? 'HD' : 'Éco'}
            </button>
            {prevChapter && (
              <button
                type="button"
                onClick={() => void openChapterReader(prevChapter)}
                aria-label="Chapitre précédent"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#1C1A1E] text-zinc-200 hover:border-[#FF5533]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            )}
            {nextChapter && (
              <button
                type="button"
                onClick={() => void openChapterReader(nextChapter)}
                aria-label="Chapitre suivant"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#1C1A1E] text-zinc-200 hover:border-[#FF5533]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleDownloadFullChapter(activeChapter)}
              disabled={pages.length === 0 || downloadingChapterId === activeChapter.id}
              className="flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg bg-[#FF5533] px-3 text-xs font-bold text-[#09090B] hover:bg-[#FF6B4D] disabled:opacity-50 whitespace-nowrap"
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
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : 'border-red-500/40 bg-red-500/10 text-red-300'
            }`}
          >
            {downloadFeedback.text}
          </div>
        )}

        <div className="mt-5 space-y-2">
          {loadingPages ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-white/10 bg-[#131214] py-20 text-zinc-300">
              <Loader2 className="h-7 w-7 animate-spin text-[#FF5533]" />
              <p className="mt-3 text-xs">Chargement des planches via MangaDex...</p>
            </div>
          ) : readerError ? (
            <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-6 text-center text-xs text-red-200">
              {readerError}
            </div>
          ) : (
            pages.map((src, idx) => (
              <div key={`${activeChapter.id}-${idx}`} className="overflow-hidden rounded-lg bg-[#09090B]">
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
          className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/10 bg-[#131214] px-4 text-xs font-semibold text-[#F4EFE6] hover:border-[#FF5533]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Retour au catalogue Manga</span>
        </button>

        <div className="mt-5 flex flex-col gap-6 rounded-2xl border border-white/10 bg-[#131214] p-5 sm:flex-row sm:p-6">
          <div className="w-40 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#09090B]">
            <ResilientImage
              src={selectedManga.coverUrl}
              alt={selectedManga.title}
              fallbackTitle={selectedManga.title}
              className="aspect-[2/3] w-full object-cover"
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#FF6F52]">
              <BookOpen className="h-4 w-4" />
              <span>MangaDex · Lecture intégrée KORA</span>
            </div>
            <h1 className="mt-1.5 font-display text-2xl font-bold text-[#F4EFE6]">{selectedManga.title}</h1>
            <p className="mt-1 text-xs text-zinc-400 font-mono-nums">
              {selectedManga.year} · {selectedManga.tags.join(' · ')}
            </p>
            <p className="mt-3 text-sm leading-relaxed text-zinc-300">{selectedManga.description}</p>
          </div>
        </div>

        <div className="mt-6 rounded-2xl border border-white/10 bg-[#131214] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
            <div>
              <h2 className="font-display text-base font-bold text-[#F4EFE6]">
                Chapitres disponibles ({chapters.length})
              </h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                {frenchChapters.length > 0
                  ? `${frenchChapters.length} chapitre(s) VF en priorité · Archive .cbz complète`
                  : 'Chapitres internationaux · Archive .cbz complète'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#09090B] p-0.5">
                {[
                  { id: 'fr-priority', label: 'VF prioritaire' },
                  { id: 'fr', label: 'VF uniquement' },
                  { id: 'all', label: 'Toutes langues' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      const nextMode = opt.id as 'fr-priority' | 'fr' | 'all';
                      setLangMode(nextMode);
                      void loadChaptersForManga(selectedManga.id, nextMode);
                    }}
                    className={`rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      langMode === opt.id ? 'bg-[#FF5533] text-[#09090B]' : 'text-zinc-300 hover:text-[#F4EFE6]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {selectedChapterIds.length > 0 && (
                <button
                  type="button"
                  disabled={Boolean(batchProgress) || Boolean(downloadingChapterId)}
                  onClick={() => {
                    const selected = chapters.filter((c) => selectedChapterIds.includes(c.id));
                    void handleBatchDownloadChapters(selected);
                  }}
                  className="flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#FF5533] px-3 text-xs font-bold text-[#09090B] hover:bg-[#FF6B4D] whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Télécharger sélection ({selectedChapterIds.length})</span>
                </button>
              )}

              {frenchChapters.length > 0 && (
                <button
                  type="button"
                  disabled={Boolean(batchProgress) || Boolean(downloadingChapterId)}
                  onClick={() => void handleBatchDownloadChapters(frenchChapters.slice(0, 20))}
                  className="flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#FF5533]/50 bg-[#FF5533]/10 px-3 text-xs font-bold text-[#FF6F52] hover:bg-[#FF5533]/20 whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>
                    Télécharger {frenchChapters.length > 20 ? '20 chapitres VF' : `tous les chapitres VF (${frenchChapters.length})`}
                  </span>
                </button>
              )}
            </div>
          </div>

          {batchProgress && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FF5533]/35 bg-[#FF5533]/10 px-4 py-2.5 text-xs text-[#F4EFE6]">
              <span className="flex items-center gap-2 font-medium">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#FF6F52]" />
                <span>
                  Lot .cbz {batchProgress.current}/{batchProgress.total} · {batchProgress.label}
                </span>
              </span>
              <button
                type="button"
                onClick={() => {
                  batchCancelRef.current = true;
                }}
                className="flex items-center gap-1 rounded-md border border-white/20 bg-black/30 px-2 py-1 text-[11px] font-semibold text-[#F4EFE6]"
              >
                <X className="h-3 w-3" />
                <span>Arrêter</span>
              </button>
            </div>
          )}

          {downloadFeedback && (
            <div
              className={`mt-3 rounded-xl border px-4 py-2.5 text-xs font-medium ${
                downloadFeedback.type === 'ok'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-red-500/40 bg-red-500/10 text-red-300'
              }`}
            >
              {downloadFeedback.text}
            </div>
          )}

          {loadingChapters ? (
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-14 animate-pulse rounded-xl bg-[#09090B]" />
              ))}
            </div>
          ) : chapters.length === 0 ? (
            <p className="py-10 text-center text-xs text-zinc-400">
              Aucun chapitre hébergé directement disponible dans cette langue sur MangaDex. Essayez « VF prioritaire » ou « Toutes langues ».
            </p>
          ) : (
            <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {chapters.map((ch) => {
                const isDownloadingThis = downloadingChapterId === ch.id;
                const isFr = ch.language.toLowerCase().startsWith('fr');
                const isSelected = selectedChapterIds.includes(ch.id);
                return (
                  <div
                    key={ch.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 transition-colors ${
                      isFr
                        ? 'border-[#FF5533]/35 bg-[#09090B] hover:border-[#FF5533]'
                        : 'border-white/10 bg-[#09090B] hover:border-white/30'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleChapterSelection(ch.id)}
                      aria-label={`Sélectionner chapitre ${ch.chapter}`}
                      className="flex h-8 w-6 shrink-0 items-center justify-center text-zinc-400 hover:text-[#FF6F52]"
                    >
                      {isSelected ? (
                        <CheckSquare className="h-4 w-4 text-[#FF6F52]" />
                      ) : (
                        <Square className="h-4 w-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void openChapterReader(ch)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate font-display text-sm font-semibold text-[#F4EFE6]">
                        Chapitre {ch.chapter}
                        {ch.title && !ch.title.startsWith('Chapitre') ? ` — ${ch.title}` : ''}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-zinc-400 font-mono-nums">
                        <span className={isFr ? 'font-bold text-[#FF6F52]' : 'text-zinc-400'}>
                          {isFr ? 'VF (FR)' : ch.language.toUpperCase()}
                        </span>
                        {' · '}
                        {ch.pagesCount} pages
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
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#FF5533]/35 bg-[#FF5533]/10 text-[#FF6F52] hover:bg-[#FF5533] hover:text-[#09090B] disabled:opacity-50"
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
                      className="flex h-9 w-7 shrink-0 items-center justify-center text-zinc-400 hover:text-[#FF6F52]"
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
          <h1 className="font-display text-xl font-bold text-[#F4EFE6] sm:text-3xl">
            Manga · Lecteur Intégré (VF Prioritaire)
          </h1>
          <p className="mt-1 text-xs text-zinc-400 sm:text-sm">
            Catalogue francophone connecté en direct à MangaDex avec lecture des chapitres et export .cbz VF dans KORA.
          </p>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#131214] p-1">
            {[
              { id: 'fr-priority', label: 'VF prioritaire' },
              { id: 'fr', label: 'VF seule' },
              { id: 'all', label: 'Tout' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  const nextLang = opt.id as 'fr-priority' | 'fr' | 'all';
                  setLangMode(nextLang);
                  setPage(1);
                }}
                className={`rounded-md px-3 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  langMode === opt.id ? 'bg-[#FF5533] text-[#09090B]' : 'text-zinc-300 hover:text-[#F4EFE6]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              void loadCatalog(query, selectedTag, 1, false, langMode);
            }}
            className="flex flex-1 items-center gap-2 sm:flex-initial"
          >
            <div className="relative flex-1 sm:w-64">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Rechercher un manga..."
                className="h-10 w-full rounded-lg border border-white/10 bg-[#131214] pr-3 pl-9 text-xs text-[#F4EFE6] placeholder-zinc-500 focus:border-[#FF5533] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="h-10 shrink-0 rounded-lg bg-[#FF5533] px-4 text-xs font-bold text-[#09090B] hover:bg-[#FF6B4D] whitespace-nowrap"
            >
              Chercher
            </button>
          </form>
        </div>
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
                void loadCatalog(query, tag, 1, false, langMode);
              }}
              className={`min-h-[36px] shrink-0 rounded-lg border px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'border-[#FF5533] bg-[#FF5533] text-[#09090B]'
                  : 'border-white/10 bg-[#131214] text-zinc-200 hover:border-[#FF5533]/60'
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
            <div key={idx} className="aspect-[2/3] animate-pulse rounded-xl border border-white/5 bg-[#131214]" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-white/10 bg-[#131214] p-10 text-center">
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
                <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl border border-white/10 bg-[#131214] transition-colors group-hover:border-[#FF5533]/55">
                  <ResilientImage
                    src={item.coverUrl}
                    alt={item.title}
                    fallbackTitle={item.title}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/20" />
                  <span className="pointer-events-none absolute top-0 right-0 rounded-bl-lg border-b border-l border-white/10 bg-[#09090B]/85 px-2 py-0.5 text-[10px] font-semibold text-[#F4EFE6] font-mono-nums">
                    {item.availableLanguages.some((l) => l.toLowerCase().startsWith('fr'))
                      ? 'VF · MangaDex'
                      : 'INTL · MangaDex'}
                  </span>
                </div>
                <h3 className="mt-2 line-clamp-2 font-display text-xs font-semibold text-[#F4EFE6] group-hover:text-[#FF6F52]">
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
                className="flex min-h-[40px] items-center gap-2 rounded-lg border border-[#FF5533]/40 bg-[#FF5533]/10 px-6 text-xs font-bold text-[#FF6F52] hover:bg-[#FF5533]/20 disabled:opacity-50"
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
