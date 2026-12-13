import { Bookmark, Download, Play, Star } from 'lucide-react';
import type { MediaItem } from '../types/kora';
import { ResilientImage } from './ResilientImage';

interface MediaPosterCardProps {
  item: MediaItem;
  isFavorite?: boolean;
  progressPercent?: number;
  episodeLabel?: string;
  onSelect: (item: MediaItem) => void;
  onQuickPlay?: (item: MediaItem) => void;
  onDownload?: (item: MediaItem) => void;
  onToggleFavorite?: (item: MediaItem) => void;
  variant?: 'poster' | 'wide' | 'spotlight';
}

const CATEGORY_LABEL: Record<MediaItem['category'], string> = {
  movies: 'Film',
  series: 'Série',
  anime: 'Anime',
  football: 'Football',
};

function getLanguageCornerLabel(item: MediaItem): string {
  const titleLower = item.title.toLowerCase();
  if (titleLower.includes('version française') || titleLower.includes('vf')) return 'En français';
  if (titleLower.includes('vostfr')) return 'VOSTFR';
  return item.category === 'anime' ? 'VOSTFR' : 'En français';
}

export function MediaPosterCard({
  item,
  isFavorite = false,
  progressPercent,
  episodeLabel,
  onSelect,
  onQuickPlay,
  onDownload,
  onToggleFavorite,
  variant = 'poster',
}: MediaPosterCardProps) {
  if (variant === 'spotlight') {
    const imageSrc = item.backdrop || item.poster;
    return (
      <article className="group flex flex-col overflow-hidden rounded-xl border border-white/10 bg-[#16181F]">
        <div className="relative aspect-video w-full overflow-hidden bg-black">
          <button
            type="button"
            onClick={() => (onQuickPlay ? onQuickPlay(item) : onSelect(item))}
            aria-label={`Lire ${item.title}`}
            className="block h-full w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14E3A2]"
          >
            <ResilientImage
              src={imageSrc}
              alt={item.title}
              fallbackTitle={item.title}
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-full border border-white/25 bg-black/55 text-white backdrop-blur-sm transition-transform duration-200 group-hover:scale-110 group-hover:border-[#14E3A2] group-hover:text-[#14E3A2]">
                <Play className="ml-0.5 h-5 w-5 fill-current" />
              </span>
            </span>
          </button>
          <span className="pointer-events-none absolute top-0 right-0 rounded-bl-lg bg-black/70 px-2.5 py-1 text-[11px] font-medium text-zinc-100">
            {getLanguageCornerLabel(item)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-3 px-4 py-3.5">
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => onSelect(item)}
              className="block w-full truncate text-left text-sm font-semibold text-white transition-colors hover:text-[#14E3A2] sm:text-base"
            >
              {item.title}
            </button>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-zinc-400 font-mono-nums">
              {item.rating > 0 && (
                <>
                  <span className="inline-flex items-center gap-1 text-[#E8C67B]">
                    <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                    <span>{item.rating.toFixed(1)}</span>
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              {item.year && (
                <>
                  <span>{item.year}</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span>{CATEGORY_LABEL[item.category]}</span>
              {(item.genres?.length ?? 0) > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{item.genres.slice(0, 2).join(', ')}</span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => (onDownload ? onDownload(item) : onSelect(item))}
            className="flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg bg-[#14E3A2] px-3.5 py-2 text-xs font-bold text-[#090A0D] transition-opacity hover:opacity-90 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Télécharger</span>
          </button>
        </div>
      </article>
    );
  }

  const aspectClass = variant === 'wide' ? 'aspect-video' : 'aspect-[2/3]';
  const imageSrc = variant === 'wide' ? item.backdrop || item.poster : item.poster || item.backdrop;

  return (
    <article className="group flex flex-col">
      <div className={`relative overflow-hidden rounded-xl border border-white/10 bg-[#16181F] ${aspectClass}`}>
        <button
          type="button"
          onClick={() => onSelect(item)}
          className="block h-full w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14E3A2]"
          aria-label={`Ouvrir ${item.title}`}
        >
          <ResilientImage
            src={imageSrc}
            alt={item.title}
            fallbackTitle={item.title}
            className="h-full w-full object-cover transition-transform duration-200 ease-out group-hover:scale-[1.03]"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/25" />
        </button>

        {/* Clean unboxed top-right language overlay matching video */}
        <span className="pointer-events-none absolute top-0 right-0 rounded-bl-lg bg-black/70 px-2 py-0.5 text-[10px] font-medium text-zinc-100">
          {getLanguageCornerLabel(item)}
        </span>

        {onToggleFavorite && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(item);
            }}
            aria-label={isFavorite ? `Retirer ${item.title} des favoris` : `Ajouter ${item.title} aux favoris`}
            className={`absolute top-2 left-2 flex h-9 w-9 items-center justify-center rounded-lg border transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14E3A2] ${
              isFavorite
                ? 'border-[#14E3A2]/70 bg-[#14E3A2]/20 text-[#14E3A2]'
                : 'border-white/15 bg-black/55 text-zinc-200 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:border-[#14E3A2]/60 hover:text-[#14E3A2]'
            }`}
          >
            <Bookmark className="h-4 w-4" fill={isFavorite ? 'currentColor' : 'none'} />
          </button>
        )}

        {onQuickPlay && item.authorizedPlayback && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onQuickPlay(item);
            }}
            aria-label={`Lire ${item.title}`}
            className="absolute right-2.5 bottom-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-[#14E3A2] text-[#090A0D] opacity-0 shadow-lg transition-all duration-150 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <Play className="ml-0.5 h-4 w-4 fill-current" />
          </button>
        )}

        {typeof progressPercent === 'number' && progressPercent > 0 && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-white/15">
            <div
              className="h-full bg-[#14E3A2]"
              style={{ width: `${Math.min(100, Math.max(4, progressPercent))}%` }}
            />
          </div>
        )}
      </div>

      <div className="mt-2 flex flex-col gap-0.5 px-0.5">
        <button
          type="button"
          onClick={() => onSelect(item)}
          className="line-clamp-1 text-left text-xs font-semibold text-zinc-100 transition-colors hover:text-[#14E3A2] sm:text-sm focus-visible:outline-none"
        >
          {item.title}
        </button>
        <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 font-mono-nums">
          <span>{CATEGORY_LABEL[item.category]}</span>
          {(episodeLabel || item.year) && (
            <>
              <span aria-hidden="true">·</span>
              <span>{episodeLabel || item.year}</span>
            </>
          )}
          {item.rating > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#E8C67B]">{item.rating.toFixed(1)}</span>
            </>
          )}
        </div>
      </div>
    </article>
  );
}
