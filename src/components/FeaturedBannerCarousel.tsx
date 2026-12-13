import { ChevronLeft, ChevronRight, Download, Play } from 'lucide-react';
import { useRef } from 'react';
import type { MediaItem } from '../types/kora';
import { ResilientImage } from './ResilientImage';

interface FeaturedBannerCarouselProps {
  items: MediaItem[];
  onSelect: (item: MediaItem) => void;
  onDownload: (item: MediaItem) => void;
}

const CATEGORY_TEXT: Record<MediaItem['category'], string> = {
  movies: 'Film',
  series: 'Série',
  anime: 'Anime',
  football: 'Football',
};

export function FeaturedBannerCarousel({
  items,
  onSelect,
  onDownload,
}: FeaturedBannerCarouselProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  if (!items || items.length === 0) return null;

  const scrollByAmount = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const step = Math.max(300, el.clientWidth * 0.72);
    el.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  return (
    <div className="relative group/carousel">
      <div
        ref={scrollerRef}
        className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pt-2 pb-1 sm:px-8"
      >
        {items.map((item) => (
          <article
            key={`banner-${item.id}`}
            className="relative aspect-[16/10] w-[88%] shrink-0 snap-start overflow-hidden rounded-2xl border border-white/10 bg-[#16181F] sm:aspect-[16/9] sm:w-[460px] lg:w-[540px]"
          >
            <button
              type="button"
              onClick={() => onSelect(item)}
              aria-label={`Regarder ${item.title}`}
              className="block h-full w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14E3A2]"
            >
              <ResilientImage
                src={item.backdrop || item.poster}
                alt={item.title}
                fallbackTitle={item.title}
                className="h-full w-full object-cover transition-transform duration-300 hover:scale-[1.03]"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090A0D] via-[#090A0D]/35 to-black/20" />
            </button>

            {/* Bottom info overlay with mini poster + title + circular mint download CTA */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-3.5 sm:p-4">
              <button
                type="button"
                onClick={() => onSelect(item)}
                className="pointer-events-auto flex min-w-0 flex-1 items-end gap-3 text-left focus-visible:outline-none"
              >
                <div className="h-16 w-11 shrink-0 overflow-hidden rounded-lg border border-white/20 bg-[#0D0E12] shadow-lg sm:h-[74px] sm:w-[52px]">
                  <ResilientImage
                    src={item.poster || item.backdrop}
                    alt={item.title}
                    fallbackTitle={item.title}
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="min-w-0 pb-0.5">
                  <h3 className="line-clamp-1 text-sm font-bold text-white sm:text-base">
                    {item.title}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-300 font-mono-nums">
                    {item.year && <span>{item.year}</span>}
                    <span aria-hidden="true">·</span>
                    <span>{CATEGORY_TEXT[item.category]}</span>
                    {(item.genres?.length ?? 0) > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{item.genres.slice(0, 2).join(', ')}</span>
                      </>
                    )}
                  </div>
                </div>
              </button>

              <div className="pointer-events-auto flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelect(item)}
                  aria-label={`Lire ${item.title}`}
                  className="hidden h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white backdrop-blur-sm transition-colors hover:border-[#14E3A2] hover:text-[#14E3A2] sm:flex"
                >
                  <Play className="ml-0.5 h-4 w-4 fill-current" />
                </button>
                {item.authorizedDownload && (
                  <button
                    type="button"
                    onClick={() => onDownload(item)}
                    aria-label={`Télécharger ${item.title}`}
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-[#14E3A2] text-[#090A0D] shadow-lg transition-transform active:scale-95 hover:opacity-95"
                  >
                    <Download className="h-4 w-4 stroke-[2.4]" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>

      {/* Desktop horizontal carousel controls */}
      {items.length > 1 && (
        <>
          <button
            type="button"
            onClick={() => scrollByAmount(-1)}
            aria-label="Diapositive précédente"
            className="hidden md:flex absolute left-3 top-1/2 -translate-y-1/2 h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/70 text-white opacity-0 backdrop-blur-sm transition-opacity group-hover/carousel:opacity-100 hover:border-[#14E3A2]"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => scrollByAmount(1)}
            aria-label="Diapositive suivante"
            className="hidden md:flex absolute right-3 top-1/2 -translate-y-1/2 h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/70 text-white opacity-0 backdrop-blur-sm transition-opacity group-hover/carousel:opacity-100 hover:border-[#14E3A2]"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}
    </div>
  );
}
