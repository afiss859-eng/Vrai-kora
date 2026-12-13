import { safeText, validateExternalUrl } from '../security.js';
import { recordProviderOutcome } from './providerFailover.js';
import type { MangaChapter, MangaItem, MangaPagesPayload } from '../../src/types/kora.js';

const MANGADEX_API = 'https://api.mangadex.org';
const MANGADEX_UPLOADS = 'https://uploads.mangadex.org';

const listCache = new Map<string, { expires: number; items: MangaItem[] }>();
let cachedTagMap: { expires: number; map: Map<string, string> } | null = null;

interface MangaDexMangaRaw {
  id: string;
  attributes?: {
    title?: Record<string, string>;
    altTitles?: Array<Record<string, string>>;
    description?: Record<string, string>;
    year?: number | null;
    status?: string;
    contentRating?: string;
    availableTranslatedLanguages?: string[];
    tags?: Array<{ attributes?: { name?: Record<string, string> } }>;
  };
  relationships?: Array<{
    type: string;
    attributes?: { fileName?: string };
  }>;
}

function pickLocalizedText(map: Record<string, string> | undefined, fallback = ''): string {
  if (!map) return fallback;
  return map.fr || map.en || map['ja-ro'] || map.ja || Object.values(map)[0] || fallback;
}

export function buildMangaImageProxyUrl(rawImageUrl: string): string {
  if (!rawImageUrl) return '';
  return `/api/manga/image?url=${encodeURIComponent(rawImageUrl)}`;
}

export function isAllowedMangaImageHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === 'uploads.mangadex.org' ||
    lower === 'mangadex.org' ||
    lower.endsWith('.mangadex.org') ||
    lower.endsWith('.mangadex.network')
  );
}

async function getMangaDexTagMap(): Promise<Map<string, string>> {
  if (cachedTagMap && cachedTagMap.expires > Date.now()) {
    return cachedTagMap.map;
  }
  const map = new Map<string, string>();
  try {
    const res = await fetch(`${MANGADEX_API}/manga/tag`, {
      headers: { 'User-Agent': 'KORA-MangaConnector/2.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        data?: Array<{ id: string; attributes?: { name?: Record<string, string> } }>;
      };
      for (const t of json.data ?? []) {
        const en = t.attributes?.name?.en?.toLowerCase();
        const fr = t.attributes?.name?.fr?.toLowerCase();
        if (en) map.set(en, t.id);
        if (fr) map.set(fr, t.id);
      }
      cachedTagMap = { expires: Date.now() + 60 * 60 * 1000, map };
    }
  } catch {
    // Ignore tag map lookup errors
  }
  return map;
}

function mapMangaDexItem(raw: MangaDexMangaRaw): MangaItem {
  const attrs = raw.attributes ?? {};
  const title = pickLocalizedText(attrs.title, 'Manga sans titre');
  const alt = attrs.altTitles?.map((m) => pickLocalizedText(m, '')).find(Boolean);
  const desc = pickLocalizedText(
    attrs.description,
    'Fiche manga connectée via l’API officielle MangaDex.'
  );
  const coverRel = raw.relationships?.find((r) => r.type === 'cover_art');
  const fileName = coverRel?.attributes?.fileName;
  const rawCover = fileName ? `${MANGADEX_UPLOADS}/covers/${raw.id}/${fileName}.512.jpg` : '';
  const tags = (attrs.tags ?? [])
    .map((t) => pickLocalizedText(t.attributes?.name, ''))
    .filter(Boolean)
    .slice(0, 4);

  const languages = attrs.availableTranslatedLanguages ?? [];
  const sortedLanguages = [...languages].sort((a, b) => {
    const aFr = a.toLowerCase().startsWith('fr') ? 0 : 1;
    const bFr = b.toLowerCase().startsWith('fr') ? 0 : 1;
    return aFr - bFr;
  });

  return {
    id: raw.id,
    source: 'mangadex',
    title,
    altTitle: alt || undefined,
    description: desc.slice(0, 600),
    coverUrl: rawCover ? buildMangaImageProxyUrl(rawCover) : '',
    year: attrs.year ? String(attrs.year) : '—',
    status: attrs.status || 'ongoing',
    tags: tags.length > 0 ? tags : ['Manga'],
    availableLanguages: sortedLanguages.slice(0, 8),
    contentRating: attrs.contentRating || 'safe',
  };
}

export async function fetchMangaCatalog(options?: {
  query?: string;
  tag?: string;
  page?: number;
  limit?: number;
  lang?: 'fr' | 'fr-priority' | 'all';
}): Promise<MangaItem[]> {
  const query = safeText(options?.query ?? '', 100);
  const tag = safeText(options?.tag ?? '', 40);
  const page = Math.max(1, options?.page ?? 1);
  const limit = Math.min(24, Math.max(6, options?.limit ?? 24));
  const langMode = options?.lang ?? 'fr-priority';
  const offset = (page - 1) * limit;

  const cacheKey = `${query.toLowerCase()}::${tag.toLowerCase()}::${page}::${limit}::${langMode}`;
  const hit = listCache.get(cacheKey);
  if (hit && hit.expires > Date.now()) {
    return hit.items;
  }

  const buildParams = (onlyFr: boolean) => {
    const params = new URLSearchParams();
    params.set('limit', String(limit));
    params.set('offset', String(offset));
    params.append('includes[]', 'cover_art');
    params.append('contentRating[]', 'safe');
    params.append('contentRating[]', 'suggestive');
    params.set('hasAvailableChapters', 'true');
    if (onlyFr) {
      params.append('availableTranslatedLanguage[]', 'fr');
    }
    if (query) {
      params.set('title', query);
      params.set('order[relevance]', 'desc');
    } else {
      params.set('order[followedCount]', 'desc');
    }
    return params;
  };

  let tagId: string | undefined;
  if (tag && tag !== 'Tous') {
    const tagMap = await getMangaDexTagMap();
    tagId = tagMap.get(tag.toLowerCase());
  }

  const runSearch = async (onlyFr: boolean): Promise<MangaItem[]> => {
    const params = buildParams(onlyFr);
    if (tag && tag !== 'Tous') {
      if (tagId) params.append('includedTags[]', tagId);
      else if (!query) params.set('title', tag);
    }
    const start = Date.now();
    const res = await fetch(`${MANGADEX_API}/manga?${params.toString()}`, {
      headers: { 'User-Agent': 'KORA-MangaConnector/2.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) {
      recordProviderOutcome('manga', 'svc-mangadex', { ok: false, latencyMs: Date.now() - start, error: `HTTP ${res.status}` });
      return [];
    }
    recordProviderOutcome('manga', 'svc-mangadex', { ok: true, latencyMs: Date.now() - start });
    const json = (await res.json()) as { data?: MangaDexMangaRaw[] };
    return (json.data ?? []).map(mapMangaDexItem);
  };

  try {
    let items = await runSearch(langMode !== 'all');
    if (langMode === 'fr-priority' && query && items.length < Math.min(6, limit)) {
      const extra = await runSearch(false);
      const seen = new Set(items.map((i) => i.id));
      for (const e of extra) {
        if (!seen.has(e.id)) {
          seen.add(e.id);
          items.push(e);
        }
      }
      items = items.slice(0, limit);
    }

    // Strictly rank French-available manga ahead of others
    items.sort((a, b) => {
      const aHasFr = a.availableLanguages.some((l) => l.toLowerCase().startsWith('fr')) ? 0 : 1;
      const bHasFr = b.availableLanguages.some((l) => l.toLowerCase().startsWith('fr')) ? 0 : 1;
      return aHasFr - bHasFr;
    });

    listCache.set(cacheKey, { expires: Date.now() + 5 * 60 * 1000, items });
    return items;
  } catch (err) {
    recordProviderOutcome('manga', 'svc-mangadex', {
      ok: false,
      error: err instanceof Error ? err.message : 'Erreur MangaDex',
    });
    return [];
  }
}

interface MangaDexFeedRaw {
  id: string;
  attributes?: {
    chapter?: string | null;
    volume?: string | null;
    title?: string | null;
    translatedLanguage?: string;
    pages?: number;
    publishAt?: string;
    externalUrl?: string | null;
  };
  relationships?: Array<{
    type: string;
    attributes?: { name?: string };
  }>;
}

function mapRawChapter(mangaId: string, ch: MangaDexFeedRaw): MangaChapter {
  const attrs = ch.attributes ?? {};
  const group = ch.relationships?.find((r) => r.type === 'scanlation_group')?.attributes?.name;
  return {
    id: ch.id,
    mangaId,
    chapter: attrs.chapter || '—',
    volume: attrs.volume || undefined,
    title: attrs.title || `Chapitre ${attrs.chapter || ''}`.trim(),
    language: attrs.translatedLanguage || 'fr',
    pagesCount: attrs.pages ?? 0,
    publishedAt: attrs.publishAt ? attrs.publishAt.slice(0, 10) : '',
    scanlationGroup: group || undefined,
  };
}

async function fetchMangaFeedByLanguage(mangaId: string, lang: 'fr' | 'en', limit: number): Promise<MangaChapter[]> {
  const params = new URLSearchParams();
  params.set('limit', String(limit));
  params.append('translatedLanguage[]', lang);
  params.append('includes[]', 'scanlation_group');
  params.set('order[chapter]', 'asc');
  params.append('contentRating[]', 'safe');
  params.append('contentRating[]', 'suggestive');

  try {
    const res = await fetch(`${MANGADEX_API}/manga/${encodeURIComponent(mangaId)}/feed?${params.toString()}`, {
      headers: {
        'User-Agent': 'KORA-MangaConnector/2.0',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { data?: MangaDexFeedRaw[] };
    return (json.data ?? [])
      .filter((ch) => (ch.attributes?.pages ?? 0) > 0 && !ch.attributes?.externalUrl)
      .map((ch) => mapRawChapter(mangaId, ch));
  } catch {
    return [];
  }
}

export async function fetchMangaChapters(
  mangaIdRaw: string,
  langMode: 'fr' | 'fr-priority' | 'all' = 'fr-priority'
): Promise<MangaChapter[]> {
  const mangaId = safeText(mangaIdRaw, 80);
  if (!/^[a-zA-Z0-9-]+$/.test(mangaId)) return [];

  const start = Date.now();
  try {
    const [frChapters, enChapters] = await Promise.all([
      fetchMangaFeedByLanguage(mangaId, 'fr', 150),
      langMode === 'fr' ? Promise.resolve([]) : fetchMangaFeedByLanguage(mangaId, 'en', 100),
    ]);

    recordProviderOutcome('manga', 'svc-mangadex', {
      ok: frChapters.length > 0 || enChapters.length > 0,
      latencyMs: Date.now() - start,
    });

    if (langMode === 'fr') {
      return frChapters;
    }

    const seen = new Set<string>();
    const combined: MangaChapter[] = [];
    for (const ch of [...frChapters, ...enChapters]) {
      if (!seen.has(ch.id)) {
        seen.add(ch.id);
        combined.push(ch);
      }
    }

    // Prioritize VF (fr) strictly first; within VF/EN preserve chapter ascending order
    combined.sort((a, b) => {
      const aIsFr = a.language.toLowerCase().startsWith('fr') ? 0 : 1;
      const bIsFr = b.language.toLowerCase().startsWith('fr') ? 0 : 1;
      if (langMode === 'fr-priority' && aIsFr !== bIsFr) {
        return aIsFr - bIsFr;
      }
      const aNum = Number.parseFloat(a.chapter);
      const bNum = Number.parseFloat(b.chapter);
      if (Number.isFinite(aNum) && Number.isFinite(bNum) && aNum !== bNum) {
        return aNum - bNum;
      }
      return aIsFr - bIsFr;
    });

    return combined;
  } catch (err) {
    recordProviderOutcome('manga', 'svc-mangadex', {
      ok: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : 'Erreur chapitres MangaDex',
    });
    return [];
  }
}

export async function fetchMangaChapterPages(
  chapterIdRaw: string,
  qualityMode: 'hd' | 'saver' = 'saver'
): Promise<MangaPagesPayload | null> {
  const chapterId = safeText(chapterIdRaw, 80);
  if (!/^[a-zA-Z0-9-]+$/.test(chapterId)) return null;

  try {
    const res = await fetch(`${MANGADEX_API}/at-home/server/${encodeURIComponent(chapterId)}`, {
      headers: {
        'User-Agent': 'KORA-MangaConnector/2.0',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      baseUrl?: string;
      chapter?: {
        hash?: string;
        data?: string[];
        dataSaver?: string[];
      };
    };

    const baseUrl = json.baseUrl;
    const hash = json.chapter?.hash;
    const useHd = qualityMode === 'hd' && Boolean(json.chapter?.data?.length);
    const fileList = useHd
      ? json.chapter!.data!
      : json.chapter?.dataSaver?.length
        ? json.chapter.dataSaver
        : json.chapter?.data ?? [];
    const folder = useHd ? 'data' : json.chapter?.dataSaver?.length ? 'data-saver' : 'data';
    if (!baseUrl || !hash || fileList.length === 0) return null;

    const urlCheck = validateExternalUrl(baseUrl);
    if (!urlCheck.ok || !isAllowedMangaImageHost(urlCheck.url.hostname)) return null;

    const pages = fileList.map((file) =>
      buildMangaImageProxyUrl(`${urlCheck.url.origin}/${folder}/${hash}/${file}`)
    );

    return {
      chapterId,
      pages,
      totalPages: pages.length,
    };
  } catch {
    return null;
  }
}
