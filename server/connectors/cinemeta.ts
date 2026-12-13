import { validateExternalUrl } from '../security.js';
import { recordProviderOutcome } from './providerFailover.js';
import { searchInternetArchivePlayable } from './archiveDiscovery.js';
import { OPEN_CINEMA_CATALOG } from './publicCatalog.js';
import type { MediaCategory, MediaItem } from '../../src/types/kora.js';

const CINEMETA_BASE = 'https://v3-cinemeta.strem.io';
const cinemetaCache = new Map<string, { expires: number; items: MediaItem[] }>();
const cinemetaDetailCache = new Map<string, { expires: number; item: MediaItem }>();

interface CinemetaMetaRaw {
  id?: string;
  imdb_id?: string;
  type?: 'movie' | 'series';
  name?: string;
  poster?: string;
  background?: string;
  description?: string;
  releaseInfo?: string;
  year?: string | number;
  imdbRating?: string | number;
  runtime?: string;
  genres?: string[];
  cast?: string[];
  videos?: Array<{
    id?: string;
    title?: string;
    season?: number;
    episode?: number;
    overview?: string;
  }>;
}

function findOpenMatchByTitle(title: string): MediaItem | undefined {
  const norm = title.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!norm || norm.length < 4) return undefined;
  return OPEN_CINEMA_CATALOG.find((item) => {
    const a = item.title.toLowerCase().replace(/[^a-z0-9]/g, '');
    const b = (item.originalTitle || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    return a === norm || b === norm || (norm.length >= 7 && (a.includes(norm) || b.includes(norm)));
  });
}

function parseRuntimeMinutes(raw?: string): number {
  if (!raw) return 95;
  const m = raw.match(/\d+/);
  return m ? Math.max(20, Number(m[0])) : 95;
}

export async function fetchCinemetaCatalog(
  kind: 'movie' | 'series',
  limit = 16
): Promise<MediaItem[]> {
  const cacheKey = `cinemeta:${kind}:${limit}`;
  const hit = cinemetaCache.get(cacheKey);
  if (hit && hit.expires > Date.now()) {
    return hit.items;
  }

  const endpoint = `${CINEMETA_BASE}/catalog/${kind}/top.json`;
  const check = validateExternalUrl(endpoint);
  if (!check.ok) return [];

  const start = Date.now();
  const domain = kind === 'movie' ? 'movies' : 'series';

  try {
    const res = await fetch(check.url.toString(), {
      headers: { Accept: 'application/json', 'User-Agent': 'KORA-Cinemeta/1.0' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      recordProviderOutcome(domain, 'svc-stremio', { ok: false, latencyMs: Date.now() - start, error: `HTTP ${res.status}` });
      return [];
    }
    const json = (await res.json()) as { metas?: CinemetaMetaRaw[] };
    recordProviderOutcome(domain, 'svc-stremio', { ok: true, latencyMs: Date.now() - start });

    const category: MediaCategory = kind === 'movie' ? 'movies' : 'series';
    const items = (json.metas ?? [])
      .filter((m) => m.id && m.name && m.poster)
      .slice(0, limit)
      .map((m): MediaItem => {
        const title = m.name!.trim();
        const openMatch = findOpenMatchByTitle(title);
        const yearRaw = m.releaseInfo || (m.year ? String(m.year) : '—');
        const ratingNum = Number(m.imdbRating || 7.6);
        return {
          id: openMatch ? openMatch.id : `cinemeta:${kind}:${m.id}`,
          externalId: m.id!,
          sourceService: openMatch ? openMatch.sourceService : 'cinemeta',
          category,
          title,
          overview: m.description || `Fiche ${kind === 'movie' ? 'film' : 'série'} enrichie via Stremio Cinemeta.`,
          poster: m.poster!,
          backdrop: m.background || m.poster!,
          year: String(yearRaw).slice(0, 4),
          rating: Number.isFinite(ratingNum) && ratingNum > 0 ? Number(ratingNum.toFixed(1)) : 7.6,
          durationMinutes: parseRuntimeMinutes(m.runtime),
          genres: (m.genres ?? [kind === 'movie' ? 'Cinéma' : 'Série']).slice(0, 4),
          statusLabel: openMatch ? openMatch.statusLabel : 'Stremio Cinemeta · Fiche enrichie',
          authorizedPlayback: Boolean(openMatch),
          authorizedDownload: Boolean(openMatch),
          licenseName: openMatch ? openMatch.licenseName : 'Stremio Cinemeta API',
        };
      });

    if (items.length > 0) {
      cinemetaCache.set(cacheKey, { expires: Date.now() + 15 * 60 * 1000, items });
    }
    return items;
  } catch (err) {
    recordProviderOutcome(domain, 'svc-stremio', {
      ok: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : 'Erreur Cinemeta',
    });
    return [];
  }
}

export async function resolveCinemetaDetail(mediaId: string): Promise<MediaItem | null> {
  const match = mediaId.match(/^cinemeta:(movie|series):([a-zA-Z0-9_-]+)$/);
  if (!match) return null;
  const kind = match[1] as 'movie' | 'series';
  const extId = match[2];

  const cached = cinemetaDetailCache.get(mediaId);
  if (cached && cached.expires > Date.now()) {
    return cached.item;
  }

  const endpoint = `${CINEMETA_BASE}/meta/${kind}/${encodeURIComponent(extId)}.json`;
  const check = validateExternalUrl(endpoint);
  if (!check.ok) return null;

  try {
    const res = await fetch(check.url.toString(), {
      headers: { Accept: 'application/json', 'User-Agent': 'KORA-Cinemeta/1.0' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { meta?: CinemetaMetaRaw };
    const m = json.meta;
    if (!m || !m.name) return null;

    const category: MediaCategory = kind === 'movie' ? 'movies' : 'series';
    const openMatch = findOpenMatchByTitle(m.name);

    // Try matching playable open-licensed streams on Internet Archive (VF first, then original title)
    let matchedArchive: MediaItem | undefined = openMatch;
    if (!matchedArchive) {
      const iaCandidates = await searchInternetArchivePlayable(m.name, 2).catch(() => []);
      const normTitle = m.name.toLowerCase().replace(/[^a-z0-9]/g, '');
      matchedArchive = iaCandidates.find((ia) => {
        const normIa = ia.title.toLowerCase().replace(/[^a-z0-9]/g, '');
        return normTitle.length >= 5 && (normIa.includes(normTitle) || normTitle.includes(normIa));
      });
    }

    const videos = Array.isArray(m.videos) ? m.videos.filter((v) => (v.season ?? 1) > 0) : [];
    const episodes =
      videos.length > 0
        ? videos.slice(0, 24).map((v, idx) => ({
            number: v.episode ?? idx + 1,
            season: v.season ?? 1,
            title: v.title || `Épisode ${String(v.episode ?? idx + 1).padStart(2, '0')}`,
            overview: v.overview,
            durationMinutes: 45,
          }))
        : undefined;

    const ratingNum = Number(m.imdbRating || 7.6);
    const item: MediaItem = {
      id: matchedArchive ? matchedArchive.id : mediaId,
      externalId: matchedArchive ? matchedArchive.externalId : extId,
      sourceService: matchedArchive ? matchedArchive.sourceService : 'cinemeta',
      category,
      title: m.name,
      overview: m.description || `Fiche ${kind === 'movie' ? 'film' : 'série'} via Stremio Cinemeta.`,
      poster: m.poster || '',
      backdrop: m.background || m.poster || '',
      year: String(m.releaseInfo || m.year || '—').slice(0, 4),
      rating: Number.isFinite(ratingNum) && ratingNum > 0 ? Number(ratingNum.toFixed(1)) : 7.6,
      durationMinutes: parseRuntimeMinutes(m.runtime),
      genres: (m.genres ?? [kind === 'movie' ? 'Cinéma' : 'Série']).slice(0, 4),
      episodesCount: episodes?.length,
      seasonsCount: episodes ? Math.max(...episodes.map((e) => e.season), 1) : 1,
      statusLabel: matchedArchive ? matchedArchive.statusLabel : 'Stremio Cinemeta',
      authorizedPlayback: Boolean(matchedArchive),
      authorizedDownload: Boolean(matchedArchive),
      licenseName: matchedArchive ? matchedArchive.licenseName : 'Stremio Cinemeta API',
      cast: (m.cast ?? []).slice(0, 6).map((name) => ({ name, role: 'Distribution' })),
      episodes,
    };

    cinemetaDetailCache.set(mediaId, { expires: Date.now() + 15 * 60 * 1000, item });
    return item;
  } catch {
    return null;
  }
}
