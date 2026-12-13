import { ChevronLeft, ChevronRight, Download, Play, Star } from 'lucide-react';
import { useEffect, useState } from 'react';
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
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    setActiveIndex(0);
  }, [items.length]);

  useEffect(() => {
    if (!items || items.length <= 1) return;
    const id = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % items.length);
    }, 7000);
    return () => clearInterval(id);
  }, [items]);

  if (!items || items.length === 0) return null;

  const safeIdx = activeIndex >= items.length ? 0 : activeIndex;
  const activeItem = items[safeIdx];
  const heroBackdrop =
    activeItem.backdrop ||
    activeItem.poster ||
    '/src/assets/images/cinema_atelier_hero_1797153769912.jpg';

  return (
    <section className="mx-auto max-w-7xl px-4 pt-3 sm:px-8 sm:pt-5" aria-label="À la une sur KORA">
      <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#131214]">
        <div className="grid lg:grid-cols-12">
          {/* Primary Cinema Stage Image */}
          <div className="relative aspect-[16/9] overflow-hidden bg-[#09090B] lg:col-span-7 lg:aspect-auto lg:min-h-[370px]">
            <button
              type="button"
              onClick={() => onSelect(activeItem)}
              aria-label={`Ouvrir ${activeItem.title}`}
              className="group block h-full w-full text-left focus-visible:outline-none"
            >
              <ResilientImage
                src={heroBackdrop}
                alt={activeItem.title}
                fallbackTitle={activeItem.title}
                className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#131214] via-transparent to-black/30 lg:bg-gradient-to-r lg:from-transparent lg:via-[#131214]/25 lg:to-[#131214]" />
            </button>

            {/* Top-left editorial frame counter */}
            <div className="pointer-events-none absolute top-3.5 left-3.5 flex items-center gap-2 bg-[#09090B]/80 px-2.5 py-1 text-[11px] font-medium text-[#F4EFE6] backdrop-blur-sm border border-white/10 rounded-md font-mono-nums">
              <span className="text-[#FF5533]">SÉLECTION</span>
              <span aria-hidden="true">/</span>
              <span>
                {String(safeIdx + 1).padStart(2, '0')}—{String(items.length).padStart(2, '0')}
              </span>
            </div>

            {/* Prev / Next arrows on stage */}
            {items.length > 1 && (
              <div className="absolute right-3 bottom-3 flex items-center gap-1.5 lg:hidden">
                <button
                  type="button"
                  onClick={() => setActiveIndex((prev) => (prev - 1 + items.length) % items.length)}
                  aria-label="Titre précédent"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-[#09090B]/80 text-[#F4EFE6] backdrop-blur-sm"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveIndex((prev) => (prev + 1) % items.length)}
                  aria-label="Titre suivant"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-[#09090B]/80 text-[#F4EFE6] backdrop-blur-sm"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>

          {/* Right Editorial Detail Panel */}
          <div className="flex flex-col justify-between gap-5 p-4 sm:p-6 lg:col-span-5 lg:p-7">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-zinc-400 font-mono-nums">
                <span className="font-semibold uppercase tracking-wider text-[#FF6F52]">
                  {CATEGORY_TEXT[activeItem.category]}
                </span>
                {activeItem.year && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{activeItem.year}</span>
                  </>
                )}
                {activeItem.rating > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-[#F5A623]">
                      <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                      <span>{activeItem.rating.toFixed(1)}</span>
                    </span>
                  </>
                )}
                {(activeItem.genres?.length ?? 0) > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="truncate text-zinc-300">{activeItem.genres.slice(0, 2).join(' / ')}</span>
                  </>
                )}
              </div>

              <h2 className="mt-2.5 font-display text-2xl font-extrabold tracking-tight text-[#F4EFE6] sm:text-3xl line-clamp-2">
                {activeItem.title}
              </h2>

              <p className="mt-2.5 line-clamp-3 text-xs leading-relaxed text-zinc-300 sm:text-sm">
                {activeItem.overview ||
                  'Disponible en diffusion directe et téléchargement hors connexion vérifié sur KORA.'}
              </p>
            </div>

            <div className="space-y-4">
              {/* Primary Actions */}
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onSelect(activeItem)}
                  className="flex min-h-[42px] items-center gap-2 rounded-lg bg-[#FF5533] px-5 py-2.5 text-xs font-bold text-[#09090B] transition-colors hover:bg-[#FF6B4D] whitespace-nowrap shrink-0"
                >
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span>Regarder maintenant</span>
                </button>

                {activeItem.authorizedDownload && (
                  <button
                    type="button"
                    onClick={() => onDownload(activeItem)}
                    className="flex min-h-[42px] items-center gap-2 rounded-lg border border-white/15 bg-[#1C1A1E] px-4 py-2.5 text-xs font-semibold text-[#F4EFE6] transition-colors hover:border-[#FF5533]/60 whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5 text-[#FF6F52]" aria-hidden="true" />
                    <span>Télécharger</span>
                  </button>
                )}
              </div>

              {/* Architectural Selector Strip */}
              {items.length > 1 && (
                <div className="border-t border-white/10 pt-3">
                  <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                    {items.map((item, idx) => {
                      const isCurrent = idx === safeIdx;
                      return (
                        <button
                          key={`hero-tab-${item.id}`}
                          type="button"
                          onClick={() => setActiveIndex(idx)}
                          className={`group flex min-w-0 shrink-0 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                            isCurrent
                              ? 'border-[#FF5533]/70 bg-[#FF5533]/12 text-[#F4EFE6]'
                              : 'border-white/[0.08] bg-[#09090B]/50 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                          }`}
                        >
                          <span
                            className={`font-mono-nums text-[10px] font-bold ${
                              isCurrent ? 'text-[#FF5533]' : 'text-zinc-500'
                            }`}
                          >
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span className="max-w-[96px] truncate text-[11px] font-medium">{item.title}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
