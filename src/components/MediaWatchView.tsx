import Hls from 'hls.js';
import {
  ArrowLeft,
  Bookmark,
  Captions,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Loader2,
  Maximize,
  MessageSquare,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Send,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Tv,
  Volume2,
  VolumeX,
  Wifi,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { koraApi } from '../lib/api';
import {
  getWifiOnlyMode,
  koraDownloadEngine,
  setWifiOnlyMode,
} from '../lib/downloadEngine';
import type { DownloadRecord, MediaComment, MediaItem, SubtitleTrack, UserProfile, VideoSource } from '../types/kora';
import { ResilientImage } from './ResilientImage';

interface MediaWatchViewProps {
  initialMedia: MediaItem;
  autoOpenDownload?: boolean;
  offlinePlaybackRecordId?: string | null;
  user: UserProfile | null;
  favoriteIds: Set<string>;
  resumeSeconds?: number;
  recommendations: MediaItem[];
  onBack: () => void;
  onSelectMedia: (item: MediaItem) => void;
  onToggleFavorite: (item: MediaItem) => void;
  onDownloadCompleted?: (record: DownloadRecord) => void;
  onProgressSaved?: (progress: {
    media: MediaItem;
    episodeLabel: string;
    positionSeconds: number;
    durationSeconds: number;
  }) => void;
}

type AudioVersion = 'Version française' | 'VOSTFR' | 'Version originale';

const AUDIO_OPTIONS: Array<{ value: AudioVersion; shortLabel: string; fullLabel: string }> = [
  { value: 'Version française', shortLabel: 'French dub', fullLabel: 'French dub · Version française (VF)' },
  { value: 'VOSTFR', shortLabel: 'VOSTFR', fullLabel: 'VOSTFR · Sous-titré français' },
  { value: 'Version originale', shortLabel: 'Original Audio', fullLabel: 'Version originale' },
];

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

function getRecLanguageLabel(rec: MediaItem): string {
  const joined = `${rec.title} ${rec.statusLabel ?? ''} ${(rec.genres ?? []).join(' ')}`.toLowerCase();
  if (/\b(vostfr|subfrench|sous-titr[ée]?\s*fr)\b/.test(joined)) return 'VOSTFR';
  if (
    /\b(vf|vff|truefrench|version\s+fran[cç]aise|french|fran[cç]ais)\b/.test(joined) ||
    joined.includes('création fr') ||
    joined.includes('animation fr')
  ) {
    return 'VF · FR';
  }
  return rec.category === 'anime' ? 'VOSTFR' : 'VO / Multi';
}

function scoreSourceLanguage(src: VideoSource, audioVersion: AudioVersion): number {
  const text = `${src.language} ${src.providerName} ${src.url}`.toLowerCase();
  const isVf = /\b(vf|vff|truefrench|french|fran[cç]ais|version\s+fran[cç]aise)\b/.test(text) || /^fr\b/.test(text.trim());
  const isVostfr = /\b(vostfr|subfrench|sous-titr[ée]?\s*fr)\b/.test(text);
  const isMulti = /\b(multi|universel|fr\s*\/\s*en)\b/.test(text);

  if (audioVersion === 'Version française') {
    if (isVf) return 0;
    if (isVostfr) return 1;
    if (isMulti) return 2;
    return 3;
  }
  if (audioVersion === 'VOSTFR') {
    if (isVostfr) return 0;
    if (isVf) return 1;
    if (isMulti) return 2;
    return 3;
  }
  if (!isVf && !isVostfr) return 0;
  if (isMulti) return 1;
  return 2;
}

function scoreSourceQuality(q: VideoSource['quality']): number {
  if (q === '1080p') return 0;
  if (q === '720p') return 1;
  if (q === 'HD') return 2;
  if (q === '480p') return 3;
  return 4;
}

export function MediaWatchView({
  initialMedia,
  autoOpenDownload = false,
  offlinePlaybackRecordId = null,
  user,
  favoriteIds,
  resumeSeconds = 0,
  recommendations,
  onBack,
  onSelectMedia,
  onToggleFavorite,
  onDownloadCompleted,
  onProgressSaved,
}: MediaWatchViewProps) {
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);

  const [media, setMedia] = useState<MediaItem>(initialMedia);
  const [sources, setSources] = useState<VideoSource[]>([]);
  const [subtitles, setSubtitles] = useState<SubtitleTrack[]>([]);
  const [comments, setComments] = useState<MediaComment[]>([]);
  const [localRecommendations, setLocalRecommendations] = useState<MediaItem[]>(recommendations);
  const [loadingMedia, setLoadingMedia] = useState(true);

  // Offline local playback state (IndexedDB Blob URL)
  const [offlinePlayback, setOfflinePlayback] = useState<{
    url: string;
    record: DownloadRecord;
  } | null>(null);
  const offlineCleanupRef = useRef<(() => void) | null>(null);

  // Player controls state
  const [activeSourceId, setActiveSourceId] = useState<string>('');
  const [autoFailover, setAutoFailover] = useState<boolean>(true);
  const [failedSourceIds, setFailedSourceIds] = useState<string[]>([]);
  const failedSourceIdsRef = useRef<string[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [currentTime, setCurrentTime] = useState(resumeSeconds);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activeSubtitleLang, setActiveSubtitleLang] = useState<string>('fr');
  const [hlsLevels, setHlsLevels] = useState<Array<{ index: number; label: string }>>([]);
  const [activeHlsLevel, setActiveHlsLevel] = useState<number>(-1);
  const [showSettingsMenu, setShowSettingsMenu] = useState<'quality' | 'subtitles' | 'source' | null>(null);

  // Watch page UI state
  const [showInfo, setShowInfo] = useState(false);
  const [audioVersion, setAudioVersion] = useState<AudioVersion>('Version française');
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [selectedEpisode, setSelectedEpisode] = useState<number>(1);
  const [showAllEpisodes, setShowAllEpisodes] = useState(false);
  const [bottomTab, setBottomTab] = useState<'foryou' | 'comments'>('foryou');
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Sheet Pickers matching screen recording (00:05 - 00:07)
  const [pickerSheet, setPickerSheet] = useState<'language' | 'season' | null>(null);

  // Comment composer state
  const [commentText, setCommentText] = useState('');
  const [guestAuthor, setGuestAuthor] = useState('');
  const [postingComment, setPostingComment] = useState(false);

  // In-app KORA Download Engine Drawer state (IndexedDB Range + Direct Device MP4)
  const [showDownloadModal, setShowDownloadModal] = useState(false);
  const [selectedDownloadEpisodes, setSelectedDownloadEpisodes] = useState<number[]>([1]);
  const [selectedDownloadQuality, setSelectedDownloadQuality] = useState<string>('1080p');
  const [wifiOnly, setWifiOnly] = useState<boolean>(() => getWifiOnlyMode());
  const [engineDownloads, setEngineDownloads] = useState<DownloadRecord[]>(() => koraDownloadEngine.getItems());
  const [downloadingEp, setDownloadingEp] = useState<number | null>(null);
  const [activeDownloadId, setActiveDownloadId] = useState<string | null>(null);
  const [completedDownloadEps, setCompletedDownloadEps] = useState<number[]>([]);
  const [downloadRangeIndex, setDownloadRangeIndex] = useState<number>(0);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const batchCancelledRef = useRef(false);
  const [suggestingMedia, setSuggestingMedia] = useState(false);
  const [suggestedMedia, setSuggestedMedia] = useState(false);

  useEffect(() => {
    void koraDownloadEngine.init();
    return koraDownloadEngine.subscribe((items) => setEngineDownloads(items));
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [initialMedia.id]);

  // Fetch full media info, authorized sources, subtitles, and comments
  useEffect(() => {
    let active = true;
    setLoadingMedia(true);
    setMedia(initialMedia);
    setSelectedSeason(1);
    setSelectedEpisode(1);
    setShowAllEpisodes(false);
    setNotice(null);
    setSuggestedMedia(false);

    Promise.all([
      koraApi.getMediaInfo(initialMedia.id).catch(() => ({ media: initialMedia })),
      koraApi.getMediaSources(initialMedia.id).catch(() => ({ sources: [], subtitles: [] })),
      koraApi.getComments(initialMedia.id).catch(() => ({ comments: [] })),
      koraApi
        .getRecommendations(user?.id ?? 'guest', {
          excludeId: initialMedia.id,
          category: initialMedia.category,
          genres: initialMedia.genres,
          title: initialMedia.title,
        })
        .catch(() => ({ items: [] })),
    ]).then(([infoRes, srcRes, cmtRes, recRes]) => {
      if (!active) return;
      setMedia(infoRes.media);
      setSources(srcRes.sources);
      setSubtitles(srcRes.subtitles);
      setComments(cmtRes.comments);
      if (recRes.items.length > 0) {
        setLocalRecommendations(recRes.items);
      }
      const ep1Source = srcRes.sources.find((s) => (s.episodeNumber ?? 1) === 1) ?? srcRes.sources[0];
      setActiveSourceId(ep1Source?.id ?? '');
      if (ep1Source?.quality) {
        setSelectedDownloadQuality(ep1Source.quality);
      }
      setSelectedDownloadEpisodes([1]);
      setCompletedDownloadEps([]);
      failedSourceIdsRef.current = [];
      setFailedSourceIds([]);
      setDownloadError(null);
      setLoadingMedia(false);
      if (autoOpenDownload && srcRes.sources.some((s) => s.authorizedDownload)) {
        setShowDownloadModal(true);
      }
    });

    return () => {
      active = false;
    };
  }, [initialMedia, user?.id, autoOpenDownload]);

  const episodeSources = useMemo(() => {
    const matching = sources.filter((s) => (s.episodeNumber ?? 1) === selectedEpisode);
    const pool = matching.length > 0 ? matching : sources;
    return [...pool].sort((a, b) => {
      const langDiff = scoreSourceLanguage(a, audioVersion) - scoreSourceLanguage(b, audioVersion);
      if (langDiff !== 0) return langDiff;
      return scoreSourceQuality(a.quality) - scoreSourceQuality(b.quality);
    });
  }, [sources, selectedEpisode, audioVersion]);

  const activeSource = useMemo(
    () => episodeSources.find((s) => s.id === activeSourceId) ?? episodeSources[0] ?? null,
    [episodeSources, activeSourceId]
  );

  const downloadableSource = useMemo(
    () => episodeSources.find((s) => s.authorizedDownload) ?? null,
    [episodeSources]
  );

  const triggerSourceFailover = useCallback(
    (failedId: string, reasonLabel: string) => {
      const prev = failedSourceIdsRef.current;
      const nextFailed = prev.includes(failedId) ? prev : [...prev, failedId];
      failedSourceIdsRef.current = nextFailed;
      setFailedSourceIds(nextFailed);
      if (!autoFailover) {
        setNotice(`${reasonLabel} — activez le basculeur automatique ou choisissez une autre source.`);
        return;
      }
      const current = episodeSources.find((s) => s.id === failedId);
      const nextHealthy = episodeSources.find((s) => s.id !== failedId && !nextFailed.includes(s.id));
      if (nextHealthy) {
        setActiveSourceId(nextHealthy.id);
        setNotice(
          `Basculeur auto : « ${current?.providerName || 'Source'} » indisponible → bascule vers « ${nextHealthy.providerName} (${nextHealthy.quality}) ».`
        );
      } else {
        setNotice(`${reasonLabel} — toutes les sources disponibles pour cet épisode ont été testées.`);
      }
    },
    [autoFailover, episodeSources]
  );

  const triggerSourceFailoverRef = useRef(triggerSourceFailover);
  useEffect(() => {
    triggerSourceFailoverRef.current = triggerSourceFailover;
  }, [triggerSourceFailover]);

  const selectEpisodeAndSource = useCallback(
    (epNumber: number) => {
      setSelectedEpisode(epNumber);
      failedSourceIdsRef.current = [];
      setFailedSourceIds([]);
      const matching = sources
        .filter((s) => (s.episodeNumber ?? 1) === epNumber)
        .sort((a, b) => {
          const langDiff = scoreSourceLanguage(a, audioVersion) - scoreSourceLanguage(b, audioVersion);
          if (langDiff !== 0) return langDiff;
          return scoreSourceQuality(a.quality) - scoreSourceQuality(b.quality);
        });
      if (matching.length > 0) {
        setActiveSourceId(matching[0].id);
      }
    },
    [sources, audioVersion]
  );

  const seasonsList = useMemo(() => {
    const eps = media.episodes ?? [];
    if (eps.length > 0) {
      const unique = Array.from(new Set(eps.map((e) => e.season))).sort((a, b) => a - b);
      return unique;
    }
    const count = media.seasonsCount ?? 1;
    return Array.from({ length: Math.max(1, count) }, (_, i) => i + 1);
  }, [media]);

  const seasonEpisodes = useMemo(() => {
    const eps = media.episodes ?? [];
    if (eps.length > 0) {
      return eps.filter((e) => e.season === selectedSeason);
    }
    if (media.category === 'movies') {
      return [
        {
          number: 1,
          season: 1,
          title: media.title,
          durationMinutes: media.durationMinutes ?? 15,
        },
      ];
    }
    const count = Math.min(12, media.episodesCount ?? 8);
    return Array.from({ length: count }, (_, i) => ({
      number: i + 1,
      season: selectedSeason,
      title: `Épisode ${String(i + 1).padStart(2, '0')}`,
      durationMinutes: media.durationMinutes ?? 24,
    }));
  }, [media, selectedSeason]);

  const persistProgress = useCallback(
    async (pos: number, dur: number) => {
      if (!activeSource) return;
      if (pos < 3) return;
      const positionSeconds = Math.floor(pos);
      const durationSeconds = Math.floor(dur || (media.durationMinutes ?? 0) * 60);
      if (user) {
        try {
          await koraApi.saveWatchProgress({
            mediaId: media.id,
            mediaType: media.category,
            title: media.title,
            poster: media.poster,
            backdrop: media.backdrop,
            episodeLabel:
              media.category === 'movies'
                ? activeSource.quality
                : `S${String(selectedSeason).padStart(2, '0')}E${String(selectedEpisode).padStart(2, '0')}`,
            positionSeconds,
            durationSeconds,
          });
        } catch {
          // Ignore transient network sync error
        }
      }
      onProgressSaved?.({
        media,
        episodeLabel: activeSource.quality,
        positionSeconds,
        durationSeconds,
      });
    },
    [activeSource, media, user, selectedSeason, selectedEpisode, onProgressSaved]
  );

  // Load local offline Blob playback if requested (or when offline & cached in IndexedDB)
  const activateOfflineRecord = useCallback(async (recordId: string) => {
    try {
      const handle = await koraDownloadEngine.getOfflinePlaybackUrl(recordId);
      if (!handle) return false;
      offlineCleanupRef.current?.();
      offlineCleanupRef.current = handle.cleanup;
      setOfflinePlayback({ url: handle.url, record: handle.record });
      setNotice(`Lecture hors connexion active (${handle.record.episodeLabel} · ${handle.record.quality}).`);
      return true;
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Fichier hors connexion expiré ou indisponible.');
      return false;
    }
  }, []);

  useEffect(() => {
    if (!offlinePlaybackRecordId) {
      offlineCleanupRef.current?.();
      offlineCleanupRef.current = null;
      setOfflinePlayback(null);
      return;
    }
    void activateOfflineRecord(offlinePlaybackRecordId);
    return () => {
      offlineCleanupRef.current?.();
      offlineCleanupRef.current = null;
    };
  }, [offlinePlaybackRecordId, activateOfflineRecord]);

  const currentEpisodeLabel = useMemo(
    () =>
      media.category === 'movies'
        ? 'Film complet'
        : `S${String(selectedSeason).padStart(2, '0')} E${String(selectedEpisode).padStart(2, '0')}`,
    [media.category, selectedSeason, selectedEpisode]
  );

  const matchingOfflineRecord = useMemo(
    () => koraDownloadEngine.findCompletedOfflineDownload(media.id, currentEpisodeLabel),
    [media.id, currentEpisodeLabel, engineDownloads]
  );

  // Initialize HTML5 / HLS.js playback (supports instant offline IndexedDB Blob URL)
  useEffect(() => {
    const video = videoRef.current;
    const playbackUrl = offlinePlayback?.url || activeSource?.url;
    if (!video || !playbackUrl) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    setHlsLevels([]);
    setActiveHlsLevel(-1);

    const seekStart = () => {
      if (resumeSeconds > 5 && video.duration > resumeSeconds + 5) {
        video.currentTime = resumeSeconds;
      }
    };

    const isHls =
      !offlinePlayback &&
      (activeSource?.playerType === 'hls' || playbackUrl.toLowerCase().includes('.m3u8'));

    if (isHls && Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true });
      hlsRef.current = hls;
      hls.loadSource(playbackUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, (_ev, data) => {
        setHlsLevels(
          data.levels.map((lvl, idx) => ({
            index: idx,
            label: lvl.height ? `${lvl.height}p` : `Flux ${idx + 1}`,
          }))
        );
        seekStart();
      });
      hls.on(Hls.Events.ERROR, (_ev, data) => {
        if (data.fatal && activeSource) {
          triggerSourceFailoverRef.current(activeSource.id, 'Flux HLS indisponible');
        }
      });
    } else if (isHls && !video.canPlayType('application/vnd.apple.mpegurl')) {
      if (activeSource) {
        triggerSourceFailoverRef.current(activeSource.id, 'Flux HLS non pris en charge par ce navigateur');
      } else {
        setNotice('Ce navigateur ne prend pas en charge ce flux HLS directement — sélectionnez une source MP4.');
      }
    } else {
      video.src = playbackUrl;
      video.addEventListener('loadedmetadata', seekStart, { once: true });
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      video.pause();
    };
  }, [activeSource, offlinePlayback, resumeSeconds]);

  // Sync subtitle track visibility
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const tracks = video.textTracks;
    for (let i = 0; i < tracks.length; i += 1) {
      const track = tracks[i];
      track.mode = activeSubtitleLang !== 'off' && track.language === activeSubtitleLang ? 'showing' : 'hidden';
    }
  }, [activeSubtitleLang, activeSource]);

  const handleAudioChange = (val: AudioVersion) => {
    setAudioVersion(val);
    failedSourceIdsRef.current = [];
    setFailedSourceIds([]);
    if (val === 'Version française' || val === 'VOSTFR') {
      setActiveSubtitleLang('fr');
    } else {
      setActiveSubtitleLang('en');
    }
    const matching = sources.filter((s) => (s.episodeNumber ?? 1) === selectedEpisode);
    const pool = matching.length > 0 ? matching : sources;
    const bestForAudio = [...pool].sort((a, b) => {
      const langDiff = scoreSourceLanguage(a, val) - scoreSourceLanguage(b, val);
      if (langDiff !== 0) return langDiff;
      return scoreSourceQuality(a.quality) - scoreSourceQuality(b.quality);
    })[0];
    if (bestForAudio) {
      setActiveSourceId(bestForAudio.id);
    }
  };

  // Auto-save progress every 10s
  useEffect(() => {
    const id = setInterval(() => {
      const v = videoRef.current;
      if (v && !v.paused) {
        void persistProgress(v.currentTime, v.duration);
      }
    }, 10000);
    return () => clearInterval(id);
  }, [persistProgress]);

  const toggleFullscreen = async () => {
    const el = playerContainerRef.current;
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
    const v = videoRef.current;
    if (!v || !document.pictureInPictureEnabled) return;
    if (document.pictureInPictureElement) {
      await document.exitPictureInPicture().catch(() => {});
    } else {
      await v.requestPictureInPicture().catch(() => {});
    }
  };

  const availableQualities = useMemo(() => {
    const qSet = new Set<string>(['480p', '720p', '1080p', 'HD']);
    for (const s of sources) {
      if (s.quality) qSet.add(s.quality);
    }
    return Array.from(qSet);
  }, [sources]);

  const openDownloadDrawer = (defaultEp?: number) => {
    setDownloadError(null);
    setSelectedDownloadEpisodes([defaultEp ?? selectedEpisode]);
    if (activeSource?.quality) {
      setSelectedDownloadQuality(activeSource.quality);
    }
    setShowDownloadModal(true);
  };

  const toggleDownloadEpisode = (epNum: number) => {
    setSelectedDownloadEpisodes((prev) =>
      prev.includes(epNum) ? prev.filter((n) => n !== epNum) : [...prev, epNum].sort((a, b) => a - b)
    );
  };

  const resolveCandidateSourcesForEpisode = useCallback(
    (epNumber: number): VideoSource[] => {
      const epMatches = sources.filter((s) => (s.episodeNumber ?? 1) === epNumber && s.authorizedDownload);
      const pool = epMatches.length > 0 ? epMatches : downloadableSource ? [downloadableSource] : [];
      return [...pool].sort((a, b) => {
        const aExact = a.quality.toLowerCase() === selectedDownloadQuality.toLowerCase() ? 0 : 1;
        const bExact = b.quality.toLowerCase() === selectedDownloadQuality.toLowerCase() ? 0 : 1;
        if (aExact !== bExact) return aExact - bExact;
        const langDiff = scoreSourceLanguage(a, audioVersion) - scoreSourceLanguage(b, audioVersion);
        if (langDiff !== 0) return langDiff;
        return scoreSourceQuality(a.quality) - scoreSourceQuality(b.quality);
      });
    },
    [sources, downloadableSource, selectedDownloadQuality, audioVersion]
  );

  const resolveSourceForEpisode = useCallback(
    (epNumber: number): VideoSource | null => resolveCandidateSourcesForEpisode(epNumber)[0] ?? null,
    [resolveCandidateSourcesForEpisode]
  );

  const buildDownloadFilename = useCallback(
    (epNum: number) => {
      const cleanTitle = media.title.replace(/[^\w.\-()\s\u00C0-\u017F]/g, '').trim() || 'KORA';
      const epTag =
        media.category === 'movies'
          ? ''
          : ` - S${String(selectedSeason).padStart(2, '0')}E${String(epNum).padStart(2, '0')}`;
      return `${cleanTitle}${epTag} [${audioVersion}].mp4`;
    },
    [media.title, media.category, selectedSeason, audioVersion]
  );

  const activeDownloadRecord = useMemo(
    () => (activeDownloadId ? engineDownloads.find((d) => d.id === activeDownloadId) ?? null : null),
    [activeDownloadId, engineDownloads]
  );

  const downloadProgress = useMemo(() => {
    if (!activeDownloadRecord) {
      return { receivedMb: 0, totalMb: null as number | null, percent: null as number | null };
    }
    const receivedBytes = activeDownloadRecord.receivedBytes ?? 0;
    const totalBytes = activeDownloadRecord.totalBytes ?? null;
    const receivedMb = Number((receivedBytes / (1024 * 1024)).toFixed(1));
    const totalMb = totalBytes && totalBytes > 0 ? Number((totalBytes / (1024 * 1024)).toFixed(1)) : null;
    const percent =
      totalBytes && totalBytes > 0 ? Math.min(100, Math.round((receivedBytes / totalBytes) * 100)) : null;
    return { receivedMb, totalMb, percent };
  }, [activeDownloadRecord]);

  const handleStartOfflineBatchDownload = async () => {
    if (selectedDownloadEpisodes.length === 0 || downloadingEp !== null) return;
    setDownloadError(null);
    batchCancelledRef.current = false;

    try {
      for (const epNum of selectedDownloadEpisodes) {
        if (batchCancelledRef.current) break;
        const candidateSources = resolveCandidateSourcesForEpisode(epNum);
        if (candidateSources.length === 0) continue;

        setDownloadingEp(epNum);
        const epLabel =
          media.category === 'movies'
            ? 'Film complet'
            : `S${String(selectedSeason).padStart(2, '0')} E${String(epNum).padStart(2, '0')}`;
        const fileName = buildDownloadFilename(epNum);

        // Find any paused/unfinished record for this episode so we resume seamlessly
        const existingPaused = engineDownloads.find(
          (d) =>
            d.mediaId === media.id &&
            d.episodeLabel === epLabel &&
            d.quality.toLowerCase() === selectedDownloadQuality.toLowerCase() &&
            (d.status === 'paused' || d.status === 'error')
        );

        let rec: DownloadRecord | null = null;
        let lastErr: unknown = null;
        for (let i = 0; i < candidateSources.length; i += 1) {
          const src = candidateSources[i];
          try {
            rec = await koraDownloadEngine.startOrResumeOfflineDownload({
              existingId: i === 0 ? existingPaused?.id : undefined,
              media: {
                id: media.id,
                title: media.title,
                poster: media.poster,
                backdrop: media.backdrop,
                category: media.category,
              },
              episodeLabel: epLabel,
              quality: src.quality || selectedDownloadQuality,
              audioVersion,
              fileName,
              sourceUrl: src.url,
            });
            if (i > 0) {
              setNotice(`Basculeur auto téléchargement : source de secours « ${src.providerName} » utilisée.`);
            }
            break;
          } catch (err) {
            lastErr = err;
            if (!autoFailover) throw err;
          }
        }
        if (!rec) {
          throw lastErr instanceof Error ? lastErr : new Error('Aucune source de téléchargement disponible.');
        }

        setActiveDownloadId(rec.id);
        if (rec.status === 'completed') {
          setCompletedDownloadEps((prev) => (prev.includes(epNum) ? prev : [...prev, epNum]));
          onDownloadCompleted?.(rec);
        } else if (rec.status === 'paused') {
          setDownloadError('Téléchargement mis en pause — vous pouvez reprendre à tout moment.');
          break;
        }
      }

      if (!batchCancelledRef.current) {
        setNotice('Enregistré hors connexion dans KORA (lecture sans Internet disponible).');
      }
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Erreur lors du téléchargement hors connexion.');
    } finally {
      setDownloadingEp(null);
    }
  };

  const handleDirectDeviceDownload = async () => {
    if (selectedDownloadEpisodes.length === 0 || downloadingEp !== null) return;
    setDownloadError(null);

    try {
      for (const epNum of selectedDownloadEpisodes) {
        const candidateSources = resolveCandidateSourcesForEpisode(epNum);
        if (candidateSources.length === 0) continue;
        setDownloadingEp(epNum);
        const epLabel =
          media.category === 'movies'
            ? 'Film complet'
            : `S${String(selectedSeason).padStart(2, '0')} E${String(epNum).padStart(2, '0')}`;
        const fileName = buildDownloadFilename(epNum);

        let rec: DownloadRecord | null = null;
        let lastErr: unknown = null;
        for (let i = 0; i < candidateSources.length; i += 1) {
          const src = candidateSources[i];
          try {
            rec = await koraDownloadEngine.triggerDirectDeviceDownload({
              media: {
                id: media.id,
                title: media.title,
                poster: media.poster,
                backdrop: media.backdrop,
                category: media.category,
              },
              episodeLabel: epLabel,
              quality: src.quality || selectedDownloadQuality,
              audioVersion,
              fileName,
              sourceUrl: src.url,
            });
            if (i > 0) {
              setNotice(`Basculeur auto téléchargement : source « ${src.providerName} » utilisée.`);
            }
            break;
          } catch (err) {
            lastErr = err;
            if (!autoFailover) throw err;
          }
        }
        if (!rec) {
          throw lastErr instanceof Error ? lastErr : new Error('Impossible de lancer le téléchargement direct.');
        }

        setCompletedDownloadEps((prev) => (prev.includes(epNum) ? prev : [...prev, epNum]));
        onDownloadCompleted?.(rec);
      }
      setNotice('Téléchargement MP4 lancé vers votre appareil depuis KORA.');
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Impossible de lancer le téléchargement direct.');
    } finally {
      setDownloadingEp(null);
    }
  };

  const handleShare = async () => {
    const shareText = `${media.title} sur KORA`;
    if (navigator.share) {
      try {
        await navigator.share({ title: media.title, text: shareText, url: window.location.href });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(window.location.href);
      setShareFeedback('Lien copié');
      setTimeout(() => setShareFeedback(null), 2000);
    } catch {
      setShareFeedback('Partage prêt');
      setTimeout(() => setShareFeedback(null), 2000);
    }
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    setPostingComment(true);
    try {
      const res = await koraApi.postComment(media.id, {
        content: commentText.trim(),
        authorName: user ? user.name : guestAuthor.trim() || 'Invité KORA',
      });
      setComments((prev) => [res.comment, ...prev]);
      setCommentText('');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Impossible de publier le commentaire.');
    } finally {
      setPostingComment(false);
    }
  };

  const handleSuggestCurrentMedia = async () => {
    if (suggestingMedia || suggestedMedia) return;
    setSuggestingMedia(true);
    try {
      await koraApi.submitMediaRequest({
        title: media.title,
        category: media.category,
        externalId: media.id,
        poster: media.poster,
        note: `Demande d'ajout de flux (${audioVersion}) depuis la fiche média.`,
      });
      setSuggestedMedia(true);
      setNotice('Suggestion envoyée à l’administrateur KORA.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Impossible d’envoyer la suggestion.');
    } finally {
      setSuggestingMedia(false);
    }
  };

  const isFavorite = favoriteIds.has(media.id);
  const categoryLabel = media.category === 'movies' ? 'Film' : media.category === 'series' ? 'Série' : 'Anime';
  const recommendationPool = localRecommendations.length > 0 ? localRecommendations : recommendations;
  const sameCategoryRecs = recommendationPool.filter(
    (r) => r.id !== media.id && r.category === media.category && (media.isMature || !r.isMature)
  );
  const filteredRecommendations = (
    sameCategoryRecs.length > 0
      ? sameCategoryRecs
      : recommendationPool.filter((r) => r.id !== media.id && (media.isMature || !r.isMature))
  ).slice(0, 12);
  const activeAudioShort = AUDIO_OPTIONS.find((o) => o.value === audioVersion)?.shortLabel ?? 'French dub';

  return (
    <div className="mx-auto max-w-6xl pb-28">
      {/* Top 16:9 Inline Video Player Stage */}
      <div
        ref={playerContainerRef}
        className="relative w-full bg-black sm:mt-4 sm:overflow-hidden sm:rounded-t-2xl sm:border sm:border-white/10"
      >
        {/* Top Overlay Bar */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-3 bg-gradient-to-b from-black/80 via-black/30 to-transparent px-3 py-2.5 sm:px-5">
          <button
            type="button"
            onClick={() => {
              const v = videoRef.current;
              if (v) void persistProgress(v.currentTime, v.duration);
              onBack();
            }}
            aria-label="Retour au catalogue"
            className="pointer-events-auto flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg bg-[#09090B]/70 text-[#F4EFE6] backdrop-blur-sm transition-colors hover:bg-[#09090B]/90 sm:px-3.5 sm:gap-1.5"
          >
            <ArrowLeft className="h-5 w-5" />
            <span className="hidden text-xs font-medium sm:inline">Retour</span>
          </button>

          {activeSource && (
            <button
              type="button"
              onClick={() => setShowSettingsMenu(showSettingsMenu === 'source' ? null : 'source')}
              className="pointer-events-auto flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#09090B]/75 px-3.5 text-xs font-medium text-[#F4EFE6] backdrop-blur-sm hover:border-[#FF5533]"
            >
              <Tv className="h-3.5 w-3.5 text-[#FF6F52]" aria-hidden="true" />
              <span>{activeSource.quality}</span>
              <span className="text-zinc-400">· {activeSource.providerName}</span>
            </button>
          )}
        </div>

        {/* Aspect 16:9 Stage */}
        <div className="relative aspect-video w-full bg-black">
          {!activeSource && !offlinePlayback ? (
            <div className="relative h-full w-full">
              <ResilientImage
                src={media.backdrop || media.poster}
                alt={media.title}
                fallbackTitle={media.title}
                className="h-full w-full object-cover opacity-50"
              />
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#09090B]/70 px-6 text-center">
                <Tv className="h-9 w-9 text-[#FF6F52]" aria-hidden="true" />
                <p className="mt-2 font-display text-sm font-semibold text-[#F4EFE6]">
                  {loadingMedia ? 'Chargement des flux autorisés...' : 'Flux vidéo non encore relié pour ce titre'}
                </p>
                <p className="mt-1 max-w-md text-xs text-zinc-300">
                  Cette fiche provient de l’index métadonnées ({media.licenseName || 'AniList / TMDB'}). Vous pouvez demander son ajout en VF/HD à l’administrateur.
                </p>
                {!loadingMedia && (
                  <button
                    type="button"
                    disabled={suggestingMedia || suggestedMedia}
                    onClick={() => void handleSuggestCurrentMedia()}
                    className="mt-3.5 inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#FF5533] px-4 text-xs font-bold text-[#09090B] hover:bg-[#FF6B4D] disabled:opacity-70"
                  >
                    {suggestingMedia ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : suggestedMedia ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {suggestedMedia ? 'Suggestion transmise à l’administrateur' : 'Suggérer ce titre pour ajout de flux'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <video
              ref={videoRef}
              className="h-full w-full bg-black object-contain"
              playsInline
              poster={media.backdrop || media.poster}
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
                if (activeSource && !offlinePlayback) {
                  triggerSourceFailover(activeSource.id, 'Source vidéo indisponible dans ce lecteur');
                } else {
                  setNotice('Source vidéo indisponible dans ce lecteur — sélectionnez une autre qualité ou téléchargez le fichier.');
                }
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
        </div>

        {/* Video Controls Bar */}
        {(activeSource || offlinePlayback) && (
          <div className="border-t border-white/10 bg-[#131214] px-3 py-2.5 sm:px-5">
            <div className="mb-2 flex items-center gap-2.5">
              <span className="text-[11px] text-zinc-400 font-mono-nums">{formatTime(currentTime)}</span>
              <input
                type="range"
                min={0}
                max={duration || 100}
                value={currentTime}
                aria-label="Progression vidéo"
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setCurrentTime(next);
                  if (videoRef.current) videoRef.current.currentTime = next;
                }}
                className="h-1.5 flex-1 cursor-pointer accent-[#FF5533]"
              />
              <span className="text-[11px] text-zinc-400 font-mono-nums">{formatTime(duration)}</span>
            </div>

            <div className="relative flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const v = videoRef.current;
                    if (!v || (!v.currentSrc && !v.src)) return;
                    if (v.paused) v.play().catch(() => {});
                    else v.pause();
                  }}
                  aria-label={isPlaying ? 'Pause' : 'Lecture'}
                  className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#FF5533] text-[#09090B] hover:bg-[#FF6B4D]"
                >
                  {isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (videoRef.current) videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - 10);
                  }}
                  aria-label="Reculer de 10 secondes"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-[#1C1A1E] text-zinc-200 hover:border-white/25"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (videoRef.current) {
                      videoRef.current.currentTime = Math.min(duration || 0, videoRef.current.currentTime + 10);
                    }
                  }}
                  aria-label="Avancer de 10 secondes"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-[#1C1A1E] text-zinc-200 hover:border-white/25"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!videoRef.current) return;
                    videoRef.current.muted = !videoRef.current.muted;
                    setIsMuted(videoRef.current.muted);
                  }}
                  aria-label={isMuted ? 'Activer le son' : 'Couper le son'}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-[#1C1A1E] text-zinc-200 hover:border-white/25"
                >
                  {isMuted || volume === 0 ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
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
                  className="hidden w-16 cursor-pointer accent-[#FF5533] sm:block"
                />
              </div>

              <div className="flex items-center gap-1.5">
                {hlsLevels.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowSettingsMenu(showSettingsMenu === 'quality' ? null : 'quality')}
                    className="flex min-h-[36px] items-center gap-1 rounded-lg border border-white/15 bg-[#1C1A1E] px-2.5 py-1.5 text-xs font-medium text-zinc-200"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span>
                      {activeHlsLevel === -1
                        ? 'Auto'
                        : hlsLevels.find((l) => l.index === activeHlsLevel)?.label ?? 'HD'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowSettingsMenu(showSettingsMenu === 'subtitles' ? null : 'subtitles')}
                  className="flex min-h-[36px] items-center gap-1 rounded-lg border border-white/15 bg-[#1C1A1E] px-2.5 py-1.5 text-xs font-medium text-zinc-200"
                >
                  <Captions className="h-3.5 w-3.5" />
                  <span>{activeSubtitleLang === 'off' ? 'ST Off' : activeSubtitleLang.toUpperCase()}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const rates = [0.75, 1, 1.25, 1.5];
                    const next = rates[(rates.indexOf(playbackRate) + 1) % rates.length];
                    setPlaybackRate(next);
                    if (videoRef.current) videoRef.current.playbackRate = next;
                  }}
                  className="min-h-[36px] rounded-lg border border-white/15 bg-[#1C1A1E] px-2.5 py-1.5 text-xs font-medium text-zinc-200 font-mono-nums"
                >
                  {playbackRate}x
                </button>

                <button
                  type="button"
                  onClick={togglePip}
                  aria-label="Image dans l’image"
                  className="hidden h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-[#1C1A1E] text-zinc-200 sm:flex"
                >
                  <PictureInPicture2 className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={toggleFullscreen}
                  aria-label={isFullscreen ? 'Quitter le plein écran' : 'Plein écran'}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-[#1C1A1E] text-zinc-200"
                >
                  {isFullscreen ? <Minimize className="h-3.5 w-3.5" /> : <Maximize className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Popover Menus (Source / Quality / Subtitles) */}
        {showSettingsMenu && (
          <div className="absolute right-4 bottom-16 z-30 w-60 rounded-xl border border-white/15 bg-[#1C1A1E] p-1.5 shadow-2xl">
            {showSettingsMenu === 'source' &&
              episodeSources.map((src) => (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => {
                    setActiveSourceId(src.id);
                    setShowSettingsMenu(null);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs ${
                    src.id === activeSource?.id ? 'bg-[#FF5533]/20 text-[#FF6F52]' : 'text-zinc-200 hover:bg-white/5'
                  }`}
                >
                  <span className="truncate">{src.providerName}</span>
                  <span className="ml-2 font-mono-nums text-zinc-400">{src.quality}</span>
                </button>
              ))}

            {showSettingsMenu === 'quality' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (hlsRef.current) hlsRef.current.currentLevel = -1;
                    setActiveHlsLevel(-1);
                    setShowSettingsMenu(null);
                  }}
                  className={`block w-full rounded-lg px-3 py-2 text-left text-xs ${
                    activeHlsLevel === -1 ? 'bg-[#FF5533]/20 text-[#FF6F52]' : 'text-zinc-200 hover:bg-white/5'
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
                        ? 'bg-[#FF5533]/20 text-[#FF6F52]'
                        : 'text-zinc-200 hover:bg-white/5'
                    }`}
                  >
                    {lvl.label}
                  </button>
                ))}
              </>
            )}

            {showSettingsMenu === 'subtitles' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSubtitleLang('off');
                    setShowSettingsMenu(null);
                  }}
                  className={`block w-full rounded-lg px-3 py-2 text-left text-xs ${
                    activeSubtitleLang === 'off' ? 'bg-[#FF5533]/20 text-[#FF6F52]' : 'text-zinc-200 hover:bg-white/5'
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
                        ? 'bg-[#FF5533]/20 text-[#FF6F52]'
                        : 'text-zinc-200 hover:bg-white/5'
                    }`}
                  >
                    <span className="truncate">{sub.label}</span>
                    <span className="ml-2 text-[10px] text-zinc-400">{sub.source}</span>
                  </button>
                ))}
              </>
            )}
          </div>
        )}
      </div>

      {/* Architectural Cinema Quality Control Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-y border-white/10 bg-gradient-to-r from-[#1A1312] via-[#151316] to-[#131214] px-4 py-3 sm:rounded-b-xl sm:border-x sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#FF5533]/40 bg-[#FF5533]/12 text-[#FF6F52]">
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="truncate font-display text-sm font-semibold text-[#F4EFE6]">
              {offlinePlayback
                ? `Mode hors connexion KORA · ${offlinePlayback.record.quality}`
                : activeSource
                  ? `Lecture directe · ${activeSource.quality}`
                  : 'Diffusion directe KORA'}
            </p>
            <p className="truncate text-xs text-zinc-400">
              {offlinePlayback
                ? 'Lu depuis le stockage privé KORA sans Internet'
                : 'Sans pub · HD · Téléchargement direct & hors connexion inclus'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {matchingOfflineRecord && !offlinePlayback && (
            <button
              type="button"
              onClick={() => void activateOfflineRecord(matchingOfflineRecord.id)}
              className="min-h-[36px] shrink-0 rounded-lg border border-[#FF5533]/50 bg-[#FF5533]/15 px-3.5 py-1.5 text-xs font-bold text-[#FF6F52] whitespace-nowrap"
            >
              Lire hors connexion
            </button>
          )}
          {offlinePlayback && activeSource && (
            <button
              type="button"
              onClick={() => {
                offlineCleanupRef.current?.();
                offlineCleanupRef.current = null;
                setOfflinePlayback(null);
              }}
              className="min-h-[36px] shrink-0 rounded-lg border border-white/20 bg-[#09090B]/60 px-3.5 py-1.5 text-xs font-semibold text-[#F4EFE6] whitespace-nowrap"
            >
              Flux en ligne
            </button>
          )}
          {sources.length > 0 && !offlinePlayback && (
            <button
              type="button"
              onClick={() => setShowSettingsMenu(showSettingsMenu === 'source' ? null : 'source')}
              className="min-h-[36px] shrink-0 rounded-lg bg-[#FF5533] px-4 py-1.5 text-xs font-bold text-[#09090B] transition-colors hover:bg-[#FF6B4D] whitespace-nowrap"
            >
              Qualité &amp; Sources
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className="mx-4 mt-3 rounded-xl border border-[#FF5533]/35 bg-[#FF5533]/10 px-4 py-2.5 text-xs text-[#F4EFE6] sm:mx-0">
          {notice}
        </div>
      )}

      {/* Main Content Container */}
      <div className="px-4 pt-5 sm:px-0">
        {/* Title + Info > */}
        <div className="flex items-start justify-between gap-4">
          <h1 className="font-display text-xl font-bold tracking-tight text-[#F4EFE6] sm:text-2xl text-balance">
            {media.title}{' '}
            <span className="font-normal text-zinc-400">[{audioVersion}]</span>
          </h1>
          <button
            type="button"
            onClick={() => setShowInfo((prev) => !prev)}
            className="flex min-h-[36px] shrink-0 items-center gap-0.5 py-1 text-xs font-medium text-zinc-300 hover:text-[#FF6F52] whitespace-nowrap"
          >
            <span>Info</span>
            <ChevronRight className={`h-4 w-4 transition-transform ${showInfo ? 'rotate-90' : ''}`} />
          </button>
        </div>

        {/* Clean Unboxed Metadata Line */}
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-zinc-400 font-mono-nums">
          <Tv className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
          <span aria-hidden="true">|</span>
          <span className="inline-flex items-center gap-1 text-[#F5A623]">
            <Star className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span>{media.rating > 0 ? media.rating.toFixed(1) : '8.0'}</span>
          </span>
          <span aria-hidden="true">|</span>
          <span>{media.year || '—'}</span>
          <span aria-hidden="true">|</span>
          <span>{categoryLabel}</span>
          {media.seasonsCount ? (
            <>
              <span aria-hidden="true">|</span>
              <span>
                {media.seasonsCount} saison{media.seasonsCount > 1 ? 's' : ''}
              </span>
            </>
          ) : media.durationMinutes ? (
            <>
              <span aria-hidden="true">|</span>
              <span>{media.durationMinutes} min</span>
            </>
          ) : null}
        </div>

        {/* Expandable Info Drawer */}
        {showInfo && (
          <div className="mt-4 space-y-2.5 rounded-xl border border-white/10 bg-[#131214] p-4 text-sm">
            <p className="leading-relaxed text-zinc-300">{media.overview}</p>
            {(media.genres?.length ?? 0) > 0 && (
              <p className="text-xs text-zinc-400">Genres : {media.genres.join(' · ')}</p>
            )}
            {media.cast && media.cast.length > 0 && (
              <p className="text-xs text-zinc-400">
                Distribution : {media.cast.slice(0, 5).map((c) => c.name).join(', ')}
              </p>
            )}
          </div>
        )}

        {/* Horizontal Action Strip */}
        <div className="no-scrollbar mt-4 flex items-center gap-2.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => onToggleFavorite(media)}
            className={`flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg border px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              isFavorite
                ? 'border-[#FF5533]/60 bg-[#FF5533]/15 text-[#FF6F52]'
                : 'border-white/10 bg-[#1C1A1E] text-[#F4EFE6] hover:border-white/25'
            }`}
          >
            <Bookmark className="h-4 w-4" fill={isFavorite ? 'currentColor' : 'none'} />
            <span>{isFavorite ? 'Dans ma liste' : 'Ajouter à la liste'}</span>
          </button>

          <button
            type="button"
            onClick={handleShare}
            className="flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg border border-white/10 bg-[#1C1A1E] px-4 py-2 text-xs font-medium text-[#F4EFE6] hover:border-white/25 whitespace-nowrap"
          >
            <Share2 className="h-4 w-4" />
            <span>{shareFeedback || 'Partager'}</span>
          </button>

          {downloadableSource && (
            <button
              type="button"
              onClick={() => openDownloadDrawer(selectedEpisode)}
              className="flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg bg-[#FF5533] px-4 py-2 text-xs font-bold text-[#09090B] transition-colors hover:bg-[#FF6B4D] whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>Télécharger</span>
            </button>
          )}
        </div>

        {/* Ressource / Épisodes Section */}
        <div className="mt-6 border-t border-white/10 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <h2 className="font-display text-base font-bold text-[#F4EFE6]">Ressource</h2>
              <span className="flex items-center gap-1 text-xs text-zinc-400">
                <ShieldCheck className="h-3.5 w-3.5 text-[#FF6F52]" aria-hidden="true" />
                <span>{activeSource?.providerName || media.licenseName || 'Source vérifiée KORA'}</span>
              </span>
            </div>

            {episodeSources.length > 0 && (
              <button
                type="button"
                onClick={() => setAutoFailover((prev) => !prev)}
                className={`flex min-h-[32px] items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  autoFailover
                    ? 'border-[#FF5533]/50 bg-[#FF5533]/10 text-[#FF6F52]'
                    : 'border-white/10 bg-[#1C1A1E] text-zinc-400'
                }`}
              >
                <span>Basculeur auto : {autoFailover ? 'ON' : 'OFF'}</span>
              </button>
            )}
          </div>

          {episodeSources.length > 1 && (
            <div className="no-scrollbar mt-3 flex items-center gap-2 overflow-x-auto pb-1">
              {episodeSources.map((src) => {
                const isActive = src.id === activeSource?.id;
                const isFailed = failedSourceIds.includes(src.id);
                return (
                  <button
                    key={src.id}
                    type="button"
                    onClick={() => {
                      setFailedSourceIds((prev) => prev.filter((id) => id !== src.id));
                      setActiveSourceId(src.id);
                    }}
                    className={`flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border px-3 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      isActive
                        ? 'border-[#FF5533] bg-[#FF5533] text-[#09090B]'
                        : isFailed
                          ? 'border-red-500/35 bg-red-500/10 text-red-300'
                          : 'border-white/10 bg-[#1C1A1E] text-zinc-200 hover:border-[#FF5533]/60'
                    }`}
                  >
                    <span>{src.providerName}</span>
                    <span className={isActive ? 'text-[#09090B]/75' : 'text-zinc-400'}>
                      · {src.language} · {src.quality}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Language & Season Picker Triggers */}
          <div className="mt-3 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setPickerSheet('language')}
              className="flex min-h-[42px] items-center gap-2 rounded-lg border border-white/10 bg-[#1C1A1E] px-3.5 py-2 text-xs font-medium text-[#F4EFE6] hover:border-white/25"
            >
              <span>{activeAudioShort}</span>
              <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
            </button>

            {media.category !== 'movies' && (
              <button
                type="button"
                onClick={() => setPickerSheet('season')}
                className="flex min-h-[42px] items-center gap-2 rounded-lg border border-white/10 bg-[#1C1A1E] px-3.5 py-2 text-xs font-medium text-[#F4EFE6] hover:border-white/25"
              >
                <span>Saison {String(selectedSeason).padStart(2, '0')}</span>
                <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
              </button>
            )}
          </div>

          {/* Horizontal Episode Strip */}
          {!loadingMedia && sources.length === 0 ? (
            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#131214] px-4 py-3.5">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#F4EFE6]">
                  Fiche catalogue indexée · aucun flux MP4/HLS relié pour le moment
                </p>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  {user?.role === 'admin'
                    ? 'Ajoutez une source HLS/MP4 dans Administration → Flux autorisés pour activer la lecture et le téléchargement.'
                    : 'Suggérez ce titre pour recevoir les épisodes en VF/VOSTFR dès leur mise en ligne.'}
                </p>
              </div>
              <button
                type="button"
                disabled={suggestingMedia || suggestedMedia}
                onClick={() => void handleSuggestCurrentMedia()}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg bg-[#FF5533] px-4 text-xs font-bold text-[#09090B] hover:bg-[#FF6B4D] disabled:opacity-70 whitespace-nowrap"
              >
                {suggestedMedia ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Send className="h-3.5 w-3.5" />}
                <span>{suggestedMedia ? 'Suggestion envoyée' : 'Suggérer l’ajout'}</span>
              </button>
            </div>
          ) : (
            <div className="kora-scroll mt-3.5 flex items-stretch gap-2.5 overflow-x-auto pb-2">
              <button
                type="button"
                onClick={() => setShowAllEpisodes((prev) => !prev)}
                className={`flex min-h-[58px] min-w-[68px] shrink-0 items-center justify-center rounded-xl border px-3 text-xs font-semibold transition-colors ${
                  showAllEpisodes
                    ? 'border-[#FF5533]/60 bg-[#FF5533]/15 text-[#FF6F52]'
                    : 'border-white/10 bg-[#1C1A1E] text-zinc-200 hover:border-white/25'
                }`}
              >
                Tous
              </button>

              {seasonEpisodes.map((ep) => {
                const isSelected = selectedEpisode === ep.number;
                const epCanDownload = Boolean(resolveSourceForEpisode(ep.number));
                return (
                  <div
                    key={`${ep.season}-${ep.number}`}
                    className={`flex min-h-[58px] min-w-[132px] shrink-0 items-center justify-between rounded-xl border transition-colors ${
                      isSelected
                        ? 'border-[#FF5533]/75 bg-[#FF5533]/12 text-[#F4EFE6]'
                        : 'border-white/10 bg-[#1C1A1E] text-zinc-200 hover:border-white/25'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        selectEpisodeAndSource(ep.number);
                        if (videoRef.current && videoRef.current.paused) {
                          videoRef.current.play().catch(() => {});
                        }
                      }}
                      className="flex flex-1 flex-col items-start justify-center py-2.5 pl-3.5 pr-1 text-left"
                    >
                      <span className="font-mono-nums text-sm font-bold">
                        {String(ep.number).padStart(2, '0')}
                      </span>
                      <span className="text-[11px] text-zinc-400 font-mono-nums">
                        {ep.durationMinutes ? `${ep.durationMinutes} min` : 'HD'}
                      </span>
                    </button>

                    {epCanDownload && (
                      <button
                        type="button"
                        onClick={() => openDownloadDrawer(ep.number)}
                        aria-label={`Télécharger épisode ${String(ep.number).padStart(2, '0')}`}
                        className="flex min-h-[44px] min-w-[40px] items-center justify-center pr-2 text-[#FF6F52] transition-transform hover:scale-110"
                      >
                        <Download className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {showAllEpisodes && sources.length > 0 && (
            <div className="mt-3 grid gap-2 sm:grid-cols-2 md:grid-cols-3">
              {seasonEpisodes.map((ep) => (
                <div
                  key={`all-${ep.season}-${ep.number}`}
                  className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs ${
                    selectedEpisode === ep.number
                      ? 'border-[#FF5533]/75 bg-[#FF5533]/12 text-[#F4EFE6]'
                      : 'border-white/10 bg-[#131214] text-zinc-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      selectEpisodeAndSource(ep.number);
                      setShowAllEpisodes(false);
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <span className="truncate font-medium">
                      <span className="mr-2 font-mono-nums text-[#FF6F52]">
                        {String(ep.number).padStart(2, '0')}
                      </span>
                      {ep.title}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openDownloadDrawer(ep.number)}
                    aria-label={`Télécharger ${ep.title}`}
                    className="ml-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#FF6F52] hover:bg-white/5"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Bottom Tabs: Pour vous | Commentaires */}
        <div className="mt-7 border-t border-white/10 pt-3">
          <div className="flex items-center gap-7 border-b border-white/10">
            <button
              type="button"
              onClick={() => setBottomTab('foryou')}
              className={`relative pb-3 font-display text-sm font-bold transition-colors ${
                bottomTab === 'foryou' ? 'text-[#F4EFE6]' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <span>Pour vous</span>
              {bottomTab === 'foryou' && (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[#FF5533]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setBottomTab('comments')}
              className={`relative flex items-center gap-1.5 pb-3 font-display text-sm font-bold transition-colors ${
                bottomTab === 'comments' ? 'text-[#F4EFE6]' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
              <span>Commentaires ({comments.length})</span>
              {bottomTab === 'comments' && (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[#FF5533]" />
              )}
            </button>
          </div>

          {bottomTab === 'foryou' ? (
            <div className="mt-4 grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-6 md:gap-4">
              {filteredRecommendations.map((rec) => (
                <button
                  key={rec.id}
                  type="button"
                  onClick={() => onSelectMedia(rec)}
                  className="group flex flex-col text-left focus-visible:outline-none"
                >
                  <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl border border-white/10 bg-[#131214] group-hover:border-[#FF5533]/55">
                    <ResilientImage
                      src={rec.poster || rec.backdrop}
                      alt={rec.title}
                      fallbackTitle={rec.title}
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/20" />
                    <span className="absolute top-0 right-0 rounded-bl-lg border-b border-l border-white/10 bg-[#09090B]/85 px-1.5 py-0.5 text-[10px] font-semibold text-[#F4EFE6] font-mono-nums">
                      {getRecLanguageLabel(rec)}
                    </span>
                  </div>
                  <span className="mt-1.5 line-clamp-1 font-display text-xs font-medium text-[#F4EFE6] group-hover:text-[#FF6F52]">
                    {rec.title}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="mt-5 space-y-5">
              <form onSubmit={handlePostComment} className="space-y-3 rounded-xl border border-white/10 bg-[#131214] p-4">
                {!user && (
                  <input
                    type="text"
                    value={guestAuthor}
                    onChange={(e) => setGuestAuthor(e.target.value)}
                    placeholder="Votre pseudo (optionnel — Invité KORA)"
                    className="w-full rounded-lg border border-white/15 bg-[#09090B] px-3 py-2 text-xs text-[#F4EFE6] placeholder-zinc-500 focus:border-[#FF5533] focus:outline-none"
                  />
                )}
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    maxLength={500}
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder="Partagez votre avis sur ce titre..."
                    className="flex-1 rounded-lg border border-white/15 bg-[#09090B] px-3.5 py-2.5 text-sm text-[#F4EFE6] placeholder-zinc-500 focus:border-[#FF5533] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={postingComment}
                    className="flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#FF5533] px-4 py-2.5 text-xs font-bold text-[#09090B] hover:bg-[#FF6B4D] disabled:opacity-50 whitespace-nowrap"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Publier</span>
                  </button>
                </div>
              </form>

              {comments.length === 0 ? (
                <div className="rounded-xl border border-white/10 bg-[#131214] p-8 text-center text-xs text-zinc-400">
                  Soyez le premier à laisser un commentaire sur {media.title}.
                </div>
              ) : (
                <div className="space-y-3">
                  {comments.map((c) => (
                    <div key={c.id} className="rounded-xl border border-white/10 bg-[#131214] p-4">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#FF6F52]">{c.authorName}</span>
                        <span className="font-mono-nums text-zinc-500">
                          {new Date(c.createdAt).toLocaleDateString('fr-FR')}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm leading-relaxed text-zinc-200">{c.content}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Floating Download CTA */}
      {downloadableSource && !showDownloadModal && !pickerSheet && (
        <div className="pointer-events-none fixed inset-x-0 bottom-16 z-20 flex justify-center px-4 md:bottom-6">
          <button
            type="button"
            onClick={() => openDownloadDrawer(selectedEpisode)}
            className="pointer-events-auto flex min-h-[48px] items-center gap-2 rounded-full bg-[#FF5533] px-7 py-3 text-sm font-bold text-[#09090B] shadow-[0_10px_32px_rgba(255,85,51,0.35)] transition-transform active:scale-95 hover:bg-[#FF6B4D]"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>Télécharger</span>
          </button>
        </div>
      )}

      {/* Language & Season Bottom Sheet Pickers */}
      {pickerSheet && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setPickerSheet(null)}
        >
          <div
            className="w-full max-w-lg rounded-t-3xl border border-white/10 bg-[#131214] p-5 sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-zinc-700 sm:hidden" />
            <div className="flex items-center justify-between pb-3">
              <h3 className="font-display text-base font-bold text-[#F4EFE6]">
                {pickerSheet === 'language'
                  ? 'Sélectionnez la langue'
                  : `${seasonsList.length} saison${seasonsList.length > 1 ? 's' : ''}`}
              </h3>
              <button
                type="button"
                onClick={() => setPickerSheet(null)}
                aria-label="Fermer"
                className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-[#F4EFE6]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2.5 pb-2">
              {pickerSheet === 'language'
                ? AUDIO_OPTIONS.map((opt) => {
                    const active = audioVersion === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          handleAudioChange(opt.value);
                          setPickerSheet(null);
                        }}
                        className={`flex min-h-[48px] w-full items-center justify-center rounded-xl px-4 text-sm font-medium transition-colors ${
                          active
                            ? 'border border-[#FF5533]/60 bg-[#FF5533]/15 text-[#FF6F52]'
                            : 'bg-[#1C1A1E] text-zinc-200 hover:bg-[#262329]'
                        }`}
                      >
                        {opt.fullLabel}
                      </button>
                    );
                  })
                : seasonsList.map((s) => {
                    const active = selectedSeason === s;
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() => {
                          setSelectedSeason(s);
                          selectEpisodeAndSource(1);
                          setPickerSheet(null);
                        }}
                        className={`flex min-h-[48px] w-full items-center justify-center rounded-xl px-4 text-sm font-medium transition-colors ${
                          active
                            ? 'border border-[#FF5533]/60 bg-[#FF5533]/15 text-[#FF6F52]'
                            : 'bg-[#1C1A1E] text-zinc-200 hover:bg-[#262329]'
                        }`}
                      >
                        Saison {String(s).padStart(2, '0')}
                      </button>
                    );
                  })}
            </div>
          </div>
        </div>
      )}

      {/* In-App KORA Download Drawer */}
      {showDownloadModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Télécharger sur KORA"
        >
          <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-[#131214] sm:rounded-2xl">
            <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-zinc-700 sm:hidden" />

            <div className="flex items-center justify-between px-5 pt-4 pb-2">
              <h2 className="font-display text-lg font-bold text-[#F4EFE6]">Télécharger</h2>
              <button
                type="button"
                onClick={() => {
                  if (activeDownloadId) {
                    void koraDownloadEngine.pauseOfflineDownload(activeDownloadId);
                  }
                  batchCancelledRef.current = true;
                  setShowDownloadModal(false);
                }}
                aria-label="Fermer le panneau de téléchargement"
                className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-[#F4EFE6]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 pb-4 kora-scroll">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
                  <div>
                    <span className="font-semibold text-[#F4EFE6]">Ressources</span>
                    <span> · {activeSource?.providerName || 'Serveur direct KORA'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !wifiOnly;
                      setWifiOnly(next);
                      setWifiOnlyMode(next);
                    }}
                    className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      wifiOnly
                        ? 'border-[#FF5533]/50 bg-[#FF5533]/15 text-[#FF6F52]'
                        : 'border-white/10 bg-[#1C1A1E] text-zinc-300'
                    }`}
                  >
                    <Wifi className="h-3 w-3" />
                    <span>Wi-Fi uniquement {wifiOnly ? 'ON' : 'OFF'}</span>
                  </button>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPickerSheet('language')}
                    className="flex min-h-[40px] items-center gap-2 rounded-lg bg-[#1C1A1E] px-3.5 py-2 text-xs font-medium text-[#F4EFE6] hover:bg-[#262329]"
                  >
                    <span>{activeAudioShort}</span>
                    <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                  </button>

                  {media.category !== 'movies' && (
                    <button
                      type="button"
                      onClick={() => setPickerSheet('season')}
                      className="flex min-h-[40px] items-center gap-2 rounded-lg bg-[#1C1A1E] px-3.5 py-2 text-xs font-medium text-[#F4EFE6] hover:bg-[#262329]"
                    >
                      <span>Saison {String(selectedSeason).padStart(2, '0')}</span>
                      <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                    </button>
                  )}
                </div>
              </div>

              {/* Quality Chips */}
              <div className="grid grid-cols-4 gap-2">
                {availableQualities.slice(0, 4).map((q) => {
                  const active = selectedDownloadQuality.toLowerCase() === q.toLowerCase();
                  return (
                    <button
                      key={q}
                      type="button"
                      onClick={() => setSelectedDownloadQuality(q)}
                      className={`min-h-[42px] rounded-lg border px-2 py-2 text-xs font-semibold font-mono-nums transition-colors ${
                        active
                          ? 'border-[#FF5533] bg-[#FF5533]/15 text-[#FF6F52]'
                          : 'border-white/10 bg-[#1C1A1E] text-zinc-300 hover:border-white/25'
                      }`}
                    >
                      {q.toUpperCase()}
                    </button>
                  );
                })}
              </div>

              {/* Episode Range Tabs */}
              {seasonEpisodes.length > 15 && (
                <div className="no-scrollbar flex items-center gap-4 overflow-x-auto border-b border-white/10 pb-2 text-xs font-semibold font-mono-nums">
                  {Array.from({ length: Math.ceil(seasonEpisodes.length / 25) }, (_, idx) => {
                    const start = idx * 25 + 1;
                    const end = Math.min(seasonEpisodes.length, (idx + 1) * 25);
                    const active = downloadRangeIndex === idx;
                    return (
                      <button
                        key={`range-${start}-${end}`}
                        type="button"
                        onClick={() => setDownloadRangeIndex(idx)}
                        className={`shrink-0 transition-colors ${
                          active ? 'text-[#FF6F52]' : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {start}-{end}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Vertical Episode Checklist */}
              <div className="max-h-64 space-y-1 overflow-y-auto pr-1 kora-scroll">
                {(seasonEpisodes.length > 15
                  ? seasonEpisodes.slice(downloadRangeIndex * 25, (downloadRangeIndex + 1) * 25)
                  : seasonEpisodes
                ).map((ep) => {
                  const checked = selectedDownloadEpisodes.includes(ep.number);
                  const isCurrentlyDownloading = downloadingEp === ep.number;
                  const epLabel =
                    media.category === 'movies'
                      ? 'Film complet'
                      : `S${String(ep.season).padStart(2, '0')} E${String(ep.number).padStart(2, '0')}`;
                  const storedDone = engineDownloads.some(
                    (d) => d.mediaId === media.id && d.episodeLabel === epLabel && d.status === 'completed'
                  );
                  const storedPaused = engineDownloads.find(
                    (d) => d.mediaId === media.id && d.episodeLabel === epLabel && d.status === 'paused'
                  );
                  const isDone = completedDownloadEps.includes(ep.number) || storedDone;
                  const epSource = resolveSourceForEpisode(ep.number);
                  return (
                    <button
                      key={`dl-ep-${ep.season}-${ep.number}`}
                      type="button"
                      disabled={downloadingEp !== null}
                      onClick={() => toggleDownloadEpisode(ep.number)}
                      className="flex min-h-[56px] w-full items-center gap-3.5 rounded-xl px-2 py-2 text-left transition-colors hover:bg-white/[0.03]"
                    >
                      <span className="shrink-0">
                        {isCurrentlyDownloading ? (
                          <Loader2 className="h-5 w-5 animate-spin text-[#FF6F52]" />
                        ) : isDone ? (
                          <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                        ) : (
                          <span
                            className={`flex h-5 w-5 items-center justify-center rounded-full border transition-colors ${
                              checked
                                ? 'border-[#FF5533] bg-[#FF5533] text-[#09090B]'
                                : 'border-zinc-500 bg-transparent text-transparent'
                            }`}
                          >
                            <Check className="h-3.5 w-3.5 stroke-[3]" />
                          </span>
                        )}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-sm font-bold text-[#F4EFE6] font-mono-nums">
                          <span>
                            {media.category === 'movies'
                              ? media.title
                              : `S${String(ep.season).padStart(2, '0')} E${String(ep.number).padStart(2, '0')}`}
                          </span>
                          {storedPaused && (
                            <span className="text-[11px] font-semibold text-[#F5A623]">
                              En pause ({storedPaused.sizeMb ?? 0} Mo)
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-xs text-zinc-400 font-mono-nums">
                          {ep.durationMinutes ?? 24} min · {epSource?.quality || 'HD'} · {ep.title}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Live Chunked IndexedDB Transfer Progress */}
              {downloadingEp !== null && (
                <div className="rounded-xl border border-[#FF5533]/35 bg-[#FF5533]/10 p-3.5">
                  <div className="flex items-center justify-between text-xs font-medium text-[#F4EFE6]">
                    <span>
                      Mise en cache S{String(selectedSeason).padStart(2, '0')}E
                      {String(downloadingEp).padStart(2, '0')} (blocs 4 Mo)...
                    </span>
                    <span className="font-mono-nums">
                      {downloadProgress.receivedMb} Mo
                      {downloadProgress.totalMb ? ` / ${downloadProgress.totalMb} Mo` : ''}
                      {downloadProgress.percent !== null ? ` (${downloadProgress.percent}%)` : ''}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-black/40">
                    <div
                      className="h-full bg-[#FF5533] transition-all"
                      style={{ width: `${downloadProgress.percent ?? 25}%` }}
                    />
                  </div>
                </div>
              )}

              {downloadError && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
                  {downloadError}
                </div>
              )}
            </div>

            {/* Bottom Sheet Action Row */}
            <div className="space-y-2.5 border-t border-white/10 bg-[#09090B] px-5 py-4">
              {downloadingEp !== null ? (
                <button
                  type="button"
                  onClick={() => {
                    batchCancelledRef.current = true;
                    if (activeDownloadId) {
                      void koraDownloadEngine.pauseOfflineDownload(activeDownloadId);
                    }
                  }}
                  className="w-full min-h-[46px] rounded-lg border border-[#F5A623]/50 bg-[#F5A623]/15 py-2.5 text-xs font-semibold text-[#F5A623] hover:bg-[#F5A623]/25"
                >
                  Mettre en pause (reprise possible)
                </button>
              ) : (
                <>
                  {seasonEpisodes.length > 1 && (
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedDownloadEpisodes.length === seasonEpisodes.length) {
                            setSelectedDownloadEpisodes([]);
                          } else {
                            setSelectedDownloadEpisodes(seasonEpisodes.map((e) => e.number));
                          }
                        }}
                        className="flex min-h-[36px] items-center gap-2 text-xs font-semibold text-[#F4EFE6] whitespace-nowrap"
                      >
                        <span
                          className={`flex h-4 w-4 items-center justify-center rounded-full border ${
                            selectedDownloadEpisodes.length === seasonEpisodes.length
                              ? 'border-[#FF5533] bg-[#FF5533] text-[#09090B]'
                              : 'border-zinc-500 text-transparent'
                          }`}
                        >
                          <Check className="h-3 w-3 stroke-[3]" />
                        </span>
                        <span>Tout sélectionner ({selectedDownloadEpisodes.length}/{seasonEpisodes.length})</span>
                      </button>
                      <span className="text-[11px] text-zinc-400">Blocs 4 Mo · Sans coupure</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      disabled={selectedDownloadEpisodes.length === 0}
                      onClick={() => void handleStartOfflineBatchDownload()}
                      className="flex min-h-[46px] items-center justify-center gap-2 rounded-lg bg-[#FF5533] px-4 py-2.5 text-xs font-bold text-[#09090B] transition-colors hover:bg-[#FF6B4D] disabled:opacity-40 whitespace-nowrap"
                    >
                      <Download className="h-4 w-4" />
                      <span>Hors connexion KORA ({selectedDownloadEpisodes.length})</span>
                    </button>

                    <button
                      type="button"
                      disabled={selectedDownloadEpisodes.length === 0}
                      onClick={() => void handleDirectDeviceDownload()}
                      className="flex min-h-[46px] items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#1C1A1E] px-4 py-2.5 text-xs font-semibold text-[#F4EFE6] transition-colors hover:border-[#FF5533] disabled:opacity-40 whitespace-nowrap"
                    >
                      <Download className="h-4 w-4 text-[#FF6F52]" />
                      <span>MP4 direct appareil</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
