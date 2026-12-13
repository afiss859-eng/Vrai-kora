export type MediaCategory = 'movies' | 'series' | 'anime' | 'football';

export type ProviderCategory =
  | 'Films'
  | 'Séries'
  | 'Anime'
  | 'Manga'
  | 'Football'
  | 'Sous-titres'
  | 'Métadonnées'
  | 'Lecteurs vidéo'
  | 'Téléchargements autorisés';

export type AuthorizationStatus = 'authorized' | 'requires_authorization' | 'custom_licensed';

export interface MediaItem {
  id: string;
  externalId: string;
  sourceService:
    | 'tmdb'
    | 'anilist'
    | 'kitsu'
    | 'jikan'
    | 'tvmaze'
    | 'cinemeta'
    | 'open_cinema'
    | 'custom_authorized';
  category: MediaCategory;
  title: string;
  originalTitle?: string;
  overview: string;
  poster: string;
  backdrop: string;
  year: string;
  rating: number;
  durationMinutes?: number;
  genres: string[];
  episodesCount?: number;
  seasonsCount?: number;
  statusLabel?: string;
  isFeatured?: boolean;
  isMature?: boolean;
  authorizedPlayback: boolean;
  authorizedDownload: boolean;
  licenseName?: string;
  cast?: Array<{ name: string; role: string; profile?: string }>;
  episodes?: Array<{
    number: number;
    season: number;
    title: string;
    overview?: string;
    durationMinutes?: number;
  }>;
}

export interface VideoSource {
  id: string;
  providerId: string;
  providerName: string;
  playerName: string;
  playerType: 'hls' | 'mp4' | 'official_broadcaster' | 'media3_manifest';
  quality: '1080p' | '720p' | '480p' | 'Auto' | 'HD';
  url: string;
  language: string;
  authorized: boolean;
  authorizedDownload: boolean;
  licenseLabel: string;
  broadcasterName?: string;
  episodeNumber?: number;
}

export interface SubtitleTrack {
  id: string;
  lang: string;
  label: string;
  url: string;
  source: 'OpenSubtitles' | 'KORA VTT' | 'Official';
  format: 'vtt' | 'srt';
}

export interface FootballMatch {
  id: string;
  league: string;
  leagueBadge?: string;
  homeTeam: string;
  awayTeam: string;
  homeBadge?: string;
  awayBadge?: string;
  homeScore: number | null;
  awayScore: number | null;
  status: 'upcoming' | 'live' | 'finished';
  date: string;
  time: string;
  venue?: string;
  broadcasters: Array<{
    name: string;
    region: string;
    officialUrl: string;
    authorized: boolean;
  }>;
  thumb?: string;
  streamUrl?: string;
  streamTitle?: string;
}

export interface FootballNewsItem {
  id: string;
  title: string;
  summary: string;
  league: string;
  publishedAt: string;
  image?: string;
  officialUrl?: string;
}

export interface CustomFootballFeed {
  id: string;
  name: string;
  feedUrl: string;
  createdAt: string;
}

export interface CustomFootballEntry {
  id: string;
  feedId: string;
  feedName: string;
  title: string;
  summary: string;
  url: string;
  kind: 'stream' | 'article';
  publishedAt: string;
}

export interface ProviderConnector {
  id: string;
  name: string;
  kind: 'extension' | 'service' | 'custom';
  baseUrl: string;
  categories: ProviderCategory[];
  enabled: boolean;
  authorizationStatus: AuthorizationStatus;
  licenseNote: string;
  healthStatus: 'online' | 'degraded' | 'offline' | 'unverified';
  lastCheckedAt: string | null;
  latencyMs: number | null;
  priority: number;
  capabilities: string[];
}

export interface PlayerAdapter {
  id: string;
  codename: string;
  engine: string;
  baseUrl: string;
  mode: 'web_hls' | 'official_embed' | 'media3_exoplayer' | 'external_connector';
  enabled: boolean;
  authorizationStatus: AuthorizationStatus;
  supportsSubtitles: boolean;
  supportsQualitySwitch: boolean;
  supportsFullscreen: boolean;
  notes: string;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'user';
  avatarColor: string;
}

export interface WatchHistoryEntry {
  id: string;
  userId: string;
  mediaId: string;
  mediaType: MediaCategory;
  title: string;
  poster: string;
  backdrop: string;
  episodeLabel: string;
  positionSeconds: number;
  durationSeconds: number;
  completed: boolean;
  updatedAt: string;
}

export interface FavoriteEntry {
  mediaId: string;
  mediaType: MediaCategory;
  title: string;
  poster: string;
  backdrop: string;
  year: string;
  rating: number;
  genres: string[];
  overview: string;
  createdAt: string;
}

export interface ApiKeyStatus {
  keyName:
    | 'TMDB_API_KEY'
    | 'OPENSUBTITLES_API_KEY'
    | 'FOOTBALL_API_KEY'
    | 'PIXABAY_API_KEY'
    | 'PEXELS_API_KEY';
  label: string;
  configured: boolean;
  source: 'env' | 'vault' | 'none';
  masked: string;
}

export interface MediaComment {
  id: string;
  mediaId: string;
  authorName: string;
  content: string;
  createdAt: string;
}

export interface TvChannelItem {
  id: string;
  name: string;
  group: string;
  language: string;
  streamUrl: string;
  logo: string;
  isPublic: boolean;
}

export interface DownloadRecord {
  id: string;
  mediaId: string;
  title: string;
  poster: string;
  backdrop: string;
  category: MediaCategory;
  episodeLabel: string;
  quality: string;
  audioVersion: string;
  sizeMb: number | null;
  fileName: string;
  downloadedAt: string;
  status?: 'downloading' | 'paused' | 'completed' | 'error';
  receivedBytes?: number;
  totalBytes?: number | null;
  nextChunkIndex?: number;
  chunkSize?: number;
  mimeType?: string;
  sourceUrl?: string;
  licenseExpiresAt?: string;
  errorMessage?: string;
}

export interface MangaItem {
  id: string;
  source: 'mangadex';
  title: string;
  altTitle?: string;
  description: string;
  coverUrl: string;
  year: string;
  status: string;
  tags: string[];
  availableLanguages: string[];
  contentRating: string;
}

export interface MangaChapter {
  id: string;
  mangaId: string;
  chapter: string;
  volume?: string;
  title: string;
  language: string;
  pagesCount: number;
  publishedAt: string;
  scanlationGroup?: string;
}

export interface MangaPagesPayload {
  chapterId: string;
  pages: string[];
  totalPages: number;
}

export type ResearchSectionId =
  | 'complementary_video'
  | 'apk_video_providers'
  | 'apk_infra_hosts'
  | 'shalltry_infra'
  | 'platform_apis'
  | 'anime_providers'
  | 'manga_providers'
  | 'legacy_anime_api'
  | 'aniworld_sources'
  | 'video_hosts'
  | 'metadata_apis'
  | 'github_repos'
  | 'docs_endpoints';

export type ResearchEntryStatus =
  | 'active_in_kora'
  | 'catalog_api_ready'
  | 'github_reference'
  | 'technical_doc'
  | 'unverified_research'
  | 'service_identifier_only';

export interface ResearchRegistryEntry {
  id: string;
  section: ResearchSectionId;
  sectionLabel: string;
  name: string;
  url: string;
  role: string;
  status: ResearchEntryStatus;
  probeUrl?: string;
  notes: string;
  wiredInKora?: boolean;
  probeResult?: {
    reachable: boolean;
    httpStatus: number | null;
    latencyMs: number;
    checkedAt: string;
    error?: string;
  };
}

export interface ResearchIntegrationRank {
  source: string;
  intendedUse: string;
  category: string;
  statusLabel: string;
}

export interface ResearchRegistryPayload {
  entries: ResearchRegistryEntry[];
  ranking: ResearchIntegrationRank[];
  policyNotice: string;
  lastProbedAt: string | null;
}

export type DetectedMediaFormat = 'mp4' | 'webm' | 'mp3' | 'm3u8' | 'mpd' | 'image' | 'vtt' | 'srt';

export interface DetectedMediaResource {
  id: string;
  url: string;
  title: string;
  format: DetectedMediaFormat;
  mimeType: string;
  quality: string;
  sizeBytes: number | null;
  acceptRanges: boolean;
  downloadable: boolean;
  playableInKora: boolean;
  drmProtected: boolean;
  licenseNote: string;
  downloadTicketUrl?: string;
  thumbnailUrl?: string;
  durationSeconds?: number;
}

export interface MediaDetectionReport {
  sourceUrl: string;
  resolvedTitle: string;
  compatible: boolean;
  policyStatus: 'open' | 'drm_restricted' | 'unsupported' | 'error';
  extractorId: string;
  errorMessage?: string;
  resources: DetectedMediaResource[];
  detectedAt: string;
}

export interface ExtractorManifestItem {
  id: string;
  name: string;
  domains: string[];
  formats: DetectedMediaFormat[];
  capabilities: string[];
  authorizationRequired: string;
  status: 'active' | 'reference_only' | 'drm_restricted';
  lastVerifiedAt: string;
  notes: string;
}

export interface LookrSiteDirectoryEntry {
  id: string;
  name: string;
  url: string;
  category: 'Vidéo & streaming' | 'Sport' | 'Musique & culture' | 'Actualités' | 'Éducation' | 'Sources ajoutées';
  compatibility: 'open_supported' | 'drm_protected' | 'external_portal';
  note: string;
}

export interface KoraExtractorManifest {
  project: 'KORA';
  downloadEngines: Array<'HTTP' | 'HLS' | 'DASH'>;
  playerEngines: string[];
  catalogCategories: Array<'Movies' | 'Series' | 'Anime' | 'Sports'>;
  extractors: ExtractorManifestItem[];
  lookrReferences: Array<{
    id: string;
    domain: string;
    scriptRef: string;
    status: 'reference_only';
    note: string;
  }>;
  siteDirectory: LookrSiteDirectoryEntry[];
  openSourceProjects: Array<{
    name: string;
    repo: string;
    license: string;
    role: string;
  }>;
}

export interface BrowserBookmarkEntry {
  id: string;
  title: string;
  url: string;
  createdAt: string;
}

export interface CloudLibraryItem {
  id: string;
  mediaId: string;
  title: string;
  category: MediaCategory;
  episodeLabel: string;
  quality: string;
  sizeMb: number | null;
  syncedAt: string;
}

export interface CloudSyncState {
  bookmarks: BrowserBookmarkEntry[];
  cloudItems: CloudLibraryItem[];
  favoritesCount: number;
  historyCount: number;
  lastSyncedAt: string | null;
}

export interface MediaSuggestionRequest {
  id: string;
  title: string;
  category: string;
  externalId: string;
  poster: string;
  note: string;
  requestedBy: string;
  status: 'pending' | 'fulfilled' | 'rejected';
  createdAt: string;
  resolvedAt: string | null;
}

export interface FailoverProviderState {
  id: string;
  name: string;
  priority: number;
  status: 'online' | 'degraded' | 'cooldown';
  consecutiveFailures: number;
  latencyMs: number | null;
  lastCheckedAt: string | null;
  cooldownUntil: string | null;
  lastError: string | null;
}

export interface FailoverDomainChain {
  domain: 'movies' | 'series' | 'anime' | 'manga' | 'football';
  label: string;
  activeProviderId: string;
  activeProviderName: string;
  providers: FailoverProviderState[];
}

export interface FailoverStatusSnapshot {
  updatedAt: string;
  autoFailoverEnabled: boolean;
  domains: FailoverDomainChain[];
  lastSwitch: {
    domain: 'movies' | 'series' | 'anime' | 'manga' | 'football';
    fromProvider: string;
    toProvider: string;
    reason: string;
    at: string;
  } | null;
}
