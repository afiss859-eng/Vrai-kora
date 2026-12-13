import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import express from 'express';
import { db, getEffectiveApiKey, listApiKeyStatuses, setVaultApiKey } from '../db.js';
import {
  addCustomFootballFeed,
  deleteCustomFootballFeed,
  fetchFootballHub,
  listCustomFootballFeeds,
} from '../connectors/football.js';
import { fetchFrancophoneTvChannels } from '../connectors/channels.js';
import {
  getResearchRegistryPayload,
  probeCatalogResearchApis,
  syncVerifiedResearchProviders,
  wireAllResearchEntries,
  wireSingleResearchEntry,
} from '../connectors/researchRegistry.js';
import { getKoraExtractorManifest } from '../connectors/extractorRegistry.js';
import { detectMediaResources, inspectHlsSegmentsForDownload } from '../connectors/mediaDetector.js';
import {
  fetchMangaCatalog,
  fetchMangaChapterPages,
  fetchMangaChapters,
  isAllowedMangaImageHost,
} from '../connectors/manga.js';
import {
  fetchUnifiedDiscoveryCatalog,
  resolveDiscoveryDetailById,
} from '../connectors/animeCatalog.js';
import {
  fetchCinemetaCatalog,
  resolveCinemetaDetail,
} from '../connectors/cinemeta.js';
import {
  enrichMediaStreamsFromArchive,
  fetchDeepArchiveCatalog,
  resolveDynamicArchiveItem,
  searchInternetArchivePlayable,
} from '../connectors/archiveDiscovery.js';
import {
  fetchMediaCccCatalog,
  fetchWikimediaCatalog,
  resolveOpenVideoProviderItem,
  searchMediaCccCatalog,
  searchPexelsVideos,
  searchPixabayVideos,
  searchWikimediaCatalog,
} from '../connectors/openVideoProviders.js';
import { resolveAdapterStreamsForMedia } from '../connectors/adapterResolver.js';
import {
  buildWebVttTrack,
  convertSrtToVtt,
  fetchSubtitlesForMedia,
  isAllowedSubtitleHost,
} from '../connectors/opensubtitles.js';
import {
  activateAllCompatibleProviders,
  createModularProvider,
  deleteCustomProvider,
  findAuthorizedDownloadStream,
  getDownloadableMediaIdSet,
  isAuthorizedDownloadUrl,
  listPlayers,
  listProviders,
  refreshProviderHealth,
  resolveAuthorizedSourcesForMedia,
  sortVideoSourcesByVfPriority,
  updatePlayerState,
  updateProviderState,
  verifyAllSources,
} from '../connectors/providers.js';
import {
  getFailoverStatusSnapshot,
  setPreferredProvider,
  type FailoverDomain,
} from '../connectors/providerFailover.js';
import {
  discoverMovieBoxMirrors,
  listAdapterFamilies,
  testAdapterFamily,
  updateAdapterConfig,
} from '../connectors/adapterFamilies.js';
import { SEED_MOVIEBOX_MIRRORS } from '../connectors/registrySeed.js';
import {
  getOpenCinemaDetail,
  OPEN_CINEMA_CATALOG,
  searchOpenCinema,
} from '../connectors/publicCatalog.js';
import {
  fetchTmdbDetail,
} from '../connectors/tmdb.js';
import {
  createDownloadTicket,
  generateToken,
  hashPassword,
  hashToken,
  safeText,
  validateExternalUrl,
  verifyDownloadTicket,
  verifyPassword,
} from '../security.js';
import type {
  AuthorizationStatus,
  BrowserBookmarkEntry,
  CloudLibraryItem,
  CloudSyncState,
  FavoriteEntry,
  MediaCategory,
  MediaItem,
  MediaSuggestionRequest,
  ProviderCategory,
  UserProfile,
  WatchHistoryEntry,
} from '../../src/types/kora.js';

interface AuthenticatedRequest extends express.Request {
  user?: UserProfile;
}

interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  role: 'admin' | 'user';
  avatar_color: string;
}

function getBearerUser(req: express.Request): UserProfile | undefined {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return undefined;
  const token = authHeader.slice(7).trim();
  if (!token) return undefined;

  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.name, u.role, u.avatar_color, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as (UserRow & { expires_at: string }) | undefined;

  if (!row) return undefined;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return undefined;
  }

  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    avatarColor: row.avatar_color,
  };
}

function attachUser(req: AuthenticatedRequest, _res: express.Response, next: express.NextFunction) {
  req.user = getBearerUser(req);
  next();
}

function requireAuth(req: AuthenticatedRequest, res: express.Response, next: express.NextFunction) {
  const user = req.user ?? getBearerUser(req);
  if (!user) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  req.user = user;
  next();
}

function requireAdmin(req: AuthenticatedRequest, res: express.Response, next: express.NextFunction) {
  const user = req.user ?? getBearerUser(req);
  if (!user) {
    res.status(401).json({ error: 'Authentification administrateur requise.' });
    return;
  }
  if (user.role !== 'admin') {
    res.status(403).json({ error: 'Accès réservé aux administrateurs KORA.' });
    return;
  }
  req.user = user;
  next();
}

function createSessionForUser(userId: string): string {
  const token = generateToken();
  const tokenHash = hashToken(token);
  const now = new Date();
  const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run(
    tokenHash,
    userId,
    expires.toISOString(),
    now.toISOString()
  );
  return token;
}

async function resolveMediaById(mediaId: string): Promise<MediaItem | null> {
  if (
    mediaId.startsWith('open:ccc-') ||
    mediaId.startsWith('open:wmc-') ||
    mediaId.startsWith('open:pxb-') ||
    mediaId.startsWith('open:pxl-')
  ) {
    return await resolveOpenVideoProviderItem(mediaId);
  }
  if (mediaId.startsWith('open:ia-')) {
    return await resolveDynamicArchiveItem(mediaId);
  }
  if (mediaId.startsWith('open:')) {
    return getOpenCinemaDetail(mediaId);
  }
  if (mediaId.startsWith('tmdb:')) {
    return await fetchTmdbDetail(mediaId);
  }
  if (mediaId.startsWith('cinemeta:')) {
    return await resolveCinemetaDetail(mediaId);
  }
  if (mediaId.startsWith('anilist:') || mediaId.startsWith('kitsu:') || mediaId.startsWith('jikan:')) {
    return await resolveDiscoveryDetailById(mediaId);
  }
  // Check custom authorized stream catalog fallback
  const custom = db.prepare('SELECT * FROM authorized_streams WHERE media_id = ? LIMIT 1').get(mediaId) as
    | { media_id: string; title: string; category: MediaCategory; license_label: string; authorized_download: number }
    | undefined;
  if (custom) {
    return {
      id: custom.media_id,
      externalId: custom.media_id,
      sourceService: 'custom_authorized',
      category: custom.category,
      title: custom.title,
      overview: 'Flux autorisé configuré dans KORA.',
      poster: '/src/assets/images/open_cinema_poster_1797153770397.jpg',
      backdrop: '/src/assets/images/cinema_atelier_hero_1797153769912.jpg',
      year: '2026',
      rating: 8.0,
      genres: ['Autorisé'],
      authorizedPlayback: true,
      authorizedDownload: Boolean(custom.authorized_download),
      licenseName: custom.license_label,
    };
  }
  return null;
}

function dedupeMedia(items: MediaItem[]): MediaItem[] {
  const seen = new Set<string>();
  const out: MediaItem[] = [];
  for (const item of items) {
    const key = `${item.category}:${item.title.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getAllDownloadableCatalog(includeAdultOnly = false): MediaItem[] {
  const downloadableIds = getDownloadableMediaIdSet();
  const customRows = db
    .prepare("SELECT DISTINCT media_id, title, category, license_label FROM authorized_streams WHERE authorized_download = 1 AND media_id NOT LIKE 'open:%'")
    .all() as Array<{ media_id: string; title: string; category: MediaCategory; license_label: string }>;

  const customItems: MediaItem[] = customRows.map((c) => ({
    id: c.media_id,
    externalId: c.media_id,
    sourceService: 'custom_authorized',
    category: c.category,
    title: c.title,
    overview: 'Flux autorisé disponible en lecture et téléchargement direct sur KORA.',
    poster: '/src/assets/images/open_cinema_poster_1797153770397.jpg',
    backdrop: '/src/assets/images/cinema_atelier_hero_1797153769912.jpg',
    year: '2026',
    rating: 8.0,
    genres: ['Autorisé', 'Téléchargement direct'],
    authorizedPlayback: true,
    authorizedDownload: true,
    licenseName: c.license_label,
  }));

  const combined = [...OPEN_CINEMA_CATALOG, ...customItems].filter((item) => {
    if (!item.authorizedPlayback || !item.authorizedDownload || !downloadableIds.has(item.id)) {
      return false;
    }
    if (!includeAdultOnly && item.id === 'open:erotikon-1929') {
      return false;
    }
    return true;
  });
  return dedupeMedia(combined);
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32Buffer(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipArchive(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const crc = crc32Buffer(entry.data);
    const size = entry.data.length;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(0, 8); // Store (no compression; images are already compressed)
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(size, 18);
    localHeader.writeUInt32LE(size, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, entry.data);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(size, 20);
    centralHeader.writeUInt32LE(size, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + size;
  }

  const centralDirSize = centralParts.reduce((acc, b) => acc + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function prioritizeModernMedia(items: MediaItem[]): MediaItem[] {
  const isFrenchItem = (m: MediaItem) =>
    m.genres.some((g) => g.toUpperCase() === 'VF' || g.toLowerCase().includes('français')) ||
    m.title.toLowerCase().includes('(vf)') ||
    m.title.toLowerCase().includes('version française');

  const playableVf = items.filter((m) => m.authorizedPlayback && isFrenchItem(m));
  const playableModern = items.filter((m) => m.authorizedPlayback && !isFrenchItem(m) && Number(m.year) >= 1995);
  const playableRest = items.filter((m) => m.authorizedPlayback && !playableVf.includes(m) && !playableModern.includes(m));
  const nonPlayable = items.filter((m) => !m.authorizedPlayback);
  return [...playableVf, ...shuffleArray(playableModern), ...shuffleArray(playableRest), ...nonPlayable];
}

export function createApiRouter(): express.Router {
  const router = express.Router();
  router.use(attachUser);

  // Activate all compatible/verified providers, players, and adapter families on router boot
  try {
    syncVerifiedResearchProviders();
  } catch {
    // Non-blocking safeguard
  }

  router.get('/providers/failover-status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getFailoverStatusSnapshot());
  });

  // ---------------- AUTHENTICATION & ADMIN BOOTSTRAP ----------------
  router.get('/auth/bootstrap-status', (_req, res) => {
    const adminRow = db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin'").get() as { c: number };
    const envPasscode = Boolean(process.env.KORA_ADMIN_PASSCODE?.trim());
    res.json({
      adminClaimed: adminRow.c > 0,
      envPasscodeConfigured: envPasscode,
    });
  });

  router.post('/auth/claim-admin', (req, res) => {
    const adminRow = db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin'").get() as { c: number };
    const envPasscode = process.env.KORA_ADMIN_PASSCODE?.trim();
    if (adminRow.c > 0 || envPasscode) {
      res.status(409).json({
        error: 'Le compte administrateur initial est déjà configuré.',
      });
      return;
    }

    const email = safeText(req.body?.email, 120).toLowerCase();
    const name = safeText(req.body?.name, 80) || 'Administrateur KORA';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Adresse e-mail valide requise.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Le mot de passe administrateur doit contenir au moins 8 caractères.' });
      return;
    }

    const existingEmail = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existingEmail) {
      res.status(409).json({ error: 'Cette adresse e-mail est déjà utilisée.' });
      return;
    }

    const id = `usr-${crypto.randomUUID().slice(0, 10)}`;
    const hash = hashPassword(password);
    db.prepare(
      'INSERT INTO users (id, email, name, password_hash, role, avatar_color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(id, email, name, hash, 'admin', '#F59E0B', new Date().toISOString());

    const token = createSessionForUser(id);
    res.status(201).json({
      token,
      user: { id, email, name, role: 'admin', avatarColor: '#F59E0B' },
    });
  });

  router.post('/auth/register', (req, res) => {
    const email = safeText(req.body?.email, 120).toLowerCase();
    const name = safeText(req.body?.name, 80);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Adresse e-mail valide requise.' });
      return;
    }
    if (!name) {
      res.status(400).json({ error: 'Nom d’affichage requis.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Le mot de passe doit contenir au moins 6 caractères.' });
      return;
    }

    const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (exists) {
      res.status(409).json({ error: 'Un compte existe déjà avec cet e-mail.' });
      return;
    }

    const id = `usr-${crypto.randomUUID().slice(0, 10)}`;
    const hash = hashPassword(password);
    const palette = ['#F97316', '#F59E0B', '#EA580C', '#D97706'];
    const color = palette[Math.floor(Math.random() * palette.length)];
    db.prepare(
      'INSERT INTO users (id, email, name, password_hash, role, avatar_color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(id, email, name, hash, 'user', color, new Date().toISOString());

    const token = createSessionForUser(id);
    res.status(201).json({
      token,
      user: { id, email, name, role: 'user', avatarColor: color },
    });
  });

  router.post('/auth/login', (req, res) => {
    const email = safeText(req.body?.email, 120).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const adminPasscode = typeof req.body?.adminPasscode === 'string' ? req.body.adminPasscode : '';

    const envPasscode = process.env.KORA_ADMIN_PASSCODE?.trim();
    if (adminPasscode && envPasscode) {
      const aBuf = Buffer.from(adminPasscode);
      const bBuf = Buffer.from(envPasscode);
      if (aBuf.length === bBuf.length && crypto.timingSafeEqual(aBuf, bBuf)) {
        let adminUser = db.prepare("SELECT * FROM users WHERE role = 'admin' LIMIT 1").get() as UserRow | undefined;
        if (!adminUser) {
          const id = `usr-admin-env`;
          db.prepare(
            'INSERT INTO users (id, email, name, password_hash, role, avatar_color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
          ).run(id, 'admin@kora.local', 'Administrateur KORA', hashPassword(envPasscode), 'admin', '#F59E0B', new Date().toISOString());
          adminUser = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow;
        }
        const token = createSessionForUser(adminUser.id);
        res.json({
          token,
          user: {
            id: adminUser.id,
            email: adminUser.email,
            name: adminUser.name,
            role: adminUser.role,
            avatarColor: adminUser.avatar_color,
          },
        });
        return;
      }
      res.status(401).json({ error: 'Code secret administrateur invalide.' });
      return;
    }

    if (!email || !password) {
      res.status(400).json({ error: 'E-mail et mot de passe requis.' });
      return;
    }

    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as UserRow | undefined;
    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Identifiants invalides.' });
      return;
    }

    const token = createSessionForUser(row.id);
    res.json({
      token,
      user: {
        id: row.id,
        email: row.email,
        name: row.name,
        role: row.role,
        avatarColor: row.avatar_color,
      },
    });
  });

  router.post('/auth/logout', (req, res) => {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      const tokenHash = hashToken(authHeader.slice(7).trim());
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    }
    res.json({ ok: true });
  });

  router.get('/auth/me', (req: AuthenticatedRequest, res) => {
    if (!req.user) {
      res.json({ user: null });
      return;
    }
    res.json({ user: req.user });
  });

  // ---------------- CATALOG & DOWNLOADABLE-ONLY ENDPOINTS ----------------
  router.get('/homepage', async (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const hasTmdb = Boolean(getEffectiveApiKey('TMDB_API_KEY'));
    const [football, deepMovies, deepSeries, deepAnime, cccItems, wmcItems] = await Promise.all([
      fetchFootballHub(),
      fetchDeepArchiveCatalog('movies', 6).catch(() => []),
      fetchDeepArchiveCatalog('series', 6).catch(() => []),
      fetchDeepArchiveCatalog('anime', 6).catch(() => []),
      fetchMediaCccCatalog(8).catch(() => []),
      fetchWikimediaCatalog(8).catch(() => []),
    ]);

    const catalog = dedupeMedia([
      ...getAllDownloadableCatalog(),
      ...deepMovies,
      ...deepSeries,
      ...deepAnime,
      ...cccItems,
      ...wmcItems,
    ]);
    const movies = prioritizeModernMedia(catalog.filter((m) => m.category === 'movies'));
    const series = prioritizeModernMedia(catalog.filter((m) => m.category === 'series'));
    const anime = prioritizeModernMedia(catalog.filter((m) => m.category === 'anime'));
    const trending = prioritizeModernMedia(catalog);

    const featuredPool = prioritizeModernMedia(catalog.filter((m) => m.isFeatured));
    const hero = (featuredPool.length > 0 ? featuredPool : trending)[0];

    let continueWatching: WatchHistoryEntry[] = [];
    if (req.user) {
      const downloadableIds = getDownloadableMediaIdSet();
      const rows = db
        .prepare('SELECT * FROM watch_history WHERE user_id = ? ORDER BY updated_at DESC LIMIT 8')
        .all(req.user.id) as Array<{
        id: string;
        user_id: string;
        media_id: string;
        media_type: MediaCategory;
        title: string;
        poster: string;
        backdrop: string;
        episode_label: string;
        position_seconds: number;
        duration_seconds: number;
        completed: number;
        updated_at: string;
      }>;
      continueWatching = rows
        .filter((r) => downloadableIds.has(r.media_id))
        .map((r) => ({
          id: r.id,
          userId: r.user_id,
          mediaId: r.media_id,
          mediaType: r.media_type,
          title: r.title,
          poster: r.poster,
          backdrop: r.backdrop,
          episodeLabel: r.episode_label,
          positionSeconds: r.position_seconds,
          durationSeconds: r.duration_seconds,
          completed: Boolean(r.completed),
          updatedAt: r.updated_at,
        }));
    }

    res.json({
      hero,
      trending: trending.slice(0, 16),
      movies: movies.slice(0, 20),
      series: series.slice(0, 18),
      anime: anime.slice(0, 18),
      footballMatches: football.matches.slice(0, 6),
      footballNews: football.news.slice(0, 4),
      continueWatching,
      tmdbConfigured: hasTmdb,
    });
  });

  router.get('/trending', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const items = shuffleArray(getAllDownloadableCatalog());
    res.json({ items });
  });

  router.get('/catalog/mature', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const items = shuffleArray(getAllDownloadableCatalog(true).filter((m) => Boolean(m.isMature)));
    res.json({ category: 'mature', items });
  });

  router.get('/catalog/:category', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const category = req.params.category as MediaCategory;

    if (category === 'football') {
      const football = await fetchFootballHub();
      res.json({ category, ...football });
      return;
    }

    if (category === 'movies' || category === 'series' || category === 'anime') {
      const staticItems = getAllDownloadableCatalog().filter((m) => m.category === category);
      const [deepItems, cccItems, wmcItems, cinemetaItems] = await Promise.all([
        fetchDeepArchiveCatalog(category, 14).catch(() => []),
        category === 'movies' ? fetchMediaCccCatalog(10).catch(() => []) : Promise.resolve([]),
        category === 'movies' || category === 'anime' ? fetchWikimediaCatalog(10).catch(() => []) : Promise.resolve([]),
        category === 'movies' || category === 'series'
          ? fetchCinemetaCatalog(category === 'movies' ? 'movie' : 'series', 14).catch(() => [])
          : Promise.resolve([]),
      ]);
      const extraOpen = [...cccItems, ...wmcItems].filter((m) => m.category === category);
      const items = prioritizeModernMedia(
        dedupeMedia([...staticItems, ...extraOpen, ...deepItems, ...cinemetaItems])
      );
      res.json({ category, items });
      return;
    }

    res.status(400).json({ error: 'Catégorie inconnue.' });
  });

  router.get('/channels/tv', async (_req, res) => {
    const channels = await fetchFrancophoneTvChannels();
    res.json({ channels });
  });

  // ---------------- FOOTBALL CUSTOM LINKS ----------------
  router.get('/football/feeds', async (_req, res) => {
    const hub = await fetchFootballHub();
    res.json({
      feeds: listCustomFootballFeeds(),
      customEntries: hub.customEntries,
    });
  });

  router.post('/football/feeds', async (req, res) => {
    const existing = listCustomFootballFeeds();
    if (existing.length >= 12) {
      res.status(400).json({ error: 'Limite de 12 liens football personnalisés atteinte.' });
      return;
    }
    const feedUrl = typeof req.body?.feedUrl === 'string' ? req.body.feedUrl : '';
    const name = typeof req.body?.name === 'string' ? req.body.name : '';
    const added = addCustomFootballFeed({ name, feedUrl });
    if (!added.ok) {
      res.status(400).json({ error: added.error });
      return;
    }
    const hub = await fetchFootballHub();
    res.status(201).json({ feed: added.feed, ...hub });
  });

  router.delete('/football/feeds/:id', async (req, res) => {
    const id = safeText(req.params.id, 80);
    deleteCustomFootballFeed(id);
    const hub = await fetchFootballHub();
    res.json({ ok: true, ...hub });
  });

  // ---------------- MANGADEX READER & PROXY ENDPOINTS ----------------
  router.get('/manga', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const tag = typeof req.query.tag === 'string' ? req.query.tag : '';
    const rawLang = typeof req.query.lang === 'string' ? req.query.lang : 'fr-priority';
    const lang = rawLang === 'fr' || rawLang === 'all' ? rawLang : 'fr-priority';
    const page = typeof req.query.page === 'string' && Number.isFinite(Number(req.query.page))
      ? Math.max(1, Math.floor(Number(req.query.page)))
      : 1;
    const items = await fetchMangaCatalog({ query: q, tag, page, limit: 24, lang });
    res.json({ items, page });
  });

  router.get('/manga/:mangaId/chapters', async (req, res) => {
    const mangaId = safeText(req.params.mangaId, 80);
    const rawLang = typeof req.query.lang === 'string' ? req.query.lang : 'fr-priority';
    const langMode = rawLang === 'fr' || rawLang === 'all' ? rawLang : 'fr-priority';
    const chapters = await fetchMangaChapters(mangaId, langMode);
    res.json({ chapters, langMode });
  });

  router.get('/manga/chapter/:chapterId/pages', async (req, res) => {
    const chapterId = safeText(req.params.chapterId, 80);
    const qualityMode = req.query.quality === 'hd' ? 'hd' : 'saver';
    const payload = await fetchMangaChapterPages(chapterId, qualityMode);
    if (!payload) {
      res.status(404).json({ error: 'Pages du chapitre indisponibles.' });
      return;
    }
    res.json(payload);
  });

  router.get('/manga/chapter/:chapterId/download', async (req, res) => {
    const chapterId = safeText(req.params.chapterId, 80);
    if (!/^[a-zA-Z0-9-]+$/.test(chapterId)) {
      res.status(400).json({ error: 'Identifiant de chapitre invalide.' });
      return;
    }

    const qualityMode = req.query.quality === 'hd' ? 'hd' : 'saver';
    const rawTitle = safeText(req.query.title, 80) || 'manga';
    const rawChapter = safeText(req.query.chapter, 20) || '1';

    const payload = await fetchMangaChapterPages(chapterId, qualityMode);
    if (!payload || payload.pages.length === 0) {
      res.status(404).json({ error: 'Pages du chapitre indisponibles pour le téléchargement.' });
      return;
    }

    const upstreamUrls: string[] = [];
    for (const proxyPath of payload.pages.slice(0, 80)) {
      try {
        const parsed = new URL(proxyPath, 'http://localhost');
        const target = parsed.searchParams.get('url') || '';
        const check = validateExternalUrl(target);
        if (check.ok && isAllowedMangaImageHost(check.url.hostname)) {
          upstreamUrls.push(check.url.toString());
        }
      } catch {
        // Ignore malformed page entry
      }
    }

    if (upstreamUrls.length === 0) {
      res.status(400).json({ error: 'Aucune image MangaDex valide trouvée.' });
      return;
    }

    const entries: Array<{ name: string; data: Buffer }> = [];
    for (let i = 0; i < upstreamUrls.length; i += 4) {
      const batch = upstreamUrls.slice(i, i + 4);
      const batchResults = await Promise.all(
        batch.map(async (imgUrl, offsetIdx) => {
          const pageIndex = i + offsetIdx + 1;
          try {
            const upstream = await fetch(imgUrl, {
              headers: {
                'User-Agent': 'KORA-MangaDownloader/2.0',
                Accept: 'image/*,*/*;q=0.8',
              },
              signal: AbortSignal.timeout(10000),
            });
            if (!upstream.ok) return null;
            const ct = (upstream.headers.get('content-type') || '').toLowerCase();
            const extMatch = imgUrl.match(/\.(jpe?g|png|webp)(?:$|\?)/i);
            const ext = ct.includes('png')
              ? 'png'
              : ct.includes('webp')
                ? 'webp'
                : extMatch
                  ? extMatch[1].toLowerCase()
                  : 'jpg';
            const buf = Buffer.from(await upstream.arrayBuffer());
            if (buf.length === 0) return null;
            return {
              name: `${String(pageIndex).padStart(3, '0')}.${ext}`,
              data: buf,
            };
          } catch {
            return null;
          }
        })
      );
      for (const item of batchResults) {
        if (item) entries.push(item);
      }
    }

    if (entries.length === 0) {
      res.status(502).json({ error: 'Impossible de récupérer les pages depuis MangaDex.' });
      return;
    }

    const archive = buildZipArchive(entries);
    const cleanSlug =
      `${rawTitle}-ch${rawChapter}`
        .replace(/[^\w.\-\s\u00C0-\u017F]/g, '_')
        .replace(/\s+/g, '_')
        .slice(0, 90) || 'kora-manga-chapitre';
    const utf8Name = `${cleanSlug}.cbz`;
    const asciiName =
      utf8Name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\x20-\x7E]/g, '_')
        .replace(/["\\]/g, '') || 'kora-manga-chapitre.cbz';

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(utf8Name)}`
    );
    res.setHeader('Content-Length', String(archive.length));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(archive);
  });

  router.get('/manga/image', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const check = validateExternalUrl(rawUrl);
    if (!check.ok || !isAllowedMangaImageHost(check.url.hostname)) {
      res.status(400).json({ error: 'Adresse image MangaDex non autorisée.' });
      return;
    }
    try {
      const upstream = await fetch(check.url.toString(), {
        headers: {
          'User-Agent': 'KORA-MangaProxy/1.0',
          Accept: 'image/*,*/*;q=0.8',
        },
        signal: AbortSignal.timeout(7000),
      });
      if (!upstream.ok || !upstream.body) {
        res.status(upstream.status || 502).end();
        return;
      }
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]).pipe(res);
    } catch {
      if (!res.headersSent) res.status(502).end();
    }
  });

  // ---------------- LIVE MULTI-API DISCOVERY (ANILIST + KITSU + JIKAN + TMDB) ----------------
  router.get('/discovery/catalog', async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const rawType = typeof req.query.type === 'string' ? req.query.type : 'all';
    const type =
      rawType === 'anime' || rawType === 'movies' || rawType === 'series' ? rawType : 'all';
    const page = typeof req.query.page === 'string' && Number.isFinite(Number(req.query.page))
      ? Math.max(1, Math.floor(Number(req.query.page)))
      : 1;
    const perPage = typeof req.query.perPage === 'string' && Number.isFinite(Number(req.query.perPage))
      ? Math.min(48, Math.max(12, Math.floor(Number(req.query.perPage))))
      : 24;
    const genre = typeof req.query.genre === 'string' ? req.query.genre : '';
    const items = await fetchUnifiedDiscoveryCatalog({ query, type, page, genre, perPage });
    res.json({ items, page, perPage });
  });

  router.get('/search/:query', async (req, res) => {
    const query = safeText(req.params.query, 120);
    if (!query) {
      res.json({ query: '', items: [], discoveryItems: [], mangaItems: [] });
      return;
    }

    const downloadableIds = getDownloadableMediaIdSet();
    const matchedOpen = searchOpenCinema(query).filter((m) => downloadableIds.has(m.id));
    const q = query.toLowerCase();
    const otherDownloadable = getAllDownloadableCatalog().filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.overview.toLowerCase().includes(q) ||
        m.genres.some((g) => g.toLowerCase().includes(q))
    );

    const [archiveLive, cccLive, wmcLive, pxbLive, pxlLive, discoveryItems, mangaItems] = await Promise.all([
      searchInternetArchivePlayable(query, 4),
      searchMediaCccCatalog(query, 3),
      searchWikimediaCatalog(query, 3),
      searchPixabayVideos(query, 3),
      searchPexelsVideos(query, 3),
      fetchUnifiedDiscoveryCatalog({ query, type: 'all' }),
      fetchMangaCatalog({ query, limit: 8 }),
    ]);

    const items = dedupeMedia([
      ...matchedOpen,
      ...otherDownloadable,
      ...archiveLive,
      ...cccLive,
      ...wmcLive,
      ...pxbLive,
      ...pxlLive,
    ]);
    res.json({ query, items, discoveryItems, mangaItems });
  });

  router.get('/info/:movieId', async (req, res) => {
    const movieId = safeText(req.params.movieId, 160);
    const media = await resolveMediaById(movieId);
    if (!media) {
      res.status(404).json({ error: 'Contenu introuvable.' });
      return;
    }
    res.json({ media });
  });

  router.get('/sources/:movieId', async (req, res) => {
    const movieId = safeText(req.params.movieId, 160);
    const media = await resolveMediaById(movieId);
    if (!media) {
      res.status(404).json({ error: 'Contenu introuvable.' });
      return;
    }

    const [adapterSources, archiveEnrichment, baseSubtitles] = await Promise.all([
      resolveAdapterStreamsForMedia(media),
      enrichMediaStreamsFromArchive(media).catch(() => ({ extraSources: [], extraSubtitles: [] })),
      fetchSubtitlesForMedia(media.id, media.title),
    ]);
    let localSources = resolveAuthorizedSourcesForMedia(media);

    // Live cross-match open-licensed streams (VF priority) if a metadata-only item has no resolved streams yet
    let crossMatchedSources: typeof localSources = [];
    if (localSources.length === 0 && archiveEnrichment.extraSources.length === 0 && adapterSources.length === 0) {
      const [iaVf, iaBase] = await Promise.all([
        searchInternetArchivePlayable(`${media.title} VF`, 1).catch(() => []),
        searchInternetArchivePlayable(media.title, 1).catch(() => []),
      ]);
      const match = [...iaVf, ...iaBase].find((cand) => {
        const a = cand.title.toLowerCase().replace(/[^a-z0-9]/g, '');
        const b = media.title.toLowerCase().replace(/[^a-z0-9]/g, '');
        return a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a));
      });
      if (match) {
        crossMatchedSources = resolveAuthorizedSourcesForMedia(match);
      }
    }

    // Deduplicate video sources by normalized URL and strictly prioritize VF -> VOSTFR -> Multi -> VO
    const seenSourceUrls = new Set<string>();
    const rawCombined = [
      ...localSources,
      ...archiveEnrichment.extraSources,
      ...adapterSources,
      ...crossMatchedSources,
    ].filter((s) => {
      const key = `${s.episodeNumber ?? 1}::${s.url}`;
      if (seenSourceUrls.has(key)) return false;
      seenSourceUrls.add(key);
      return true;
    });
    const allSources = sortVideoSourcesByVfPriority(rawCombined, 'vf');

    const requestedEpisode =
      typeof req.query.episode === 'string' && Number.isFinite(Number(req.query.episode))
        ? Math.max(1, Math.floor(Number(req.query.episode)))
        : null;
    const sources =
      requestedEpisode !== null
        ? (() => {
            const matched = allSources.filter((s) => (s.episodeNumber ?? 1) === requestedEpisode);
            return matched.length > 0 ? matched : allSources;
          })()
        : allSources;

    const subtitles = [...archiveEnrichment.extraSubtitles, ...baseSubtitles];
    const players = listPlayers().filter((p) => p.enabled && p.authorizationStatus === 'authorized');

    res.json({
      mediaId: media.id,
      authorizedOnly: true,
      sources,
      subtitles,
      players,
    });
  });

  router.get('/subtitles/archive', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const check = validateExternalUrl(rawUrl);
    if (!check.ok || !isAllowedSubtitleHost(check.url.hostname)) {
      res.status(400).send('WEBVTT\n\n00:00:01.000 --> 00:00:05.000\nSous-titres indisponibles.\n');
      return;
    }
    try {
      const upstream = await fetch(check.url.toString(), {
        headers: { 'User-Agent': 'KORA-SubtitleProxy/1.0' },
        signal: AbortSignal.timeout(5000),
      });
      if (!upstream.ok) {
        res.status(404).end();
        return;
      }
      const text = await upstream.text();
      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(convertSrtToVtt(text));
    } catch {
      res.status(502).end();
    }
  });

  router.get('/subtitles/:mediaId/:langFile', async (req, res) => {
    const mediaId = safeText(req.params.mediaId, 160);
    const rawLang = req.params.langFile.replace(/\.vtt$/i, '');
    const lang = safeText(rawLang, 12) || 'fr';
    const media = await resolveMediaById(mediaId);
    const title = media?.title ?? 'KORA Stream';
    const vtt = buildWebVttTrack(title, lang);
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.send(vtt);
  });

  function sanitizeDownloadFilename(requestedName: string): { utf8Name: string; asciiName: string } {
    const cleanFileBase =
      requestedName
        .replace(/[^\w.\-()\s\u00C0-\u017F]/g, '_')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 110) || 'kora-video.mp4';
    const utf8Name =
      cleanFileBase.endsWith('.mp4') || cleanFileBase.endsWith('.webm') ? cleanFileBase : `${cleanFileBase}.mp4`;
    const asciiName =
      utf8Name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\x20-\x7E]/g, '_')
        .replace(/["\\]/g, '') || 'kora-video.mp4';
    return { utf8Name, asciiName };
  }

  async function fetchUpstreamWithRedirects(
    initialUrl: string,
    options: { method?: 'GET' | 'HEAD'; headers?: Record<string, string>; signal?: AbortSignal }
  ): Promise<{ ok: true; response: Response; finalUrl: string } | { ok: false; status: number; error: string }> {
    const maxRetries = 2;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      let currentUrl = initialUrl;
      try {
        for (let hop = 0; hop <= 5; hop += 1) {
          const hopCheck = validateExternalUrl(currentUrl);
          if (!hopCheck.ok) {
            return { ok: false, status: 400, error: hopCheck.reason };
          }
          const candidate = await fetch(hopCheck.url.toString(), {
            method: options.method ?? 'GET',
            headers: options.headers,
            redirect: 'manual',
            signal: options.signal ?? AbortSignal.timeout(15000),
          });
          if (candidate.status >= 300 && candidate.status < 400) {
            const location = candidate.headers.get('location');
            await candidate.body?.cancel().catch(() => {});
            if (!location) {
              return { ok: false, status: 502, error: 'Redirection source incomplète.' };
            }
            currentUrl = new URL(location, hopCheck.url).toString();
            continue;
          }
          if (candidate.status >= 500 && attempt < maxRetries) {
            await candidate.body?.cancel().catch(() => {});
            await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
            break;
          }
          return { ok: true, response: candidate, finalUrl: hopCheck.url.toString() };
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return { ok: false, status: 499, error: 'Requête annulée.' };
        }
        if (attempt >= maxRetries) {
          return { ok: false, status: 502, error: 'Source momentanément injoignable.' };
        }
        await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
      }
    }
    return { ok: false, status: 502, error: 'Flux source temporairement indisponible.' };
  }

  // Probe stream size & Range support and issue a signed temporary KORA download ticket
  router.get('/download/probe', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const requestedName = typeof req.query.filename === 'string' ? req.query.filename.trim() : 'kora-video.mp4';

    const check = validateExternalUrl(rawUrl);
    if (!check.ok) {
      res.status(400).json({ error: check.reason });
      return;
    }

    const streamRecord = findAuthorizedDownloadStream(rawUrl) ?? findAuthorizedDownloadStream(check.url.toString());
    if (!streamRecord || (streamRecord.expires_at && new Date(streamRecord.expires_at).getTime() < Date.now())) {
      res.status(403).json({
        error: 'Téléchargement refusé : licence absente ou expirée.',
      });
      return;
    }

    const { utf8Name } = sanitizeDownloadFilename(requestedName);
    const { ticket, expiresAt } = createDownloadTicket(
      streamRecord.stream_url,
      utf8Name,
      45 * 60 * 1000,
      streamRecord.media_id
    );

    const probed = await fetchUpstreamWithRedirects(streamRecord.stream_url, {
      method: 'GET',
      headers: {
        'User-Agent': 'KORA-Downloader/2.0',
        Range: 'bytes=0-0',
      },
      signal: AbortSignal.timeout(10000),
    });

    let totalBytes: number | null = null;
    let acceptRanges = true;
    let contentType = 'video/mp4';

    if (probed.ok) {
      const contentRange = probed.response.headers.get('content-range');
      const totalMatch = contentRange?.match(/\/(\d+)$/);
      if (totalMatch) {
        totalBytes = Number(totalMatch[1]);
      } else {
        const cl = probed.response.headers.get('content-length');
        if (cl && Number(cl) > 100) totalBytes = Number(cl);
      }
      acceptRanges = probed.response.status === 206 || probed.response.headers.get('accept-ranges') === 'bytes';
      contentType = probed.response.headers.get('content-type') || 'video/mp4';
      await probed.response.body?.cancel().catch(() => {});
    }

    const defaultLicenseExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    res.json({
      authorized: true,
      ticket,
      expiresAt,
      licenseExpiresAt: streamRecord.expires_at || defaultLicenseExpiry,
      totalBytes,
      acceptRanges,
      contentType,
      filename: utf8Name,
      downloadUrl: `/api/download/stream?ticket=${encodeURIComponent(ticket)}`,
    });
  });

  // Same-origin binary download proxy supporting Range chunks & signed temporary tickets (zero HTTP 500)
  router.get('/download/stream', async (req, res) => {
    const rawTicket = typeof req.query.ticket === 'string' ? req.query.ticket.trim() : '';
    let rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    let requestedName = typeof req.query.filename === 'string' ? req.query.filename.trim() : 'kora-video.mp4';

    if (rawTicket) {
      const verified = verifyDownloadTicket(rawTicket);
      if (!verified) {
        res.status(403).json({ error: 'Lien temporaire expiré ou invalide.' });
        return;
      }
      rawUrl = verified.url;
      requestedName = verified.filename || requestedName;
    }

    const urlCheck = validateExternalUrl(rawUrl);
    if (!urlCheck.ok) {
      res.status(400).json({ error: urlCheck.reason });
      return;
    }

    if (!isAuthorizedDownloadUrl(rawUrl) && !isAuthorizedDownloadUrl(urlCheck.url.toString())) {
      res.status(403).json({
        error: 'Téléchargement refusé : cette source ne dispose pas d’une autorisation valide.',
      });
      return;
    }

    const { utf8Name, asciiName } = sanitizeDownloadFilename(requestedName);

    const abortController = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    const forwardHeaders: Record<string, string> = {
      'User-Agent': 'KORA-Downloader/2.0',
    };
    if (typeof req.headers.range === 'string' && /^bytes=\d+-\d*$/.test(req.headers.range)) {
      forwardHeaders.Range = req.headers.range;
    }

    try {
      const result = await fetchUpstreamWithRedirects(urlCheck.url.toString(), {
        method: 'GET',
        headers: forwardHeaders,
        signal: abortController.signal,
      });

      if (!result.ok) {
        if (result.status !== 499 && !res.headersSent) {
          res.status(result.status >= 500 ? 502 : result.status).json({ error: result.error });
        }
        return;
      }

      const upstream = result.response;
      if (!upstream.ok || !upstream.body) {
        const safeStatus = upstream.status >= 500 ? 502 : upstream.status || 502;
        await upstream.body?.cancel().catch(() => {});
        res.status(safeStatus).json({ error: 'Flux source temporairement indisponible.' });
        return;
      }

      res.status(upstream.status);
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'video/mp4');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(utf8Name)}`
      );
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      const contentLength = upstream.headers.get('content-length');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      const acceptRanges = upstream.headers.get('accept-ranges');
      if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);

      const nodeStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
      nodeStream.on('error', () => {
        if (!res.headersSent) {
          res.status(502).end();
        } else {
          res.end();
        }
      });
      nodeStream.pipe(res);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      if (!res.headersSent) {
        res.status(502).json({ error: 'Impossible de transférer le fichier depuis KORA.' });
      }
    }
  });

  router.get('/download/:encodedVideoUrl', (req, res) => {
    let decodedUrl = '';
    try {
      decodedUrl = decodeURIComponent(req.params.encodedVideoUrl);
    } catch {
      res.status(400).json({ error: 'URL encodée invalide.' });
      return;
    }

    const check = validateExternalUrl(decodedUrl);
    if (!check.ok) {
      res.status(400).json({ error: check.reason });
      return;
    }

    const streamRecord = findAuthorizedDownloadStream(decodedUrl) ?? findAuthorizedDownloadStream(check.url.toString());
    if (!streamRecord || (streamRecord.expires_at && new Date(streamRecord.expires_at).getTime() < Date.now())) {
      res.status(403).json({
        error: 'Téléchargement refusé : cette source ne dispose pas d’une autorisation valide.',
      });
      return;
    }

    const filename = typeof req.query.filename === 'string' ? req.query.filename : 'kora-video.mp4';
    const { utf8Name } = sanitizeDownloadFilename(filename);
    const { ticket, expiresAt } = createDownloadTicket(
      streamRecord.stream_url,
      utf8Name,
      45 * 60 * 1000,
      streamRecord.media_id
    );
    const proxyUrl = `/api/download/stream?ticket=${encodeURIComponent(ticket)}`;

    res.json({
      authorized: true,
      downloadUrl: proxyUrl,
      ticket,
      expiresAt,
      licenseExpiresAt: streamRecord.expires_at || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      notice: 'Téléchargement direct KORA prêt (lien temporaire signé, aucune redirection externe).',
    });
  });

  // ---------------- KORA MEDIA DETECTOR, EXTRACTOR MANIFEST & HLS INSPECTOR ----------------
  router.get('/extractors/manifest', (_req, res) => {
    res.json(getKoraExtractorManifest());
  });

  router.post('/media/detect', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Veuillez saisir une URL http(s) valide.' });
      return;
    }
    const report = await detectMediaResources(rawUrl);
    res.json(report);
  });

  router.post('/media/hls-inspect', async (req, res) => {
    const rawTicketUrl = typeof req.body?.ticketUrl === 'string' ? req.body.ticketUrl.trim() : '';
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    let playlistUrl = '';

    if (rawTicketUrl) {
      try {
        const parsed = new URL(rawTicketUrl, 'http://localhost');
        const ticketParam = parsed.searchParams.get('ticket') || '';
        const verified = verifyDownloadTicket(ticketParam);
        if (!verified || verified.mediaId !== 'detected:open') {
          res.status(403).json({ error: 'Jeton de playlist HLS invalide ou expiré.' });
          return;
        }
        playlistUrl = verified.url;
      } catch {
        res.status(400).json({ error: 'Format de jeton HLS invalide.' });
        return;
      }
    } else if (rawUrl && isAuthorizedDownloadUrl(rawUrl)) {
      playlistUrl = rawUrl;
    } else {
      res.status(403).json({ error: 'Source HLS non autorisée pour le téléchargement.' });
      return;
    }

    const inspected = await inspectHlsSegmentsForDownload(playlistUrl);
    if (!inspected.ok) {
      res.status(400).json({ error: inspected.error });
      return;
    }
    res.json(inspected);
  });

  router.get('/media/fetch', async (req, res) => {
    const rawTicket = typeof req.query.ticket === 'string' ? req.query.ticket.trim() : '';
    if (!rawTicket) {
      res.status(400).json({ error: 'Jeton de téléchargement requis.' });
      return;
    }
    const verified = verifyDownloadTicket(rawTicket);
    if (!verified || verified.mediaId !== 'detected:open') {
      res.status(403).json({ error: 'Lien temporaire expiré ou non autorisé.' });
      return;
    }

    const urlCheck = validateExternalUrl(verified.url);
    if (!urlCheck.ok) {
      res.status(400).json({ error: urlCheck.reason });
      return;
    }

    const { utf8Name, asciiName } = sanitizeDownloadFilename(verified.filename || 'kora-media.mp4');
    const abortController = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    const forwardHeaders: Record<string, string> = {
      'User-Agent': 'KORA-Downloader/2.0',
    };
    if (typeof req.headers.range === 'string' && /^bytes=\d+-\d*$/.test(req.headers.range)) {
      forwardHeaders.Range = req.headers.range;
    }

    try {
      const result = await fetchUpstreamWithRedirects(urlCheck.url.toString(), {
        method: 'GET',
        headers: forwardHeaders,
        signal: abortController.signal,
      });

      if (!result.ok) {
        if (result.status !== 499 && !res.headersSent) {
          res.status(result.status >= 500 ? 502 : result.status).json({ error: result.error });
        }
        return;
      }

      const upstream = result.response;
      const upstreamCt = (upstream.headers.get('content-type') || 'application/octet-stream').toLowerCase();
      if (!upstream.ok || !upstream.body || upstreamCt.includes('text/html')) {
        const safeStatus = upstreamCt.includes('text/html')
          ? 415
          : upstream.status >= 500
            ? 502
            : upstream.status || 502;
        await upstream.body?.cancel().catch(() => {});
        res.status(safeStatus).json({ error: 'La ressource distante n’est pas un flux média valide.' });
        return;
      }

      res.status(upstream.status);
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/octet-stream');
      if (req.query.download === '1') {
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(utf8Name)}`
        );
      }
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      const contentLength = upstream.headers.get('content-length');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      const acceptRanges = upstream.headers.get('accept-ranges');
      if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);

      const nodeStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      nodeStream.pipe(res);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      if (!res.headersSent) {
        res.status(502).json({ error: 'Impossible de récupérer le flux média vérifié.' });
      }
    }
  });

  // ---------------- KORA CLOUD SYNC (FAVORITES, BOOKMARKS, LIBRARY) ----------------
  function buildCloudSyncState(userId: string): CloudSyncState {
    const bookmarkRows = db
      .prepare('SELECT id, title, url, created_at FROM browser_bookmarks WHERE user_id = ? ORDER BY created_at DESC LIMIT 60')
      .all(userId) as Array<{ id: string; title: string; url: string; created_at: string }>;

    const cloudRows = db
      .prepare(
        'SELECT id, media_id, title, category, episode_label, quality, size_mb, synced_at FROM cloud_library_items WHERE user_id = ? ORDER BY synced_at DESC LIMIT 120'
      )
      .all(userId) as Array<{
      id: string;
      media_id: string;
      title: string;
      category: MediaCategory;
      episode_label: string;
      quality: string;
      size_mb: number | null;
      synced_at: string;
    }>;

    const favCount = (
      db.prepare('SELECT COUNT(*) as c FROM favorites WHERE user_id = ?').get(userId) as { c: number }
    ).c;
    const histCount = (
      db.prepare('SELECT COUNT(*) as c FROM watch_history WHERE user_id = ?').get(userId) as { c: number }
    ).c;

    const bookmarks: BrowserBookmarkEntry[] = bookmarkRows.map((b) => ({
      id: b.id,
      title: b.title,
      url: b.url,
      createdAt: b.created_at,
    }));

    const cloudItems: CloudLibraryItem[] = cloudRows.map((c) => ({
      id: c.id,
      mediaId: c.media_id,
      title: c.title,
      category: c.category,
      episodeLabel: c.episode_label,
      quality: c.quality,
      sizeMb: c.size_mb,
      syncedAt: c.synced_at,
    }));

    const latestDates = [
      ...bookmarks.map((b) => b.createdAt),
      ...cloudItems.map((c) => c.syncedAt),
    ].sort();

    return {
      bookmarks,
      cloudItems,
      favoritesCount: favCount,
      historyCount: histCount,
      lastSyncedAt: latestDates.length > 0 ? latestDates[latestDates.length - 1] : null,
    };
  }

  router.get('/cloud/library', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json(buildCloudSyncState(req.user!.id));
  });

  router.post('/cloud/sync', requireAuth, (req: AuthenticatedRequest, res) => {
    const userId = req.user!.id;
    const now = new Date().toISOString();

    const rawBookmarks = Array.isArray(req.body?.bookmarks) ? (req.body.bookmarks as Array<Record<string, unknown>>) : [];
    const rawDownloads = Array.isArray(req.body?.downloads) ? (req.body.downloads as Array<Record<string, unknown>>) : [];

    const upsertBookmark = db.prepare(
      `INSERT INTO browser_bookmarks (id, user_id, title, url, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, url) DO UPDATE SET title = excluded.title`
    );

    const upsertCloudItem = db.prepare(
      `INSERT INTO cloud_library_items (id, user_id, media_id, title, category, episode_label, quality, size_mb, synced_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, media_id, episode_label) DO UPDATE SET
         title = excluded.title,
         quality = excluded.quality,
         size_mb = excluded.size_mb,
         synced_at = excluded.synced_at`
    );

    const tx = db.transaction(() => {
      for (const b of rawBookmarks.slice(0, 40)) {
        const rawUrl = typeof b?.url === 'string' ? b.url.trim() : '';
        const urlCheck = validateExternalUrl(rawUrl);
        if (!urlCheck.ok) continue;
        const title = safeText(b?.title, 120) || urlCheck.url.hostname;
        upsertBookmark.run(`bm-${crypto.randomUUID().slice(0, 8)}`, userId, title, urlCheck.url.toString(), now);
      }

      const allowedCategories = new Set<MediaCategory>(['movies', 'series', 'anime', 'football']);
      for (const d of rawDownloads.slice(0, 80)) {
        const mediaId = safeText(d?.mediaId, 160);
        const title = safeText(d?.title, 200);
        if (!mediaId || !title) continue;
        const rawCategory = typeof d?.category === 'string' ? (d.category.trim() as MediaCategory) : 'movies';
        const category: MediaCategory = allowedCategories.has(rawCategory) ? rawCategory : 'movies';
        const episodeLabel = safeText(d?.episodeLabel, 80) || 'Complet';
        const quality = safeText(d?.quality, 24) || '1080p';
        const sizeMb = typeof d?.sizeMb === 'number' && Number.isFinite(d.sizeMb) ? d.sizeMb : null;
        upsertCloudItem.run(
          `cld-${crypto.randomUUID().slice(0, 8)}`,
          userId,
          mediaId,
          title,
          category,
          episodeLabel,
          quality,
          sizeMb,
          now
        );
      }
    });

    tx();
    res.json(buildCloudSyncState(userId));
  });

  router.delete('/cloud/bookmarks/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const id = safeText(req.params.id, 80);
    db.prepare('DELETE FROM browser_bookmarks WHERE id = ? AND user_id = ?').run(id, req.user!.id);
    res.json(buildCloudSyncState(req.user!.id));
  });

  router.get('/recommendations/:userId', async (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const excludeId = typeof req.query.excludeId === 'string' ? safeText(req.query.excludeId, 160) : '';
    const rawCategory = typeof req.query.category === 'string' ? safeText(req.query.category, 30) : '';
    let targetCategory: MediaCategory | '' =
      rawCategory === 'movies' || rawCategory === 'series' || rawCategory === 'anime' || rawCategory === 'football'
        ? rawCategory
        : '';
    const rawGenres = typeof req.query.genres === 'string' ? safeText(req.query.genres, 200) : '';
    let targetGenres = rawGenres
      ? rawGenres
          .split(',')
          .map((g) => g.trim().toLowerCase())
          .filter(Boolean)
      : [];
    const targetTitle = typeof req.query.title === 'string' ? safeText(req.query.title, 140).toLowerCase() : '';

    let includeMature = false;
    if (excludeId && (!targetCategory || targetGenres.length === 0)) {
      const activeMedia = await resolveMediaById(excludeId).catch(() => null);
      if (activeMedia) {
        if (!targetCategory) targetCategory = activeMedia.category;
        if (targetGenres.length === 0) {
          targetGenres = activeMedia.genres.map((g) => g.toLowerCase());
        }
        if (activeMedia.isMature) includeMature = true;
      }
    }

    const userGenres = new Set<string>(targetGenres);
    if (req.user) {
      const favRows = db
        .prepare('SELECT media_type, genres_json FROM favorites WHERE user_id = ? ORDER BY created_at DESC LIMIT 8')
        .all(req.user.id) as Array<{ media_type: string; genres_json: string }>;
      for (const f of favRows) {
        if (!targetCategory && (f.media_type === 'movies' || f.media_type === 'series' || f.media_type === 'anime')) {
          targetCategory = f.media_type;
        }
        try {
          const parsed = JSON.parse(f.genres_json) as string[];
          for (const g of parsed) userGenres.add(g.toLowerCase());
        } catch {
          // Ignore malformed genres_json
        }
      }
    }

    const preferFrench =
      userGenres.has('vf') ||
      targetTitle.includes('vf') ||
      targetTitle.includes('version française') ||
      targetTitle.includes('french');

    const pool = getAllDownloadableCatalog().filter(
      (item) => item.id !== excludeId && (includeMature || !item.isMature)
    );

    const scored = pool.map((item) => {
      let score = Math.random() * 6;
      if (targetCategory && item.category === targetCategory) {
        score += 120;
      }
      const itemGenres = item.genres.map((g) => g.toLowerCase());
      for (const g of itemGenres) {
        if (userGenres.has(g)) {
          score += 25;
        }
      }
      const itemYear = Number(item.year);
      if (Number.isFinite(itemYear) && itemYear >= 2000) {
        score += 15;
      } else if (Number.isFinite(itemYear) && itemYear > 0 && itemYear < 1965 && targetCategory !== 'movies') {
        score -= 20;
      }
      const itemHasVf =
        itemGenres.includes('vf') ||
        item.title.toLowerCase().includes('(vf)') ||
        item.title.toLowerCase().includes('version française');
      if (preferFrench && itemHasVf) {
        score += 15;
      }
      return { item, score };
    });

    scored.sort((a, b) => b.score - a.score);
    const sameCategoryFirst = targetCategory
      ? scored.filter((s) => s.item.category === targetCategory).map((s) => s.item)
      : [];
    const others = targetCategory
      ? scored.filter((s) => s.item.category !== targetCategory).map((s) => s.item)
      : scored.map((s) => s.item);

    const recommendations = (sameCategoryFirst.length >= 6 ? sameCategoryFirst : [...sameCategoryFirst, ...others]).slice(
      0,
      12
    );
    res.json({ items: recommendations });
  });

  // ---------------- USER MEDIA SUGGESTIONS & ADMIN REQUEST QUEUE ----------------
  router.post('/requests', (req: AuthenticatedRequest, res) => {
    const title = safeText(req.body?.title, 160);
    if (title.length < 2) {
      res.status(400).json({ error: 'Veuillez saisir un titre valide (2 caractères minimum).' });
      return;
    }

    const category = safeText(req.body?.category, 30) || 'anime';
    const externalId = safeText(req.body?.externalId, 160);
    const poster = safeText(req.body?.poster, 500);
    const note = safeText(req.body?.note, 400);
    const requestedBy = req.user ? req.user.name : safeText(req.body?.requestedBy, 60) || 'Invité KORA';

    const existing = db
      .prepare("SELECT * FROM media_requests WHERE lower(title) = lower(?) AND status = 'pending' LIMIT 1")
      .get(title) as
      | {
          id: string;
          title: string;
          category: string;
          external_id: string;
          poster: string;
          note: string;
          requested_by: string;
          status: 'pending' | 'fulfilled' | 'rejected';
          created_at: string;
          resolved_at: string | null;
        }
      | undefined;

    if (existing) {
      res.json({
        ok: true,
        alreadyPending: true,
        request: {
          id: existing.id,
          title: existing.title,
          category: existing.category,
          externalId: existing.external_id,
          poster: existing.poster,
          note: existing.note,
          requestedBy: existing.requested_by,
          status: existing.status,
          createdAt: existing.created_at,
          resolvedAt: existing.resolved_at,
        } satisfies MediaSuggestionRequest,
      });
      return;
    }

    const id = `req-${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO media_requests (id, title, category, external_id, poster, note, requested_by, user_id, status, created_at, resolved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, NULL)`
    ).run(id, title, category, externalId, poster, note, requestedBy, req.user?.id ?? null, now);

    const request: MediaSuggestionRequest = {
      id,
      title,
      category,
      externalId,
      poster,
      note,
      requestedBy,
      status: 'pending',
      createdAt: now,
      resolvedAt: null,
    };
    res.status(201).json({ ok: true, alreadyPending: false, request });
  });

  router.get('/admin/requests', requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT * FROM media_requests
         ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC
         LIMIT 100`
      )
      .all() as Array<{
      id: string;
      title: string;
      category: string;
      external_id: string;
      poster: string;
      note: string;
      requested_by: string;
      status: 'pending' | 'fulfilled' | 'rejected';
      created_at: string;
      resolved_at: string | null;
    }>;

    const requests: MediaSuggestionRequest[] = rows.map((r) => ({
      id: r.id,
      title: r.title,
      category: r.category,
      externalId: r.external_id,
      poster: r.poster,
      note: r.note,
      requestedBy: r.requested_by,
      status: r.status,
      createdAt: r.created_at,
      resolvedAt: r.resolved_at,
    }));

    res.json({ requests });
  });

  router.patch('/admin/requests/:id', requireAdmin, (req, res) => {
    const id = safeText(req.params.id, 80);
    const status = req.body?.status;
    if (status !== 'pending' && status !== 'fulfilled' && status !== 'rejected') {
      res.status(400).json({ error: 'Statut de demande invalide.' });
      return;
    }

    const resolvedAt = status === 'pending' ? null : new Date().toISOString();
    const info = db
      .prepare('UPDATE media_requests SET status = ?, resolved_at = ? WHERE id = ?')
      .run(status, resolvedAt, id);

    if (info.changes === 0) {
      res.status(404).json({ error: 'Suggestion introuvable.' });
      return;
    }

    const r = db.prepare('SELECT * FROM media_requests WHERE id = ?').get(id) as {
      id: string;
      title: string;
      category: string;
      external_id: string;
      poster: string;
      note: string;
      requested_by: string;
      status: 'pending' | 'fulfilled' | 'rejected';
      created_at: string;
      resolved_at: string | null;
    };

    res.json({
      request: {
        id: r.id,
        title: r.title,
        category: r.category,
        externalId: r.external_id,
        poster: r.poster,
        note: r.note,
        requestedBy: r.requested_by,
        status: r.status,
        createdAt: r.created_at,
        resolvedAt: r.resolved_at,
      } satisfies MediaSuggestionRequest,
    });
  });

  router.get('/history/:userId', requireAuth, (req: AuthenticatedRequest, res) => {
    const userId = safeText(req.params.userId, 80);
    if (req.user!.id !== userId && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Accès non autorisé à cet historique.' });
      return;
    }

    const rows = db
      .prepare('SELECT * FROM watch_history WHERE user_id = ? ORDER BY updated_at DESC LIMIT 30')
      .all(userId) as Array<{
      id: string;
      user_id: string;
      media_id: string;
      media_type: MediaCategory;
      title: string;
      poster: string;
      backdrop: string;
      episode_label: string;
      position_seconds: number;
      duration_seconds: number;
      completed: number;
      updated_at: string;
    }>;

    const history: WatchHistoryEntry[] = rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      mediaId: r.media_id,
      mediaType: r.media_type,
      title: r.title,
      poster: r.poster,
      backdrop: r.backdrop,
      episodeLabel: r.episode_label,
      positionSeconds: r.position_seconds,
      durationSeconds: r.duration_seconds,
      completed: Boolean(r.completed),
      updatedAt: r.updated_at,
    }));

    res.json({ history });
  });

  // ---------------- MEDIA COMMENTS ----------------
  router.get('/comments/:mediaId', (req, res) => {
    const mediaId = safeText(req.params.mediaId, 160);
    const rows = db
      .prepare('SELECT id, media_id, author_name, content, created_at FROM comments WHERE media_id = ? ORDER BY created_at DESC LIMIT 50')
      .all(mediaId) as Array<{
      id: string;
      media_id: string;
      author_name: string;
      content: string;
      created_at: string;
    }>;

    res.json({
      comments: rows.map((r) => ({
        id: r.id,
        mediaId: r.media_id,
        authorName: r.author_name,
        content: r.content,
        createdAt: r.created_at,
      })),
    });
  });

  router.post('/comments/:mediaId', (req: AuthenticatedRequest, res) => {
    const mediaId = safeText(req.params.mediaId, 160);
    const content = safeText(req.body?.content, 500);
    if (!mediaId || !content) {
      res.status(400).json({ error: 'Le commentaire ne peut pas être vide.' });
      return;
    }

    const authorName = req.user ? req.user.name : safeText(req.body?.authorName, 40) || 'Invité KORA';
    const id = `cmt-${crypto.randomUUID().slice(0, 10)}`;
    const createdAt = new Date().toISOString();

    db.prepare(
      'INSERT INTO comments (id, media_id, user_id, author_name, content, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(id, mediaId, req.user?.id ?? null, authorName, content, createdAt);

    res.status(201).json({
      comment: { id, mediaId, authorName, content, createdAt },
    });
  });

  // ---------------- USER FAVORITES & WATCH PROGRESS ----------------
  router.get('/favorites', requireAuth, (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare('SELECT * FROM favorites WHERE user_id = ? ORDER BY created_at DESC')
      .all(req.user!.id) as Array<{
      media_id: string;
      media_type: MediaCategory;
      title: string;
      poster: string;
      backdrop: string;
      year: string;
      rating: number;
      genres_json: string;
      overview: string;
      created_at: string;
    }>;

    const favorites: FavoriteEntry[] = rows.map((r) => ({
      mediaId: r.media_id,
      mediaType: r.media_type,
      title: r.title,
      poster: r.poster,
      backdrop: r.backdrop,
      year: r.year,
      rating: r.rating,
      genres: JSON.parse(r.genres_json) as string[],
      overview: r.overview,
      createdAt: r.created_at,
    }));

    res.json({ favorites });
  });

  router.post('/favorites', requireAuth, (req: AuthenticatedRequest, res) => {
    const mediaId = safeText(req.body?.mediaId, 160);
    const title = safeText(req.body?.title, 200);
    const mediaType = (req.body?.mediaType as MediaCategory) || 'movies';
    if (!mediaId || !title) {
      res.status(400).json({ error: 'mediaId et title requis.' });
      return;
    }

    db.prepare(
      `INSERT INTO favorites (user_id, media_id, media_type, title, poster, backdrop, year, rating, genres_json, overview, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, media_id) DO UPDATE SET title = excluded.title`
    ).run(
      req.user!.id,
      mediaId,
      mediaType,
      title,
      safeText(req.body?.poster, 500),
      safeText(req.body?.backdrop, 500),
      safeText(req.body?.year, 16) || '—',
      Number(req.body?.rating) || 0,
      JSON.stringify(Array.isArray(req.body?.genres) ? req.body.genres.slice(0, 5) : []),
      safeText(req.body?.overview, 1000),
      new Date().toISOString()
    );

    res.status(201).json({ ok: true });
  });

  router.delete('/favorites/:mediaId', requireAuth, (req: AuthenticatedRequest, res) => {
    const mediaId = safeText(req.params.mediaId, 160);
    db.prepare('DELETE FROM favorites WHERE user_id = ? AND media_id = ?').run(req.user!.id, mediaId);
    res.json({ ok: true });
  });

  router.post('/history', requireAuth, (req: AuthenticatedRequest, res) => {
    const mediaId = safeText(req.body?.mediaId, 160);
    const title = safeText(req.body?.title, 200);
    if (!mediaId || !title) {
      res.status(400).json({ error: 'mediaId et title requis.' });
      return;
    }

    const positionSeconds = Math.max(0, Math.floor(Number(req.body?.positionSeconds) || 0));
    const durationSeconds = Math.max(0, Math.floor(Number(req.body?.durationSeconds) || 0));
    const completed = durationSeconds > 0 && positionSeconds >= durationSeconds * 0.92 ? 1 : 0;

    db.prepare(
      `INSERT INTO watch_history (
        id, user_id, media_id, media_type, title, poster, backdrop,
        episode_label, position_seconds, duration_seconds, completed, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, media_id) DO UPDATE SET
        episode_label = excluded.episode_label,
        position_seconds = excluded.position_seconds,
        duration_seconds = excluded.duration_seconds,
        completed = excluded.completed,
        updated_at = excluded.updated_at`
    ).run(
      `hist-${crypto.randomUUID().slice(0, 10)}`,
      req.user!.id,
      mediaId,
      (req.body?.mediaType as MediaCategory) || 'movies',
      title,
      safeText(req.body?.poster, 500),
      safeText(req.body?.backdrop, 500),
      safeText(req.body?.episodeLabel, 80),
      positionSeconds,
      durationSeconds,
      completed,
      new Date().toISOString()
    );

    res.json({ ok: true });
  });

  router.delete('/history/:mediaId', requireAuth, (req: AuthenticatedRequest, res) => {
    const mediaId = safeText(req.params.mediaId, 160);
    db.prepare('DELETE FROM watch_history WHERE user_id = ? AND media_id = ?').run(req.user!.id, mediaId);
    res.json({ ok: true });
  });

  // ---------------- ADMIN CONSOLE ENDPOINTS ----------------
  router.get('/admin/overview', requireAdmin, (_req, res) => {
    const streams = db.prepare('SELECT * FROM authorized_streams ORDER BY created_at DESC').all();
    res.json({
      providers: listProviders(),
      players: listPlayers(),
      movieBoxMirrors: SEED_MOVIEBOX_MIRRORS,
      apiKeys: listApiKeyStatuses(),
      authorizedStreams: streams,
    });
  });

  router.post('/admin/providers', requireAdmin, (req, res) => {
    const result = createModularProvider({
      name: req.body?.name,
      baseUrl: req.body?.baseUrl,
      categories: Array.isArray(req.body?.categories) ? (req.body.categories as ProviderCategory[]) : ['Films'],
      licenseNote: req.body?.licenseNote ?? '',
      authorized: Boolean(req.body?.authorized),
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.status(201).json({ provider: result.provider });
  });

  router.patch('/admin/providers/:id', requireAdmin, (req, res) => {
    const id = safeText(req.params.id, 80);
    const result = updateProviderState(id, {
      enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
      authorizationStatus: req.body?.authorizationStatus as AuthorizationStatus | undefined,
      licenseNote: typeof req.body?.licenseNote === 'string' ? req.body.licenseNote : undefined,
      priority: typeof req.body?.priority === 'number' ? req.body.priority : undefined,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ provider: result.provider });
  });

  router.delete('/admin/providers/:id', requireAdmin, (req, res) => {
    const id = safeText(req.params.id, 80);
    const result = deleteCustomProvider(id);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ ok: true });
  });

  router.post('/admin/providers/activate-all', requireAdmin, (_req, res) => {
    const result = activateAllCompatibleProviders();
    res.json({
      ...result,
      failover: getFailoverStatusSnapshot(),
    });
  });

  router.post('/admin/providers/failover-prefer', requireAdmin, (req, res) => {
    const domain = req.body?.domain as FailoverDomain | undefined;
    const providerId = safeText(req.body?.providerId, 80);
    if (
      domain !== 'movies' &&
      domain !== 'series' &&
      domain !== 'anime' &&
      domain !== 'manga' &&
      domain !== 'football'
    ) {
      res.status(400).json({ error: 'Domaine de bascule invalide.' });
      return;
    }
    const updated = setPreferredProvider(domain, providerId);
    if (!updated.ok) {
      res.status(400).json({ error: updated.error });
      return;
    }
    res.json({ failover: updated.snapshot });
  });

  router.post('/admin/providers/verify-all', requireAdmin, async (_req, res) => {
    const report = await verifyAllSources();
    res.json(report);
  });

  router.post('/admin/providers/:id/refresh', requireAdmin, async (req, res) => {
    const id = safeText(req.params.id, 80);
    const result = await refreshProviderHealth(id);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ provider: result.provider });
  });

  router.patch('/admin/players/:id', requireAdmin, (req, res) => {
    const id = safeText(req.params.id, 80);
    const result = updatePlayerState(id, {
      enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
      authorizationStatus: req.body?.authorizationStatus as AuthorizationStatus | undefined,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ player: result.player });
  });

  router.post('/admin/secrets', requireAdmin, (req, res) => {
    const keyName = req.body?.keyName;
    const value = typeof req.body?.value === 'string' ? req.body.value : '';
    if (
      keyName !== 'TMDB_API_KEY' &&
      keyName !== 'OPENSUBTITLES_API_KEY' &&
      keyName !== 'FOOTBALL_API_KEY' &&
      keyName !== 'PIXABAY_API_KEY' &&
      keyName !== 'PEXELS_API_KEY'
    ) {
      res.status(400).json({ error: 'Clé API non reconnue.' });
      return;
    }
    setVaultApiKey(keyName, value);
    res.json({ apiKeys: listApiKeyStatuses() });
  });

  router.post('/admin/authorized-streams', requireAdmin, (req, res) => {
    const mediaId = safeText(req.body?.mediaId, 160);
    const title = safeText(req.body?.title, 200);
    const streamUrl = safeText(req.body?.streamUrl, 600);
    const licenseLabel = safeText(req.body?.licenseLabel, 240);

    if (!mediaId || !title || !licenseLabel) {
      res.status(400).json({ error: 'mediaId, titre et mention de licence requis.' });
      return;
    }
    const urlCheck = validateExternalUrl(streamUrl);
    if (!urlCheck.ok) {
      res.status(400).json({ error: urlCheck.reason });
      return;
    }

    const rawExpiresAt = typeof req.body?.expiresAt === 'string' && req.body.expiresAt.trim() ? req.body.expiresAt.trim() : null;
    const id = `str-${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(
      `INSERT INTO authorized_streams (
        id, media_id, title, category, quality, player_type,
        stream_url, language, license_label, authorized_download, broadcaster_name, expires_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      mediaId,
      title,
      safeText(req.body?.category, 30) || 'movies',
      safeText(req.body?.quality, 20) || '1080p',
      req.body?.playerType === 'hls' ? 'hls' : 'mp4',
      urlCheck.url.toString(),
      safeText(req.body?.language, 40) || 'FR / EN',
      licenseLabel,
      req.body?.authorizedDownload ? 1 : 0,
      safeText(req.body?.broadcasterName, 80) || 'Diffuseur Autorisé',
      rawExpiresAt,
      new Date().toISOString()
    );

    const streams = db.prepare('SELECT * FROM authorized_streams ORDER BY created_at DESC').all();
    res.status(201).json({ authorizedStreams: streams });
  });

  router.delete('/admin/authorized-streams/:id', requireAdmin, (req, res) => {
    const id = safeText(req.params.id, 80);
    db.prepare('DELETE FROM authorized_streams WHERE id = ?').run(id);
    const streams = db.prepare('SELECT * FROM authorized_streams ORDER BY created_at DESC').all();
    res.json({ authorizedStreams: streams });
  });

  // ---------------- MODULAR ADAPTER FAMILIES & MOVIEBOX MIRRORS ----------------
  router.get('/adapters', requireAdmin, (_req, res) => {
    res.json({ adapters: listAdapterFamilies() });
  });

  router.patch('/adapters/:familyId', requireAdmin, (req, res) => {
    const familyId = safeText(req.params.familyId, 40);
    const result = updateAdapterConfig(familyId, {
      enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
      activeBaseUrl: typeof req.body?.activeBaseUrl === 'string' ? req.body.activeBaseUrl : undefined,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ adapter: result.family });
  });

  router.post('/adapters/:familyId/test', requireAdmin, async (req, res) => {
    const familyId = safeText(req.params.familyId, 40);
    const result = await testAdapterFamily(familyId);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ adapter: result.family });
  });

  router.post('/adapters/moviebox/discover-mirrors', requireAdmin, async (req, res) => {
    const candidates = Array.isArray(req.body?.candidates)
      ? (req.body.candidates as unknown[]).filter((c): c is string => typeof c === 'string')
      : [];
    const mirrors = await discoverMovieBoxMirrors(candidates);
    res.json({ mirrors });
  });

  // ---------------- UNIFIED RESEARCH REGISTRY ----------------
  router.get('/admin/research-registry', requireAdmin, (_req, res) => {
    res.json(getResearchRegistryPayload());
  });

  router.post('/admin/research-registry/probe', requireAdmin, async (_req, res) => {
    const payload = await probeCatalogResearchApis();
    res.json(payload);
  });

  router.post('/admin/research-registry/wire-all', requireAdmin, async (_req, res) => {
    const result = await wireAllResearchEntries();
    res.json(result);
  });

  router.post('/admin/research-registry/wire/:id', requireAdmin, (req, res) => {
    const id = safeText(req.params.id, 120);
    const result = wireSingleResearchEntry(id);
    if (!result.ok) {
      res.status(400).json({ error: result.error, payload: result.payload });
      return;
    }
    res.json(result.payload);
  });

  return router;
}
