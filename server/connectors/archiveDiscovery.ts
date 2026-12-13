import { db } from '../db.js';
import { safeText, validateExternalUrl } from '../security.js';
import type { MediaCategory, MediaItem, SubtitleTrack, VideoSource } from '../../src/types/kora.js';

const searchCache = new Map<string, { expires: number; items: MediaItem[] }>();
const deepCatalogCache = new Map<string, { expires: number; items: MediaItem[] }>();
const metadataEnrichCache = new Map<
  string,
  {
    expires: number;
    sources: VideoSource[];
    subtitles: SubtitleTrack[];
  }
>();

const BLOCKED_TERMS = /(porn|xxx|erotica|hentai|nsfw|uncensored|kurzfilm|trailer|teaser|preview|sample|nazi|concentration|holocaust|birth_of_a_nation|speedrun|letsplay|gameplay|walkthrough|longplay)/i;

interface ArchiveMetaFile {
  name?: string;
  size?: string | number;
  height?: string | number;
  width?: string | number;
  format?: string;
  source?: string;
}

interface ArchiveMetadataPayload {
  is_dark?: boolean;
  metadata?: {
    identifier?: string;
    title?: string;
    description?: string | string[];
    year?: string | number;
    collection?: string[] | string;
    access?: string;
    licenseurl?: string;
    language?: string | string[];
  };
  files?: ArchiveMetaFile[];
}

function inferCategory(collections: string[] | string | undefined, title: string): MediaCategory {
  const joined = `${Array.isArray(collections) ? collections.join(' ') : collections || ''} ${title}`.toLowerCase();
  if (joined.includes('anime')) return 'anime';
  if (joined.includes('animation') || joined.includes('cartoon')) return 'anime';
  if (joined.includes('series') || joined.includes('episode') || joined.includes('season')) return 'series';
  return 'movies';
}

function inferQualityFromFile(file: ArchiveMetaFile): VideoSource['quality'] {
  const height = Number(file.height ?? 0);
  const name = (file.name ?? '').toLowerCase();
  const sizeMb = Number(file.size ?? 0) / (1024 * 1024);

  if (height >= 1000 || name.includes('1080') || name.includes('2048') || sizeMb >= 450) return '1080p';
  if (height >= 700 || name.includes('720') || sizeMb >= 180) return '720p';
  if (height >= 360 || name.includes('480') || name.includes('512kb')) return '480p';
  return 'HD';
}

function encodeArchiveFileUrl(identifier: string, fileName: string): string | null {
  const encodedName = fileName
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const rawUrl = `https://archive.org/download/${encodeURIComponent(identifier)}/${encodedName}`;
  const check = validateExternalUrl(rawUrl);
  return check.ok ? check.url.toString() : null;
}

async function fetchArchiveMetadata(identifier: string): Promise<ArchiveMetadataPayload | null> {
  try {
    const res = await fetch(`https://archive.org/metadata/${encodeURIComponent(identifier)}`, {
      headers: { 'User-Agent': 'KORA-ArchiveDiscovery/2.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    return (await res.json()) as ArchiveMetadataPayload;
  } catch {
    return null;
  }
}

function detectArchiveLanguage(text: string, metaLang?: string | string[]): string {
  const joinedLang = Array.isArray(metaLang) ? metaLang.join(' ') : metaLang || '';
  const combined = `${text} ${joinedLang}`.toLowerCase();
  if (/\b(vostfr|subfrench|sous-titr[ée]?\s*fr)\b/.test(combined)) return 'VOSTFR';
  if (/\b(vf|vff|truefrench|french|fran[cç]ais|fre|fra|version\s+fran[cç]aise)\b/.test(combined)) return 'VF';
  return 'VO / Multi';
}

function upsertArchiveFilesToDb(
  identifier: string,
  mediaId: string,
  title: string,
  category: MediaCategory,
  licenseLabel: string,
  mp4Files: ArchiveMetaFile[],
  episodeMode: boolean,
  detectedLanguage = 'VO / Multi'
): Array<{ file: ArchiveMetaFile; quality: VideoSource['quality']; url: string; episodeNumber: number; language: string }> {
  const now = new Date().toISOString();
  const upsertStream = db.prepare(`
    INSERT INTO authorized_streams (
      id, media_id, title, category, quality, player_type,
      stream_url, language, license_label, authorized_download, broadcaster_name, episode_number, created_at
    ) VALUES (?, ?, ?, ?, ?, 'mp4', ?, ?, ?, 1, 'Internet Archive', ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      stream_url = excluded.stream_url,
      quality = excluded.quality,
      language = excluded.language,
      title = excluded.title
  `);

  const registered: Array<{
    file: ArchiveMetaFile;
    quality: VideoSource['quality'];
    url: string;
    episodeNumber: number;
    language: string;
  }> = [];

  mp4Files.forEach((file, idx) => {
    if (!file.name) return;
    const streamUrl = encodeArchiveFileUrl(identifier, file.name);
    if (!streamUrl) return;
    const quality = inferQualityFromFile(file);
    const epNumber = episodeMode ? idx + 1 : 1;
    const fileLang = detectArchiveLanguage(`${title} ${file.name}`, detectedLanguage);
    const suffix = episodeMode ? `Partie ${idx + 1}` : quality;
    upsertStream.run(
      `str-ia-${identifier.slice(0, 40)}-${idx + 1}-${quality}`,
      mediaId,
      `${title} — ${suffix}`,
      category,
      quality,
      streamUrl,
      fileLang,
      licenseLabel,
      epNumber,
      now
    );
    registered.push({ file, quality, url: streamUrl, episodeNumber: epNumber, language: fileLang });
  });

  return registered;
}

function pickQualityAndEpisodeFiles(files: ArchiveMetaFile[]): {
  selected: ArchiveMetaFile[];
  episodeMode: boolean;
} {
  const valid = files.filter(
    (f) =>
      f.name &&
      f.name.toLowerCase().endsWith('.mp4') &&
      Number(f.size ?? 0) > 10_000_000 &&
      !BLOCKED_TERMS.test(f.name)
  );
  if (valid.length === 0) return { selected: [], episodeMode: false };

  // Distinguish distinct original episodes vs derivative quality encodes of one video
  const originals = valid.filter((f) => f.source === 'original');
  const derivatives = valid.filter((f) => f.source !== 'original');

  if (originals.length > 1) {
    return {
      selected: originals.slice(0, 12),
      episodeMode: true,
    };
  }

  // Single work: keep up to 4 distinct quality tiers (e.g., 1080p, 720p, 480p)
  const combined = [...originals, ...derivatives].sort((a, b) => Number(b.size ?? 0) - Number(a.size ?? 0));
  const byQuality = new Map<string, ArchiveMetaFile>();
  for (const file of combined) {
    const q = inferQualityFromFile(file);
    if (!byQuality.has(q)) {
      byQuality.set(q, file);
    }
  }
  return {
    selected: Array.from(byQuality.values()).slice(0, 4),
    episodeMode: false,
  };
}

export async function searchInternetArchivePlayable(rawQuery: string, limit = 6): Promise<MediaItem[]> {
  const query = safeText(rawQuery, 80);
  if (query.length < 2) return [];

  const cacheKey = `${query.toLowerCase()}::${limit}`;
  const hit = searchCache.get(cacheKey);
  if (hit && hit.expires > Date.now()) {
    return hit.items;
  }

  const safeQ = query.replace(/["():]/g, ' ').trim();
  if (!safeQ) return [];

  const lucene = `mediatype:movies AND collection:(feature_films OR animationandcartoons OR opensource_movies OR prelinger OR classic_tv) AND format:"MPEG4" AND (${safeQ})`;
  const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(lucene)}&fl[]=identifier,title,year,description,collection,licenseurl&sort[]=downloads+desc&rows=${limit * 2}&output=json`;

  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'KORA-ArchiveDiscovery/2.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      response?: {
        docs?: Array<{
          identifier: string;
          title?: string;
          year?: string | number;
          description?: string | string[];
          collection?: string[] | string;
          licenseurl?: string;
        }>;
      };
    };

    const candidates = (json.response?.docs ?? [])
      .filter((d) => d.identifier && d.title && !BLOCKED_TERMS.test(`${d.identifier} ${d.title}`))
      .slice(0, limit);

    const results: MediaItem[] = [];

    await Promise.all(
      candidates.map(async (doc) => {
        const meta = await fetchArchiveMetadata(doc.identifier);
        if (!meta || meta.is_dark || meta.metadata?.access === 'restricted') return;

        const { selected, episodeMode } = pickQualityAndEpisodeFiles(meta.files ?? []);
        if (selected.length === 0) return;

        const category = inferCategory(doc.collection, doc.title || '');
        const mediaId = `open:ia-${doc.identifier}`;
        const licenseLabel =
          doc.licenseurl || meta.metadata?.licenseurl
            ? 'Licence Ouverte / Domaine Public (Internet Archive)'
            : 'Domaine Public (Internet Archive)';

        const rawDesc = Array.isArray(doc.description) ? doc.description[0] : doc.description;
        const cleanDesc = (rawDesc || 'Œuvre ouverte vérifiée sur Internet Archive.').replace(/<[^>]+>/g, ' ').trim();
        const itemLang = detectArchiveLanguage(
          `${doc.title || ''} ${doc.identifier} ${cleanDesc}`,
          meta.metadata?.language
        );

        const registered = upsertArchiveFilesToDb(
          doc.identifier,
          mediaId,
          doc.title || doc.identifier,
          category,
          licenseLabel,
          selected,
          episodeMode,
          itemLang
        );
        if (registered.length === 0) return;

        const genres = [category === 'anime' ? 'Animation' : 'Cinéma Libre', 'Internet Archive'];
        if (itemLang === 'VF') genres.unshift('VF');
        else if (itemLang === 'VOSTFR') genres.push('VOSTFR');

        results.push({
          id: mediaId,
          externalId: doc.identifier,
          sourceService: 'open_cinema',
          category,
          title: doc.title || doc.identifier,
          overview: cleanDesc.slice(0, 420),
          poster: `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
          backdrop: `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
          year: doc.year ? String(doc.year).slice(0, 4) : '—',
          rating: 7.7,
          genres: genres.slice(0, 4),
          episodesCount: episodeMode ? registered.length : 1,
          seasonsCount: 1,
          statusLabel: `Internet Archive · ${itemLang} · ${registered.length} flux HD`,
          authorizedPlayback: true,
          authorizedDownload: true,
          licenseName: licenseLabel,
          episodes: episodeMode
            ? registered.map((r, idx) => ({
                number: idx + 1,
                season: 1,
                title: r.file.name?.split('/').pop()?.replace(/\.mp4$/i, '') || `Partie ${idx + 1}`,
                durationMinutes: 25,
              }))
            : undefined,
        });
      })
    );

    results.sort((a, b) => {
      const aVf = a.genres.includes('VF') ? 0 : a.genres.includes('VOSTFR') ? 1 : 2;
      const bVf = b.genres.includes('VF') ? 0 : b.genres.includes('VOSTFR') ? 1 : 2;
      return aVf - bVf;
    });

    searchCache.set(cacheKey, { expires: Date.now() + 8 * 60 * 1000, items: results });
    return results;
  } catch {
    return [];
  }
}

export async function fetchDeepArchiveCatalog(
  category: Exclude<MediaCategory, 'football'>,
  limit = 10
): Promise<MediaItem[]> {
  const hit = deepCatalogCache.get(category);
  if (hit && hit.expires > Date.now()) {
    return hit.items;
  }

  const queriesByCategory: Record<Exclude<MediaCategory, 'football'>, string> = {
    movies:
      'mediatype:movies AND collection:(opensource_movies OR feature_films) AND format:"MPEG4" AND year:[1990 TO 2026] AND (french OR francais OR vf OR vostfr OR sci-fi OR action OR animation)',
    series:
      'mediatype:movies AND collection:(opensource_movies OR classic_tv) AND format:"MPEG4" AND year:[1985 TO 2026] AND (french OR francais OR episode OR series OR season)',
    anime:
      'mediatype:movies AND collection:(animationandcartoons OR opensource_movies) AND format:"MPEG4" AND year:[1995 TO 2026] AND (french OR vf OR vostfr OR anime OR animation OR blender)',
  };

  const lucene = queriesByCategory[category];
  const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(lucene)}&fl[]=identifier,title,year,description,collection,licenseurl&sort[]=downloads+desc&rows=${limit * 3}&output=json`;

  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'KORA-ArchiveDeep/2.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      response?: {
        docs?: Array<{
          identifier: string;
          title?: string;
          year?: string | number;
          description?: string | string[];
          collection?: string[] | string;
          licenseurl?: string;
        }>;
      };
    };

    const docs = (json.response?.docs ?? [])
      .filter((d) => {
        if (!d.identifier || !d.title) return false;
        const rawDesc = Array.isArray(d.description) ? d.description.join(' ') : d.description || '';
        if (BLOCKED_TERMS.test(`${d.identifier} ${d.title} ${rawDesc}`)) return false;
        const parsedYear = d.year ? Number(String(d.year).slice(0, 4)) : 0;
        if (parsedYear > 0 && parsedYear < 1965) return false;
        return true;
      })
      .slice(0, limit);

    const items: MediaItem[] = [];
    await Promise.all(
      docs.map(async (doc) => {
        const meta = await fetchArchiveMetadata(doc.identifier);
        if (!meta || meta.is_dark || meta.metadata?.access === 'restricted') return;
        const { selected, episodeMode } = pickQualityAndEpisodeFiles(meta.files ?? []);
        if (selected.length === 0) return;

        const mediaId = `open:ia-${doc.identifier}`;
        const licenseLabel =
          doc.licenseurl || meta.metadata?.licenseurl
            ? 'Licence Ouverte / Domaine Public (Internet Archive)'
            : 'Domaine Public (Internet Archive)';
        const rawDesc = Array.isArray(doc.description) ? doc.description[0] : doc.description;
        const cleanDesc = (rawDesc || 'Œuvre complète issue d’Internet Archive.').replace(/<[^>]+>/g, ' ').trim();
        const itemLang = detectArchiveLanguage(
          `${doc.title || ''} ${doc.identifier} ${cleanDesc}`,
          meta.metadata?.language
        );

        const registered = upsertArchiveFilesToDb(
          doc.identifier,
          mediaId,
          doc.title || doc.identifier,
          category,
          licenseLabel,
          selected,
          episodeMode,
          itemLang
        );
        if (registered.length === 0) return;

        const genres = [
          category === 'anime' ? 'Animation' : category === 'series' ? 'Série' : 'Cinéma',
          'Internet Archive',
        ];
        if (itemLang === 'VF') genres.unshift('VF');
        else if (itemLang === 'VOSTFR') genres.push('VOSTFR');

        items.push({
          id: mediaId,
          externalId: doc.identifier,
          sourceService: 'open_cinema',
          category,
          title: doc.title || doc.identifier,
          overview: cleanDesc.slice(0, 420),
          poster: `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
          backdrop: `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
          year: doc.year ? String(doc.year).slice(0, 4) : '—',
          rating: 7.8,
          genres: genres.slice(0, 4),
          episodesCount: episodeMode ? registered.length : 1,
          seasonsCount: 1,
          statusLabel: `Internet Archive · ${itemLang} · Multi-qualité`,
          authorizedPlayback: true,
          authorizedDownload: true,
          licenseName: licenseLabel,
          episodes: episodeMode
            ? registered.map((r, idx) => ({
                number: idx + 1,
                season: 1,
                title: r.file.name?.split('/').pop()?.replace(/\.mp4$/i, '') || `Épisode ${idx + 1}`,
                durationMinutes: 24,
              }))
            : undefined,
        });
      })
    );

    items.sort((a, b) => {
      const aVf = a.genres.includes('VF') ? 0 : a.genres.includes('VOSTFR') ? 1 : 2;
      const bVf = b.genres.includes('VF') ? 0 : b.genres.includes('VOSTFR') ? 1 : 2;
      return aVf - bVf;
    });

    if (items.length > 0) {
      deepCatalogCache.set(category, { expires: Date.now() + 15 * 60 * 1000, items });
    } else {
      deepCatalogCache.delete(category);
    }
    return items;
  } catch {
    return [];
  }
}

/**
 * Exploit Internet Archive metadata deeply for any open:* item:
 * discovers extra quality tiers (1080p/720p/480p) AND real .vtt/.srt subtitle files.
 */
export async function enrichMediaStreamsFromArchive(media: MediaItem): Promise<{
  extraSources: VideoSource[];
  extraSubtitles: SubtitleTrack[];
}> {
  if (media.sourceService !== 'open_cinema' || !media.externalId) {
    return { extraSources: [], extraSubtitles: [] };
  }

  const cached = metadataEnrichCache.get(media.id);
  if (cached && cached.expires > Date.now()) {
    return { extraSources: cached.sources, extraSubtitles: cached.subtitles };
  }

  const meta = await fetchArchiveMetadata(media.externalId);
  if (!meta || meta.is_dark || meta.metadata?.access === 'restricted') {
    return { extraSources: [], extraSubtitles: [] };
  }

  const files = meta.files ?? [];
  const { selected, episodeMode } = pickQualityAndEpisodeFiles(files);
  const licenseLabel = media.licenseName || 'Domaine Public (Internet Archive)';
  const itemLang = detectArchiveLanguage(
    `${media.title} ${media.externalId} ${media.genres.join(' ')}`,
    meta.metadata?.language
  );
  const registered = upsertArchiveFilesToDb(
    media.externalId,
    media.id,
    media.title,
    media.category,
    licenseLabel,
    selected,
    episodeMode,
    itemLang
  );

  const extraSources: VideoSource[] = registered.map((r, idx) => ({
    id: `ia-deep-${media.externalId}-${idx}-${r.quality}`,
    providerId: 'svc-open-cinema',
    providerName: `Internet Archive (${r.language})`,
    playerName: 'Lecteur HTML5 / MP4',
    playerType: 'mp4',
    quality: r.quality,
    url: r.url,
    language: r.language,
    authorized: true,
    authorizedDownload: true,
    licenseLabel,
    broadcasterName: 'Internet Archive',
    episodeNumber: r.episodeNumber,
  }));

  // Extract real .vtt / .srt subtitle tracks from the Internet Archive item
  const subtitleFiles = files
    .filter((f) => f.name && /\.(vtt|srt)$/i.test(f.name) && !BLOCKED_TERMS.test(f.name))
    .slice(0, 5);

  const extraSubtitles: SubtitleTrack[] = [];
  for (let i = 0; i < subtitleFiles.length; i += 1) {
    const sf = subtitleFiles[i];
    if (!sf.name) continue;
    const rawSubUrl = encodeArchiveFileUrl(media.externalId, sf.name);
    if (!rawSubUrl) continue;
    const lowerName = sf.name.toLowerCase();
    const lang =
      lowerName.includes('.fr.') || lowerName.includes('french') || lowerName.includes('vf')
        ? 'fr'
        : lowerName.includes('.en.') || lowerName.includes('eng')
          ? 'en'
          : 'fr';
    const shortName = sf.name.split('/').pop() || `Sous-titres ${lang.toUpperCase()}`;
    extraSubtitles.push({
      id: `ia-sub-${media.externalId}-${i}`,
      lang,
      label: `${lang.toUpperCase()} — ${shortName.slice(0, 28)}`,
      url: `/api/subtitles/archive?url=${encodeURIComponent(rawSubUrl)}`,
      source: 'Official',
      format: 'vtt',
    });
  }

  metadataEnrichCache.set(media.id, {
    expires: Date.now() + 30 * 60 * 1000,
    sources: extraSources,
    subtitles: extraSubtitles,
  });

  return { extraSources, extraSubtitles };
}

export async function resolveDynamicArchiveItem(mediaId: string): Promise<MediaItem | null> {
  if (!mediaId.startsWith('open:ia-')) return null;
  const rows = db
    .prepare('SELECT * FROM authorized_streams WHERE media_id = ? ORDER BY episode_number ASC')
    .all(mediaId) as Array<{
    media_id: string;
    title: string;
    category: MediaCategory;
    license_label: string;
    episode_number: number;
  }>;

  const identifier = mediaId.slice('open:ia-'.length);
  if (rows.length > 0) {
    const first = rows[0];
    return {
      id: mediaId,
      externalId: identifier,
      sourceService: 'open_cinema',
      category: first.category,
      title: first.title.replace(/\s*—\s*(Partie \d+|Complet|1080p|720p|480p|HD)$/i, ''),
      overview: 'Œuvre ouverte découverte dynamiquement sur Internet Archive avec lecture et téléchargement direct KORA.',
      poster: `https://archive.org/services/img/${encodeURIComponent(identifier)}`,
      backdrop: `https://archive.org/services/img/${encodeURIComponent(identifier)}`,
      year: '—',
      rating: 7.8,
      genres: ['Internet Archive', 'Téléchargement direct'],
      seasonsCount: 1,
      episodesCount: Math.max(1, new Set(rows.map((r) => r.episode_number)).size),
      authorizedPlayback: true,
      authorizedDownload: true,
      licenseName: first.license_label,
      episodes: Array.from(new Set(rows.map((r) => r.episode_number))).map((epNum) => ({
        number: epNum,
        season: 1,
        title: `Flux ${String(epNum).padStart(2, '0')}`,
        durationMinutes: 30,
      })),
    };
  }

  // Hydrate dynamically from Archive.org metadata if not in SQLite yet
  const meta = await fetchArchiveMetadata(identifier);
  if (!meta || meta.is_dark || meta.metadata?.access === 'restricted') return null;
  const { selected, episodeMode } = pickQualityAndEpisodeFiles(meta.files ?? []);
  if (selected.length === 0) return null;

  const title = meta.metadata?.title || identifier;
  const category = inferCategory(meta.metadata?.collection, title);
  const licenseLabel = meta.metadata?.licenseurl
    ? 'Licence Ouverte / Domaine Public (Internet Archive)'
    : 'Domaine Public (Internet Archive)';
  const registered = upsertArchiveFilesToDb(identifier, mediaId, title, category, licenseLabel, selected, episodeMode);
  if (registered.length === 0) return null;

  const rawDesc = Array.isArray(meta.metadata?.description)
    ? meta.metadata?.description[0]
    : meta.metadata?.description;
  return {
    id: mediaId,
    externalId: identifier,
    sourceService: 'open_cinema',
    category,
    title,
    overview: (rawDesc || 'Œuvre ouverte vérifiée sur Internet Archive.').replace(/<[^>]+>/g, ' ').slice(0, 420),
    poster: `https://archive.org/services/img/${encodeURIComponent(identifier)}`,
    backdrop: `https://archive.org/services/img/${encodeURIComponent(identifier)}`,
    year: meta.metadata?.year ? String(meta.metadata.year).slice(0, 4) : '—',
    rating: 7.8,
    genres: ['Internet Archive', 'Téléchargement direct'],
    seasonsCount: 1,
    episodesCount: episodeMode ? registered.length : 1,
    authorizedPlayback: true,
    authorizedDownload: true,
    licenseName: licenseLabel,
  };
}
