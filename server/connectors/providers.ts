import crypto from 'node:crypto';
import { db } from '../db.js';
import { safeText, validateExternalUrl } from '../security.js';
import { syncVerifiedResearchProviders } from './researchRegistry.js';
import type {
  AuthorizationStatus,
  MediaItem,
  PlayerAdapter,
  ProviderCategory,
  ProviderConnector,
  VideoSource,
} from '../../src/types/kora.js';

interface ProviderRow {
  id: string;
  name: string;
  kind: 'extension' | 'service' | 'custom';
  base_url: string;
  categories_json: string;
  enabled: number;
  authorization_status: AuthorizationStatus;
  license_note: string;
  health_status: 'online' | 'degraded' | 'offline' | 'unverified';
  last_checked_at: string | null;
  latency_ms: number | null;
  priority: number;
  capabilities_json: string;
}

interface PlayerRow {
  id: string;
  codename: string;
  engine: string;
  base_url: string;
  mode: PlayerAdapter['mode'];
  enabled: number;
  authorization_status: AuthorizationStatus;
  supports_subtitles: number;
  supports_quality_switch: number;
  supports_fullscreen: number;
  notes: string;
}

function rowToProvider(row: ProviderRow): ProviderConnector {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    baseUrl: row.base_url,
    categories: JSON.parse(row.categories_json) as ProviderCategory[],
    enabled: Boolean(row.enabled),
    authorizationStatus: row.authorization_status,
    licenseNote: row.license_note,
    healthStatus: row.health_status,
    lastCheckedAt: row.last_checked_at,
    latencyMs: row.latency_ms,
    priority: row.priority,
    capabilities: JSON.parse(row.capabilities_json) as string[],
  };
}

function rowToPlayer(row: PlayerRow): PlayerAdapter {
  return {
    id: row.id,
    codename: row.codename,
    engine: row.engine,
    baseUrl: row.base_url,
    mode: row.mode,
    enabled: Boolean(row.enabled),
    authorizationStatus: row.authorization_status,
    supportsSubtitles: Boolean(row.supports_subtitles),
    supportsQualitySwitch: Boolean(row.supports_quality_switch),
    supportsFullscreen: Boolean(row.supports_fullscreen),
    notes: row.notes,
  };
}

export function listProviders(): ProviderConnector[] {
  const rows = db.prepare('SELECT * FROM providers ORDER BY priority ASC, name ASC').all() as ProviderRow[];
  return rows.map(rowToProvider);
}

export function listPlayers(): PlayerAdapter[] {
  const rows = db.prepare('SELECT * FROM players ORDER BY enabled DESC, codename ASC').all() as PlayerRow[];
  return rows.map(rowToPlayer);
}

export function activateAllCompatibleProviders(): {
  activatedProviders: number;
  activatedPlayers: number;
  activatedAdapters: number;
  wiredResearchCount: number;
  providers: ProviderConnector[];
  players: PlayerAdapter[];
} {
  const wiredResearchCount = syncVerifiedResearchProviders();
  const providerInfo = db
    .prepare("UPDATE providers SET enabled = 1 WHERE authorization_status != 'requires_authorization'")
    .run();
  const playerInfo = db
    .prepare("UPDATE players SET enabled = 1 WHERE authorization_status != 'requires_authorization'")
    .run();
  const adapterInfo = db.prepare('UPDATE adapter_configs SET enabled = 1, updated_at = ?').run(new Date().toISOString());

  return {
    activatedProviders: providerInfo.changes,
    activatedPlayers: playerInfo.changes,
    activatedAdapters: adapterInfo.changes,
    wiredResearchCount,
    providers: listProviders(),
    players: listPlayers(),
  };
}

export function createModularProvider(input: {
  name: string;
  baseUrl: string;
  categories: ProviderCategory[];
  licenseNote: string;
  authorized: boolean;
}): { ok: true; provider: ProviderConnector } | { ok: false; error: string } {
  const name = safeText(input.name, 80);
  if (!name) return { ok: false, error: 'Le nom du fournisseur est requis.' };

  const urlCheck = validateExternalUrl(input.baseUrl);
  if (!urlCheck.ok) return { ok: false, error: urlCheck.reason };

  const id = `custom-${crypto.randomUUID().slice(0, 8)}`;
  const authStatus: AuthorizationStatus = input.authorized ? 'custom_licensed' : 'requires_authorization';
  const categories = input.categories.length > 0 ? input.categories : (['Films'] as ProviderCategory[]);
  const licenseNote = safeText(input.licenseNote, 300) || 'Connecteur modulaire ajouté via KORA Admin.';

  db.prepare(
    `INSERT INTO providers (
      id, name, kind, base_url, categories_json, enabled,
      authorization_status, license_note, health_status, last_checked_at,
      latency_ms, priority, capabilities_json
    ) VALUES (?, ?, 'custom', ?, ?, ?, ?, ?, 'unverified', NULL, NULL, 15, ?)`
  ).run(
    id,
    name,
    urlCheck.url.toString(),
    JSON.stringify(categories),
    input.authorized ? 1 : 0,
    authStatus,
    licenseNote,
    JSON.stringify(['custom_connector'])
  );

  const created = db.prepare('SELECT * FROM providers WHERE id = ?').get(id) as ProviderRow;
  return { ok: true, provider: rowToProvider(created) };
}

export function updateProviderState(
  id: string,
  patch: { enabled?: boolean; authorizationStatus?: AuthorizationStatus; licenseNote?: string; priority?: number }
): { ok: true; provider: ProviderConnector } | { ok: false; error: string } {
  const existing = db.prepare('SELECT * FROM providers WHERE id = ?').get(id) as ProviderRow | undefined;
  if (!existing) return { ok: false, error: 'Fournisseur introuvable.' };

  const nextAuth = patch.authorizationStatus ?? existing.authorization_status;
  // Enforce: a provider without verified authorization cannot be activated for playback
  if (patch.enabled === true && nextAuth === 'requires_authorization') {
    return {
      ok: false,
      error:
        'Activation bloquée : ce fournisseur nécessite une autorisation ou une licence de diffusion valide avant d’être activé.',
    };
  }

  const nextEnabled =
    nextAuth === 'requires_authorization' ? 0 : patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : existing.enabled;
  const nextNote = patch.licenseNote !== undefined ? safeText(patch.licenseNote, 300) : existing.license_note;
  const nextPriority = patch.priority !== undefined ? Math.max(1, Math.min(999, Number(patch.priority))) : existing.priority;

  db.prepare(
    `UPDATE providers SET enabled = ?, authorization_status = ?, license_note = ?, priority = ? WHERE id = ?`
  ).run(nextEnabled, nextAuth, nextNote, nextPriority, id);

  const updated = db.prepare('SELECT * FROM providers WHERE id = ?').get(id) as ProviderRow;
  return { ok: true, provider: rowToProvider(updated) };
}

export function deleteCustomProvider(id: string): { ok: boolean; error?: string } {
  const existing = db.prepare('SELECT kind FROM providers WHERE id = ?').get(id) as { kind: string } | undefined;
  if (!existing) return { ok: false, error: 'Fournisseur introuvable.' };
  if (existing.kind !== 'custom') {
    return { ok: false, error: 'Les modules natifs du registre peuvent être désactivés mais pas supprimés.' };
  }
  db.prepare('DELETE FROM providers WHERE id = ?').run(id);
  return { ok: true };
}

import { SEED_MOVIEBOX_MIRRORS } from './registrySeed.js';

async function probeUrl(
  targetUrl: string,
  options?: {
    method?: 'HEAD' | 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
    followSafeRedirects?: boolean;
  }
): Promise<{ ok: boolean; status: number | null; latencyMs: number; error?: string }> {
  const start = Date.now();
  let currentUrl = targetUrl;

  for (let hop = 0; hop <= (options?.followSafeRedirects ? 3 : 0); hop += 1) {
    const urlCheck = validateExternalUrl(currentUrl);
    if (!urlCheck.ok) {
      return { ok: false, status: null, latencyMs: Date.now() - start, error: urlCheck.reason };
    }
    try {
      const mergedHeaders: Record<string, string> = {
        'User-Agent': 'KORA-Streaming/1.0 (https://kora.local; media-verifier)',
        ...(options?.headers ?? {}),
      };
      const res = await fetch(urlCheck.url.toString(), {
        method: options?.method ?? 'HEAD',
        headers: mergedHeaders,
        body: options?.body,
        redirect: 'manual',
        signal: AbortSignal.timeout(15000),
      });

      await res.body?.cancel().catch(() => {});

      if (options?.followSafeRedirects && res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (location) {
          currentUrl = new URL(location, urlCheck.url).toString();
          continue;
        }
      }

      return {
        ok: res.status < 500,
        status: res.status,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        ok: false,
        status: null,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : 'Inaccessible',
      };
    }
  }

  return { ok: false, status: null, latencyMs: Date.now() - start, error: 'Trop de redirections' };
}

async function probeProvider(existing: ProviderRow): Promise<{
  health: ProviderRow['health_status'];
  latencyMs: number;
  statusCode: number | null;
}> {
  if (existing.id === 'svc-anilist') {
    const res = await probeUrl('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: '{ __typename }' }),
    });
    return {
      health: res.status && res.status >= 200 && res.status < 400 ? 'online' : res.ok ? 'degraded' : 'offline',
      latencyMs: res.latencyMs,
      statusCode: res.status,
    };
  }
  if (existing.id === 'svc-kitsu') {
    const res = await probeUrl('https://kitsu.io/api/edge/anime?page%5Blimit%5D=1', { method: 'GET' });
    return {
      health: res.status && res.status < 400 ? 'online' : res.ok ? 'degraded' : 'offline',
      latencyMs: res.latencyMs,
      statusCode: res.status,
    };
  }
  if (existing.id === 'svc-mangadex') {
    const res = await probeUrl('https://api.mangadex.org/manga?limit=1', { method: 'GET' });
    return {
      health: res.status && res.status < 400 ? 'online' : res.ok ? 'degraded' : 'offline',
      latencyMs: res.latencyMs,
      statusCode: res.status,
    };
  }
  if (existing.id === 'svc-jikan') {
    const res = await probeUrl('https://api.jikan.moe/v4/anime?limit=1', { method: 'GET' });
    return {
      health: res.status && res.status < 400 ? 'online' : res.ok ? 'degraded' : 'offline',
      latencyMs: res.latencyMs,
      statusCode: res.status,
    };
  }
  if (existing.id === 'svc-thesportsdb') {
    const res = await probeUrl('https://site.api.espn.com/apis/site/v2/sports/soccer/fra.1/scoreboard', {
      method: 'GET',
    });
    return {
      health: res.status && res.status < 400 ? 'online' : res.ok ? 'degraded' : 'offline',
      latencyMs: res.latencyMs,
      statusCode: res.status,
    };
  }
  if (existing.id === 'svc-opensubtitles') {
    const res = await probeUrl('https://api.opensubtitles.com/api/v1/infos/formats', { method: 'HEAD' });
    return {
      health: res.status && res.status < 400 ? 'online' : res.ok ? 'degraded' : 'offline',
      latencyMs: res.latencyMs,
      statusCode: res.status,
    };
  }
  if (existing.id === 'svc-stremio') {
    const res = await probeUrl('https://v3-cinemeta.strem.io/manifest.json', { method: 'GET' });
    return {
      health: res.status && res.status < 400 ? 'online' : res.ok ? 'degraded' : 'offline',
      latencyMs: res.latencyMs,
      statusCode: res.status,
    };
  }
  if (existing.id === 'svc-open-cinema') {
    const res = await probeUrl('https://archive.org/download/Sintel/sintel-2048-stereo.mp4', {
      method: 'HEAD',
      followSafeRedirects: true,
    });
    return {
      health: res.status && res.status < 400 ? 'online' : res.ok ? 'degraded' : 'offline',
      latencyMs: res.latencyMs,
      statusCode: res.status,
    };
  }
  if (existing.id === 'svc-wikimedia-open') {
    const res = await probeUrl('https://upload.wikimedia.org/wikipedia/commons/8/8f/Sintel_poster.jpg', {
      method: 'HEAD',
      followSafeRedirects: true,
    });
    return {
      health: res.status && res.status < 400 ? 'online' : res.ok ? 'degraded' : 'offline',
      latencyMs: res.latencyMs,
      statusCode: res.status,
    };
  }
  if (existing.id === 'svc-github-media') {
    const res = await probeUrl('https://raw.githubusercontent.com/vime-js/media/master/subs/french.vtt', {
      method: 'HEAD',
      followSafeRedirects: true,
    });
    return {
      health: res.status && res.status < 400 ? 'online' : res.ok ? 'degraded' : 'offline',
      latencyMs: res.latencyMs,
      statusCode: res.status,
    };
  }
  if (existing.id === 'svc-blender-open') {
    const res = await probeUrl('https://studio.blender.org/films', {
      method: 'HEAD',
      followSafeRedirects: true,
    });
    return {
      health: res.status && res.status < 400 ? 'online' : res.ok ? 'degraded' : 'offline',
      latencyMs: res.latencyMs,
      statusCode: res.status,
    };
  }
  if (existing.id === 'svc-netflix-opencontent') {
    const res = await probeUrl('https://archive.org/download/morevna-ep.-3-0-2-english/Morevna%20Ep.3-0-2%20English.mp4', {
      method: 'HEAD',
      followSafeRedirects: true,
    });
    return {
      health: res.status && res.status < 400 ? 'online' : res.ok ? 'degraded' : 'offline',
      latencyMs: res.latencyMs,
      statusCode: res.status,
    };
  }
  if (existing.id === 'svc-tv-fr' || existing.id === 'svc-m3u-verified') {
    const res = await probeUrl(existing.base_url, { method: 'HEAD' });
    return {
      health: res.status && res.status < 400 ? 'online' : res.ok ? 'degraded' : 'offline',
      latencyMs: res.latencyMs,
      statusCode: res.status,
    };
  }
  if (existing.id === 'svc-tmdb') {
    const res = await probeUrl('https://api.themoviedb.org/3/configuration', { method: 'HEAD' });
    return {
      health: res.status && (res.status < 400 || res.status === 401) ? 'online' : res.ok ? 'degraded' : 'offline',
      latencyMs: res.latencyMs,
      statusCode: res.status,
    };
  }

  const res = await probeUrl(existing.base_url, { method: 'HEAD' });
  if (!res.ok) {
    return {
      health: existing.authorization_status === 'requires_authorization' ? 'unverified' : 'offline',
      latencyMs: res.latencyMs,
      statusCode: res.status,
    };
  }
  return {
    health: res.status && res.status < 400 ? 'online' : 'degraded',
    latencyMs: res.latencyMs,
    statusCode: res.status,
  };
}

export async function refreshProviderHealth(
  id: string
): Promise<{ ok: true; provider: ProviderConnector } | { ok: false; error: string }> {
  const existing = db.prepare('SELECT * FROM providers WHERE id = ?').get(id) as ProviderRow | undefined;
  if (!existing) return { ok: false, error: 'Fournisseur introuvable.' };

  const urlCheck = validateExternalUrl(existing.base_url);
  if (!urlCheck.ok) {
    return { ok: false, error: urlCheck.reason };
  }

  const probe = await probeProvider(existing);
  const checkedAt = new Date().toISOString();
  db.prepare('UPDATE providers SET health_status = ?, last_checked_at = ?, latency_ms = ? WHERE id = ?').run(
    probe.health,
    checkedAt,
    probe.latencyMs,
    id
  );

  const updated = db.prepare('SELECT * FROM providers WHERE id = ?').get(id) as ProviderRow;
  return { ok: true, provider: rowToProvider(updated) };
}

export interface SourceVerificationReport {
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
}

export async function verifyAllSources(): Promise<SourceVerificationReport> {
  const providerRows = db.prepare('SELECT * FROM providers ORDER BY priority ASC, name ASC').all() as ProviderRow[];
  const checkedAt = new Date().toISOString();

  await Promise.all(
    providerRows.map(async (row) => {
      const probe = await probeProvider(row);
      db.prepare('UPDATE providers SET health_status = ?, last_checked_at = ?, latency_ms = ? WHERE id = ?').run(
        probe.health,
        checkedAt,
        probe.latencyMs,
        row.id
      );
    })
  );

  const updatedProviders = listProviders();

  const playerRows = listPlayers().filter((pl) => pl.baseUrl.startsWith('http'));
  const playersCheck = await Promise.all(
    playerRows.map(async (pl) => {
      const r = await probeUrl(pl.baseUrl, { method: 'HEAD' });
      return {
        id: pl.id,
        codename: pl.codename,
        baseUrl: pl.baseUrl,
        status: r.status,
        reachable: Boolean(r.status && r.status < 500),
        latencyMs: r.latencyMs,
      };
    })
  );

  const mirrorsCheck = await Promise.all(
    SEED_MOVIEBOX_MIRRORS.map(async (url) => {
      const r = await probeUrl(url, { method: 'HEAD' });
      return {
        url,
        status: r.status,
        reachable: Boolean(r.status && r.status < 500),
        latencyMs: r.latencyMs,
      };
    })
  );

  const streamRows = db.prepare('SELECT * FROM authorized_streams ORDER BY created_at DESC').all() as AuthorizedStreamRow[];
  const streamsCheck: SourceVerificationReport['streamsCheck'] = [];
  const batchSize = 4;
  for (let i = 0; i < streamRows.length; i += batchSize) {
    const batch = streamRows.slice(i, i + batchSize);
    const batchResults = await Promise.all(
      batch.map(async (s) => {
        const r = await probeUrl(s.stream_url, {
          method: 'GET',
          headers: { Range: 'bytes=0-64' },
          followSafeRedirects: true,
        });
        return {
          id: s.id,
          title: s.title,
          quality: s.quality,
          url: s.stream_url,
          status: r.status,
          playable: Boolean(r.status && (r.status === 200 || r.status === 206)),
          latencyMs: r.latencyMs,
        };
      })
    );
    streamsCheck.push(...batchResults);
    if (i + batchSize < streamRows.length) {
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }

  return {
    checkedAt,
    providers: updatedProviders,
    summary: {
      providersTotal: updatedProviders.length,
      providersOnline: updatedProviders.filter((p) => p.healthStatus === 'online').length,
      providersDegraded: updatedProviders.filter((p) => p.healthStatus === 'degraded').length,
      providersOffline: updatedProviders.filter((p) => p.healthStatus === 'offline' || p.healthStatus === 'unverified').length,
      playersReachable: playersCheck.filter((p) => p.reachable).length,
      playersTotal: playersCheck.length,
      mirrorsReachable: mirrorsCheck.filter((m) => m.reachable).length,
      mirrorsTotal: mirrorsCheck.length,
      streamsOnline: streamsCheck.filter((s) => s.playable).length,
      streamsTotal: streamsCheck.length,
    },
    playersCheck,
    mirrorsCheck,
    streamsCheck,
  };
}

export function updatePlayerState(
  id: string,
  patch: { enabled?: boolean; authorizationStatus?: AuthorizationStatus }
): { ok: true; player: PlayerAdapter } | { ok: false; error: string } {
  const existing = db.prepare('SELECT * FROM players WHERE id = ?').get(id) as PlayerRow | undefined;
  if (!existing) return { ok: false, error: 'Lecteur introuvable.' };

  const nextAuth = patch.authorizationStatus ?? existing.authorization_status;
  if (patch.enabled === true && nextAuth === 'requires_authorization') {
    return {
      ok: false,
      error: 'Ce lecteur externe ne peut être activé qu’avec des sources dûment autorisées.',
    };
  }
  const nextEnabled =
    nextAuth === 'requires_authorization' ? 0 : patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : existing.enabled;

  db.prepare('UPDATE players SET enabled = ?, authorization_status = ? WHERE id = ?').run(nextEnabled, nextAuth, id);
  const updated = db.prepare('SELECT * FROM players WHERE id = ?').get(id) as PlayerRow;
  return { ok: true, player: rowToPlayer(updated) };
}

interface AuthorizedStreamRow {
  id: string;
  media_id: string;
  title: string;
  category: string;
  quality: string;
  player_type: 'hls' | 'mp4' | 'official_broadcaster' | 'media3_manifest';
  stream_url: string;
  language: string;
  license_label: string;
  authorized_download: number;
  broadcaster_name: string;
  episode_number: number;
}

export function getDownloadableMediaIdSet(): Set<string> {
  const rows = db
    .prepare('SELECT DISTINCT media_id FROM authorized_streams WHERE authorized_download = 1')
    .all() as Array<{ media_id: string }>;
  return new Set(rows.map((r) => r.media_id));
}

export function resolveAuthorizedSourcesForMedia(media: MediaItem): VideoSource[] {
  const sources: VideoSource[] = [];
  const enabledProviders = listProviders().filter(
    (p) => p.enabled && (p.authorizationStatus === 'authorized' || p.authorizationStatus === 'custom_licensed')
  );
  const enabledIds = new Set(enabledProviders.map((p) => p.id));

  const providerMap: Record<string, string> = {
    'Internet Archive': 'svc-open-cinema',
    'Blender Open Movies': 'svc-open-cinema',
    'Wikimedia Commons': 'svc-wikimedia-open',
    'Media.ccc.de': 'svc-mediaccc',
    Pixabay: 'svc-pixabay',
    Pexels: 'svc-pexels',
    'GitHub Open Media': 'svc-github-media',
    'Netflix Open Content': 'svc-netflix-opencontent',
  };

  const nowIso = new Date().toISOString();
  // Authorized streams stored in DB for this mediaId (excluding expired licenses)
  const rows = db
    .prepare(
      'SELECT * FROM authorized_streams WHERE media_id = ? AND (expires_at IS NULL OR expires_at > ?) ORDER BY episode_number ASC, quality DESC'
    )
    .all(media.id, nowIso) as Array<AuthorizedStreamRow & { expires_at?: string | null }>;

  for (const r of rows) {
    const mappedProviderId = providerMap[r.broadcaster_name] ?? 'custom-authorized';
    if (mappedProviderId !== 'custom-authorized' && !enabledIds.has(mappedProviderId)) {
      continue;
    }
    sources.push({
      id: r.id,
      providerId: mappedProviderId,
      providerName: r.broadcaster_name || 'Source Ouverte KORA',
      playerName: 'Lecteur HTML5 / MP4 / WebM / HLS',
      playerType: r.player_type,
      quality: (r.quality as VideoSource['quality']) || '1080p',
      url: r.stream_url,
      language: r.language,
      authorized: true,
      authorizedDownload: Boolean(r.authorized_download),
      licenseLabel: r.license_label,
      broadcasterName: r.broadcaster_name || undefined,
      episodeNumber: r.episode_number || 1,
    });
  }

  return sortVideoSourcesByVfPriority(sources, 'vf');
}

function getLanguagePriorityRank(languageRaw: string, titleOrUrl: string, preferred: 'vf' | 'vostfr' | 'vo' = 'vf'): number {
  const text = `${languageRaw} ${titleOrUrl}`.toLowerCase();
  const isVf = /\b(vf|vff|truefrench|french|fran[cç]ais|version\s+fran[cç]aise)\b/.test(text) || /^fr\b/.test(text.trim());
  const isVostfr = /\b(vostfr|subfrench|sous-titr[ée]?\s*fr)\b/.test(text);
  const isMulti = /\b(multi|universel|fr\s*\/\s*en)\b/.test(text);

  if (preferred === 'vf') {
    if (isVf) return 0;
    if (isVostfr) return 1;
    if (isMulti) return 2;
    return 3;
  }
  if (preferred === 'vostfr') {
    if (isVostfr) return 0;
    if (isVf) return 1;
    if (isMulti) return 2;
    return 3;
  }
  if (!isVf && !isVostfr) return 0;
  if (isMulti) return 1;
  return 2;
}

function getQualityRank(quality: VideoSource['quality']): number {
  switch (quality) {
    case '1080p':
      return 0;
    case '720p':
      return 1;
    case 'HD':
      return 2;
    case '480p':
      return 3;
    default:
      return 4;
  }
}

export function sortVideoSourcesByVfPriority(
  sources: VideoSource[],
  preferred: 'vf' | 'vostfr' | 'vo' = 'vf'
): VideoSource[] {
  return [...sources].sort((a, b) => {
    const epDiff = (a.episodeNumber ?? 1) - (b.episodeNumber ?? 1);
    if (epDiff !== 0) return epDiff;
    const langDiff =
      getLanguagePriorityRank(a.language, `${a.providerName} ${a.url}`, preferred) -
      getLanguagePriorityRank(b.language, `${b.providerName} ${b.url}`, preferred);
    if (langDiff !== 0) return langDiff;
    return getQualityRank(a.quality) - getQualityRank(b.quality);
  });
}

function buildUrlVariants(candidateUrl: string): string[] {
  const variants = new Set<string>();
  const trimmed = candidateUrl.trim();
  if (!trimmed) return [];
  variants.add(trimmed);
  try {
    variants.add(new URL(trimmed).toString());
  } catch {
    // Ignore invalid URL
  }
  try {
    const decoded = decodeURIComponent(trimmed);
    variants.add(decoded);
    variants.add(new URL(decoded).toString());
  } catch {
    // Ignore malformed percent-encoding
  }
  try {
    // Also match normalized URLs where ':' in pathname was percent-encoded as '%3A'
    const parsed = new URL(trimmed);
    variants.add(parsed.href.replace(/:/g, '%3A').replace(/^https%3A/, 'https:').replace(/^http%3A/, 'http:'));
  } catch {
    // Ignore
  }
  return Array.from(variants);
}

export function findAuthorizedDownloadStream(candidateUrl: string): {
  id: string;
  media_id: string;
  expires_at: string | null;
  license_label: string;
  stream_url: string;
} | null {
  const variants = buildUrlVariants(candidateUrl);
  if (variants.length === 0) return null;

  const placeholders = variants.map(() => '?').join(', ');
  const direct = db
    .prepare(
      `SELECT id, media_id, expires_at, license_label, stream_url FROM authorized_streams WHERE authorized_download = 1 AND stream_url IN (${placeholders}) LIMIT 1`
    )
    .get(...variants) as
    | { id: string; media_id: string; expires_at: string | null; license_label: string; stream_url: string }
    | undefined;
  if (direct) return direct;

  // Fallback: canonicalize stored URLs sharing the same hostname
  try {
    const target = new URL(candidateUrl);
    const rows = db
      .prepare('SELECT id, media_id, expires_at, license_label, stream_url FROM authorized_streams WHERE authorized_download = 1')
      .all() as Array<{ id: string; media_id: string; expires_at: string | null; license_label: string; stream_url: string }>;
    for (const row of rows) {
      try {
        const stored = new URL(row.stream_url);
        if (stored.origin === target.origin && decodeURIComponent(stored.pathname) === decodeURIComponent(target.pathname)) {
          return row;
        }
      } catch {
        // Ignore invalid stored URL
      }
    }
  } catch {
    // Ignore
  }

  return null;
}

export function isAuthorizedDownloadUrl(candidateUrl: string): boolean {
  const stream = findAuthorizedDownloadStream(candidateUrl);
  if (!stream) return false;
  if (stream.expires_at && new Date(stream.expires_at).getTime() < Date.now()) {
    return false;
  }
  return true;
}
