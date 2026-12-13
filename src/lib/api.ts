import type {
  ApiKeyStatus,
  AuthorizationStatus,
  CloudSyncState,
  CustomFootballEntry,
  CustomFootballFeed,
  FailoverStatusSnapshot,
  FavoriteEntry,
  FootballMatch,
  FootballNewsItem,
  KoraExtractorManifest,
  MangaChapter,
  MangaItem,
  MangaPagesPayload,
  MediaCategory,
  MediaComment,
  MediaDetectionReport,
  MediaItem,
  MediaSuggestionRequest,
  PlayerAdapter,
  ProviderCategory,
  ProviderConnector,
  ResearchRegistryPayload,
  SubtitleTrack,
  TvChannelItem,
  UserProfile,
  VideoSource,
  WatchHistoryEntry,
} from '../types/kora';
import { movieBoxAdapter } from './adapters/moviebox';
import type { MovieBoxMirrorStatus, ProviderAdapterFamily } from './adapters/types';

// Keep auth token strictly in JS memory (never localStorage/sessionStorage)
let authToken: string | null = null;

export function setMemoryAuthToken(token: string | null) {
  authToken = token;
}

export function getMemoryAuthToken(): string | null {
  return authToken;
}

movieBoxAdapter.setAuthTokenProvider(getMemoryAuthToken);

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Erreur HTTP ${res.status}`);
  }
  return data as T;
}

export interface HomepagePayload {
  hero: MediaItem;
  trending: MediaItem[];
  movies: MediaItem[];
  series: MediaItem[];
  anime: MediaItem[];
  footballMatches: FootballMatch[];
  footballNews: FootballNewsItem[];
  continueWatching: WatchHistoryEntry[];
  tmdbConfigured: boolean;
}

export interface DownloadProbeResult {
  authorized: boolean;
  ticket: string;
  expiresAt: string;
  licenseExpiresAt: string;
  totalBytes: number | null;
  acceptRanges: boolean;
  contentType: string;
  filename: string;
  downloadUrl: string;
}

export const koraApi = {
  // Auth
  getBootstrapStatus: () =>
    apiFetch<{ adminClaimed: boolean; envPasscodeConfigured: boolean }>('/api/auth/bootstrap-status'),

  claimAdmin: (payload: { email: string; name: string; password: string }) =>
    apiFetch<{ token: string; user: UserProfile }>('/api/auth/claim-admin', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  register: (payload: { email: string; name: string; password: string }) =>
    apiFetch<{ token: string; user: UserProfile }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email?: string; password?: string; adminPasscode?: string }) =>
    apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logout: () => apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  me: () => apiFetch<{ user: UserProfile | null }>('/api/auth/me'),

  // Catalog & MovieBox endpoints (powered by MovieBoxAdapter)
  getHomepage: () => apiFetch<HomepagePayload>('/api/homepage'),

  getTrending: async () => ({ items: await movieBoxAdapter.fetchTrending() }),

  getCategoryCatalog: (category: Exclude<MediaCategory, 'football'>) =>
    apiFetch<{ category: string; items: MediaItem[] }>(`/api/catalog/${category}`),

  getMatureCatalog: () =>
    apiFetch<{ category: 'mature'; items: MediaItem[] }>('/api/catalog/mature'),

  getTvChannels: () =>
    apiFetch<{ channels: TvChannelItem[] }>('/api/channels/tv'),

  getFootballHub: () =>
    apiFetch<{
      category: 'football';
      matches: FootballMatch[];
      news: FootballNewsItem[];
      feeds: CustomFootballFeed[];
      customEntries: CustomFootballEntry[];
    }>('/api/catalog/football'),

  addFootballFeed: (payload: { name?: string; feedUrl: string }) =>
    apiFetch<{
      feed: CustomFootballFeed;
      matches: FootballMatch[];
      news: FootballNewsItem[];
      feeds: CustomFootballFeed[];
      customEntries: CustomFootballEntry[];
    }>('/api/football/feeds', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteFootballFeed: (id: string) =>
    apiFetch<{
      ok: boolean;
      matches: FootballMatch[];
      news: FootballNewsItem[];
      feeds: CustomFootballFeed[];
      customEntries: CustomFootballEntry[];
    }>(`/api/football/feeds/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  search: async (query: string) => ({ query, items: await movieBoxAdapter.search(query) }),

  searchUnified: (query: string) =>
    apiFetch<{
      query: string;
      items: MediaItem[];
      discoveryItems: MediaItem[];
      mangaItems: MangaItem[];
    }>(`/api/search/${encodeURIComponent(query)}`),

  getDiscoveryCatalog: (
    type: 'all' | 'anime' | 'movies' | 'series' = 'anime',
    query = '',
    page = 1,
    genre = '',
    perPage = 24
  ) => {
    const params = new URLSearchParams({
      type,
      page: String(Math.max(1, page)),
      perPage: String(Math.min(48, Math.max(12, perPage))),
    });
    if (query) params.set('q', query);
    if (genre && genre !== 'Tous') params.set('genre', genre);
    return apiFetch<{ items: MediaItem[]; page?: number }>(`/api/discovery/catalog?${params.toString()}`);
  },

  getMangaCatalog: (query = '', tag = '', page = 1, lang: 'fr' | 'fr-priority' | 'all' = 'fr-priority') => {
    const params = new URLSearchParams({ page: String(Math.max(1, page)), lang });
    if (query) params.set('q', query);
    if (tag && tag !== 'Tous') params.set('tag', tag);
    return apiFetch<{ items: MangaItem[]; page?: number }>(`/api/manga?${params.toString()}`);
  },

  getMangaChapters: (mangaId: string, lang: 'fr' | 'fr-priority' | 'all' = 'fr-priority') =>
    apiFetch<{ chapters: MangaChapter[]; langMode?: string }>(
      `/api/manga/${encodeURIComponent(mangaId)}/chapters?lang=${encodeURIComponent(lang)}`
    ),

  getMangaChapterPages: (chapterId: string, quality: 'hd' | 'saver' = 'saver') =>
    apiFetch<MangaPagesPayload>(
      `/api/manga/chapter/${encodeURIComponent(chapterId)}/pages?quality=${quality}`
    ),

  getMangaChapterDownloadUrl: (
    chapterId: string,
    title: string,
    chapterNumber: string,
    quality: 'hd' | 'saver' = 'saver'
  ) => {
    const params = new URLSearchParams({
      quality,
      title,
      chapter: chapterNumber,
    });
    return `/api/manga/chapter/${encodeURIComponent(chapterId)}/download?${params.toString()}`;
  },

  getMediaInfo: async (mediaId: string) => {
    const media = await movieBoxAdapter.fetchInfo(mediaId);
    if (!media) throw new Error('Contenu introuvable.');
    return { media };
  },

  getMediaSources: (mediaId: string, season?: number, episode?: number) =>
    movieBoxAdapter.fetchSources(mediaId, { season, episode }),

  probeDownload: (videoUrl: string, filename?: string) => {
    const params = new URLSearchParams({ url: videoUrl });
    if (filename) params.set('filename', filename);
    return apiFetch<DownloadProbeResult>(`/api/download/probe?${params.toString()}`);
  },

  requestAuthorizedDownload: (videoUrl: string, filename?: string) =>
    movieBoxAdapter.resolveDownload(videoUrl, { filename }),

  getRecommendations: (
    userId: string,
    options?:
      | string
      | {
          excludeId?: string;
          category?: MediaCategory;
          genres?: string[];
          title?: string;
        }
  ) => {
    const params = new URLSearchParams();
    if (typeof options === 'string') {
      if (options) params.set('excludeId', options);
    } else if (options) {
      if (options.excludeId) params.set('excludeId', options.excludeId);
      if (options.category) params.set('category', options.category);
      if (options.genres && options.genres.length > 0) params.set('genres', options.genres.join(','));
      if (options.title) params.set('title', options.title);
    }
    const qs = params.toString();
    return apiFetch<{ items: MediaItem[] }>(
      `/api/recommendations/${encodeURIComponent(userId)}${qs ? `?${qs}` : ''}`
    );
  },

  submitMediaRequest: (payload: {
    title: string;
    category?: string;
    externalId?: string;
    poster?: string;
    note?: string;
  }) =>
    apiFetch<{ ok: boolean; alreadyPending?: boolean; request: MediaSuggestionRequest }>('/api/requests', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getUserHistory: (userId: string) =>
    apiFetch<{ history: WatchHistoryEntry[] }>(`/api/history/${encodeURIComponent(userId)}`),

  getComments: (mediaId: string) =>
    apiFetch<{ comments: MediaComment[] }>(`/api/comments/${encodeURIComponent(mediaId)}`),

  postComment: (mediaId: string, payload: { content: string; authorName?: string }) =>
    apiFetch<{ comment: MediaComment }>(`/api/comments/${encodeURIComponent(mediaId)}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  saveWatchProgress: (payload: {
    mediaId: string;
    mediaType: MediaCategory;
    title: string;
    poster: string;
    backdrop: string;
    episodeLabel?: string;
    positionSeconds: number;
    durationSeconds: number;
  }) =>
    apiFetch<{ ok: boolean }>('/api/history', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  removeHistoryItem: (mediaId: string) =>
    apiFetch<{ ok: boolean }>(`/api/history/${encodeURIComponent(mediaId)}`, { method: 'DELETE' }),

  getFavorites: () => apiFetch<{ favorites: FavoriteEntry[] }>('/api/favorites'),

  addFavorite: (item: {
    mediaId: string;
    mediaType: MediaCategory;
    title: string;
    poster: string;
    backdrop: string;
    year: string;
    rating: number;
    genres: string[];
    overview: string;
  }) =>
    apiFetch<{ ok: boolean }>('/api/favorites', {
      method: 'POST',
      body: JSON.stringify(item),
    }),

  removeFavorite: (mediaId: string) =>
    apiFetch<{ ok: boolean }>(`/api/favorites/${encodeURIComponent(mediaId)}`, { method: 'DELETE' }),

  // Admin Console
  getAdminOverview: () =>
    apiFetch<{
      providers: ProviderConnector[];
      players: PlayerAdapter[];
      movieBoxMirrors: string[];
      apiKeys: ApiKeyStatus[];
      authorizedStreams: Array<{
        id: string;
        media_id: string;
        title: string;
        category: string;
        quality: string;
        player_type: string;
        stream_url: string;
        language: string;
        license_label: string;
        authorized_download: number;
        broadcaster_name: string;
        expires_at?: string | null;
      }>;
    }>('/api/admin/overview'),

  addProvider: (payload: {
    name: string;
    baseUrl: string;
    categories: ProviderCategory[];
    licenseNote: string;
    authorized: boolean;
  }) =>
    apiFetch<{ provider: ProviderConnector }>('/api/admin/providers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateProvider: (
    id: string,
    patch: {
      enabled?: boolean;
      authorizationStatus?: AuthorizationStatus;
      licenseNote?: string;
      priority?: number;
    }
  ) =>
    apiFetch<{ provider: ProviderConnector }>(`/api/admin/providers/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteProvider: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/admin/providers/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  refreshProvider: (id: string) =>
    apiFetch<{ provider: ProviderConnector }>(`/api/admin/providers/${encodeURIComponent(id)}/refresh`, {
      method: 'POST',
    }),

  getFailoverStatus: () => apiFetch<FailoverStatusSnapshot>('/api/providers/failover-status'),

  activateAllProviders: () =>
    apiFetch<{
      activatedProviders: number;
      activatedPlayers: number;
      activatedAdapters: number;
      wiredResearchCount: number;
      providers: ProviderConnector[];
      players: PlayerAdapter[];
      failover: FailoverStatusSnapshot;
    }>('/api/admin/providers/activate-all', { method: 'POST' }),

  setFailoverPreference: (
    domain: 'movies' | 'series' | 'anime' | 'manga' | 'football',
    providerId: string
  ) =>
    apiFetch<{ failover: FailoverStatusSnapshot }>('/api/admin/providers/failover-prefer', {
      method: 'POST',
      body: JSON.stringify({ domain, providerId }),
    }),

  verifyAllSources: () =>
    apiFetch<{
      checkedAt: string;
      providers: ProviderConnector[];
      summary: {
        providersTotal: number;
        providersOnline: number;
        providersDegraded: number;
        providersOffline: number;
        playersReachable: number;
        playersTotal: number;
        mirrorsReachable: number;
        mirrorsTotal: number;
        streamsOnline: number;
        streamsTotal: number;
      };
      playersCheck: Array<{ id: string; codename: string; baseUrl: string; status: number | null; reachable: boolean; latencyMs: number }>;
      mirrorsCheck: Array<{ url: string; status: number | null; reachable: boolean; latencyMs: number }>;
      streamsCheck: Array<{ id: string; title: string; quality: string; url: string; status: number | null; playable: boolean; latencyMs: number }>;
    }>('/api/admin/providers/verify-all', { method: 'POST' }),

  updatePlayer: (id: string, patch: { enabled?: boolean; authorizationStatus?: AuthorizationStatus }) =>
    apiFetch<{ player: PlayerAdapter }>(`/api/admin/players/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  saveApiKey: (keyName: ApiKeyStatus['keyName'], value: string) =>
    apiFetch<{ apiKeys: ApiKeyStatus[] }>('/api/admin/secrets', {
      method: 'POST',
      body: JSON.stringify({ keyName, value }),
    }),

  addAuthorizedStream: (payload: {
    mediaId: string;
    title: string;
    category: string;
    quality: string;
    playerType: 'hls' | 'mp4';
    streamUrl: string;
    language: string;
    licenseLabel: string;
    authorizedDownload: boolean;
    broadcasterName: string;
    expiresAt?: string;
  }) =>
    apiFetch<{ authorizedStreams: unknown[] }>('/api/admin/authorized-streams', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteAuthorizedStream: (id: string) =>
    apiFetch<{ authorizedStreams: unknown[] }>(`/api/admin/authorized-streams/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Modular Adapters & MovieBox Mirror Discovery
  getAdapters: () => apiFetch<{ adapters: ProviderAdapterFamily[] }>('/api/adapters'),

  updateAdapter: (familyId: string, patch: { enabled?: boolean; activeBaseUrl?: string }) =>
    apiFetch<{ adapter: ProviderAdapterFamily }>(`/api/adapters/${encodeURIComponent(familyId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  testAdapter: (familyId: string) =>
    apiFetch<{ adapter: ProviderAdapterFamily }>(`/api/adapters/${encodeURIComponent(familyId)}/test`, {
      method: 'POST',
    }),

  discoverMovieBoxMirrors: (candidates?: string[]) =>
    apiFetch<{ mirrors: MovieBoxMirrorStatus[] }>('/api/adapters/moviebox/discover-mirrors', {
      method: 'POST',
      body: JSON.stringify({ candidates: candidates ?? [] }),
    }),

  getResearchRegistry: () => apiFetch<ResearchRegistryPayload>('/api/admin/research-registry'),

  probeResearchRegistry: () =>
    apiFetch<ResearchRegistryPayload>('/api/admin/research-registry/probe', { method: 'POST' }),

  wireAllResearchRegistry: () =>
    apiFetch<{ wiredCount: number; payload: ResearchRegistryPayload }>('/api/admin/research-registry/wire-all', {
      method: 'POST',
    }),

  wireResearchEntry: (id: string) =>
    apiFetch<ResearchRegistryPayload>(`/api/admin/research-registry/wire/${encodeURIComponent(id)}`, {
      method: 'POST',
    }),

  // KORA Browser, Media Detection, Extractors & Cloud Sync
  getExtractorManifest: () => apiFetch<KoraExtractorManifest>('/api/extractors/manifest'),

  detectMedia: (url: string) =>
    apiFetch<MediaDetectionReport>('/api/media/detect', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),

  inspectHlsSegments: (payload: { ticketUrl?: string; url?: string }) =>
    apiFetch<{ ok: boolean; segments: Array<{ index: number; ticketUrl: string }>; totalSegments: number }>(
      '/api/media/hls-inspect',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  getCloudLibrary: () => apiFetch<CloudSyncState>('/api/cloud/library'),

  syncCloudLibrary: (payload: {
    bookmarks: Array<{ title: string; url: string }>;
    downloads: Array<{
      mediaId: string;
      title: string;
      category: MediaCategory;
      episodeLabel: string;
      quality: string;
      sizeMb: number | null;
    }>;
  }) =>
    apiFetch<CloudSyncState>('/api/cloud/sync', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteCloudBookmark: (id: string) =>
    apiFetch<CloudSyncState>(`/api/cloud/bookmarks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getAdminRequests: () =>
    apiFetch<{ requests: MediaSuggestionRequest[] }>('/api/admin/requests'),

  updateAdminRequest: (id: string, status: 'pending' | 'fulfilled' | 'rejected') =>
    apiFetch<{ request: MediaSuggestionRequest }>(`/api/admin/requests/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
};
