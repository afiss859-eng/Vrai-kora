import Hls from 'hls.js';
import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  Compass,
  Download,
  ExternalLink,
  Film,
  Globe,
  History,
  Image as ImageIcon,
  Layers,
  Lock,
  Music,
  Play,
  RefreshCw,
  Subtitles,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { koraApi } from '../lib/api';
import { koraDownloadEngine } from '../lib/downloadEngine';
import type {
  BrowserBookmarkEntry,
  DetectedMediaFormat,
  DetectedMediaResource,
  KoraExtractorManifest,
  MediaDetectionReport,
  UserProfile,
} from '../types/kora';

interface BrowserDetectorViewProps {
  user: UserProfile | null;
  onDownloadStarted?: () => void;
  onOpenDownloadsHub: () => void;
}

const BOOKMARKS_KEY = 'kora_browser_bookmarks';
const HISTORY_KEY = 'kora_browser_history';

function readStorage<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeStorage<T>(key: string, data: T[]) {
  try {
    localStorage.setItem(key, JSON.stringify(data.slice(0, 40)));
  } catch {
    // Ignore storage quota errors
  }
}

function formatSizeMb(bytes: number | null): string {
  if (!bytes || bytes <= 0) return 'Taille variable';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} Go`;
  if (mb >= 1) return `${mb.toFixed(1)} Mo`;
  return `${Math.round(bytes / 1024)} Ko`;
}

const QUICK_EXAMPLES = [
  {
    label: 'Internet Archive · Sintel',
    url: 'https://archive.org/details/Sintel',
  },
  {
    label: 'Media.ccc.de · Conférence HD',
    url: 'https://media.ccc.de/v/39c3-css-clicker-training-making-games-in-a-styling-language',
  },
  {
    label: 'Wikimedia · Animation libre',
    url: 'https://commons.wikimedia.org/wiki/File:Joy_%26_Heron_-_Animated_CGI_Spot_by_Passion_Pictures.webm',
  },
  {
    label: 'SportsNow · Premier League',
    url: 'https://sportsnow.top/live/detail?id=2867012073236612968&utm_source=app_inner_share&sport_type=football',
  },
  {
    label: 'Cosmos Laundromat',
    url: 'https://archive.org/details/CosmosLaundromatFirstCycle',
  },
];

export function BrowserDetectorView({
  user,
  onDownloadStarted,
  onOpenDownloadsHub,
}: BrowserDetectorViewProps) {
  const [urlInput, setUrlInput] = useState(QUICK_EXAMPLES[0].url);
  const [detecting, setDetecting] = useState(false);
  const [report, setReport] = useState<MediaDetectionReport | null>(null);
  const [formatFilter, setFormatFilter] = useState<'all' | 'video' | 'audio' | 'playlist' | 'subtitle' | 'image'>('all');

  const [manifest, setManifest] = useState<KoraExtractorManifest | null>(null);
  const [manifestLoading, setManifestLoading] = useState(true);
  const [manifestError, setManifestError] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<'detector' | 'directory' | 'extractors'>('detector');
  const [siteCategoryFilter, setSiteCategoryFilter] = useState<string>('Toutes');

  const [bookmarks, setBookmarks] = useState<BrowserBookmarkEntry[]>(() => readStorage<BrowserBookmarkEntry>(BOOKMARKS_KEY));
  const [navHistory, setNavHistory] = useState<Array<{ url: string; title: string; visitedAt: string }>>(() =>
    readStorage(HISTORY_KEY)
  );

  const [activeResource, setActiveResource] = useState<DetectedMediaResource | null>(null);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadManifest = () => {
    setManifestLoading(true);
    setManifestError(null);
    void koraApi
      .getExtractorManifest()
      .then((data) => setManifest(data))
      .catch((err) =>
        setManifestError(err instanceof Error ? err.message : 'Impossible de charger le registre des extracteurs.')
      )
      .finally(() => setManifestLoading(false));
  };

  useEffect(() => {
    loadManifest();
  }, []);

  useEffect(() => {
    if (!user) return;
    void koraApi
      .getCloudLibrary()
      .then((cloud) => {
        if (cloud.bookmarks.length > 0) {
          setBookmarks(cloud.bookmarks);
          writeStorage(BOOKMARKS_KEY, cloud.bookmarks);
        }
      })
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    const mediaEl = videoRef.current;
    if (!mediaEl || !activeResource) return;
    setPlayerError(null);
    let hls: Hls | null = null;
    const playUrl = activeResource.downloadTicketUrl || activeResource.url;

    if (activeResource.format === 'm3u8' && Hls.isSupported()) {
      hls = new Hls({ enableWorker: true });
      hls.loadSource(activeResource.url);
      hls.attachMedia(mediaEl);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        mediaEl.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data.fatal) {
          setPlayerError('Ce flux HLS ne peut pas être lu dans ce navigateur.');
        }
      });
    } else if (
      activeResource.format === 'm3u8' &&
      !mediaEl.canPlayType('application/vnd.apple.mpegurl')
    ) {
      setPlayerError('Ce navigateur ne prend pas en charge ce flux HLS directement.');
    } else {
      mediaEl.src = playUrl;
      mediaEl.play().catch(() => {});
    }
    mediaEl.playbackRate = playbackSpeed;

    return () => {
      hls?.destroy();
      mediaEl.pause();
      mediaEl.removeAttribute('src');
    };
  }, [activeResource]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackSpeed;
    }
  }, [playbackSpeed]);

  const runDetection = async (targetUrl: string) => {
    const trimmed = targetUrl.trim();
    if (!trimmed) return;
    setUrlInput(trimmed);
    setDetecting(true);
    setActionNotice(null);
    setSubTab('detector');

    try {
      const res = await koraApi.detectMedia(trimmed);
      setReport(res);
      setFormatFilter('all');

      const entry = {
        url: res.sourceUrl || trimmed,
        title: res.resolvedTitle || trimmed,
        visitedAt: new Date().toISOString(),
      };
      setNavHistory((prev) => {
        const next = [entry, ...prev.filter((h) => h.url !== entry.url)].slice(0, 16);
        writeStorage(HISTORY_KEY, next);
        return next;
      });
    } catch (err) {
      setActionNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur lors de la détection des médias.',
      });
    } finally {
      setDetecting(false);
    }
  };

  const isBookmarked = useMemo(() => {
    const clean = urlInput.trim();
    return bookmarks.some((b) => b.url === clean);
  }, [bookmarks, urlInput]);

  const toggleBookmark = async () => {
    const clean = urlInput.trim();
    if (!clean) return;
    const existing = bookmarks.find((b) => b.url === clean);
    if (existing) {
      const next = bookmarks.filter((b) => b.url !== clean);
      setBookmarks(next);
      writeStorage(BOOKMARKS_KEY, next);
      if (user && !existing.id.startsWith('local-')) {
        void koraApi.deleteCloudBookmark(existing.id).catch(() => {});
      }
      setActionNotice({ type: 'ok', text: 'Signet retiré.' });
      return;
    }

    const title = report?.resolvedTitle || clean;
    const newItem: BrowserBookmarkEntry = {
      id: `local-${Date.now()}`,
      title,
      url: clean,
      createdAt: new Date().toISOString(),
    };
    const next = [newItem, ...bookmarks].slice(0, 40);
    setBookmarks(next);
    writeStorage(BOOKMARKS_KEY, next);
    if (user) {
      try {
        const synced = await koraApi.syncCloudLibrary({
          bookmarks: [{ title, url: clean }],
          downloads: [],
        });
        setBookmarks(synced.bookmarks);
        writeStorage(BOOKMARKS_KEY, synced.bookmarks);
        setActionNotice({ type: 'ok', text: 'Signet enregistré et synchronisé sur KORA Cloud.' });
        return;
      } catch {
        // Fallback already saved locally
      }
    }
    setActionNotice({ type: 'ok', text: 'Signet enregistré localement.' });
  };

  const handleDownloadResource = async (resItem: DetectedMediaResource) => {
    if (!resItem.downloadable || resItem.drmProtected || !resItem.downloadTicketUrl) {
      setActionNotice({
        type: 'err',
        text: resItem.licenseNote || 'Cette ressource ne peut pas être téléchargée.',
      });
      return;
    }

    setDownloadingId(resItem.id);
    setActionNotice(null);

    try {
      const mediaMeta = {
        id: resItem.id,
        title: resItem.title,
        poster: '/src/assets/images/open_cinema_poster_1797153770397.jpg',
        backdrop: '/src/assets/images/cinema_atelier_hero_1797153769912.jpg',
        category: 'movies' as const,
      };
      const safeFile = `${resItem.title.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 60)}.${resItem.format}`;

      if (resItem.format === 'm3u8') {
        await koraDownloadEngine.startHlsOfflineDownload({
          media: mediaMeta,
          episodeLabel: resItem.quality,
          quality: resItem.quality,
          fileName: safeFile,
          ticketUrl: resItem.downloadTicketUrl,
          playlistUrl: resItem.url,
        });
      } else {
        await koraDownloadEngine.startDetectedHttpDownload({
          media: mediaMeta,
          episodeLabel: resItem.quality,
          quality: resItem.quality,
          fileName: safeFile,
          mimeType: resItem.mimeType,
          ticketUrl: resItem.downloadTicketUrl,
          sourceUrl: resItem.url,
          sizeBytes: resItem.sizeBytes,
        });
      }

      onDownloadStarted?.();
      setActionNotice({
        type: 'ok',
        text: `« ${resItem.title} » sauvegardé dans Téléchargements KORA.`,
      });
    } catch (err) {
      setActionNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Échec du téléchargement sur KORA.',
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const filteredResources = useMemo(() => {
    const list = report?.resources ?? [];
    return list.filter((r) => {
      if (formatFilter === 'all') return true;
      if (formatFilter === 'video') return r.format === 'mp4' || r.format === 'webm';
      if (formatFilter === 'audio') return r.format === 'mp3';
      if (formatFilter === 'playlist') return r.format === 'm3u8' || r.format === 'mpd';
      if (formatFilter === 'subtitle') return r.format === 'vtt' || r.format === 'srt';
      if (formatFilter === 'image') return r.format === 'image';
      return true;
    });
  }, [report, formatFilter]);

  const siteCategories = useMemo(() => {
    const cats = new Set<string>(['Toutes']);
    for (const s of manifest?.siteDirectory ?? []) cats.add(s.category);
    return Array.from(cats);
  }, [manifest]);

  const filteredSites = useMemo(() => {
    const list = manifest?.siteDirectory ?? [];
    if (siteCategoryFilter === 'Toutes') return list;
    return list.filter((s) => s.category === siteCategoryFilter);
  }, [manifest, siteCategoryFilter]);

  function getFormatIcon(fmt: DetectedMediaFormat) {
    if (fmt === 'mp3') return Music;
    if (fmt === 'vtt' || fmt === 'srt') return Subtitles;
    if (fmt === 'image') return ImageIcon;
    if (fmt === 'm3u8' || fmt === 'mpd') return Layers;
    return Film;
  }

  return (
    <section className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-8 sm:py-8">
      {/* Header & Section Tabs */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h1 className="font-display text-xl font-bold text-[#F4EFE6] sm:text-2xl">
            Navigateur &amp; Détecteur KORA
          </h1>
          <p className="mt-1 text-xs text-zinc-400">
            Inspection réelle des flux MP4, WebM, MP3, HLS (M3U8), DASH (MPD) et sous-titres VTT/SRT sur les sources ouvertes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-white/10 bg-[#131214] p-1">
          {[
            { id: 'detector', label: 'Détecteur média' },
            { id: 'directory', label: 'Portails web' },
            { id: 'extractors', label: 'Extracteurs KORA' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as typeof subTab)}
              className={`min-h-[38px] rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                subTab === t.id ? 'bg-[#FF5533] text-[#09090B]' : 'text-zinc-300 hover:text-[#F4EFE6]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Browser Address Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runDetection(urlInput);
        }}
        className="flex flex-col gap-2.5 rounded-2xl border border-white/10 bg-[#131214] p-4 sm:flex-row sm:items-center"
      >
        <div className="relative flex-1">
          <Globe className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            type="url"
            required
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://archive.org/details/... ou lien MP4, M3U8, SportsNow"
            className="min-h-[44px] w-full rounded-xl border border-white/15 bg-[#09090B] pr-4 pl-10 text-xs text-[#F4EFE6] placeholder-zinc-500 focus:border-[#FF5533] focus:outline-none sm:text-sm"
          />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void toggleBookmark()}
            aria-label={isBookmarked ? 'Retirer des signets' : 'Ajouter aux signets'}
            className={`flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              isBookmarked
                ? 'border-[#FF5533]/50 bg-[#FF5533]/15 text-[#FF6F52]'
                : 'border-white/15 bg-[#09090B] text-zinc-200 hover:border-white/30'
            }`}
          >
            <Bookmark className="h-4 w-4" />
            <span>{isBookmarked ? 'Enregistré' : 'Signet'}</span>
          </button>

          <button
            type="submit"
            disabled={detecting}
            className="flex min-h-[44px] items-center gap-2 rounded-xl bg-[#FF5533] px-5 text-xs font-bold text-[#09090B] hover:bg-[#FF6B4D] disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-4 w-4 ${detecting ? 'animate-spin' : ''}`} />
            <span>{detecting ? 'Analyse...' : 'Analyser'}</span>
          </button>
        </div>
      </form>

      {/* Quick Verification Shortcuts */}
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
        {QUICK_EXAMPLES.map((ex) => (
          <button
            key={ex.url}
            type="button"
            onClick={() => void runDetection(ex.url)}
            className="min-h-[38px] shrink-0 rounded-lg border border-white/10 bg-[#131214] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-[#FF5533]/60 hover:text-[#F4EFE6] whitespace-nowrap"
          >
            {ex.label}
          </button>
        ))}
      </div>

      {actionNotice && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium ${
            actionNotice.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              : 'border-red-500/40 bg-red-500/10 text-red-300'
          }`}
        >
          <span>{actionNotice.text}</span>
          {actionNotice.type === 'ok' && (
            <button
              type="button"
              onClick={onOpenDownloadsHub}
              className="rounded-lg bg-[#FF5533] px-3 py-1.5 text-xs font-bold text-[#09090B] hover:bg-[#FF6B4D] whitespace-nowrap"
            >
              Ouvrir Téléchargements
            </button>
          )}
        </div>
      )}

      {/* Inline KORA Player Preview */}
      {activeResource && (
        <div className="overflow-hidden rounded-2xl border border-[#FF5533]/50 bg-black">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#131214] px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-xs font-bold text-[#F4EFE6]">{activeResource.title}</p>
              <p className="truncate text-[11px] text-zinc-400 font-mono-nums">
                {activeResource.format.toUpperCase()} · {activeResource.quality} · {formatSizeMb(activeResource.sizeBytes)}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <select
                aria-label="Vitesse de lecture"
                value={playbackSpeed}
                onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
                className="min-h-[34px] rounded-lg border border-white/15 bg-[#09090B] px-2 text-xs text-[#F4EFE6] focus:border-[#FF5533] focus:outline-none"
              >
                {[0.75, 1, 1.25, 1.5, 2].map((sp) => (
                  <option key={sp} value={sp}>
                    {sp}x
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setActiveResource(null)}
                aria-label="Fermer l’aperçu vidéo"
                className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-[#F4EFE6]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {playerError ? (
            <div className="flex aspect-video items-center justify-center bg-[#09090B] p-6 text-center text-xs text-red-400">
              {playerError}
            </div>
          ) : activeResource.format === 'mp3' ? (
            <div className="flex flex-col items-center justify-center gap-3 bg-[#09090B] p-8">
              <Music className="h-8 w-8 text-[#FF6F52]" />
              <audio
                ref={videoRef as unknown as React.RefObject<HTMLAudioElement>}
                controls
                onError={() => {
                  if (videoRef.current?.getAttribute('src')) {
                    setPlayerError('Impossible de lire ce flux audio dans le navigateur.');
                  }
                }}
                className="w-full max-w-xl"
              />
            </div>
          ) : (
            <video
              ref={videoRef}
              controls
              playsInline
              onError={() => {
                if (videoRef.current?.getAttribute('src')) {
                  setPlayerError('Impossible de décoder ce flux directement dans le navigateur.');
                }
              }}
              className="aspect-video w-full bg-black"
            />
          )}
        </div>
      )}

      {subTab === 'detector' && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Detected Resources Panel */}
          <div className="space-y-4 lg:col-span-8">
            {!report ? (
              <div className="rounded-2xl border border-white/10 bg-[#131214] p-8 text-center">
                <Compass className="mx-auto h-8 w-8 text-[#FF6F52]" aria-hidden="true" />
                <h2 className="mt-3 font-display text-base font-bold text-[#F4EFE6]">Prêt pour l’analyse média</h2>
                <p className="mx-auto mt-1 max-w-md text-xs text-zinc-400">
                  Collez une adresse Internet Archive, SportsNow, un lien MP4/M3U8/MPD ou choisissez un raccourci ci-dessus pour détecter les flux compatibles.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#131214] p-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {report.compatible ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                      ) : report.policyStatus === 'drm_restricted' ? (
                        <Lock className="h-4 w-4 shrink-0 text-[#F5A623]" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
                      )}
                      <h2 className="truncate font-display text-sm font-bold text-[#F4EFE6]">{report.resolvedTitle}</h2>
                    </div>
                    <p className="mt-1 truncate text-xs text-zinc-400 font-mono-nums">
                      Extracteur : {report.extractorId} · {report.resources.length} ressource(s) détectée(s)
                    </p>
                  </div>

                  {report.resources.length > 0 && (
                    <div className="no-scrollbar flex items-center gap-1 overflow-x-auto rounded-lg border border-white/10 bg-[#09090B] p-1">
                      {[
                        { id: 'all', label: 'Tous' },
                        { id: 'video', label: 'Vidéo' },
                        { id: 'playlist', label: 'HLS/DASH' },
                        { id: 'audio', label: 'Audio' },
                        { id: 'subtitle', label: 'Sous-titres' },
                        { id: 'image', label: 'Images' },
                      ].map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setFormatFilter(tab.id as typeof formatFilter)}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                            formatFilter === tab.id ? 'bg-[#1C1A1E] text-[#F4EFE6]' : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {report.errorMessage && (
                  <div
                    className={`rounded-xl border p-4 text-xs leading-relaxed ${
                      report.policyStatus === 'drm_restricted'
                        ? 'border-[#F5A623]/40 bg-[#F5A623]/10 text-[#F4EFE6]'
                        : 'border-red-500/40 bg-red-500/10 text-red-200'
                    }`}
                  >
                    {report.errorMessage}
                  </div>
                )}

                {filteredResources.length > 0 && (
                  <div className="space-y-2.5">
                    {filteredResources.map((item) => {
                      const Icon = getFormatIcon(item.format);
                      const isDownloading = downloadingId === item.id;
                      return (
                        <div
                          key={item.id}
                          className="flex flex-col gap-3 rounded-xl border border-white/10 bg-[#131214] p-4 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="flex min-w-0 flex-1 items-start gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#09090B] text-[#FF6F52]">
                              <Icon className="h-4 w-4" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <h3 className="truncate font-display text-xs font-semibold text-[#F4EFE6] sm:text-sm">
                                {item.title}
                              </h3>
                              <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-zinc-400 font-mono-nums">
                                <span className="font-semibold text-[#FF6F52]">{item.format.toUpperCase()}</span>
                                <span aria-hidden="true">·</span>
                                <span>{item.quality}</span>
                                <span aria-hidden="true">·</span>
                                <span>{formatSizeMb(item.sizeBytes)}</span>
                                <span aria-hidden="true">·</span>
                                <span>{item.acceptRanges ? 'Reprise HTTP 206' : item.mimeType}</span>
                              </p>
                              <p className="mt-0.5 truncate text-[11px] text-zinc-500">{item.licenseNote}</p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {item.playableInKora && (
                              <button
                                type="button"
                                onClick={() => setActiveResource(item)}
                                className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#09090B] px-3 text-xs font-semibold text-[#F4EFE6] hover:border-[#FF5533] whitespace-nowrap"
                              >
                                <Play className="h-3.5 w-3.5 fill-current text-[#FF6F52]" />
                                <span>Lire</span>
                              </button>
                            )}

                            {item.downloadable && item.downloadTicketUrl ? (
                              <>
                                <button
                                  type="button"
                                  disabled={isDownloading}
                                  onClick={() => void handleDownloadResource(item)}
                                  className="flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#FF5533] px-3.5 text-xs font-bold text-[#09090B] hover:bg-[#FF6B4D] disabled:opacity-50 whitespace-nowrap"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                  <span>{isDownloading ? 'Sauvegarde...' : 'Hors ligne'}</span>
                                </button>

                                {item.format !== 'm3u8' && (
                                  <a
                                    href={`${item.downloadTicketUrl}&download=1`}
                                    download
                                    className="flex min-h-[38px] items-center gap-1 rounded-lg border border-white/15 bg-[#1C1A1E] px-3 text-xs font-medium text-zinc-200 hover:border-[#FF5533] whitespace-nowrap"
                                  >
                                    <span>Fichier</span>
                                  </a>
                                )}
                              </>
                            ) : (
                              <span className="text-[11px] font-medium text-[#F5A623]">
                                {item.drmProtected ? 'Protégé DRM' : 'Inspection seule'}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Bookmarks & History Sidebar */}
          <aside className="space-y-4 lg:col-span-4">
            <div className="rounded-2xl border border-white/10 bg-[#131214] p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Bookmark className="h-4 w-4 text-[#FF6F52]" />
                  <h2 className="font-display text-sm font-bold text-[#F4EFE6]">
                    Signets {user ? '· KORA Cloud' : ''}
                  </h2>
                </div>
                <span className="font-mono-nums text-xs text-zinc-400">{bookmarks.length}</span>
              </div>

              {bookmarks.length === 0 ? (
                <p className="mt-3 text-xs text-zinc-500">Aucun signet enregistré pour le moment.</p>
              ) : (
                <div className="mt-3 divide-y divide-white/10">
                  {bookmarks.slice(0, 8).map((bm) => (
                    <div key={bm.id} className="flex items-center justify-between gap-2 py-2.5">
                      <button
                        type="button"
                        onClick={() => void runDetection(bm.url)}
                        className="min-w-0 flex-1 text-left hover:text-[#FF6F52]"
                      >
                        <p className="truncate text-xs font-semibold text-[#F4EFE6]">{bm.title}</p>
                        <p className="truncate text-[11px] text-zinc-500">{bm.url}</p>
                      </button>
                      <button
                        type="button"
                        aria-label={`Supprimer ${bm.title}`}
                        onClick={() => {
                          const next = bookmarks.filter((x) => x.id !== bm.id);
                          setBookmarks(next);
                          writeStorage(BOOKMARKS_KEY, next);
                          if (user && !bm.id.startsWith('local-')) {
                            void koraApi.deleteCloudBookmark(bm.id).catch(() => {});
                          }
                        }}
                        className="p-1.5 text-zinc-400 hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#131214] p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 text-[#FF6F52]" />
                  <h2 className="font-display text-sm font-bold text-[#F4EFE6]">Historique récent</h2>
                </div>
                {navHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setNavHistory([]);
                      writeStorage(HISTORY_KEY, []);
                    }}
                    className="text-[11px] text-zinc-400 hover:text-[#F4EFE6]"
                  >
                    Effacer
                  </button>
                )}
              </div>

              {navHistory.length === 0 ? (
                <p className="mt-3 text-xs text-zinc-500">Aucune page analysée récemment.</p>
              ) : (
                <div className="mt-3 divide-y divide-white/10">
                  {navHistory.slice(0, 8).map((item) => (
                    <button
                      key={item.url}
                      type="button"
                      onClick={() => void runDetection(item.url)}
                      className="block w-full py-2 text-left hover:text-[#FF6F52]"
                    >
                      <p className="truncate text-xs font-medium text-zinc-200">{item.title}</p>
                      <p className="truncate text-[11px] text-zinc-500">{item.url}</p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {subTab !== 'detector' && !manifest && (
        <div className="rounded-2xl border border-white/10 bg-[#131214] p-8 text-center">
          {manifestLoading ? (
            <p className="text-xs text-zinc-400">Chargement du catalogue et des extracteurs KORA…</p>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-red-300">{manifestError || 'Catalogue indisponible.'}</p>
              <button
                type="button"
                onClick={loadManifest}
                className="min-h-[38px] rounded-lg bg-[#FF5533] px-4 text-xs font-bold text-[#09090B]"
              >
                Réessayer
              </button>
            </div>
          )}
        </div>
      )}

      {subTab === 'directory' && manifest && (
        <div className="space-y-4">
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
            {siteCategories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSiteCategoryFilter(cat)}
                className={`min-h-[38px] shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  siteCategoryFilter === cat
                    ? 'bg-[#FF5533] text-[#09090B]'
                    : 'border border-white/10 bg-[#131214] text-zinc-300 hover:text-[#F4EFE6]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filteredSites.map((site) => (
              <div
                key={site.id}
                className="flex flex-col justify-between rounded-xl border border-white/10 bg-[#131214] p-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-bold text-[#F4EFE6]">{site.name}</h3>
                    <span
                      className={`text-[11px] font-semibold ${
                        site.compatibility === 'open_supported'
                          ? 'text-emerald-400'
                          : site.compatibility === 'drm_protected'
                            ? 'text-[#F5A623]'
                            : 'text-zinc-400'
                      }`}
                    >
                      {site.compatibility === 'open_supported'
                        ? 'Compatible KORA'
                        : site.compatibility === 'drm_protected'
                          ? 'DRM protégé'
                          : 'Portail officiel'}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-zinc-400">{site.category}</p>
                  <p className="mt-2 text-xs leading-relaxed text-zinc-300">{site.note}</p>
                </div>

                <div className="mt-4 flex items-center gap-2 border-t border-white/10 pt-3">
                  <button
                    type="button"
                    onClick={() => void runDetection(site.url)}
                    className="flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#1C1A1E] px-3 text-xs font-semibold text-[#F4EFE6] hover:bg-[#262329]"
                  >
                    <Compass className="h-3.5 w-3.5 text-[#FF6F52]" />
                    <span>Ouvrir dans KORA</span>
                  </button>
                  <a
                    href={site.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Ouvrir ${site.name}`}
                    className="flex min-h-[38px] items-center justify-center rounded-lg border border-white/10 bg-[#09090B] px-3 text-xs text-zinc-300 hover:border-[#FF5533] hover:text-[#F4EFE6]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'extractors' && manifest && (
        <div className="space-y-6">
          <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#131214]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-5 py-4">
              <h2 className="font-display text-sm font-bold text-[#F4EFE6]">Extracteurs &amp; Connecteurs Actifs KORA</h2>
              <span className="font-mono-nums text-xs text-zinc-400">
                Moteurs : {manifest.downloadEngines.join(' · ')}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-zinc-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Extracteur</th>
                    <th className="px-4 py-3 font-medium">Domaines</th>
                    <th className="px-4 py-3 font-medium">Formats</th>
                    <th className="px-4 py-3 font-medium">Autorisation</th>
                    <th className="px-4 py-3 font-medium">Vérifié</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {manifest.extractors.map((ext) => (
                    <tr key={ext.id} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#F4EFE6]">{ext.name}</p>
                        <p className="mt-0.5 text-[11px] text-zinc-400">{ext.notes}</p>
                      </td>
                      <td className="px-4 py-3 font-mono-nums text-zinc-300">{ext.domains.join(', ')}</td>
                      <td className="px-4 py-3 font-mono-nums text-[#FF6F52]">{ext.formats.join(', ').toUpperCase()}</td>
                      <td className="px-4 py-3 text-zinc-300">{ext.authorizationRequired}</td>
                      <td className="px-4 py-3 font-mono-nums text-zinc-400 whitespace-nowrap">{ext.lastVerifiedAt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
