import Hls from 'hls.js';
import { Globe, Play, Radio, Search, Tv, Volume2, VolumeX, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { TvChannelItem } from '../types/kora';

interface LiveTvChannelsViewProps {
  channels: TvChannelItem[];
  loading: boolean;
  onRefresh: () => void;
}

export function LiveTvChannelsView({ channels, loading, onRefresh }: LiveTvChannelsViewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);

  const [query, setQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState('Toutes');
  const [activeChannel, setActiveChannel] = useState<TvChannelItem | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [failedLogos, setFailedLogos] = useState<Set<string>>(new Set());

  useEffect(() => {
    setFailedLogos(new Set());
  }, [channels]);

  const groups = useMemo(() => {
    const set = new Set<string>(['Toutes']);
    for (const ch of channels) {
      if (ch.group) set.add(ch.group);
    }
    return Array.from(set).slice(0, 8);
  }, [channels]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return channels.filter((ch) => {
      if (groupFilter !== 'Toutes' && ch.group !== groupFilter) return false;
      if (!q) return true;
      return ch.name.toLowerCase().includes(q) || ch.group.toLowerCase().includes(q);
    });
  }, [channels, query, groupFilter]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeChannel) return;

    setStreamError(null);
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true });
      hlsRef.current = hls;
      hls.loadSource(activeChannel.streamUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        video.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_ev, data) => {
        if (data.fatal) {
          setStreamError('Ce flux TV direct est temporairement indisponible. Essayez une autre chaîne.');
        }
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = activeChannel.streamUrl;
      video.play().catch(() => {});
    } else {
      setStreamError('Votre navigateur ne supporte pas le format HLS direct.');
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [activeChannel]);

  const currentTimeStr = useMemo(
    () =>
      new Date().toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
      }),
    []
  );

  return (
    <section className="mx-auto max-w-7xl px-4 py-5 sm:px-8 sm:py-7">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#FF5533]/35 bg-[#FF5533]/12 text-[#FF6F52]">
            <Globe className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-display text-lg font-bold text-[#F4EFE6] sm:text-2xl">Chaînes TV en Direct</h1>
            <p className="text-xs text-zinc-400 font-mono-nums">
              Francophonie · Direct · {currentTimeStr} · Flux HLS publics
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          className="min-h-[38px] shrink-0 rounded-lg border border-white/10 bg-[#131214] px-4 py-1.5 text-xs font-semibold text-[#F4EFE6] transition-colors hover:border-[#FF5533]/60 hover:text-[#FF6F52] whitespace-nowrap"
        >
          Actualiser la grille
        </button>
      </div>

      {/* Inline HLS Live Player */}
      {activeChannel && (
        <div className="mt-5 overflow-hidden rounded-2xl border border-[#FF5533]/40 bg-black">
          <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-[#131214] px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <Radio className="h-4 w-4 shrink-0 text-[#FF6F52]" aria-hidden="true" />
              <span className="truncate font-display text-sm font-bold text-[#F4EFE6]">{activeChannel.name}</span>
              <span className="text-xs text-zinc-400 font-mono-nums">· {activeChannel.language}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!videoRef.current) return;
                  videoRef.current.muted = !videoRef.current.muted;
                  setMuted(videoRef.current.muted);
                }}
                aria-label={muted ? 'Activer le son' : 'Couper le son'}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-[#1C1A1E] text-[#F4EFE6] hover:border-[#FF5533]/50 hover:text-[#FF6F52]"
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => setActiveChannel(null)}
                aria-label="Fermer le lecteur TV"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-[#1C1A1E] text-zinc-300 hover:text-[#F4EFE6]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="relative aspect-video w-full bg-black">
            <video ref={videoRef} controls playsInline className="h-full w-full object-contain" />
            {streamError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#09090B]/85 px-6 text-center">
                <Tv className="h-8 w-8 text-[#FF6F52]" aria-hidden="true" />
                <p className="mt-2 max-w-md text-xs text-[#F4EFE6]">{streamError}</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Search & Group Filter Bar */}
      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrer une chaîne..."
            className="h-10 w-full rounded-lg border border-white/10 bg-[#131214] pr-4 pl-10 text-xs text-[#F4EFE6] placeholder-zinc-500 focus:border-[#FF5533] focus:outline-none"
          />
        </div>

        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
          {groups.map((grp) => (
            <button
              key={grp}
              type="button"
              onClick={() => setGroupFilter(grp)}
              className={`min-h-[36px] shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                groupFilter === grp
                  ? 'bg-[#FF5533] text-[#09090B]'
                  : 'border border-white/10 bg-[#131214] text-zinc-300 hover:border-white/25 hover:text-[#F4EFE6]'
              }`}
            >
              {grp}
            </button>
          ))}
        </div>
      </div>

      {/* Channels List */}
      {loading ? (
        <div className="mt-5 grid gap-2.5 md:grid-cols-2">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="h-16 animate-pulse rounded-xl border border-white/5 bg-[#131214]" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-6 rounded-xl border border-white/10 bg-[#131214] p-8 text-center text-sm text-zinc-400">
          Aucune chaîne ne correspond à votre recherche.
        </div>
      ) : (
        <div className="mt-5 grid gap-2.5 md:grid-cols-2">
          {filtered.map((channel) => {
            const isActive = activeChannel?.id === channel.id;
            const showFallbackIcon = !channel.logo || failedLogos.has(channel.id);
            return (
              <button
                key={channel.id}
                type="button"
                onClick={() => setActiveChannel(channel)}
                className={`flex min-h-[64px] items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                  isActive
                    ? 'border-[#FF5533]/70 bg-[#FF5533]/12'
                    : 'border-white/10 bg-[#131214] hover:border-white/25'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-[#09090B]">
                    {!showFallbackIcon ? (
                      <img
                        src={channel.logo}
                        alt={channel.name}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-contain p-1"
                        onError={() => {
                          setFailedLogos((prev) => {
                            if (prev.has(channel.id)) return prev;
                            const next = new Set(prev);
                            next.add(channel.id);
                            return next;
                          });
                        }}
                      />
                    ) : (
                      <Tv className="h-5 w-5 text-[#FF6F52]" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate font-display text-sm font-semibold text-[#F4EFE6]">{channel.name}</p>
                    <p className="mt-0.5 truncate text-xs text-zinc-400 font-mono-nums">
                      {channel.language} · {channel.group}
                    </p>
                  </div>
                </div>

                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                    isActive
                      ? 'bg-[#FF5533] text-[#09090B]'
                      : 'border border-white/10 bg-[#1C1A1E] text-[#FF6F52]'
                  }`}
                >
                  {isActive ? <Radio className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
