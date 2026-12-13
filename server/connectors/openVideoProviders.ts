import { db, getEffectiveApiKey } from '../db.js';
import { safeText, validateExternalUrl } from '../security.js';
import type { MediaCategory, MediaItem, VideoSource } from '../../src/types/kora.js';

const openFeedCache = new Map<string, { expires: number; items: MediaItem[] }>();

interface MediaCccRecording {
  mime_type?: string;
  high_quality?: boolean;
  recording_url?: string;
  language?: string;
  height?: number | null;
}

interface MediaCccEvent {
  guid?: string;
  title?: string;
  subtitle?: string;
  description?: string;
  original_language?: string;
  date?: string;
  release_date?: string;
  duration?: number;
  length?: number;
  thumb_url?: string;
  poster_url?: string;
  url?: string;
  conference_title?: string;
  tags?: string[];
  recordings?: MediaCccRecording[];
}

interface WikimediaMediaInfo {
  url?: string;
  mime?: string;
  size?: number;
  duration?: number;
  thumburl?: string;
  extmetadata?: {
    LicenseShortName?: { value?: string };
    ImageDescription?: { value?: string };
  };
}

interface WikimediaPage {
  pageid?: number;
  title?: string;
  videoinfo?: WikimediaMediaInfo[];
  imageinfo?: WikimediaMediaInfo[];
}

function upsertOpenStream(input: {
  id: string;
  mediaId: string;
  title: string;
  category: MediaCategory;
  quality: VideoSource['quality'];
  playerType: 'mp4' | 'hls';
  streamUrl: string;
  language: string;
  licenseLabel: string;
  broadcasterName: string;
}): void {
  const check = validateExternalUrl(input.streamUrl);
  if (!check.ok) return;

  db.prepare(`
    INSERT INTO authorized_streams (
      id, media_id, title, category, quality, player_type,
      stream_url, language, license_label, authorized_download, broadcaster_name, episode_number, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 1, ?)
    ON CONFLICT(id) DO UPDATE SET
      stream_url = excluded.stream_url,
      quality = excluded.quality,
      title = excluded.title,
      license_label = excluded.license_label
  `).run(
    input.id,
    input.mediaId,
    safeText(input.title, 160),
    input.category,
    input.quality,
    input.playerType,
    check.url.toString(),
    safeText(input.language, 40) || 'Multi',
    safeText(input.licenseLabel, 140),
    safeText(input.broadcasterName, 80),
    new Date().toISOString()
  );
}

function stripHtmlTags(raw: string): string {
  return raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function mapCccLanguage(lang?: string): string {
  const lower = (lang || '').toLowerCase();
  if (lower.includes('fra') || lower.includes('fre')) return 'VF';
  if (lower.includes('eng')) return 'VO (Anglais)';
  if (lower.includes('deu') || lower.includes('ger')) return 'VO (Allemand)';
  return 'Multi';
}

function buildItemFromMediaCccEvent(ev: MediaCccEvent): MediaItem | null {
  if (!ev.guid || !ev.title) return null;
  const recordings = Array.isArray(ev.recordings) ? ev.recordings : [];
  const playableRecs = recordings.filter((r) => {
    const mime = (r.mime_type || '').toLowerCase();
    return Boolean(r.recording_url && (mime === 'video/mp4' || mime === 'video/webm'));
  });
  if (playableRecs.length === 0) return null;

  const mediaId = `open:ccc-${ev.guid}`;
  const cleanTitle = safeText(ev.title, 110);
  const langLabel = mapCccLanguage(ev.original_language);
  const licenseLabel = 'CC BY — Media.ccc.de';

  // Prefer HD MP4 first, then SD MP4 / WebM
  const sortedRecs = [...playableRecs].sort((a, b) => {
    const aScore = (a.mime_type === 'video/mp4' ? 10 : 0) + (a.high_quality ? 5 : 0);
    const bScore = (b.mime_type === 'video/mp4' ? 10 : 0) + (b.high_quality ? 5 : 0);
    return bScore - aScore;
  });

  for (const rec of sortedRecs.slice(0, 3)) {
    if (!rec.recording_url) continue;
    const isMp4 = rec.mime_type === 'video/mp4';
    const quality: VideoSource['quality'] = rec.high_quality
      ? (rec.height && rec.height >= 1000 ? '1080p' : '720p')
      : '480p';
    upsertOpenStream({
      id: `str-ccc-${ev.guid.slice(0, 28)}-${quality}-${isMp4 ? 'mp4' : 'webm'}`,
      mediaId,
      title: `${cleanTitle} (${quality}${isMp4 ? ' MP4' : ' WebM'})`,
      category: 'movies',
      quality,
      playerType: 'mp4',
      streamUrl: rec.recording_url,
      language: langLabel,
      licenseLabel,
      broadcasterName: 'Media.ccc.de',
    });
  }

  const poster =
    ev.poster_url ||
    ev.thumb_url ||
    '/src/assets/images/open_cinema_poster_1797153770397.jpg';
  const yearMatch = (ev.release_date || ev.date || '').match(/\d{4}/);
  const durationMin = ev.duration || ev.length ? Math.max(1, Math.round((ev.duration || ev.length || 0) / 60)) : 45;
  const overview =
    safeText(stripHtmlTags(ev.description || ev.subtitle || ''), 320) ||
    `${ev.conference_title || 'Conférence & documentaire'} disponible en lecture et téléchargement libre sur Media.ccc.de.`;

  const genres = ['Documentaire', 'Conférence Tech', 'Media.ccc.de'];
  if (langLabel === 'VF') genres.unshift('VF');

  return {
    id: mediaId,
    externalId: ev.guid,
    sourceService: 'open_cinema',
    category: 'movies',
    title: cleanTitle,
    overview,
    poster,
    backdrop: poster,
    year: yearMatch ? yearMatch[0] : '2024',
    rating: 8.3,
    durationMinutes: durationMin,
    genres: genres.slice(0, 4),
    statusLabel: `Libre · ${langLabel} · MP4 HD`,
    authorizedPlayback: true,
    authorizedDownload: true,
    licenseName: licenseLabel,
  };
}

async function fetchMediaCccEventsFromUrls(urls: string[]): Promise<MediaItem[]> {
  const details = await Promise.all(
    urls.map(async (eventApiUrl) => {
      const check = validateExternalUrl(eventApiUrl);
      if (!check.ok) return null;
      try {
        const res = await fetch(check.url.toString(), {
          headers: { Accept: 'application/json', 'User-Agent': 'KORA-OpenMedia/1.0' },
          signal: AbortSignal.timeout(4500),
        });
        if (!res.ok) return null;
        const ev = (await res.json()) as MediaCccEvent;
        return buildItemFromMediaCccEvent(ev);
      } catch {
        return null;
      }
    })
  );
  return details.filter((x): x is MediaItem => Boolean(x));
}

export async function fetchMediaCccCatalog(limit = 10): Promise<MediaItem[]> {
  const cacheKey = `ccc:recent:${limit}`;
  const cached = openFeedCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.items;

  try {
    const res = await fetch(`https://api.media.ccc.de/public/events?limit=${Math.min(30, limit * 3)}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'KORA-OpenMedia/1.0' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { events?: MediaCccEvent[] };
    const candidates = (data.events ?? [])
      .filter((e) => e.url && e.title && (e.duration ?? 0) >= 600)
      .slice(0, limit);
    const items = await fetchMediaCccEventsFromUrls(candidates.map((c) => c.url!));
    if (items.length > 0) {
      openFeedCache.set(cacheKey, { expires: Date.now() + 20 * 60 * 1000, items });
    }
    return items;
  } catch {
    return [];
  }
}

export async function searchMediaCccCatalog(query: string, limit = 4): Promise<MediaItem[]> {
  const q = safeText(query, 80);
  if (!q) return [];
  const cacheKey = `ccc:q:${q.toLowerCase()}:${limit}`;
  const cached = openFeedCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.items;

  try {
    const res = await fetch(`https://api.media.ccc.de/public/events/search?q=${encodeURIComponent(q)}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'KORA-OpenMedia/1.0' },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { events?: MediaCccEvent[] };
    const candidates = (data.events ?? []).filter((e) => e.url && e.title).slice(0, limit);
    const items = await fetchMediaCccEventsFromUrls(candidates.map((c) => c.url!));
    openFeedCache.set(cacheKey, { expires: Date.now() + 10 * 60 * 1000, items });
    return items;
  } catch {
    return [];
  }
}

function buildItemFromWikimediaPage(page: WikimediaPage): MediaItem | null {
  const info = page.videoinfo?.[0] ?? page.imageinfo?.[0];
  if (!page.pageid || !page.title || !info?.url) return null;
  const mime = (info.mime || '').toLowerCase();
  if (!mime.includes('webm') && !mime.includes('mp4')) return null;
  if (info.size && info.size < 400_000) return null;

  const mediaId = `open:wmc-${page.pageid}`;
  const rawTitle = page.title.replace(/^File:/i, '').replace(/\.(webm|mp4|ogv)$/i, '').replace(/_/g, ' ');
  const cleanTitle = safeText(rawTitle, 110);
  const licenseRaw = info.extmetadata?.LicenseShortName?.value || 'Wikimedia Commons (Libre)';
  const licenseLabel = safeText(stripHtmlTags(licenseRaw), 100) || 'Wikimedia Commons (CC / Domaine public)';
  const lowerTitle = cleanTitle.toLowerCase();
  const category: MediaCategory =
    lowerTitle.includes('anim') || lowerTitle.includes('dragon') || lowerTitle.includes('cartoon')
      ? 'anime'
      : 'movies';

  const desc = safeText(stripHtmlTags(info.extmetadata?.ImageDescription?.value || ''), 280);
  const isFrench = /\b(vf|french|fran[cç]ais|fr)\b/i.test(`${cleanTitle} ${desc}`);
  const languageLabel = isFrench ? 'VF' : 'Universel / VO';

  upsertOpenStream({
    id: `str-wmc-${page.pageid}`,
    mediaId,
    title: `${cleanTitle} (HD)`,
    category,
    quality: 'HD',
    playerType: 'mp4',
    streamUrl: info.url,
    language: languageLabel,
    licenseLabel,
    broadcasterName: 'Wikimedia Commons',
  });

  const poster =
    info.thumburl ||
    (category === 'anime'
      ? '/src/assets/images/anime_studio_poster_1797153770997.jpg'
      : '/src/assets/images/open_cinema_poster_1797153770397.jpg');
  const durationMin = info.duration ? Math.max(1, Math.round(info.duration / 60)) : 3;
  const genres = category === 'anime' ? ['Animation', 'Wikimedia Commons'] : ['Documentaire', 'Wikimedia Commons'];
  if (isFrench) genres.unshift('VF');

  return {
    id: mediaId,
    externalId: String(page.pageid),
    sourceService: 'open_cinema',
    category,
    title: cleanTitle,
    overview: desc || 'Vidéo libre hébergée sur Wikimedia Commons, lisible et téléchargeable directement dans KORA.',
    poster,
    backdrop: poster,
    year: '2022',
    rating: 7.9,
    durationMinutes: durationMin,
    genres: genres.slice(0, 4),
    statusLabel: isFrench ? 'Libre · VF · Wikimedia' : 'Libre · Wikimedia',
    authorizedPlayback: true,
    authorizedDownload: true,
    licenseName: licenseLabel,
  };
}

export async function fetchWikimediaCatalog(limit = 10): Promise<MediaItem[]> {
  const cacheKey = `wmc:recent:${limit}`;
  const cached = openFeedCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.items;

  try {
    const apiUrl =
      `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6` +
      `&gsrsearch=${encodeURIComponent('filetype:video animation OR blender OR documentary OR french')}` +
      `&gsrlimit=${Math.min(28, limit * 3)}&prop=videoinfo&viprop=url|mime|size|duration|extmetadata|thumburl&format=json&origin=*`;
    const res = await fetch(apiUrl, {
      headers: { 'User-Agent': 'KORA-OpenMedia/1.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { query?: { pages?: Record<string, WikimediaPage> } };
    const pages = Object.values(data.query?.pages ?? {});
    const items = pages
      .map(buildItemFromWikimediaPage)
      .filter((x): x is MediaItem => Boolean(x))
      .slice(0, limit);
    if (items.length > 0) {
      openFeedCache.set(cacheKey, { expires: Date.now() + 20 * 60 * 1000, items });
    }
    return items;
  } catch {
    return [];
  }
}

export async function searchWikimediaCatalog(query: string, limit = 4): Promise<MediaItem[]> {
  const q = safeText(query, 80);
  if (!q) return [];
  const cacheKey = `wmc:q:${q.toLowerCase()}:${limit}`;
  const cached = openFeedCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.items;

  try {
    const apiUrl =
      `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6` +
      `&gsrsearch=${encodeURIComponent(`filetype:video ${q}`)}` +
      `&gsrlimit=${Math.min(12, limit * 3)}&prop=videoinfo&viprop=url|mime|size|duration|extmetadata|thumburl&format=json&origin=*`;
    const res = await fetch(apiUrl, {
      headers: { 'User-Agent': 'KORA-OpenMedia/1.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { query?: { pages?: Record<string, WikimediaPage> } };
    const pages = Object.values(data.query?.pages ?? {});
    const items = pages
      .map(buildItemFromWikimediaPage)
      .filter((x): x is MediaItem => Boolean(x))
      .slice(0, limit);
    openFeedCache.set(cacheKey, { expires: Date.now() + 10 * 60 * 1000, items });
    return items;
  } catch {
    return [];
  }
}

export async function searchPixabayVideos(query: string, limit = 4): Promise<MediaItem[]> {
  const apiKey = getEffectiveApiKey('PIXABAY_API_KEY');
  const q = safeText(query, 80);
  if (!apiKey || !q) return [];

  try {
    const res = await fetch(
      `https://pixabay.com/api/videos/?key=${encodeURIComponent(apiKey)}&q=${encodeURIComponent(q)}&per_page=${Math.min(8, limit)}`,
      { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(4500) }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      hits?: Array<{
        id?: number;
        tags?: string;
        duration?: number;
        user?: string;
        videos?: {
          large?: { url?: string; thumbnail?: string };
          medium?: { url?: string; thumbnail?: string };
        };
      }>;
    };
    const out: MediaItem[] = [];
    for (const hit of (data.hits ?? []).slice(0, limit)) {
      const videoUrl = hit.videos?.large?.url || hit.videos?.medium?.url;
      if (!hit.id || !videoUrl) continue;
      const mediaId = `open:pxb-${hit.id}`;
      const title = safeText(hit.tags || `Pixabay Video ${hit.id}`, 90);
      upsertOpenStream({
        id: `str-pxb-${hit.id}`,
        mediaId,
        title: `${title} (Pixabay HD)`,
        category: 'movies',
        quality: hit.videos?.large?.url ? '1080p' : '720p',
        playerType: 'mp4',
        streamUrl: videoUrl,
        language: 'Universel',
        licenseLabel: 'Pixabay Content License (Libre)',
        broadcasterName: 'Pixabay',
      });
      const thumb = hit.videos?.large?.thumbnail || hit.videos?.medium?.thumbnail || '/src/assets/images/open_cinema_poster_1797153770397.jpg';
      out.push({
        id: mediaId,
        externalId: String(hit.id),
        sourceService: 'open_cinema',
        category: 'movies',
        title,
        overview: `Clip vidéo libre Pixabay (${hit.user || 'Créateur CC0'}).`,
        poster: thumb,
        backdrop: thumb,
        year: '2025',
        rating: 8.0,
        durationMinutes: Math.max(1, Math.round((hit.duration || 30) / 60)),
        genres: ['Stock HD', 'Pixabay'],
        statusLabel: 'Libre · Pixabay',
        authorizedPlayback: true,
        authorizedDownload: true,
        licenseName: 'Pixabay Content License',
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function searchPexelsVideos(query: string, limit = 4): Promise<MediaItem[]> {
  const apiKey = getEffectiveApiKey('PEXELS_API_KEY');
  const q = safeText(query, 80);
  if (!apiKey || !q) return [];

  try {
    const res = await fetch(
      `https://api.pexels.com/videos/search?query=${encodeURIComponent(q)}&per_page=${Math.min(8, limit)}`,
      {
        headers: { Authorization: apiKey, Accept: 'application/json' },
        signal: AbortSignal.timeout(4500),
      }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      videos?: Array<{
        id?: number;
        duration?: number;
        image?: string;
        user?: { name?: string };
        video_files?: Array<{ link?: string; file_type?: string; height?: number }>;
      }>;
    };
    const out: MediaItem[] = [];
    for (const v of (data.videos ?? []).slice(0, limit)) {
      const mp4 = (v.video_files ?? [])
        .filter((f) => f.link && (f.file_type || '').includes('mp4'))
        .sort((a, b) => (b.height ?? 0) - (a.height ?? 0))[0];
      if (!v.id || !mp4?.link) continue;
      const mediaId = `open:pxl-${v.id}`;
      const title = `Pexels · ${safeText(v.user?.name || `Vidéo #${v.id}`, 80)}`;
      const quality: VideoSource['quality'] = (mp4.height ?? 0) >= 1000 ? '1080p' : '720p';
      upsertOpenStream({
        id: `str-pxl-${v.id}`,
        mediaId,
        title: `${title} (${quality})`,
        category: 'movies',
        quality,
        playerType: 'mp4',
        streamUrl: mp4.link,
        language: 'Universel',
        licenseLabel: 'Pexels License (Libre)',
        broadcasterName: 'Pexels',
      });
      const thumb = v.image || '/src/assets/images/open_cinema_poster_1797153770397.jpg';
      out.push({
        id: mediaId,
        externalId: String(v.id),
        sourceService: 'open_cinema',
        category: 'movies',
        title,
        overview: `Vidéo HD libre hébergée sur Pexels (${v.user?.name || 'Pexels'}).`,
        poster: thumb,
        backdrop: thumb,
        year: '2025',
        rating: 8.1,
        durationMinutes: Math.max(1, Math.round((v.duration || 30) / 60)),
        genres: ['Stock HD', 'Pexels'],
        statusLabel: 'Libre · Pexels',
        authorizedPlayback: true,
        authorizedDownload: true,
        licenseName: 'Pexels License',
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function resolveOpenVideoProviderItem(mediaId: string): Promise<MediaItem | null> {
  if (mediaId.startsWith('open:ccc-')) {
    const guid = mediaId.slice('open:ccc-'.length);
    if (!/^[a-zA-Z0-9_-]{8,80}$/.test(guid)) return null;
    const items = await fetchMediaCccEventsFromUrls([`https://api.media.ccc.de/public/events/${encodeURIComponent(guid)}`]);
    return items[0] ?? null;
  }

  if (mediaId.startsWith('open:wmc-')) {
    const pageId = mediaId.slice('open:wmc-'.length);
    if (!/^\d+$/.test(pageId)) return null;
    try {
      const apiUrl =
        `https://commons.wikimedia.org/w/api.php?action=query&pageids=${pageId}` +
        `&prop=videoinfo&viprop=url|mime|size|duration|extmetadata|thumburl&format=json&origin=*`;
      const res = await fetch(apiUrl, {
        headers: { 'User-Agent': 'KORA-OpenMedia/1.0', Accept: 'application/json' },
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { query?: { pages?: Record<string, WikimediaPage> } };
      const page = data.query?.pages?.[pageId];
      return page ? buildItemFromWikimediaPage(page) : null;
    } catch {
      return null;
    }
  }

  // Fallback for pxb-/pxl- already stored in authorized_streams
  if (mediaId.startsWith('open:pxb-') || mediaId.startsWith('open:pxl-')) {
    const row = db
      .prepare('SELECT media_id, title, category, license_label, broadcaster_name FROM authorized_streams WHERE media_id = ? LIMIT 1')
      .get(mediaId) as
      | { media_id: string; title: string; category: MediaCategory; license_label: string; broadcaster_name: string }
      | undefined;
    if (!row) return null;
    return {
      id: row.media_id,
      externalId: row.media_id,
      sourceService: 'open_cinema',
      category: row.category,
      title: row.title,
      overview: `Vidéo libre (${row.broadcaster_name}) disponible en lecture et téléchargement KORA.`,
      poster: '/src/assets/images/open_cinema_poster_1797153770397.jpg',
      backdrop: '/src/assets/images/cinema_atelier_hero_1797153769912.jpg',
      year: '2025',
      rating: 8.0,
      genres: [row.broadcaster_name],
      authorizedPlayback: true,
      authorizedDownload: true,
      licenseName: row.license_label,
    };
  }

  return null;
}
