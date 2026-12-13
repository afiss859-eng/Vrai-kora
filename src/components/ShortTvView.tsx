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
          <h1 className="text-lg font-bold text-white sm:text-2xl">TV courte · Formats Rapides</h1>
          <p className="mt-0.5 text-xs text-zinc-400">
            Courts métrages, épisodes courts et animations directes en streaming et téléchargement KORA.
          </p>
        </div>

        {/* Filter buttons matching frame 00:40: Dernière | Le plus populaire | Toute */}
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
                className={`min-h-[38px] rounded-full px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#14E3A2] text-[#090A0D]'
                    : 'border border-white/10 bg-[#16181F] text-zinc-300 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {shortReels.length === 0 ? (
        <div className="mt-6 rounded-xl border border-white/10 bg-[#16181F] p-8 text-center text-sm text-zinc-400">
          Aucun format court disponible pour le moment.
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 lg:gap-4">
          {shortReels.map((item) => (
            <article key={`short-${item.id}`} className="group flex flex-col">
              <div className="relative aspect-[2/3] overflow-hidden rounded-xl border border-white/10 bg-[#16181F]">
                <button
                  type="button"
                  onClick={() => onSelect(item)}
                  aria-label={`Lire ${item.title}`}
                  className="block h-full w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14E3A2]"
                >
                  <ResilientImage
                    src={item.poster || item.backdrop}
                    alt={item.title}
                    fallbackTitle={item.title}
                    className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/20" />
                </button>

                <span className="pointer-events-none absolute top-0 right-0 rounded-bl-lg bg-black/70 px-2 py-0.5 text-[10px] font-medium text-zinc-100 font-mono-nums">
                  {item.durationMinutes ? `${item.durationMinutes} min` : 'HD'}
                </span>

                {/* Bottom play + download circular mint buttons matching frame 00:40 */}
                <div className="absolute inset-x-2.5 bottom-2.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelect(item)}
                    aria-label={`Lecture directe ${item.title}`}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-[#14E3A2] text-[#090A0D] shadow-lg transition-transform hover:scale-105"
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
                      className="flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/65 text-[#14E3A2] backdrop-blur-sm hover:border-[#14E3A2]"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onSelect(item)}
                className="mt-2 line-clamp-1 text-left text-xs font-semibold text-zinc-100 hover:text-[#14E3A2] sm:text-sm"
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
