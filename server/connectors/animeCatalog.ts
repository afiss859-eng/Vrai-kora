import { searchInternetArchivePlayable } from './archiveDiscovery.js';
import { searchWikimediaCatalog } from './openVideoProviders.js';
import { recordProviderOutcome } from './providerFailover.js';
import { OPEN_CINEMA_CATALOG } from './publicCatalog.js';
import { searchTmdb, fetchTmdbByCategory } from './tmdb.js';
import { safeText } from '../security.js';
import type { MediaItem } from '../../src/types/kora.js';

const ANILIST_GRAPHQL = 'https://graphql.anilist.co';
const KITSU_API = 'https://kitsu.io/api/edge';
const JIKAN_API = 'https://api.jikan.moe/v4';

const cache = new Map<string, { expires: number; items: MediaItem[] }>();

function stripHtml(text: string): string {
  return text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

async function findOpenPlayableMatchWithVf(title: string): Promise<MediaItem | null> {
  const norm = title.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!norm || norm.length < 3) return null;

  const [iaVf, iaBase, wmc] = await Promise.all([
    searchInternetArchivePlayable(`${title} VF`, 2).catch(() => []),
    searchInternetArchivePlayable(title, 2).catch(() => []),
    searchWikimediaCatalog(title, 2).catch(() => []),
  ]);

  const candidates = [...iaVf, ...iaBase, ...wmc];
  const prefix = title.toLowerCase().slice(0, Math.min(8, title.length)).trim();
  const matched = candidates.find((c) => {
    const cNorm = c.title.toLowerCase().replace(/[^a-z0-9]/g, '');
    return cNorm.includes(norm) || norm.includes(cNorm) || (prefix.length >= 4 && c.title.toLowerCase().includes(prefix));
  });
  return matched ?? null;
}

function findMatchingDirectPlayableId(title: string): string | null {
  const norm = title.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!norm) return null;
  const hit = OPEN_CINEMA_CATALOG.find((item) => {
    const a = item.title.toLowerCase().replace(/[^a-z0-9]/g, '');
    const b = (item.originalTitle || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    return (a && (a.includes(norm) || norm.includes(a))) || (b && (b.includes(norm) || norm.includes(b)));
  });
  return hit?.id ?? null;
}

export async function fetchAniListAnime(
  query = '',
  perPage = 16,
  options: { page?: number; genre?: string } = {}
): Promise<MediaItem[]> {
  const page = Math.max(1, options.page ?? 1);
  const genre = options.genre && options.genre !== 'Tous' ? options.genre : undefined;

  const gql = `
    query ($search: String, $perPage: Int, $page: Int, $genre: String) {
      Page(page: $page, perPage: $perPage) {
        media(search: $search, type: ANIME, isAdult: false, genre: $genre, sort: POPULARITY_DESC) {
          id
          title { romaji english native }
          description(asHtml: false)
          coverImage { extraLarge large }
          bannerImage
          seasonYear
          averageScore
          episodes
          duration
          genres
          status
        }
      }
    }
  `;

  const start = Date.now();
  try {
    const res = await fetch(ANILIST_GRAPHQL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': 'KORA-AniList/2.0',
      },
      body: JSON.stringify({
        query: gql,
        variables: {
          search: query.trim() || undefined,
          perPage,
          page,
          genre,
        },
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      recordProviderOutcome('anime', 'svc-anilist', { ok: false, latencyMs: Date.now() - start, error: `HTTP ${res.status}` });
      return [];
    }
    recordProviderOutcome('anime', 'svc-anilist', { ok: true, latencyMs: Date.now() - start });
    const json = (await res.json()) as {
      data?: {
        Page?: {
          media?: Array<{
            id: number;
            title?: { romaji?: string; english?: string; native?: string };
            description?: string;
            coverImage?: { extraLarge?: string; large?: string };
            bannerImage?: string;
            seasonYear?: number;
            averageScore?: number;
            episodes?: number;
            duration?: number;
            genres?: string[];
            status?: string;
          }>;
        };
      };
    };

    return (json.data?.Page?.media ?? []).map((m): MediaItem => {
      const displayTitle = m.title?.english || m.title?.romaji || m.title?.native || 'Anime';
      const playableId = findMatchingDirectPlayableId(displayTitle);
      return {
        id: playableId ?? `anilist:${m.id}`,
        externalId: String(m.id),
        sourceService: 'anilist',
        category: 'anime',
        title: displayTitle,
        originalTitle: m.title?.romaji || m.title?.native,
        overview: stripHtml(m.description || 'Fiche anime connectée via AniList GraphQL.'),
        poster: m.coverImage?.extraLarge || m.coverImage?.large || '',
        backdrop: m.bannerImage || m.coverImage?.extraLarge || '',
        year: m.seasonYear ? String(m.seasonYear) : '—',
        rating: m.averageScore ? Number((m.averageScore / 10).toFixed(1)) : 8.0,
        durationMinutes: m.duration ?? 24,
        episodesCount: m.episodes ?? undefined,
        seasonsCount: 1,
        genres: (m.genres ?? ['Anime']).slice(0, 4),
        statusLabel: playableId ? 'Lecture & Téléchargement Direct KORA' : 'Catalogue AniList · Fiche & Épisodes',
        authorizedPlayback: Boolean(playableId),
        authorizedDownload: Boolean(playableId),
        licenseName: 'AniList GraphQL API',
      };
    });
  } catch (err) {
    recordProviderOutcome('anime', 'svc-anilist', {
      ok: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : 'Erreur AniList',
    });
    return [];
  }
}

export async function fetchKitsuAnime(
  query = '',
  limit = 14,
  options: { page?: number; genre?: string } = {}
): Promise<MediaItem[]> {
  const page = Math.max(1, options.page ?? 1);
  const offset = (page - 1) * limit;
  const params = new URLSearchParams();
  params.set('page[limit]', String(limit));
  params.set('page[offset]', String(offset));
  if (query.trim()) {
    params.set('filter[text]', query.trim());
  } else {
    params.set('sort', '-userCount');
  }
  if (options.genre && options.genre !== 'Tous') {
    params.set('filter[categories]', options.genre.toLowerCase());
  }

  const kitsuStart = Date.now();
  try {
    const res = await fetch(`${KITSU_API}/anime?${params.toString()}`, {
      headers: {
        Accept: 'application/vnd.api+json',
        'User-Agent': 'KORA-Kitsu/2.0',
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      recordProviderOutcome('anime', 'svc-kitsu', { ok: false, latencyMs: Date.now() - kitsuStart, error: `HTTP ${res.status}` });
      return [];
    }
    recordProviderOutcome('anime', 'svc-kitsu', { ok: true, latencyMs: Date.now() - kitsuStart });
    const json = (await res.json()) as {
      data?: Array<{
        id: string;
        attributes?: {
          canonicalTitle?: string;
          synopsis?: string;
          averageRating?: string;
          startDate?: string;
          episodeCount?: number;
          episodeLength?: number;
          posterImage?: { large?: string; medium?: string; original?: string };
          coverImage?: { large?: string; original?: string };
          nsfw?: boolean;
        };
      }>;
    };

    return (json.data ?? [])
      .filter((item) => !item.attributes?.nsfw)
      .map((item): MediaItem => {
        const attrs = item.attributes ?? {};
        const title = attrs.canonicalTitle || 'Anime Kitsu';
        const playableId = findMatchingDirectPlayableId(title);
        const rawRating = Number(attrs.averageRating || 0);
        return {
          id: playableId ?? `kitsu:${item.id}`,
          externalId: item.id,
          sourceService: 'kitsu',
          category: 'anime',
          title,
          overview: stripHtml(attrs.synopsis || 'Fiche anime connectée via Kitsu JSON:API.'),
          poster: attrs.posterImage?.large || attrs.posterImage?.medium || attrs.posterImage?.original || '',
          backdrop: attrs.coverImage?.large || attrs.coverImage?.original || attrs.posterImage?.large || '',
          year: attrs.startDate ? attrs.startDate.slice(0, 4) : '—',
          rating: rawRating > 0 ? Number((rawRating / 10).toFixed(1)) : 7.8,
          durationMinutes: attrs.episodeLength ?? 24,
          episodesCount: attrs.episodeCount ?? undefined,
          seasonsCount: 1,
          genres: ['Anime', 'Kitsu'],
          statusLabel: playableId ? 'Lecture & Téléchargement Direct KORA' : 'Catalogue Kitsu · Fiche & Épisodes',
          authorizedPlayback: Boolean(playableId),
          authorizedDownload: Boolean(playableId),
          licenseName: 'Kitsu JSON:API',
        };
      });
  } catch (err) {
    recordProviderOutcome('anime', 'svc-kitsu', {
      ok: false,
      latencyMs: Date.now() - kitsuStart,
      error: err instanceof Error ? err.message : 'Erreur Kitsu',
    });
    return [];
  }
}

export async function fetchJikanAnime(
  query = '',
  limit = 12,
  options: { page?: number } = {}
): Promise<MediaItem[]> {
  const page = Math.max(1, options.page ?? 1);
  const endpoint = query.trim()
    ? `${JIKAN_API}/anime?q=${encodeURIComponent(query.trim())}&limit=${limit}&page=${page}&sfw=true`
    : `${JIKAN_API}/top/anime?limit=${limit}&page=${page}&sfw=true`;

  const jikanStart = Date.now();
  try {
    const res = await fetch(endpoint, {
      headers: { Accept: 'application/json', 'User-Agent': 'KORA-Jikan/2.0' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) {
      recordProviderOutcome('anime', 'svc-jikan', { ok: false, latencyMs: Date.now() - jikanStart, error: `HTTP ${res.status}` });
      return [];
    }
    recordProviderOutcome('anime', 'svc-jikan', { ok: true, latencyMs: Date.now() - jikanStart });
    const json = (await res.json()) as {
      data?: Array<{
        mal_id: number;
        title?: string;
        title_english?: string;
        synopsis?: string;
        year?: number;
        score?: number;
        episodes?: number;
        images?: { jpg?: { large_image_url?: string; image_url?: string } };
        genres?: Array<{ name: string }>;
      }>;
    };

    return (json.data ?? []).map((m): MediaItem => {
      const title = m.title_english || m.title || 'Anime MAL';
      const playableId = findMatchingDirectPlayableId(title);
      return {
        id: playableId ?? `jikan:${m.mal_id}`,
        externalId: String(m.mal_id),
        sourceService: 'jikan',
        category: 'anime',
        title,
        overview: stripHtml(m.synopsis || 'Fiche MyAnimeList connectée via Jikan v4.'),
        poster: m.images?.jpg?.large_image_url || m.images?.jpg?.image_url || '',
        backdrop: m.images?.jpg?.large_image_url || '',
        year: m.year ? String(m.year) : '—',
        rating: m.score ? Number(m.score.toFixed(1)) : 8.0,
        episodesCount: m.episodes ?? undefined,
        seasonsCount: 1,
        genres: (m.genres ?? []).map((g) => g.name).slice(0, 4),
        statusLabel: playableId ? 'Lecture & Téléchargement Direct KORA' : 'Index MyAnimeList (Jikan)',
        authorizedPlayback: Boolean(playableId),
        authorizedDownload: Boolean(playableId),
        licenseName: 'Jikan MAL API v4',
      };
    });
  } catch (err) {
    recordProviderOutcome('anime', 'svc-jikan', {
      ok: false,
      latencyMs: Date.now() - jikanStart,
      error: err instanceof Error ? err.message : 'Erreur Jikan',
    });
    return [];
  }
}

export async function fetchUnifiedDiscoveryCatalog(options: {
  query?: string;
  type?: 'all' | 'anime' | 'movies' | 'series';
  page?: number;
  genre?: string;
  perPage?: number;
}): Promise<MediaItem[]> {
  const query = safeText(options.query ?? '', 100);
  const type = options.type ?? 'all';
  const page = Math.max(1, options.page ?? 1);
  const genre = safeText(options.genre ?? '', 40);
  const perPage = Math.min(48, Math.max(12, options.perPage ?? 24));

  const cacheKey = `${type}::${page}::${perPage}::${genre.toLowerCase()}::${query.toLowerCase()}`;
  const hit = cache.get(cacheKey);
  if (hit && hit.expires > Date.now()) {
    return hit.items;
  }

  const perProvider = Math.min(25, Math.max(12, Math.ceil(perPage * 0.65)));
  const tasks: Array<Promise<MediaItem[]>> = [];
  if (type === 'all' || type === 'anime') {
    tasks.push(fetchAniListAnime(query, perProvider, { page, genre: genre || undefined }));
    tasks.push(fetchKitsuAnime(query, Math.min(20, perProvider), { page, genre: genre || undefined }));
    tasks.push(fetchJikanAnime(query, Math.min(18, perProvider), { page }));
  }
  if (query && (type === 'all' || type === 'movies' || type === 'series')) {
    tasks.push(searchTmdb(query));
  } else if (!query && (type === 'movies' || type === 'series')) {
    tasks.push(fetchTmdbByCategory(type));
  }

  const chunks = await Promise.all(tasks);
  const combined = chunks.flat();

  const seen = new Set<string>();
  const deduped: MediaItem[] = [];
  for (const item of combined) {
    const key = `${item.category}:${item.title.toLowerCase().trim()}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(item);
    }
  }

  deduped.sort((a, b) => Number(b.authorizedPlayback) - Number(a.authorizedPlayback));

  cache.set(cacheKey, { expires: Date.now() + 5 * 60 * 1000, items: deduped });
  return deduped;
}

export async function resolveDiscoveryDetailById(mediaId: string): Promise<MediaItem | null> {
  if (mediaId.startsWith('anilist:')) {
    const numId = Number(mediaId.slice('anilist:'.length));
    if (!Number.isFinite(numId)) return null;
    try {
      const res = await fetch(ANILIST_GRAPHQL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          query: `query ($id: Int) { Media(id: $id, type: ANIME) { id title { romaji english native } description(asHtml: false) coverImage { extraLarge } bannerImage seasonYear averageScore episodes duration genres streamingEpisodes { title } } }`,
          variables: { id: numId },
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        data?: {
          Media?: {
            id: number;
            title?: { romaji?: string; english?: string; native?: string };
            description?: string;
            coverImage?: { extraLarge?: string };
            bannerImage?: string;
            seasonYear?: number;
            averageScore?: number;
            episodes?: number;
            duration?: number;
            genres?: string[];
            streamingEpisodes?: Array<{ title?: string }>;
          };
        };
      };
      const m = json.data?.Media;
      if (!m) return null;
      const title = m.title?.english || m.title?.romaji || m.title?.native || 'Anime';
      const streamingEps = m.streamingEpisodes ?? [];
      const totalEps = m.episodes ?? (streamingEps.length || 12);
      const episodes = Array.from({ length: Math.min(24, totalEps) }, (_, idx) => ({
        number: idx + 1,
        season: 1,
        title: streamingEps[idx]?.title || `Épisode ${String(idx + 1).padStart(2, '0')}`,
        durationMinutes: m.duration ?? 24,
      }));

      // Cross-check if an open-licensed Internet Archive or Wikimedia version exists (VF priority)
      const matchedPlayable = await findOpenPlayableMatchWithVf(title);

      return {
        id: matchedPlayable ? matchedPlayable.id : mediaId,
        externalId: matchedPlayable ? matchedPlayable.externalId : String(m.id),
        sourceService: matchedPlayable ? 'open_cinema' : 'anilist',
        category: 'anime',
        title,
        originalTitle: m.title?.romaji,
        overview: stripHtml(m.description || ''),
        poster: m.coverImage?.extraLarge || '',
        backdrop: m.bannerImage || m.coverImage?.extraLarge || '',
        year: m.seasonYear ? String(m.seasonYear) : '—',
        rating: m.averageScore ? Number((m.averageScore / 10).toFixed(1)) : 8.0,
        durationMinutes: m.duration ?? 24,
        episodesCount: totalEps,
        seasonsCount: 1,
        genres: (m.genres ?? ['Anime']).slice(0, 4),
        authorizedPlayback: Boolean(matchedPlayable),
        authorizedDownload: Boolean(matchedPlayable),
        licenseName: matchedPlayable ? matchedPlayable.licenseName : 'AniList GraphQL API',
        episodes,
      };
    } catch {
      return null;
    }
  }

  if (mediaId.startsWith('kitsu:')) {
    const kitsuId = mediaId.slice('kitsu:'.length);
    if (!/^\d+$/.test(kitsuId)) return null;
    try {
      const [detailRes, epsRes] = await Promise.all([
        fetch(`${KITSU_API}/anime/${kitsuId}`, {
          headers: { Accept: 'application/vnd.api+json' },
          signal: AbortSignal.timeout(5000),
        }),
        fetch(`${KITSU_API}/anime/${kitsuId}/episodes?page[limit]=20`, {
          headers: { Accept: 'application/vnd.api+json' },
          signal: AbortSignal.timeout(4500),
        }).catch(() => null),
      ]);
      if (!detailRes.ok) return null;
      const json = (await detailRes.json()) as {
        data?: {
          id: string;
          attributes?: {
            canonicalTitle?: string;
            synopsis?: string;
            averageRating?: string;
            startDate?: string;
            episodeCount?: number;
            episodeLength?: number;
            posterImage?: { large?: string };
            coverImage?: { large?: string };
          };
        };
      };
      const attrs = json.data?.attributes;
      if (!attrs) return null;

      let episodes: MediaItem['episodes'];
      if (epsRes?.ok) {
        const epsJson = (await epsRes.json()) as {
          data?: Array<{
            attributes?: { number?: number; canonicalTitle?: string; length?: number };
          }>;
        };
        episodes = (epsJson.data ?? []).map((ep, idx) => ({
          number: ep.attributes?.number ?? idx + 1,
          season: 1,
          title: ep.attributes?.canonicalTitle || `Épisode ${String(idx + 1).padStart(2, '0')}`,
          durationMinutes: ep.attributes?.length ?? attrs.episodeLength ?? 24,
        }));
      }

      const kitsuTitle = attrs.canonicalTitle || 'Anime Kitsu';
      const matchedPlayable = await findOpenPlayableMatchWithVf(kitsuTitle);
      const rawRating = Number(attrs.averageRating || 0);
      return {
        id: matchedPlayable ? matchedPlayable.id : mediaId,
        externalId: matchedPlayable ? matchedPlayable.externalId : kitsuId,
        sourceService: matchedPlayable ? 'open_cinema' : 'kitsu',
        category: 'anime',
        title: kitsuTitle,
        overview: stripHtml(attrs.synopsis || ''),
        poster: attrs.posterImage?.large || '',
        backdrop: attrs.coverImage?.large || attrs.posterImage?.large || '',
        year: attrs.startDate ? attrs.startDate.slice(0, 4) : '—',
        rating: rawRating > 0 ? Number((rawRating / 10).toFixed(1)) : 7.8,
        durationMinutes: attrs.episodeLength ?? 24,
        episodesCount: attrs.episodeCount ?? episodes?.length,
        seasonsCount: 1,
        genres: ['Anime', 'Kitsu'],
        authorizedPlayback: Boolean(matchedPlayable),
        authorizedDownload: Boolean(matchedPlayable),
        licenseName: matchedPlayable ? matchedPlayable.licenseName : 'Kitsu JSON:API',
        episodes,
      };
    } catch {
      return null;
    }
  }

  if (mediaId.startsWith('jikan:')) {
    const malId = mediaId.slice('jikan:'.length);
    if (!/^\d+$/.test(malId)) return null;
    try {
      const [detailRes, epsRes] = await Promise.all([
        fetch(`${JIKAN_API}/anime/${malId}`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(4500),
        }),
        fetch(`${JIKAN_API}/anime/${malId}/episodes`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(4000),
        }).catch(() => null),
      ]);
      if (!detailRes.ok) return null;
      const json = (await detailRes.json()) as {
        data?: {
          mal_id: number;
          title?: string;
          title_english?: string;
          synopsis?: string;
          year?: number;
          score?: number;
          episodes?: number;
          images?: { jpg?: { large_image_url?: string } };
          genres?: Array<{ name: string }>;
        };
      };
      const m = json.data;
      if (!m) return null;

      let episodes: MediaItem['episodes'];
      if (epsRes?.ok) {
        const epsJson = (await epsRes.json()) as {
          data?: Array<{ mal_id?: number; title?: string }>;
        };
        episodes = (epsJson.data ?? []).slice(0, 24).map((ep, idx) => ({
          number: ep.mal_id ?? idx + 1,
          season: 1,
          title: ep.title || `Épisode ${String(idx + 1).padStart(2, '0')}`,
          durationMinutes: 24,
        }));
      }

      const jikanTitle = m.title_english || m.title || 'Anime';
      const matchedPlayable = await findOpenPlayableMatchWithVf(jikanTitle);
      return {
        id: matchedPlayable ? matchedPlayable.id : mediaId,
        externalId: matchedPlayable ? matchedPlayable.externalId : String(m.mal_id),
        sourceService: matchedPlayable ? 'open_cinema' : 'jikan',
        category: 'anime',
        title: jikanTitle,
        overview: stripHtml(m.synopsis || ''),
        poster: m.images?.jpg?.large_image_url || '',
        backdrop: m.images?.jpg?.large_image_url || '',
        year: m.year ? String(m.year) : '—',
        rating: m.score ? Number(m.score.toFixed(1)) : 8.0,
        episodesCount: m.episodes ?? episodes?.length,
        seasonsCount: 1,
        genres: (m.genres ?? []).map((g) => g.name).slice(0, 4),
        authorizedPlayback: Boolean(matchedPlayable),
        authorizedDownload: Boolean(matchedPlayable),
        licenseName: matchedPlayable ? matchedPlayable.licenseName : 'Jikan MAL API v4',
        episodes,
      };
    } catch {
      return null;
    }
  }

  return null;
}
