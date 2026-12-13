import { BookOpen, CheckCircle2, Loader2, PlusCircle, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { koraApi } from '../lib/api';
import type { MangaItem, MediaCategory, MediaItem } from '../types/kora';
import { MediaPosterCard } from './MediaPosterCard';
import { ResilientImage } from './ResilientImage';

interface SearchOverlayProps {
  favoriteIds: Set<string>;
  onClose: () => void;
  onSelectMedia: (item: MediaItem) => void;
  onSelectManga?: (manga: MangaItem) => void;
  onToggleFavorite: (item: MediaItem) => void;
}

export function SearchOverlay({
  favoriteIds,
  onClose,
  onSelectMedia,
  onSelectManga,
  onToggleFavorite,
}: SearchOverlayProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | Exclude<MediaCategory, 'football'> | 'manga'>('all');
  const [results, setResults] = useState<MediaItem[]>([]);
  const [discoveryResults, setDiscoveryResults] = useState<MediaItem[]>([]);
  const [mangaResults, setMangaResults] = useState<MangaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [submittingTitle, setSubmittingTitle] = useState<string | null>(null);
  const [suggestedMap, setSuggestedMap] = useState<Record<string, boolean>>({});
  const [suggestError, setSuggestError] = useState<string | null>(null);

  const handleSuggestTitle = async (title: string, category = 'anime', externalId = '', poster = '') => {
    const clean = title.trim();
    if (clean.length < 2 || submittingTitle) return;
    setSubmittingTitle(clean);
    setSuggestError(null);
    try {
      await koraApi.submitMediaRequest({
        title: clean,
        category,
        externalId,
        poster,
        note: 'Suggestion soumise depuis la recherche KORA (VF / HD souhaitée).',
      });
      setSuggestedMap((prev) => ({ ...prev, [clean.toLowerCase()]: true }));
    } catch (err) {
      setSuggestError(err instanceof Error ? err.message : 'Impossible d’envoyer la suggestion.');
    } finally {
      setSubmittingTitle(null);
    }
  };

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setDiscoveryResults([]);
      setMangaResults([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const timer = setTimeout(() => {
      koraApi
        .searchUnified(trimmed)
        .then((res) => {
          setResults(res.items ?? []);
          setDiscoveryResults(res.discoveryItems ?? []);
          setMangaResults(res.mangaItems ?? []);
        })
        .catch(() => {
          setResults([]);
          setDiscoveryResults([]);
          setMangaResults([]);
        })
        .finally(() => setLoading(false));
    }, 280);

    return () => clearTimeout(timer);
  }, [query]);

  const filteredPlayable = useMemo(() => {
    if (filter === 'manga') return [];
    if (filter === 'all') return results;
    return results.filter((r) => r.category === filter);
  }, [results, filter]);

  const filteredDiscovery = useMemo(() => {
    if (filter === 'manga') return [];
    if (filter === 'all') return discoveryResults;
    return discoveryResults.filter((r) => r.category === filter);
  }, [discoveryResults, filter]);

  const visibleManga = useMemo(() => {
    if (filter !== 'all' && filter !== 'manga') return [];
    return mangaResults;
  }, [mangaResults, filter]);

  const totalCount = filteredPlayable.length + filteredDiscovery.length + visibleManga.length;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/90 p-4 backdrop-blur-md sm:p-8"
      role="dialog"
      aria-modal="true"
      aria-label="Recherche intelligente KORA"
      onClick={onClose}
    >
      <div
        className="mx-auto flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#16181F] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Header */}
        <div className="flex items-center gap-3 border-b border-white/10 px-5 py-4">
          <Search className="h-5 w-5 shrink-0 text-[#14E3A2]" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher un film, une série, un anime ou un manga (Internet Archive, AniList, Kitsu, MangaDex, TMDB)..."
            className="w-full bg-transparent text-base text-white placeholder-zinc-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la recherche"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-3">
          <div className="flex items-center gap-1 rounded-lg bg-[#0D0E12] p-1">
            {[
              { id: 'all', label: 'Tous' },
              { id: 'movies', label: 'Films' },
              { id: 'series', label: 'Séries' },
              { id: 'anime', label: 'Anime' },
              { id: 'manga', label: 'Manga' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id as typeof filter)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  filter === tab.id ? 'bg-[#14E3A2] text-[#090A0D]' : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <span className="text-xs text-zinc-400 font-mono-nums">
            {loading ? 'Recherche multi-connecteurs...' : `${totalCount} résultat(s)`}
          </span>
        </div>

        {/* Results Grid */}
        <div className="kora-scroll flex-1 space-y-6 overflow-y-auto p-5">
          {query.trim().length < 2 ? (
            <div className="py-16 text-center">
              <p className="text-sm font-medium text-zinc-200">
                Recherche unifiée sur KORA · Internet Archive · AniList · Kitsu · MangaDex · TMDB
              </p>
              <p className="mt-1.5 text-xs text-zinc-400">
                Saisissez au moins 2 caractères pour lancer la recherche en direct sur tous les connecteurs.
              </p>
            </div>
          ) : loading ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="aspect-[2/3] animate-pulse rounded-xl bg-white/5" />
              ))}
            </div>
          ) : totalCount === 0 ? (
            <div className="mx-auto max-w-lg py-14 text-center">
              <p className="text-sm font-semibold text-zinc-100">Aucun titre disponible pour « {query.trim()} ».</p>
              <p className="mt-1.5 text-xs text-zinc-400">
                Vous pouvez suggérer ce titre directement à l’administrateur KORA pour qu’il ajoute un flux VF ou VOSTFR.
              </p>
              <button
                type="button"
                disabled={Boolean(submittingTitle) || Boolean(suggestedMap[query.trim().toLowerCase()])}
                onClick={() =>
                  void handleSuggestTitle(
                    query.trim(),
                    filter === 'all' ? 'anime' : filter
                  )
                }
                className="mt-5 inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#14E3A2] px-5 text-xs font-bold text-[#090A0D] disabled:opacity-65"
              >
                {submittingTitle === query.trim() ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : suggestedMap[query.trim().toLowerCase()] ? (
                  <CheckCircle2 className="h-4 w-4" />
                ) : (
                  <PlusCircle className="h-4 w-4" />
                )}
                <span>
                  {suggestedMap[query.trim().toLowerCase()]
                    ? `Suggestion envoyée pour « ${query.trim()} »`
                    : `Suggérer « ${query.trim()} » à l’administrateur`}
                </span>
              </button>
              {suggestError && <p className="mt-2 text-xs text-red-400">{suggestError}</p>}
            </div>
          ) : (
            <>
              {filteredPlayable.length > 0 && (
                <div>
                  <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-[#14E3A2]">
                    Lecture & Téléchargement Direct KORA ({filteredPlayable.length})
                  </h3>
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
                    {filteredPlayable.map((item) => (
                      <MediaPosterCard
                        key={item.id}
                        item={item}
                        isFavorite={favoriteIds.has(item.id)}
                        onSelect={(selected) => {
                          onClose();
                          onSelectMedia(selected);
                        }}
                        onToggleFavorite={onToggleFavorite}
                      />
                    ))}
                  </div>
                </div>
              )}

              {visibleManga.length > 0 && (
                <div>
                  <h3 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-300">
                    <BookOpen className="h-3.5 w-3.5 text-[#14E3A2]" />
                    <span>MangaDex · Chapitres FR/EN ({visibleManga.length})</span>
                  </h3>
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
                    {visibleManga.map((manga) => (
                      <button
                        key={manga.id}
                        type="button"
                        onClick={() => {
                          onClose();
                          onSelectManga?.(manga);
                        }}
                        className="group flex flex-col text-left"
                      >
                        <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl border border-white/10 bg-[#0D0E12]">
                          <ResilientImage
                            src={manga.coverUrl}
                            alt={manga.title}
                            fallbackTitle={manga.title}
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                          <span className="absolute bottom-2 left-2 rounded bg-[#14E3A2] px-1.5 py-0.5 text-[10px] font-extrabold text-[#090A0D]">
                            MangaDex
                          </span>
                        </div>
                        <span className="mt-2 line-clamp-2 text-xs font-semibold text-zinc-100 group-hover:text-[#14E3A2]">
                          {manga.title}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {filteredDiscovery.length > 0 && (
                <div>
                  <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-zinc-300">
                    Catalogue AniList · Kitsu · Jikan · TMDB ({filteredDiscovery.length})
                  </h3>
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
                    {filteredDiscovery.map((item) => (
                      <MediaPosterCard
                        key={`disc-${item.id}`}
                        item={item}
                        isFavorite={favoriteIds.has(item.id)}
                        onSelect={(selected) => {
                          onClose();
                          onSelectMedia(selected);
                        }}
                        onToggleFavorite={onToggleFavorite}
                      />
                    ))}
                  </div>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#0D0E12] px-4 py-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-zinc-200">
                    Vous ne trouvez pas la version française ou un autre titre ?
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    Transmettez votre demande à l’équipe KORA en un clic.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={Boolean(submittingTitle) || Boolean(suggestedMap[query.trim().toLowerCase()])}
                  onClick={() =>
                    void handleSuggestTitle(
                      query.trim(),
                      filter === 'all' ? 'anime' : filter
                    )
                  }
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border border-[#14E3A2]/50 bg-[#14E3A2]/10 px-4 text-xs font-bold text-[#14E3A2] hover:bg-[#14E3A2]/20 disabled:opacity-65 whitespace-nowrap"
                >
                  {suggestedMap[query.trim().toLowerCase()] ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <PlusCircle className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {suggestedMap[query.trim().toLowerCase()]
                      ? 'Suggestion transmise'
                      : `Suggérer « ${query.trim()} »`}
                  </span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
