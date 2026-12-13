import type {
  MediaItem,
  PlayerAdapter,
  SubtitleTrack,
  VideoSource,
} from '../../types/kora';
import type {
  AdapterHealthMetrics,
  MovieBoxMirrorStatus,
} from './types';

export interface MovieBoxSearchOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface MovieBoxSourcesOptions {
  season?: number;
  episode?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface MovieBoxSourcesResponse {
  mediaId: string;
  authorizedOnly: boolean;
  sources: VideoSource[];
  subtitles: SubtitleTrack[];
  players: PlayerAdapter[];
  baseUrl: string;
}

export interface MovieBoxHomepageResponse {
  hero: MediaItem | null;
  trending: MediaItem[];
  movies: MediaItem[];
  series: MediaItem[];
  anime: MediaItem[];
  baseUrl: string;
}

export interface MovieBoxDownloadResponse {
  authorized: boolean;
  downloadUrl: string;
  notice: string;
  baseUrl: string;
  ticket?: string;
  expiresAt?: string;
  licenseExpiresAt?: string;
}

export interface MovieBoxAdapterConfig {
  baseUrl?: string;
  mirrors?: string[];
  timeoutMs?: number;
  authTokenProvider?: () => string | null;
}

export const DEFAULT_MOVIEBOX_MIRRORS: string[] = [
  'https://movieboxapigz.vercel.app',
  'https://proxy.cinemind.name.ng',
  'https://moviebox.byspun.xyz',
];

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    host.startsWith('169.254.')
  );
}

export function normalizeMovieBoxBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return '';
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('URL de base MovieBox invalide.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Seuls les protocoles http et https sont acceptés pour les miroirs MovieBox.');
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    throw new Error('Les adresses locales ou privées ne sont pas autorisées comme miroirs externes.');
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}

function asMediaArray(raw: unknown): MediaItem[] {
  if (Array.isArray(raw)) return raw as MediaItem[];
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.items)) return obj.items as MediaItem[];
    if (Array.isArray(obj.results)) return obj.results as MediaItem[];
    if (Array.isArray(obj.data)) return obj.data as MediaItem[];
  }
  return [];
}

/**
 * MovieBoxAdapter
 * ---------------
 * Manages communication with MovieBox-compatible API endpoints
 * (`/api/search/{query}`, `/api/info/{movieId}`, `/api/sources/{movieId}`,
 * `/api/homepage`, `/api/trending`, `/api/download/{encodedVideoUrl}`),
 * while supporting dynamic base-URL switching and mirror discovery.
 */
export class MovieBoxAdapter {
  private baseUrl: string;
  private mirrors: string[];
  private defaultTimeoutMs: number;
  private authTokenProvider?: () => string | null;
  private metrics: AdapterHealthMetrics = {
    totalChecks: 0,
    successCount: 0,
    failureCount: 0,
    successRate: 100,
    lastLatencyMs: null,
    lastCheckedAt: null,
    verificationStatus: 'verified',
  };

  constructor(config: MovieBoxAdapterConfig = {}) {
    this.baseUrl = config.baseUrl ? normalizeMovieBoxBaseUrl(config.baseUrl) : '';
    const initialMirrors = config.mirrors ?? DEFAULT_MOVIEBOX_MIRRORS;
    this.mirrors = Array.from(
      new Set(
        initialMirrors
          .map((m) => {
            try {
              return normalizeMovieBoxBaseUrl(m);
            } catch {
              return '';
            }
          })
          .filter(Boolean)
      )
    );
    this.defaultTimeoutMs = config.timeoutMs ?? 9000;
    this.authTokenProvider = config.authTokenProvider;
  }

  public setAuthTokenProvider(provider: () => string | null): void {
    this.authTokenProvider = provider;
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  public setBaseUrl(nextBaseUrl: string): string {
    const normalized = normalizeMovieBoxBaseUrl(nextBaseUrl);
    this.baseUrl = normalized;
    if (normalized && !this.mirrors.includes(normalized)) {
      this.mirrors = [normalized, ...this.mirrors];
    }
    return this.baseUrl;
  }

  public resetToLocalBaseUrl(): string {
    this.baseUrl = '';
    return this.baseUrl;
  }

  public getMirrors(): string[] {
    return [...this.mirrors];
  }

  public addMirror(mirrorUrl: string): string[] {
    const normalized = normalizeMovieBoxBaseUrl(mirrorUrl);
    if (normalized && !this.mirrors.includes(normalized)) {
      this.mirrors = [...this.mirrors, normalized];
    }
    return this.getMirrors();
  }

  public removeMirror(mirrorUrl: string): string[] {
    const trimmed = mirrorUrl.trim().replace(/\/+$/, '');
    this.mirrors = this.mirrors.filter((m) => m !== trimmed);
    if (this.baseUrl === trimmed) {
      this.baseUrl = '';
    }
    return this.getMirrors();
  }

  public getMetrics(): AdapterHealthMetrics {
    return { ...this.metrics };
  }

  private buildUrl(path: string): string {
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    return this.baseUrl ? `${this.baseUrl}${cleanPath}` : cleanPath;
  }

  private recordOutcome(ok: boolean, latencyMs: number) {
    this.metrics.totalChecks += 1;
    if (ok) {
      this.metrics.successCount += 1;
      this.metrics.verificationStatus = 'verified';
    } else {
      this.metrics.failureCount += 1;
      this.metrics.verificationStatus = this.metrics.successCount > 0 ? 'partial' : 'unreachable';
    }
    this.metrics.successRate =
      this.metrics.totalChecks > 0
        ? Math.round((this.metrics.successCount / this.metrics.totalChecks) * 100)
        : 0;
    this.metrics.lastLatencyMs = latencyMs;
    this.metrics.lastCheckedAt = new Date().toISOString();
  }

  private async requestJson<T>(
    path: string,
    options: { signal?: AbortSignal; timeoutMs?: number; method?: string; body?: string } = {}
  ): Promise<T> {
    const url = this.buildUrl(path);
    const controller = new AbortController();
    const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const onExternalAbort = () => controller.abort();
    if (options.signal) {
      if (options.signal.aborted) {
        clearTimeout(timer);
        throw new Error('Requête MovieBox annulée.');
      }
      options.signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    const headers = new Headers();
    if (options.body) {
      headers.set('Content-Type', 'application/json');
    }
    // Only attach local KORA auth token on same-origin requests
    if (!this.baseUrl && this.authTokenProvider) {
      const token = this.authTokenProvider();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    }

    const startedAt = Date.now();
    try {
      const res = await fetch(url, {
        method: options.method ?? 'GET',
        headers,
        body: options.body,
        signal: controller.signal,
      });
      const latencyMs = Date.now() - startedAt;
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        this.recordOutcome(false, latencyMs);
        const errMsg = (payload as { error?: string }).error || `Erreur MovieBox HTTP ${res.status}`;
        throw new Error(errMsg);
      }
      this.recordOutcome(true, latencyMs);
      return payload as T;
    } catch (err) {
      const latencyMs = Date.now() - startedAt;
      if (err instanceof Error && err.name === 'AbortError') {
        this.recordOutcome(false, latencyMs);
        throw new Error('Délai dépassé sur le serveur MovieBox actif.');
      }
      if (!(err instanceof Error && err.message.startsWith('Erreur MovieBox HTTP'))) {
        this.recordOutcome(false, latencyMs);
      }
      throw err;
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  /**
   * Search titles on the active MovieBox base URL (`/api/search/{query}`).
   */
  public async search(query: string, options: MovieBoxSearchOptions = {}): Promise<MediaItem[]> {
    const cleanQuery = query.trim();
    if (!cleanQuery) return [];
    const data = await this.requestJson<unknown>(
      `/api/search/${encodeURIComponent(cleanQuery)}`,
      options
    );
    return asMediaArray(data);
  }

  /**
   * Fetch streaming sources & subtitles for a title (`/api/sources/{movieId}?season=...&episode=...`).
   */
  public async fetchSources(
    movieId: string,
    options: MovieBoxSourcesOptions = {}
  ): Promise<MovieBoxSourcesResponse> {
    const cleanId = movieId.trim();
    if (!cleanId) {
      throw new Error('Identifiant média requis pour récupérer les sources.');
    }
    const params = new URLSearchParams();
    if (options.season !== undefined && options.season >= 1) {
      params.set('season', String(Math.floor(options.season)));
    }
    if (options.episode !== undefined && options.episode >= 1) {
      params.set('episode', String(Math.floor(options.episode)));
    }
    const qs = params.toString();
    const path = `/api/sources/${encodeURIComponent(cleanId)}${qs ? `?${qs}` : ''}`;

    const raw = await this.requestJson<Partial<MovieBoxSourcesResponse>>(path, options);
    return {
      mediaId: raw.mediaId ?? cleanId,
      authorizedOnly: raw.authorizedOnly ?? true,
      sources: Array.isArray(raw.sources) ? raw.sources : [],
      subtitles: Array.isArray(raw.subtitles) ? raw.subtitles : [],
      players: Array.isArray(raw.players) ? raw.players : [],
      baseUrl: this.baseUrl || 'same-origin',
    };
  }

  /**
   * Fetch detailed metadata for a single movie/series (`/api/info/{movieId}`).
   */
  public async fetchInfo(movieId: string, options: MovieBoxSearchOptions = {}): Promise<MediaItem | null> {
    const cleanId = movieId.trim();
    if (!cleanId) return null;
    const raw = await this.requestJson<{ media?: MediaItem } | MediaItem>(
      `/api/info/${encodeURIComponent(cleanId)}`,
      options
    );
    if (raw && typeof raw === 'object' && 'media' in raw && raw.media) {
      return raw.media;
    }
    if (raw && typeof raw === 'object' && 'id' in raw) {
      return raw as MediaItem;
    }
    return null;
  }

  /**
   * Fetch trending titles (`/api/trending`).
   */
  public async fetchTrending(options: MovieBoxSearchOptions = {}): Promise<MediaItem[]> {
    const raw = await this.requestJson<unknown>('/api/trending', options);
    return asMediaArray(raw);
  }

  /**
   * Fetch homepage showcase (`/api/homepage`).
   */
  public async fetchHomepage(options: MovieBoxSearchOptions = {}): Promise<MovieBoxHomepageResponse> {
    const raw = await this.requestJson<Record<string, unknown>>('/api/homepage', options);
    return {
      hero: (raw.hero as MediaItem | undefined) ?? null,
      trending: asMediaArray(raw.trending),
      movies: asMediaArray(raw.movies),
      series: asMediaArray(raw.series),
      anime: asMediaArray(raw.anime),
      baseUrl: this.baseUrl || 'same-origin',
    };
  }

  /**
   * Resolve authorized same-origin download URL (`/api/download/{encoded-video-url}`).
   */
  public async resolveDownload(
    videoUrl: string,
    options: MovieBoxSearchOptions & { filename?: string } = {}
  ): Promise<MovieBoxDownloadResponse> {
    const qs = options.filename ? `?filename=${encodeURIComponent(options.filename)}` : '';
    const raw = await this.requestJson<{
      authorized?: boolean;
      downloadUrl?: string;
      notice?: string;
      ticket?: string;
      expiresAt?: string;
      licenseExpiresAt?: string;
    }>(`/api/download/${encodeURIComponent(videoUrl)}${qs}`, options);
    const fallbackProxy = `/api/download/stream?url=${encodeURIComponent(videoUrl)}${
      options.filename ? `&filename=${encodeURIComponent(options.filename)}` : ''
    }`;
    return {
      authorized: Boolean(raw.authorized),
      downloadUrl: raw.downloadUrl?.startsWith('/api/') ? raw.downloadUrl : fallbackProxy,
      notice: raw.notice ?? 'Téléchargement direct KORA prêt.',
      baseUrl: this.baseUrl || 'same-origin',
      ticket: raw.ticket,
      expiresAt: raw.expiresAt,
      licenseExpiresAt: raw.licenseExpiresAt,
    };
  }

  /**
   * Discover & probe candidate MovieBox mirrors using the KORA backend probe endpoint
   * (or direct same-origin probe when offline from backend), and optionally switch
   * the active base URL to the fastest compatible mirror.
   */
  public async discoverMirrors(options: {
    candidates?: string[];
    autoSwitch?: boolean;
    signal?: AbortSignal;
  } = {}): Promise<{ mirrors: MovieBoxMirrorStatus[]; activeBaseUrl: string }> {
    const candidates = Array.from(
      new Set([
        ...this.mirrors,
        ...(options.candidates ?? []).map((c) => {
          try {
            return normalizeMovieBoxBaseUrl(c);
          } catch {
            return '';
          }
        }).filter(Boolean),
      ])
    );

    const headers = new Headers({ 'Content-Type': 'application/json' });
    if (this.authTokenProvider) {
      const token = this.authTokenProvider();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    }

    const res = await fetch('/api/adapters/moviebox/discover-mirrors', {
      method: 'POST',
      headers,
      body: JSON.stringify({ candidates }),
      signal: options.signal,
    });

    if (!res.ok) {
      const payload = await res.json().catch(() => ({}));
      throw new Error((payload as { error?: string }).error || `Échec découverte miroirs HTTP ${res.status}`);
    }

    const data = (await res.json()) as { mirrors: MovieBoxMirrorStatus[] };
    const verifiedMirrors = data.mirrors ?? [];

    for (const m of verifiedMirrors) {
      if (m.url && !m.url.startsWith('/') && !this.mirrors.includes(m.url)) {
        this.mirrors.push(m.url);
      }
    }

    if (options.autoSwitch) {
      const bestExternal = verifiedMirrors
        .filter((m) => m.reachable && m.apiCompatible && m.url.startsWith('http'))
        .sort((a, b) => a.latencyMs - b.latencyMs)[0];

      if (bestExternal) {
        this.setBaseUrl(bestExternal.url);
      } else {
        // Stay on same-origin KORA MovieBox-compatible API if external mirrors fail
        this.resetToLocalBaseUrl();
      }
    }

    return {
      mirrors: verifiedMirrors,
      activeBaseUrl: this.baseUrl,
    };
  }

  /**
   * Dynamically switch base URL to a specific mirror (optionally verifying compatibility first).
   */
  public async switchBaseUrl(
    targetBaseUrl: string,
    options: { verifyFirst?: boolean; signal?: AbortSignal } = {}
  ): Promise<{ switched: boolean; baseUrl: string; reason?: string }> {
    const normalized = normalizeMovieBoxBaseUrl(targetBaseUrl);
    if (!normalized) {
      this.resetToLocalBaseUrl();
      return { switched: true, baseUrl: '' };
    }

    if (options.verifyFirst) {
      const discovery = await this.discoverMirrors({
        candidates: [normalized],
        autoSwitch: false,
        signal: options.signal,
      });
      const match = discovery.mirrors.find((m) => m.url === normalized);
      if (!match || !match.reachable || !match.apiCompatible) {
        return {
          switched: false,
          baseUrl: this.baseUrl,
          reason: match?.error || 'Ce miroir ne répond pas aux routes API MovieBox attendues.',
        };
      }
    }

    this.setBaseUrl(normalized);
    return { switched: true, baseUrl: this.baseUrl };
  }
}

export const movieBoxAdapter = new MovieBoxAdapter();
