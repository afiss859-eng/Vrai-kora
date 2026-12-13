import Hls from 'hls.js';
import {
  Captions,
  Download,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  ShieldCheck,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { koraApi } from '../lib/api';
import type { MediaItem, SubtitleTrack, VideoSource } from '../types/kora';

interface VideoPlayerModalProps {
  media: MediaItem;
  sources: VideoSource[];
  subtitles: SubtitleTrack[];
  initialPositionSeconds?: number;
  isAuthenticated: boolean;
  onClose: () => void;
  onProgressSaved?: (progress: {
    media: MediaItem;
    episodeLabel: string;
    positionSeconds: number;
    durationSeconds: number;
  }) => void;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function VideoPlayerModal({
  media,
  sources,
  subtitles,
  initialPositionSeconds = 0,
  isAuthenticated,
  onClose,
  onProgressSaved,
}: VideoPlayerModalProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);

  const [activeSourceId, setActiveSourceId] = useState<string>(sources[0]?.id ?? '');
  const activeSource = useMemo(
    () => sources.find((s) => s.id === activeSourceId) ?? sources[0] ?? null,
    [sources, activeSourceId]
  );

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [currentTime, setCurrentTime] = useState(initialPositionSeconds);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activeSubtitleLang, setActiveSubtitleLang] = useState<string>('fr');
  const [hlsLevels, setHlsLevels] = useState<Array<{ index: number; label: string }>>([]);
  const [activeHlsLevel, setActiveHlsLevel] = useState<number>(-1);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [showSettingsMenu, setShowSettingsMenu] = useState<'quality' | 'subtitles' | 'source' | null>(null);

  const persistProgress = useCallback(
    async (pos: number, dur: number) => {
      if (!activeSource) return;
      if (pos < 3) return;
      const positionSeconds = Math.floor(pos);
      const durationSeconds = Math.floor(dur || (media.durationMinutes ?? 0) * 60);
      if (isAuthenticated) {
        try {
          await koraApi.saveWatchProgress({
            mediaId: media.id,
            mediaType: media.category,
            title: media.title,
            poster: media.poster,
            backdrop: media.backdrop,
            episodeLabel: activeSource.quality,
            positionSeconds,
            durationSeconds,
          });
        } catch {
          // Ignore transient background sync error
        }
      }
      onProgressSaved?.({
        media,
        episodeLabel: activeSource.quality,
        positionSeconds,
        durationSeconds,
      });
    },
    [isAuthenticated, activeSource, media, onProgressSaved]
  );

  // Initialize video / HLS.js when activeSource changes
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeSource) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    setHlsLevels([]);
    setActiveHlsLevel(-1);
    setStatusNotice(null);

    const seekStart = () => {
      if (initialPositionSeconds > 5 && video.duration > initialPositionSeconds + 5) {
        video.currentTime = initialPositionSeconds;
      }
    };

    const isHls =
      activeSource.playerType === 'hls' || activeSource.url.toLowerCase().includes('.m3u8');

    if (isHls && Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true });
      hlsRef.current = hls;
      hls.loadSource(activeSource.url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, (_ev, data) => {
        const levels = data.levels.map((lvl, idx) => ({
          index: idx,
          label: lvl.height ? `${lvl.height}p` : `Flux ${idx + 1}`,
        }));
        setHlsLevels(levels);
        seekStart();
        video.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_ev, data) => {
        if (data.fatal) {
          setStatusNotice('Le flux HLS a rencontré une erreur réseau. Sélectionnez une autre source autorisée.');
        }
      });
    } else if (isHls && !video.canPlayType('application/vnd.apple.mpegurl')) {
      setStatusNotice('Ce navigateur ne prend pas en charge ce flux HLS directement — sélectionnez une source MP4.');
    } else {
      video.src = activeSource.url;
      video.addEventListener('loadedmetadata', seekStart, { once: true });
      video.play().catch(() => {});
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      video.pause();
    };
  }, [activeSource, initialPositionSeconds]);

  // Apply subtitle selection to native textTracks
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const tracks = video.textTracks;
    for (let i = 0; i < tracks.length; i += 1) {
      const track = tracks[i];
      track.mode = activeSubtitleLang !== 'off' && track.language === activeSubtitleLang ? 'showing' : 'hidden';
    }
  }, [activeSubtitleLang, activeSource]);

  // Save progress periodically while playing
  useEffect(() => {
    const interval = setInterval(() => {
      const video = videoRef.current;
      if (video && !video.paused) {
        void persistProgress(video.currentTime, video.duration);
      }
    }, 10000);
    return () => clearInterval(interval);
  }, [persistProgress]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showSettingsMenu) {
          setShowSettingsMenu(null);
        } else {
          const video = videoRef.current;
          if (video) void persistProgress(video.currentTime, video.duration);
          onClose();
        }
      }
      const video = videoRef.current;
      if (!video || !activeSource) return;

      if (e.key === ' ') {
        e.preventDefault();
        if (video.paused && (video.currentSrc || video.src)) video.play().catch(() => {});
        else video.pause();
      } else if (e.key === 'ArrowRight') {
        video.currentTime = Math.min(video.duration || 0, video.currentTime + 10);
      } else if (e.key === 'ArrowLeft') {
        video.currentTime = Math.max(0, video.currentTime - 10);
      } else if (e.key.toLowerCase() === 'm') {
        video.muted = !video.muted;
        setIsMuted(video.muted);
      } else if (e.key.toLowerCase() === 'f') {
        void toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSource, onClose, persistProgress, showSettingsMenu]);

  const toggleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      await el.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      await document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const togglePip = async () => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    if (document.pictureInPictureElement) {
      await document.exitPictureInPicture().catch(() => {});
    } else {
      await video.requestPictureInPicture().catch(() => {});
    }
  };

  const handleAuthorizedDownload = async () => {
    if (!activeSource || !activeSource.authorizedDownload) return;
    try {
      const safeFilename = `${media.title}.mp4`;
      const res = await koraApi.requestAuthorizedDownload(activeSource.url, safeFilename);
      if (res.authorized) {
        const a = document.createElement('a');
        a.href = res.downloadUrl;
        a.download = safeFilename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setStatusNotice(res.notice);
      }
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Téléchargement impossible.');
    }
  };

  const handleClose = () => {
    const video = videoRef.current;
    if (video) {
      void persistProgress(video.currentTime, video.duration);
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-2 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Lecteur KORA — ${media.title}`}
    >
      <div
        ref={containerRef}
        className="relative flex h-full max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0D0E12]"
      >
        {/* Top bar inside player */}
        <div className="flex items-center justify-between gap-4 border-b border-white/10 bg-[#16181F] px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-zinc-100 sm:text-lg">{media.title}</h2>
            <p className="flex items-center gap-2 text-xs text-zinc-400">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#14E3A2]" aria-hidden="true" />
              <span className="truncate">
                {activeSource
                  ? `${activeSource.providerName} · ${activeSource.licenseLabel}`
                  : 'Aucune source autorisée disponible'}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {activeSource?.authorizedDownload && (
              <button
                type="button"
                onClick={handleAuthorizedDownload}
                className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-amber-400/50 hover:text-amber-300 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Télécharger</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleClose}
              aria-label="Fermer le lecteur"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-zinc-200 transition-colors hover:bg-white/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Main Video Stage */}
        <div className="relative flex flex-1 items-center justify-center bg-black">
          {!activeSource ? (
            <div className="max-w-md px-6 text-center">
              <p className="text-base font-semibold text-zinc-100">Aucune source vidéo autorisée configurée</p>
              <p className="mt-2 text-sm text-zinc-400">
                KORA diffuse uniquement des flux HLS/MP4 autorisés, œuvres sous licence ou sources configurées par l’administrateur.
              </p>
            </div>
          ) : (
            <video
              ref={videoRef}
              className="h-full w-full bg-black object-contain"
              playsInline
              onClick={() => {
                const v = videoRef.current;
                if (!v || (!v.currentSrc && !v.src)) return;
                if (v.paused) v.play().catch(() => {});
                else v.pause();
              }}
              onPlay={() => setIsPlaying(true)}
              onPause={() => {
                setIsPlaying(false);
                const v = videoRef.current;
                if (v) void persistProgress(v.currentTime, v.duration);
              }}
              onTimeUpdate={() => {
                const v = videoRef.current;
                if (v) setCurrentTime(v.currentTime);
              }}
              onLoadedMetadata={() => {
                const v = videoRef.current;
                if (v) setDuration(v.duration);
              }}
              onError={() => {
                const v = videoRef.current;
                if (!v || (!v.currentSrc && !v.src)) return;
                setStatusNotice('Impossible de lire ce flux vidéo dans le navigateur.');
              }}
            >
              {subtitles.map((sub) => (
                <track
                  key={sub.id}
                  kind="subtitles"
                  src={sub.url}
                  srcLang={sub.lang}
                  label={sub.label}
                  default={sub.lang === 'fr'}
                />
              ))}
            </video>
          )}

          {statusNotice && (
            <div className="absolute top-4 left-1/2 -translate-x-1/2 rounded-lg border border-amber-500/40 bg-[#121217]/95 px-4 py-2 text-xs text-amber-200 shadow-lg">
              {statusNotice}
            </div>
          )}
        </div>

        {/* Custom Controls Bar */}
        <div className="border-t border-white/10 bg-[#16181F] px-4 py-3 sm:px-6">
          {activeSource && (
            <div className="mb-3 flex items-center gap-3">
              <span className="text-xs text-zinc-400 font-mono-nums">{formatTime(currentTime)}</span>
              <input
                type="range"
                min={0}
                max={duration || 100}
                value={currentTime}
                aria-label="Position de lecture"
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setCurrentTime(next);
                  if (videoRef.current) videoRef.current.currentTime = next;
                }}
                className="h-1.5 flex-1 cursor-pointer accent-[#14E3A2]"
              />
              <span className="text-xs text-zinc-400 font-mono-nums">{formatTime(duration)}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Left playback controls */}
            <div className="flex items-center gap-2">
              {activeSource && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const v = videoRef.current;
                      if (!v || (!v.currentSrc && !v.src)) return;
                      if (v.paused) v.play().catch(() => {});
                      else v.pause();
                    }}
                    aria-label={isPlaying ? 'Pause' : 'Lecture'}
                    className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#14E3A2] text-[#090A0D] transition-transform active:scale-95"
                  >
                    {isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (videoRef.current) videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - 10);
                    }}
                    aria-label="Reculer de 10 secondes"
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (videoRef.current) {
                        videoRef.current.currentTime = Math.min(duration || 0, videoRef.current.currentTime + 10);
                      }
                    }}
                    aria-label="Avancer de 10 secondes"
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10"
                  >
                    <RotateCw className="h-4 w-4" />
                  </button>

                  <div className="ml-1 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (!videoRef.current) return;
                        videoRef.current.muted = !videoRef.current.muted;
                        setIsMuted(videoRef.current.muted);
                      }}
                      aria-label={isMuted ? 'Activer le son' : 'Couper le son'}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10"
                    >
                      {isMuted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={isMuted ? 0 : volume}
                      aria-label="Volume"
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setVolume(val);
                        setIsMuted(val === 0);
                        if (videoRef.current) {
                          videoRef.current.volume = val;
                          videoRef.current.muted = val === 0;
                        }
                      }}
                      className="hidden w-20 cursor-pointer accent-amber-500 sm:block"
                    />
                  </div>
                </>
              )}
            </div>

            {/* Right selectors: Source, Quality, Subtitles, Speed, PiP, Fullscreen */}
            <div className="relative flex flex-wrap items-center gap-2">
              {sources.length > 1 && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowSettingsMenu(showSettingsMenu === 'source' ? null : 'source')}
                    className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-zinc-200 hover:border-amber-400/50 whitespace-nowrap"
                  >
                    <span>Source : {activeSource?.quality}</span>
                  </button>
                  {showSettingsMenu === 'source' && (
                    <div className="absolute right-0 bottom-12 z-20 w-64 rounded-xl border border-white/15 bg-[#18181F] p-1.5 shadow-xl">
                      {sources.map((src) => (
                        <button
                          key={src.id}
                          type="button"
                          onClick={() => {
                            setActiveSourceId(src.id);
                            setShowSettingsMenu(null);
                          }}
                          className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs ${
                            src.id === activeSource?.id
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'text-zinc-200 hover:bg-white/5'
                          }`}
                        >
                          <span className="truncate font-medium">{src.providerName}</span>
                          <span className="ml-2 shrink-0 text-zinc-400 font-mono-nums">{src.quality}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {hlsLevels.length > 0 && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowSettingsMenu(showSettingsMenu === 'quality' ? null : 'quality')}
                    className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-zinc-200 hover:border-amber-400/50 whitespace-nowrap"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span>
                      {activeHlsLevel === -1
                        ? 'Auto'
                        : hlsLevels.find((l) => l.index === activeHlsLevel)?.label ?? 'Qualité'}
                    </span>
                  </button>
                  {showSettingsMenu === 'quality' && (
                    <div className="absolute right-0 bottom-12 z-20 w-44 rounded-xl border border-white/15 bg-[#18181F] p-1.5 shadow-xl">
                      <button
                        type="button"
                        onClick={() => {
                          if (hlsRef.current) hlsRef.current.currentLevel = -1;
                          setActiveHlsLevel(-1);
                          setShowSettingsMenu(null);
                        }}
                        className={`block w-full rounded-lg px-3 py-2 text-left text-xs ${
                          activeHlsLevel === -1 ? 'bg-amber-500/20 text-amber-300' : 'text-zinc-200 hover:bg-white/5'
                        }`}
                      >
                        Auto (Adaptatif)
                      </button>
                      {hlsLevels.map((lvl) => (
                        <button
                          key={lvl.index}
                          type="button"
                          onClick={() => {
                            if (hlsRef.current) hlsRef.current.currentLevel = lvl.index;
                            setActiveHlsLevel(lvl.index);
                            setShowSettingsMenu(null);
                          }}
                          className={`block w-full rounded-lg px-3 py-2 text-left text-xs font-mono-nums ${
                            activeHlsLevel === lvl.index
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'text-zinc-200 hover:bg-white/5'
                          }`}
                        >
                          {lvl.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeSource && (
                <>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setShowSettingsMenu(showSettingsMenu === 'subtitles' ? null : 'subtitles')}
                      className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-zinc-200 hover:border-amber-400/50 whitespace-nowrap"
                    >
                      <Captions className="h-3.5 w-3.5" />
                      <span>Sous-titres : {activeSubtitleLang === 'off' ? 'Désactivés' : activeSubtitleLang.toUpperCase()}</span>
                    </button>
                    {showSettingsMenu === 'subtitles' && (
                      <div className="absolute right-0 bottom-12 z-20 w-56 rounded-xl border border-white/15 bg-[#18181F] p-1.5 shadow-xl">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveSubtitleLang('off');
                            setShowSettingsMenu(null);
                          }}
                          className={`block w-full rounded-lg px-3 py-2 text-left text-xs ${
                            activeSubtitleLang === 'off'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'text-zinc-200 hover:bg-white/5'
                          }`}
                        >
                          Désactivés
                        </button>
                        {subtitles.map((sub) => (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => {
                              setActiveSubtitleLang(sub.lang);
                              setShowSettingsMenu(null);
                            }}
                            className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs ${
                              activeSubtitleLang === sub.lang
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'text-zinc-200 hover:bg-white/5'
                            }`}
                          >
                            <span className="truncate">{sub.label}</span>
                            <span className="ml-2 text-[11px] text-zinc-400">{sub.source}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const rates = [0.75, 1, 1.25, 1.5];
                      const next = rates[(rates.indexOf(playbackRate) + 1) % rates.length];
                      setPlaybackRate(next);
                      if (videoRef.current) videoRef.current.playbackRate = next;
                    }}
                    className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-2 text-xs font-medium text-zinc-200 hover:border-amber-400/50 font-mono-nums"
                  >
                    {playbackRate}x
                  </button>

                  <button
                    type="button"
                    onClick={togglePip}
                    aria-label="Image dans l’image"
                    className="hidden h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10 sm:flex"
                  >
                    <PictureInPicture2 className="h-4 w-4" />
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'Quitter le plein écran' : 'Plein écran'}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10"
              >
                {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
