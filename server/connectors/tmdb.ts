import { getEffectiveApiKey } from '../db.js';
import type { MediaCategory, MediaItem } from '../../src/types/kora.js';

const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMG = 'https://image.tmdb.org/t/p';

const GENRE_MAP: Record<number, string> = {
  28: 'Action',
  12: 'Aventure',
  16: 'Animation',
  35: 'Comédie',
  80: 'Crime',
  99: 'Documentaire',
  18: 'Drame',
  10751: 'Famille',
  14: 'Fantastique',
  36: 'Histoire',
  27: 'Horreur',
  10402: 'Musique',
  9648: 'Mystère',
  10749: 'Romance',
  878: 'Science-Fiction',
  10770: 'Téléfilm',
  53: 'Thriller',
  10752: 'Guerre',
  37: 'Western',
  10759: 'Action & Aventure',
  10762: 'Enfants',
  10763: 'Actualités',
  10764: 'Téléréalité',
  10765: 'Sci-Fi & Fantastique',
  10766: 'Feuilleton',
  10767: 'Talk',
  10768: 'Guerre & Politique',
};

const cache = new Map<string, { expires: number; data: unknown }>();

async function tmdbFetch<T>(endpoint: string, params: Record<string, string> = {}): Promise<T | null> {
  const apiKey = getEffectiveApiKey('TMDB_API_KEY');
  if (!apiKey) return null;

  const url = new URL(`${TMDB_BASE}${endpoint}`);
  url.searchParams.set('language', 'fr-FR');
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }

  const isBearer = apiKey.length > 40 || apiKey.startsWith('eyJ');
  if (!isBearer) {
    url.searchParams.set('api_key', apiKey);
  }

  const cacheKey = url.toString();
  const hit = cache.get(cacheKey);
  if (hit && hit.expires > Date.now()) {
    return hit.data as T;
  }

  try {
    const res = await fetch(url.toString(), {
      headers: isBearer
        ? { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' }
        : { Accept: 'application/json' },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as T;
    cache.set(cacheKey, { expires: Date.now() + 10 * 60 * 1000, data: json });
    return json;
  } catch {
    return null;
  }
}

interface TmdbRawItem {
  id: number;
  media_type?: string;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  genre_ids?: number[];
  genres?: Array<{ id: number; name: string }>;
  original_language?: string;
  runtime?: number;
  episode_run_time?: number[];
  number_of_episodes?: number;
  number_of_seasons?: number;
  status?: string;
  credits?: {
    cast?: Array<{ name: string; character: string; profile_path?: string | null }>;
  };
}

function mapTmdbItem(raw: TmdbRawItem, forcedCategory?: MediaCategory): MediaItem {
  const isTv = forcedCategory === 'series' || raw.media_type === 'tv' || (!!raw.name && !raw.title);
  const genreNames = raw.genres
    ? raw.genres.map((g) => g.name)
    : (raw.genre_ids ?? []).map((id) => GENRE_MAP[id]).filter(Boolean);

  const isAnime =
    forcedCategory === 'anime' ||
    ((raw.genre_ids?.includes(16) || genreNames.includes('Animation')) && raw.original_language === 'ja');

  const category: MediaCategory = forcedCategory ?? (isAnime ? 'anime' : isTv ? 'series' : 'movies');
  const prefix = isTv ? 'tv' : 'movie';
  const releaseDate = raw.release_date ?? raw.first_air_date ?? '';

  return {
    id: `tmdb:${prefix}:${raw.id}`,
    externalId: String(raw.id),
    sourceService: 'tmdb',
    category,
    title: raw.title ?? raw.name ?? 'Sans titre',
    originalTitle: raw.original_title ?? raw.original_name,
    overview: raw.overview || 'Résumé non disponible pour ce titre sur TMDB.',
    poster: raw.poster_path ? `${TMDB_IMG}/w500${raw.poster_path}` : '',
    backdrop: raw.backdrop_path
      ? `${TMDB_IMG}/w1280${raw.backdrop_path}`
      : raw.poster_path
        ? `${TMDB_IMG}/w780${raw.poster_path}`
        : '',
    year: releaseDate ? releaseDate.slice(0, 4) : '—',
    rating: Number((raw.vote_average ?? 0).toFixed(1)),
    durationMinutes: raw.runtime ?? raw.episode_run_time?.[0],
    genres: genreNames.length > 0 ? genreNames.slice(0, 4) : [category === 'anime' ? 'Anime' : isTv ? 'Série' : 'Cinéma'],
    episodesCount: raw.number_of_episodes,
    seasonsCount: raw.number_of_seasons,
    statusLabel: raw.status,
    authorizedPlayback: false,
    authorizedDownload: false,
    licenseName: 'TMDB Official Metadata',
    cast: (raw.credits?.cast ?? []).slice(0, 8).map((c) => ({
      name: c.name,
      role: c.character || 'Interprète',
      profile: c.profile_path ? `${TMDB_IMG}/w185${c.profile_path}` : undefined,
    })),
  };
}

export async function fetchTmdbTrending(): Promise<MediaItem[]> {
  const data = await tmdbFetch<{ results: TmdbRawItem[] }>('/trending/all/week');
  if (!data?.results) return [];
  return data.results
    .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
    .slice(0, 18)
    .map((r) => mapTmdbItem(r));
}

export async function fetchTmdbByCategory(category: MediaCategory): Promise<MediaItem[]> {
  if (category === 'movies') {
    const data = await tmdbFetch<{ results: TmdbRawItem[] }>('/movie/popular');
    return (data?.results ?? []).slice(0, 20).map((r) => mapTmdbItem(r, 'movies'));
  }
  if (category === 'series') {
    const data = await tmdbFetch<{ results: TmdbRawItem[] }>('/tv/popular');
    return (data?.results ?? []).slice(0, 20).map((r) => mapTmdbItem(r, 'series'));
  }
  if (category === 'anime') {
    const data = await tmdbFetch<{ results: TmdbRawItem[] }>('/discover/tv', {
      with_genres: '16',
      with_original_language: 'ja',
      sort_by: 'popularity.desc',
    });
    return (data?.results ?? []).slice(0, 20).map((r) => mapTmdbItem(r, 'anime'));
  }
  return [];
}

export async function searchTmdb(query: string): Promise<MediaItem[]> {
  const data = await tmdbFetch<{ results: TmdbRawItem[] }>('/search/multi', {
    query,
    include_adult: 'false',
  });
  if (!data?.results) return [];
  return data.results
    .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
    .slice(0, 16)
    .map((r) => mapTmdbItem(r));
}

export async function fetchTmdbDetail(id: string): Promise<MediaItem | null> {
  const match = /^tmdb:(movie|tv):(\d+)$/.exec(id);
  if (!match) return null;
  const [, kind, tmdbId] = match;
  const raw = await tmdbFetch<TmdbRawItem>(`/${kind}/${tmdbId}`, {
    append_to_response: 'credits',
  });
  if (!raw) return null;
  return mapTmdbItem({ ...raw, media_type: kind });
}

export async function fetchTmdbRecommendations(id: string): Promise<MediaItem[]> {
  const match = /^tmdb:(movie|tv):(\d+)$/.exec(id);
  if (!match) return [];
  const [, kind, tmdbId] = match;
  const data = await tmdbFetch<{ results: TmdbRawItem[] }>(`/${kind}/${tmdbId}/recommendations`);
  return (data?.results ?? []).slice(0, 10).map((r) => mapTmdbItem({ ...r, media_type: kind }));
}
