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
      {/* Region & Live Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#14E3A2]/35 bg-[#14E3A2]/10 text-[#14E3A2]">
            <Globe className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-white sm:text-2xl">Chaînes TV en Direct</h1>
            <p className="text-xs text-zinc-400 font-mono-nums">
              Francophonie · Direct · {currentTimeStr} · Flux HLS publics
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          className="min-h-[38px] rounded-full border border-white/10 bg-[#16181F] px-4 py-1.5 text-xs font-medium text-zinc-200 hover:border-[#14E3A2] hover:text-[#14E3A2]"
        >
          Actualiser la grille
        </button>
      </div>

      {/* Inline HLS Live Player when a channel is active */}
      {activeChannel && (
        <div className="mt-5 overflow-hidden rounded-2xl border border-[#14E3A2]/35 bg-black">
          <div className="flex items-center justify-between gap-3 bg-[#16181F] px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <Radio className="h-4 w-4 shrink-0 text-[#14E3A2]" aria-hidden="true" />
              <span className="truncate text-sm font-bold text-white">{activeChannel.name}</span>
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
                className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#1C1E26] text-zinc-200 hover:text-[#14E3A2]"
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => setActiveChannel(null)}
                aria-label="Fermer le lecteur TV"
                className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#1C1E26] text-zinc-300 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="relative aspect-video w-full bg-black">
            <video ref={videoRef} controls playsInline className="h-full w-full object-contain" />
            {streamError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/80 px-6 text-center">
                <Tv className="h-8 w-8 text-[#14E3A2]" aria-hidden="true" />
                <p className="mt-2 max-w-md text-xs text-zinc-200">{streamError}</p>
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
            className="h-10 w-full rounded-full border border-white/10 bg-[#16181F] pr-4 pl-10 text-xs text-white placeholder-zinc-500 focus:border-[#14E3A2] focus:outline-none"
          />
        </div>

        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
          {groups.map((grp) => (
            <button
              key={grp}
              type="button"
              onClick={() => setGroupFilter(grp)}
              className={`min-h-[36px] shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                groupFilter === grp
                  ? 'bg-[#14E3A2] font-bold text-[#090A0D]'
                  : 'border border-white/10 bg-[#16181F] text-zinc-300 hover:text-white'
              }`}
            >
              {grp}
            </button>
          ))}
        </div>
      </div>

      {/* Channels List Rows matching frame 00:27 */}
      {loading ? (
        <div className="mt-5 grid gap-2.5 md:grid-cols-2">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="h-16 animate-pulse rounded-xl bg-[#16181F]" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-6 rounded-xl border border-white/10 bg-[#16181F] p-8 text-center text-sm text-zinc-400">
          Aucune chaîne ne correspond à votre recherche.
        </div>
      ) : (
        <div className="mt-5 grid gap-2.5 md:grid-cols-2">
          {filtered.map((channel) => {
            const isActive = activeChannel?.id === channel.id;
            return (
              <button
                key={channel.id}
                type="button"
                onClick={() => setActiveChannel(channel)}
                className={`flex min-h-[64px] items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                  isActive
                    ? 'border-[#14E3A2]/70 bg-[#14E3A2]/10'
                    : 'border-white/10 bg-[#16181F] hover:border-white/25'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-[#0D0E12]">
                    {channel.logo ? (
                      <img
                        src={channel.logo}
                        alt={channel.name}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-contain p-1"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                      />
                    ) : (
                      <Tv className="h-5 w-5 text-[#14E3A2]" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-white">{channel.name}</p>
                    <p className="mt-0.5 truncate text-xs text-zinc-400 font-mono-nums">
                      {channel.language} · {channel.group}
                    </p>
                  </div>
                </div>

                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                    isActive
                      ? 'bg-[#14E3A2] text-[#090A0D]'
                      : 'border border-white/10 bg-[#1E2028] text-[#14E3A2]'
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
