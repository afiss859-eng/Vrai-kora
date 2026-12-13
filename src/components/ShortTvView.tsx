import { Download, Play } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { MediaItem } from '../types/kora';
import { ResilientImage } from './ResilientImage';

interface ShortTvViewProps {
  items: MediaItem[];
  onSelect: (item: MediaItem) => void;
  onDownload: (item: MediaItem) => void;
}

type ShortFilter = 'latest' | 'popular' | 'all';

export function ShortTvView({ items, onSelect, onDownload }: ShortTvViewProps) {
  const [filter, setFilter] = useState<ShortFilter>('latest');

  const shortReels = useMemo(() => {
    const base = items.filter(
      (item) =>
        (item.durationMinutes !== undefined && item.durationMinutes <= 35) ||
        item.category === 'anime' ||
        item.category === 'series'
    );
    const pool = base.length > 0 ? base : items;

    if (filter === 'popular') {
      return [...pool].sort((a, b) => (b.rating || 0) - (a.rating || 0));
    }
    if (filter === 'latest') {
      return [...pool].sort((a, b) => Number(b.year || 0) - Number(a.year || 0));
    }
    return pool;
  }, [items, filter]);

  return (
    <section className="mx-auto max-w-7xl px-4 py-5 sm:px-8 sm:py-7">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h1 className="font-display text-lg font-bold text-[#F4EFE6] sm:text-2xl">
            TV courte · Formats Rapides
          </h1>
          <p className="mt-0.5 text-xs text-zinc-400">
            Courts métrages, épisodes courts et animations directes en streaming et téléchargement KORA.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {[
            { id: 'latest', label: 'Dernière' },
            { id: 'popular', label: 'Le plus populaire' },
            { id: 'all', label: 'Toute' },
          ].map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id as ShortFilter)}
                className={`min-h-[38px] shrink-0 rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#FF5533] text-[#09090B]'
                    : 'border border-white/10 bg-[#131214] text-zinc-300 hover:text-[#F4EFE6]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {shortReels.length === 0 ? (
        <div className="mt-6 rounded-xl border border-white/10 bg-[#131214] p-8 text-center text-sm text-zinc-400">
          Aucun format court disponible pour le moment.
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 lg:gap-4">
          {shortReels.map((item) => (
            <article key={`short-${item.id}`} className="group flex flex-col">
              <div className="relative aspect-[2/3] overflow-hidden rounded-xl border border-white/10 bg-[#131214] transition-colors group-hover:border-[#FF5533]/55">
                <button
                  type="button"
                  onClick={() => onSelect(item)}
                  aria-label={`Lire ${item.title}`}
                  className="block h-full w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5533]"
                >
                  <ResilientImage
                    src={item.poster || item.backdrop}
                    alt={item.title}
                    fallbackTitle={item.title}
                    className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/20" />
                </button>

                <span className="pointer-events-none absolute top-0 right-0 rounded-bl-lg border-b border-l border-white/10 bg-[#09090B]/85 px-2 py-0.5 text-[10px] font-medium text-[#F4EFE6] font-mono-nums">
                  {item.durationMinutes ? `${item.durationMinutes} min` : 'HD'}
                </span>

                <div className="absolute inset-x-2.5 bottom-2.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelect(item)}
                    aria-label={`Lecture directe ${item.title}`}
                    className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FF5533] text-[#09090B] shadow-lg transition-transform hover:scale-105"
                  >
                    <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                  </button>

                  {item.authorizedDownload && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDownload(item);
                      }}
                      aria-label={`Télécharger ${item.title}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/20 bg-[#09090B]/75 text-[#FF6F52] backdrop-blur-sm hover:border-[#FF5533]"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onSelect(item)}
                className="mt-2 line-clamp-1 text-left font-display text-xs font-semibold text-[#F4EFE6] hover:text-[#FF6F52] sm:text-sm"
              >
                {item.title}
              </button>
              <span className="mt-0.5 text-[11px] text-zinc-400 font-mono-nums">
                {item.year || '—'} · {(item.genres ?? []).slice(0, 2).join(', ')}
              </span>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
