import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { SEED_PLAYERS, SEED_PROVIDERS } from './connectors/registrySeed.js';
import { decryptSecret, encryptSecret, maskSecret } from './security.js';
import type { ApiKeyStatus, PlayerAdapter, ProviderConnector } from '../src/types/kora.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'kora.db');

function openKoraDatabase(dbPath: string): Database.Database {
  try {
    const instance = new Database(dbPath);
    instance.pragma('journal_mode = WAL');
    instance.pragma('foreign_keys = ON');
    return instance;
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code !== 'SQLITE_CORRUPT' && code !== 'SQLITE_NOTADB') {
      throw err;
    }
    const stamp = Date.now();
    for (const suffix of ['', '-wal', '-shm']) {
      const target = `${dbPath}${suffix}`;
      if (fs.existsSync(target)) {
        try {
          fs.renameSync(target, `${target}.corrupt-${stamp}`);
        } catch {
          fs.rmSync(target, { force: true });
        }
      }
    }
    const fresh = new Database(dbPath);
    fresh.pragma('journal_mode = WAL');
    fresh.pragma('foreign_keys = ON');
    return fresh;
  }
}

export const db = openKoraDatabase(DB_PATH);

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    avatar_color TEXT NOT NULL DEFAULT '#F97316',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS providers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    base_url TEXT NOT NULL,
    categories_json TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 0,
    authorization_status TEXT NOT NULL DEFAULT 'requires_authorization',
    license_note TEXT NOT NULL DEFAULT '',
    health_status TEXT NOT NULL DEFAULT 'unverified',
    last_checked_at TEXT,
    latency_ms INTEGER,
    priority INTEGER NOT NULL DEFAULT 50,
    capabilities_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS players (
    id TEXT PRIMARY KEY,
    codename TEXT NOT NULL,
    engine TEXT NOT NULL,
    base_url TEXT NOT NULL,
    mode TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 0,
    authorization_status TEXT NOT NULL DEFAULT 'requires_authorization',
    supports_subtitles INTEGER NOT NULL DEFAULT 1,
    supports_quality_switch INTEGER NOT NULL DEFAULT 1,
    supports_fullscreen INTEGER NOT NULL DEFAULT 1,
    notes TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS favorites (
    user_id TEXT NOT NULL,
    media_id TEXT NOT NULL,
    media_type TEXT NOT NULL,
    title TEXT NOT NULL,
    poster TEXT NOT NULL,
    backdrop TEXT NOT NULL,
    year TEXT NOT NULL,
    rating REAL NOT NULL DEFAULT 0,
    genres_json TEXT NOT NULL,
    overview TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, media_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS watch_history (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    media_id TEXT NOT NULL,
    media_type TEXT NOT NULL,
    title TEXT NOT NULL,
    poster TEXT NOT NULL,
    backdrop TEXT NOT NULL,
    episode_label TEXT NOT NULL DEFAULT '',
    position_seconds INTEGER NOT NULL DEFAULT 0,
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    completed INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    UNIQUE(user_id, media_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS authorized_streams (
    id TEXT PRIMARY KEY,
    media_id TEXT NOT NULL,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    quality TEXT NOT NULL,
    player_type TEXT NOT NULL,
    stream_url TEXT NOT NULL,
    language TEXT NOT NULL DEFAULT 'FR / VOSTFR',
    license_label TEXT NOT NULL,
    authorized_download INTEGER NOT NULL DEFAULT 1,
    broadcaster_name TEXT NOT NULL DEFAULT '',
    episode_number INTEGER NOT NULL DEFAULT 1,
    expires_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS app_secrets (
    key_name TEXT PRIMARY KEY,
    encrypted_value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS comments (
    id TEXT PRIMARY KEY,
    media_id TEXT NOT NULL,
    user_id TEXT,
    author_name TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS adapter_configs (
    family_id TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 0,
    active_base_url TEXT NOT NULL DEFAULT '',
    metrics_json TEXT NOT NULL,
    endpoints_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS football_feeds (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    feed_url TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS seed_migrations (
    id TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS browser_bookmarks (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    url TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(user_id, url),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS cloud_library_items (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    media_id TEXT NOT NULL,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    episode_label TEXT NOT NULL DEFAULT '',
    quality TEXT NOT NULL DEFAULT '1080p',
    size_mb REAL,
    synced_at TEXT NOT NULL,
    UNIQUE(user_id, media_id, episode_label),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS media_requests (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'anime',
    external_id TEXT NOT NULL DEFAULT '',
    poster TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    requested_by TEXT NOT NULL DEFAULT 'Invité KORA',
    user_id TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    resolved_at TEXT
  );
`);

// Ensure episode_number and expires_at columns exist on pre-existing SQLite databases
const streamCols = db.prepare('PRAGMA table_info(authorized_streams)').all() as Array<{ name: string }>;
if (!streamCols.some((c) => c.name === 'episode_number')) {
  db.exec('ALTER TABLE authorized_streams ADD COLUMN episode_number INTEGER NOT NULL DEFAULT 1');
}
if (!streamCols.some((c) => c.name === 'expires_at')) {
  db.exec('ALTER TABLE authorized_streams ADD COLUMN expires_at TEXT');
}

function seedInitialData() {
  // Remove obsolete external iframe player placeholders while keeping active service & custom connectors
  db.prepare(`DELETE FROM providers WHERE id = 'svc-m3u-verified'`).run();
  db.prepare(`DELETE FROM players WHERE mode = 'external_connector'`).run();

  const upsertProvider = db.prepare(`
    INSERT INTO providers (
      id, name, kind, base_url, categories_json, enabled,
      authorization_status, license_note, health_status, last_checked_at,
      latency_ms, priority, capabilities_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      base_url = excluded.base_url,
      categories_json = excluded.categories_json,
      enabled = excluded.enabled,
      authorization_status = excluded.authorization_status,
      license_note = excluded.license_note,
      priority = excluded.priority,
      capabilities_json = excluded.capabilities_json
  `);
  const txProviders = db.transaction((items: ProviderConnector[]) => {
    for (const p of items) {
      upsertProvider.run(
        p.id,
        p.name,
        p.kind,
        p.baseUrl,
        JSON.stringify(p.categories),
        p.enabled ? 1 : 0,
        p.authorizationStatus,
        p.licenseNote,
        p.healthStatus,
        p.lastCheckedAt,
        p.latencyMs,
        p.priority,
        JSON.stringify(p.capabilities)
      );
    }
  });
  txProviders(SEED_PROVIDERS);

  const upsertPlayer = db.prepare(`
    INSERT INTO players (
      id, codename, engine, base_url, mode, enabled,
      authorization_status, supports_subtitles, supports_quality_switch,
      supports_fullscreen, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      codename = excluded.codename,
      engine = excluded.engine,
      enabled = excluded.enabled,
      authorization_status = excluded.authorization_status,
      notes = excluded.notes
  `);
  const txPlayers = db.transaction((items: PlayerAdapter[]) => {
    for (const pl of items) {
      upsertPlayer.run(
        pl.id,
        pl.codename,
        pl.engine,
        pl.baseUrl,
        pl.mode,
        pl.enabled ? 1 : 0,
        pl.authorizationStatus,
        pl.supportsSubtitles ? 1 : 0,
        pl.supportsQualitySwitch ? 1 : 0,
        pl.supportsFullscreen ? 1 : 0,
        pl.notes
      );
    }
  });
  txPlayers(SEED_PLAYERS);

  // Remove obsolete static demo rows and inappropriate/stale auto-discovered archival clutter
  db.prepare(
    `DELETE FROM authorized_streams WHERE
      (media_id LIKE 'open:%' AND media_id NOT LIKE 'open:ia-%' AND id NOT LIKE 'str-ia-%')
      OR authorized_download = 0
      OR stream_url LIKE '%demo.%'
      OR stream_url LIKE '%test-streams.%'
      OR stream_url LIKE '%commondatastorage.googleapis.com%'
      OR media_id LIKE '%nazi%'
      OR media_id LIKE '%birth_of_a_nation%'
      OR media_id LIKE '%jujutsu-kaisen%'
      OR media_id LIKE '%FlyingDeuces%'
      OR media_id LIKE '%Cyrano%'
      OR media_id LIKE '%tarzan%'
      OR media_id LIKE '%20000Leagues%'`
  ).run();

  const now = new Date().toISOString();
  const upsertStream = db.prepare(`
    INSERT INTO authorized_streams (
      id, media_id, title, category, quality, player_type,
      stream_url, language, license_label, authorized_download, broadcaster_name, episode_number, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      media_id = excluded.media_id,
      title = excluded.title,
      category = excluded.category,
      quality = excluded.quality,
      player_type = excluded.player_type,
      stream_url = excluded.stream_url,
      language = excluded.language,
      license_label = excluded.license_label,
      authorized_download = excluded.authorized_download,
      broadcaster_name = excluded.broadcaster_name,
      episode_number = excluded.episode_number
  `);

  const seedStreams = [
    // ==================== 12 FILMS COMPLETS (68–113 min) ====================
    {
      id: 'str-charade-vf',
      media_id: 'open:charade-vf',
      title: 'Charade (Version Française)',
      category: 'movies',
      quality: 'HD',
      player_type: 'mp4',
      stream_url:
        'https://archive.org/download/charade-stanley-donen-1963-cary-grant-audrey-hepburn-comedie-policiere/Charade%20Stanley%20Donen%201963%20Cary%20Grant%20Audrey%20Hepburn%20Com%C3%A9die%20polici%C3%A8re.mp4',
      language: 'Version Française (VF)',
      license_label: 'Domaine Public — Internet Archive',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-entree-artistes-vf',
      media_id: 'open:entree-artistes-vf',
      title: 'Entrée des Artistes (VF)',
      category: 'movies',
      quality: 'HD',
      player_type: 'mp4',
      stream_url:
        'https://archive.org/download/1938entreedesartistescrimedramafilmenfrancais/1938%20-%20Entr%C3%A9e%20des%20artistes%20(Crime,%20Drama)%20Film%20en%20fran%C3%A7ais.mp4',
      language: 'Version Française (VF)',
      license_label: 'Domaine Public — Internet Archive',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-juliette-vf',
      media_id: 'open:juliette-vf',
      title: 'Juliette ou la Clé des Songes (VF)',
      category: 'movies',
      quality: 'HD',
      player_type: 'mp4',
      stream_url:
        'https://archive.org/download/juliette.ou.-la.-clef.des.songes.-1951-ariman-archive/Juliette.ou.La.Clef.des.songes.1951ARIMAN%20ARCHIVE.mp4',
      language: 'Version Française (VF)',
      license_label: 'Domaine Public — Internet Archive',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-montparnasse-vf',
      media_id: 'open:montparnasse-vf',
      title: 'Montparnasse 19 (VF)',
      category: 'movies',
      quality: 'HD',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/montparnasse.-19..1958/Montparnasse.19..1958%20.mp4',
      language: 'Version Française (VF)',
      license_label: 'Domaine Public — Internet Archive',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-detour-vostfr',
      media_id: 'open:detour-vostfr',
      title: 'Detour (VOSTFR)',
      category: 'movies',
      quality: 'HD',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/DetourVostfr/Detour_stfr.mp4',
      language: 'VOSTFR (Sous-titré FR)',
      license_label: 'Domaine Public — Internet Archive',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-sherlock-moriarty',
      media_id: 'open:sherlock-moriarty',
      title: 'Sherlock Holmes contre Moriarty (VOSTFR)',
      category: 'movies',
      quality: 'HD',
      player_type: 'mp4',
      stream_url:
        'https://archive.org/download/SherlockHolmesContreMoriartyFILMCOMPLETVOSTFRMystrePolicier/Sherlock%20Holmes%20Contre%20Moriarty%20(%20FILM%20COMPLET%20-%20VOSTFR%20)%20Myst%C3%A8re%20%20%20Policier.mp4',
      language: 'VOSTFR (Sous-titré FR)',
      license_label: 'Domaine Public — Internet Archive',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-horror-express',
      media_id: 'open:horror-express',
      title: 'Horror Express : Terreur dans le Transsibérien',
      category: 'movies',
      quality: '720p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/HorrorExpress1972/HorrorExpress.mp4',
      language: 'VOSTFR',
      license_label: 'Domaine Public — Internet Archive',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-night-living-dead',
      media_id: 'open:night-living-dead',
      title: 'La Nuit des Morts-Vivants (Restauré)',
      category: 'movies',
      quality: '1080p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/NightOfTheLivingDead1968-Restored/Notld1968Restoration-desktop.mp4',
      language: 'VOSTFR',
      license_label: 'Domaine Public — Internet Archive',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-last-man-earth',
      media_id: 'open:last-man-earth',
      title: 'Le Dernier Homme sur Terre (HD)',
      category: 'movies',
      quality: '720p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/TheLastManOnEarthHD/The%20Last%20Man%20on%20Earth%20HD.mp4',
      language: 'VOSTFR',
      license_label: 'Domaine Public — Internet Archive',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-star-wreck',
      media_id: 'open:star-wreck',
      title: 'Star Wreck : In the Pirkinning',
      category: 'movies',
      quality: '720p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/StarWreckInThePirkining/StarWreck.mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-SA 3.0 — Energia Productions (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-voyage-prehistoric-women',
      media_id: 'open:voyage-prehistoric-women',
      title: 'Voyage sur la Planète des Femmes Préhistoriques',
      category: 'movies',
      quality: 'HD',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/VoyagetothePlanetofPrehistoricWomen/VoyagetothePlanetofPrehistoricWomen.mp4',
      language: 'VOSTFR',
      license_label: 'Domaine Public — Internet Archive',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-erotikon-1929',
      media_id: 'open:erotikon-1929',
      title: 'Séduction (Erotikon)',
      category: 'movies',
      quality: 'HD',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/seductionerotikon1929/Seductionerotikon1929.mp4',
      language: 'Cinéma Mature 18+',
      license_label: 'Domaine Public — Internet Archive',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },

    // ==================== SÉRIES COMPLÈTES MULTI-ÉPISODES ====================
    {
      id: 'str-pioneer-ep1',
      media_id: 'open:pioneer-one',
      title: 'Pioneer One — Ep 01',
      category: 'series',
      quality: '720p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/pioneer-one-ep.-1-earthfall-pilot/PIONEER%20ONE%20Ep.1%20Earthfall-Pilot.mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-NC-SA — Pioneer One (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-pioneer-ep2',
      media_id: 'open:pioneer-one',
      title: 'Pioneer One — Ep 02',
      category: 'series',
      quality: '720p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/pioneer-one-ep.-2-the-man-from-mars_202608/PIONEER%20ONE%20Ep.2%20The%20Man%20From%20Mars.mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-NC-SA — Pioneer One (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 2,
    },
    {
      id: 'str-pioneer-ep3',
      media_id: 'open:pioneer-one',
      title: 'Pioneer One — Ep 03',
      category: 'series',
      quality: '720p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/pioneer-one-ep.-3-alone-in-the-night/PIONEER%20ONE%20Ep.3%20Alone%20in%20the%20Night.mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-NC-SA — Pioneer One (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 3,
    },
    {
      id: 'str-pioneer-ep4',
      media_id: 'open:pioneer-one',
      title: 'Pioneer One — Ep 04',
      category: 'series',
      quality: '720p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/pioneer-one-ep.-4-triangular-diploma/PIONEER%20ONE%20Ep.4%20Triangular%20Diploma.mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-NC-SA — Pioneer One (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 4,
    },
    {
      id: 'str-pioneer-ep5',
      media_id: 'open:pioneer-one',
      title: 'Pioneer One — Ep 05',
      category: 'series',
      quality: '720p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/pioneer-one-ep.-5-sea-change/PIONEER%20ONE%20Ep.5%20Sea%20Change.mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-NC-SA — Pioneer One (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 5,
    },
    {
      id: 'str-pioneer-ep6',
      media_id: 'open:pioneer-one',
      title: 'Pioneer One — Ep 06',
      category: 'series',
      quality: '720p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/pioneer-one-ep.-6-war-of-the-world-3mp-4_202608/PIONEER%20ONE%20Ep.6%20War%20of%20the%20World3mp4.mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-NC-SA — Pioneer One (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 6,
    },
    {
      id: 'str-confinement-ep1',
      media_id: 'open:confinement',
      title: 'SCP Confinement — Ep 01',
      category: 'series',
      quality: '720p',
      player_type: 'mp4',
      stream_url:
        'https://archive.org/download/scp-confinement-series/SCP%20Confinemnet%20Series/Confinement%20Ep1_%20The%20Cannibal%20(720p_25fps_H264-192kbit_AAC).mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-SA 4.0 — Confinement (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-confinement-ep2',
      media_id: 'open:confinement',
      title: 'SCP Confinement — Ep 02',
      category: 'series',
      quality: '720p',
      player_type: 'mp4',
      stream_url:
        'https://archive.org/download/scp-confinement-series/SCP%20Confinemnet%20Series/Confinement%20Ep2_%20The%20Singing%20Forest%20(720p_30fps_H264-192kbit_AAC).mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-SA 4.0 — Confinement (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 2,
    },
    {
      id: 'str-confinement-ep3',
      media_id: 'open:confinement',
      title: 'SCP Confinement — Ep 03',
      category: 'series',
      quality: '1080p',
      player_type: 'mp4',
      stream_url:
        'https://archive.org/download/scp-confinement-series/SCP%20Confinemnet%20Series/Confinement%20Ep3_%20The%20Robot%20(1080p_30fps_H264-128kbit_AAC).mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-SA 4.0 — Confinement (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 3,
    },
    {
      id: 'str-confinement-ep4',
      media_id: 'open:confinement',
      title: 'SCP Confinement — Ep 04',
      category: 'series',
      quality: '1080p',
      player_type: 'mp4',
      stream_url:
        'https://archive.org/download/scp-confinement-series/SCP%20Confinemnet%20Series/Confinement%20Ep4%20The%20Girl%20in%20the%20Iceberg.mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-SA 4.0 — Confinement (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 4,
    },
    {
      id: 'str-confinement-ep5',
      media_id: 'open:confinement',
      title: 'SCP Confinement — Ep 05',
      category: 'series',
      quality: '1080p',
      player_type: 'mp4',
      stream_url:
        'https://archive.org/download/scp-confinement-series/SCP%20Confinemnet%20Series/Confinement%20Ep5_%20The%20Swordsman%20(1080p_30fps_H264-128kbit_AAC).mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-SA 4.0 — Confinement (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 5,
    },
    {
      id: 'str-confinement-ep6',
      media_id: 'open:confinement',
      title: 'SCP Confinement — Ep 06',
      category: 'series',
      quality: '1080p',
      player_type: 'mp4',
      stream_url:
        'https://archive.org/download/scp-confinement-series/SCP%20Confinemnet%20Series/Confinement%20Ep6_%20The%20Infinite%20IKEA%20(part%201%20of%202)%20(1080p_30fps_H264-128kbit_AAC).mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-SA 4.0 — Confinement (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 6,
    },
    {
      id: 'str-confinement-ep7',
      media_id: 'open:confinement',
      title: 'SCP Confinement — Ep 07',
      category: 'series',
      quality: '1080p',
      player_type: 'mp4',
      stream_url:
        'https://archive.org/download/scp-confinement-series/SCP%20Confinemnet%20Series/Confinement%20Ep7_%20The%20Infinite%20IKEA%20(part%202%20of%202)%20(1080p_15fps_H264-128kbit_AAC).mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-SA 4.0 — Confinement (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 7,
    },
    {
      id: 'str-confinement-ep8',
      media_id: 'open:confinement',
      title: 'SCP Confinement — Ep 08 (Spécial)',
      category: 'series',
      quality: '1080p',
      player_type: 'mp4',
      stream_url:
        'https://archive.org/download/scp-confinement-series/SCP%20Confinemnet%20Series/SCP%20Confinement%20Special%20-%20Only%20Us%20(1080p_30fps_H264-128kbit_AAC).mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-SA 4.0 — Confinement (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 8,
    },
    {
      id: 'str-superman-ep1',
      media_id: 'open:superman-1941',
      title: 'Superman — Ep 01',
      category: 'series',
      quality: 'HD',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/SupermanCartoonsVideoQualityUpgrades/SupermanmadScientist.mp4',
      language: 'VOSTFR',
      license_label: 'Domaine Public — Fleischer Studios',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-superman-ep2',
      media_id: 'open:superman-1941',
      title: 'Superman — Ep 02',
      category: 'series',
      quality: 'HD',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/SupermanCartoonsVideoQualityUpgrades/SupermanmechanicalMonster.mp4',
      language: 'VOSTFR',
      license_label: 'Domaine Public — Fleischer Studios',
      broadcaster_name: 'Internet Archive',
      episode_number: 2,
    },
    {
      id: 'str-superman-ep3',
      media_id: 'open:superman-1941',
      title: 'Superman — Ep 03',
      category: 'series',
      quality: 'HD',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/SupermanCartoonsVideoQualityUpgrades/SupermanbillionDollarLimited.mp4',
      language: 'VOSTFR',
      license_label: 'Domaine Public — Fleischer Studios',
      broadcaster_name: 'Internet Archive',
      episode_number: 3,
    },
    {
      id: 'str-superman-ep4',
      media_id: 'open:superman-1941',
      title: 'Superman — Ep 04',
      category: 'series',
      quality: 'HD',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/SupermanCartoonsVideoQualityUpgrades/SupermantheArticGiant.mp4',
      language: 'VOSTFR',
      license_label: 'Domaine Public — Fleischer Studios',
      broadcaster_name: 'Internet Archive',
      episode_number: 4,
    },
    {
      id: 'str-superman-ep5',
      media_id: 'open:superman-1941',
      title: 'Superman — Ep 05',
      category: 'series',
      quality: 'HD',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/SupermanCartoonsVideoQualityUpgrades/SupermantheBulleteers.mp4',
      language: 'VOSTFR',
      license_label: 'Domaine Public — Fleischer Studios',
      broadcaster_name: 'Internet Archive',
      episode_number: 5,
    },
    {
      id: 'str-superman-ep6',
      media_id: 'open:superman-1941',
      title: 'Superman — Ep 06',
      category: 'series',
      quality: 'HD',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/SupermanCartoonsVideoQualityUpgrades/SupermantheMagneticMonster.mp4',
      language: 'VOSTFR',
      license_label: 'Domaine Public — Fleischer Studios',
      broadcaster_name: 'Internet Archive',
      episode_number: 6,
    },
    {
      id: 'str-superman-ep7',
      media_id: 'open:superman-1941',
      title: 'Superman — Ep 07',
      category: 'series',
      quality: 'HD',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/SupermanCartoonsVideoQualityUpgrades/SupermanelectricEarthquake.mp4',
      language: 'VOSTFR',
      license_label: 'Domaine Public — Fleischer Studios',
      broadcaster_name: 'Internet Archive',
      episode_number: 7,
    },
    {
      id: 'str-superman-ep8',
      media_id: 'open:superman-1941',
      title: 'Superman — Ep 08',
      category: 'series',
      quality: 'HD',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/SupermanCartoonsVideoQualityUpgrades/Supermanvolcano.mp4',
      language: 'VOSTFR',
      license_label: 'Domaine Public — Fleischer Studios',
      broadcaster_name: 'Internet Archive',
      episode_number: 8,
    },
    {
      id: 'str-superman-ep9',
      media_id: 'open:superman-1941',
      title: 'Superman — Ep 09',
      category: 'series',
      quality: 'HD',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/SupermanCartoonsVideoQualityUpgrades/SupermanterrorOnTheMidway.mp4',
      language: 'VOSTFR',
      license_label: 'Domaine Public — Fleischer Studios',
      broadcaster_name: 'Internet Archive',
      episode_number: 9,
    },
    {
      id: 'str-popeye-ep1',
      media_id: 'open:popeye-classics',
      title: 'Popeye — Ep 01',
      category: 'series',
      quality: '480p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/Popeye_meetsSinbadtheSailor/Popeye_meetsSinbadtheSailor_512kb.mp4',
      language: 'VOSTFR',
      license_label: 'Domaine Public — Internet Archive',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-popeye-ep2',
      media_id: 'open:popeye-classics',
      title: 'Popeye — Ep 02',
      category: 'series',
      quality: '480p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/MorePopeyeCartoons/ADateToSkate_512kb.mp4',
      language: 'VOSTFR',
      license_label: 'Domaine Public — Internet Archive',
      broadcaster_name: 'Internet Archive',
      episode_number: 2,
    },
    {
      id: 'str-popeye-ep3',
      media_id: 'open:popeye-classics',
      title: 'Popeye — Ep 03',
      category: 'series',
      quality: '480p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/MorePopeyeCartoons/Popeyes20thAnniversary_512kb.mp4',
      language: 'VOSTFR',
      license_label: 'Domaine Public — Internet Archive',
      broadcaster_name: 'Internet Archive',
      episode_number: 3,
    },
    {
      id: 'str-popeye-ep4',
      media_id: 'open:popeye-classics',
      title: 'Popeye — Ep 04',
      category: 'series',
      quality: '480p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/MorePopeyeCartoons/TheCrystalBrawl_512kb.mp4',
      language: 'VOSTFR',
      license_label: 'Domaine Public — Internet Archive',
      broadcaster_name: 'Internet Archive',
      episode_number: 4,
    },
    {
      id: 'str-popeye-ep5',
      media_id: 'open:popeye-classics',
      title: 'Popeye — Ep 05',
      category: 'series',
      quality: '480p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/MorePopeyeCartoons/SpookySwabs_512kb.mp4',
      language: 'VOSTFR',
      license_label: 'Domaine Public — Internet Archive',
      broadcaster_name: 'Internet Archive',
      episode_number: 5,
    },
    {
      id: 'str-popeye-ep6',
      media_id: 'open:popeye-classics',
      title: 'Popeye — Ep 06',
      category: 'series',
      quality: '480p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/MorePopeyeCartoons/INeverChangesMyAltitude_512kb.mp4',
      language: 'VOSTFR',
      license_label: 'Domaine Public — Internet Archive',
      broadcaster_name: 'Internet Archive',
      episode_number: 6,
    },

    // ==================== ANIME & ANIMATION COMPLETS ====================
    {
      id: 'str-marya-ep1',
      media_id: 'open:marya-morevna',
      title: 'Morevna Anime — Ep 01',
      category: 'anime',
      quality: '1080p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/TheBeautifulQueenMaryaMorevnaDemo/demo-20121110-final-1920x1080.mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-SA 4.0 — Morevna Project',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-marya-ep2',
      media_id: 'open:marya-morevna',
      title: 'Morevna Anime — Ep 02 (OAV)',
      category: 'anime',
      quality: '1080p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/TheAdventuresOfBorisMunchausen/munchausen-ova-1.0-hardsub.mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-SA 4.0 — Morevna Project',
      broadcaster_name: 'Internet Archive',
      episode_number: 2,
    },
    {
      id: 'str-marya-ep3',
      media_id: 'open:marya-morevna',
      title: 'Morevna Anime — Ep 03',
      category: 'anime',
      quality: '1080p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/morevna-ep.-3-0-2-english/Morevna%20Ep.3-0-2%20English.mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-SA 4.0 — Morevna Project',
      broadcaster_name: 'Internet Archive',
      episode_number: 3,
    },
    {
      id: 'str-marya-ep4',
      media_id: 'open:marya-morevna',
      title: 'Morevna Anime — Ep 04',
      category: 'anime',
      quality: '1080p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/morevna-ep.-4-0-2-english/Morevna%20Ep.4-0-2%20English.mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-SA 4.0 — Morevna Project',
      broadcaster_name: 'Internet Archive',
      episode_number: 4,
    },
    {
      id: 'str-gulliver-1939',
      media_id: 'open:gulliver-1939',
      title: 'Les Voyages de Gulliver (Long-métrage)',
      category: 'anime',
      quality: 'HD',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/gullivers_travels1939/gullivers_travels1939.mp4',
      language: 'VOSTFR',
      license_label: 'Domaine Public — Fleischer Studios',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-sita-sings',
      media_id: 'open:sita-sings-blues',
      title: 'Sita Sings the Blues (Long-métrage)',
      category: 'anime',
      quality: '720p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/Sita_Sings_the_Blues/Sita_Sings_the_Blues.mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-SA 3.0 — Nina Paley (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-pepper-ep1',
      media_id: 'open:pepper-carrot',
      title: 'Pepper & Carrot — Ep 01',
      category: 'anime',
      quality: '1080p',
      player_type: 'mp4',
      stream_url:
        'https://archive.org/download/pepper-carrot-episode-3-the-secret-ingredients-english/79780d2c-419b-42a3-adb5-85ae2aea4d1e-1080.mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-SA 4.0 — Pepper & Carrot (David Revoy)',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-pepper-ep2',
      media_id: 'open:pepper-carrot',
      title: 'Pepper & Carrot — Ep 02',
      category: 'anime',
      quality: '1080p',
      player_type: 'mp4',
      stream_url:
        'https://archive.org/download/pepper-carrot-episode-4-stroke-of-genius-1080p/Pepper%20%26%20Carrot%20Episode%204%3A%20Stroke%20of%20Genius%201080p.mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-SA 4.0 — Pepper & Carrot (David Revoy)',
      broadcaster_name: 'Internet Archive',
      episode_number: 2,
    },
    {
      id: 'str-pepper-ep3',
      media_id: 'open:pepper-carrot',
      title: 'Pepper & Carrot — Ep 03',
      category: 'anime',
      quality: '1080p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/peppercarrot-ep6/pepper-en-hq.mp4',
      language: 'VOSTFR',
      license_label: 'CC BY-SA 3.0 — Pepper & Carrot (David Revoy)',
      broadcaster_name: 'Internet Archive',
      episode_number: 3,
    },
    {
      id: 'str-celles-et-ceux',
      media_id: 'open:celles-et-ceux',
      title: 'Celles et Ceux des Cimes et Cieux (VF)',
      category: 'anime',
      quality: '1080p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/CellesEtCeuxDesCimesEtCieux/Celles%20et%20Ceux%20des%20Cimes%20et%20Cieux.mp4',
      language: 'Version Française (VF)',
      license_label: 'CC BY-SA 3.0 — Internet Archive',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-sintel-1080',
      media_id: 'open:sintel',
      title: 'Sintel — La Quête du Dragon',
      category: 'anime',
      quality: '1080p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/Sintel/sintel-2048-stereo.mp4',
      language: 'VOSTFR',
      license_label: 'CC BY 3.0 — Blender Foundation (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-big-buck-bunny-1080',
      media_id: 'open:big-buck-bunny',
      title: 'Big Buck Bunny (1080p 60 FPS)',
      category: 'anime',
      quality: '1080p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/BigBuckBunnyFULLHD60FPS/Big%20Buck%20Bunny%20-%20FULL%20HD%2060FPS.mp4',
      language: 'Sans dialogue / Universel',
      license_label: 'CC BY 3.0 — Blender Foundation (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-cosmos-laundromat-1080',
      media_id: 'open:cosmos-laundromat',
      title: 'Cosmos Laundromat : Premier Cycle',
      category: 'anime',
      quality: '1080p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/CosmosLaundromatFirstCycle/Cosmos%20Laundromat%20-%20First%20Cycle%20(1080p).mp4',
      language: 'VOSTFR',
      license_label: 'CC BY 4.0 — Blender Institute (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-elephants-dream-hd',
      media_id: 'open:elephants-dream',
      title: 'Elephants Dream (Animation Sci-Fi)',
      category: 'anime',
      quality: 'HD',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/ElephantsDream/ed_1024.mp4',
      language: 'VOSTFR',
      license_label: 'CC BY 2.5 — Blender Foundation (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-caminandes-ep1',
      media_id: 'open:caminandes',
      title: 'Caminandes — Ep 01 : Llama Drama',
      category: 'anime',
      quality: '1080p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/Caminandes1LlamaDrama/01_llama_drama_1080p.mp4',
      language: 'Sans dialogue / Universel',
      license_label: 'CC BY 3.0 — Blender Foundation (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
    {
      id: 'str-caminandes-ep2',
      media_id: 'open:caminandes',
      title: 'Caminandes — Ep 02 : Gran Dillama',
      category: 'anime',
      quality: '1080p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/Caminandes2GranDillama/02_gran_dillama_1080p.mp4',
      language: 'Sans dialogue / Universel',
      license_label: 'CC BY 3.0 — Blender Foundation (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 2,
    },
    {
      id: 'str-caminandes-ep3',
      media_id: 'open:caminandes',
      title: 'Caminandes — Ep 03 : Llamigos',
      category: 'anime',
      quality: '1080p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/CaminandesLlamigos/Caminandes_%20Llamigos-1080p.mp4',
      language: 'Sans dialogue / Universel',
      license_label: 'CC BY 3.0 — Blender Foundation (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 3,
    },
    {
      id: 'str-tears-of-steel-vfx',
      media_id: 'open:tears-of-steel',
      title: 'Tears of Steel (Science-Fiction VFX)',
      category: 'movies',
      quality: '1080p',
      player_type: 'mp4',
      stream_url: 'https://archive.org/download/tearsofsteelblendervfxopenmovie800p/Tears%20of%20Steel%20-%20Blender%20VFX%20Open%20Movie%20800p.mp4',
      language: 'VOSTFR',
      license_label: 'CC BY 3.0 — Blender Foundation (Internet Archive)',
      broadcaster_name: 'Internet Archive',
      episode_number: 1,
    },
  ];

  const txStreams = db.transaction((items: typeof seedStreams) => {
    for (const s of items) {
      upsertStream.run(
        s.id,
        s.media_id,
        s.title,
        s.category,
        s.quality,
        s.player_type,
        s.stream_url,
        s.language,
        s.license_label,
        1,
        s.broadcaster_name,
        s.episode_number,
        now
      );
    }
  });
  txStreams(seedStreams);

  const sportsNowSeedId = 'sportsnow-2867012073236612968';
  const alreadySeeded = db.prepare('SELECT id FROM seed_migrations WHERE id = ?').get(sportsNowSeedId);
  if (!alreadySeeded) {
    db.prepare(
      `INSERT OR IGNORE INTO football_feeds (id, name, feed_url, created_at) VALUES (?, ?, ?, ?)`
    ).run(
      'fbfeed-sportsnow-2867012073236612968',
      'SportsNow · Bournemouth vs Leeds',
      'https://sportsnow.top/live/detail?id=2867012073236612968&utm_source=app_inner_share&sport_type=football',
      now
    );
    db.prepare('INSERT INTO seed_migrations (id, applied_at) VALUES (?, ?)').run(sportsNowSeedId, now);
  }
}

seedInitialData();

export type KoraApiKeyName =
  | 'TMDB_API_KEY'
  | 'OPENSUBTITLES_API_KEY'
  | 'FOOTBALL_API_KEY'
  | 'PIXABAY_API_KEY'
  | 'PEXELS_API_KEY';

export function getEffectiveApiKey(keyName: KoraApiKeyName): string {
  const envVal = process.env[keyName]?.trim();
  if (envVal) return envVal;
  const row = db.prepare('SELECT encrypted_value FROM app_secrets WHERE key_name = ?').get(keyName) as
    | { encrypted_value: string }
    | undefined;
  if (!row) return '';
  return decryptSecret(row.encrypted_value) ?? '';
}

export function setVaultApiKey(
  keyName: KoraApiKeyName,
  value: string
): void {
  const trimmed = value.trim();
  if (!trimmed) {
    db.prepare('DELETE FROM app_secrets WHERE key_name = ?').run(keyName);
    return;
  }
  const encrypted = encryptSecret(trimmed);
  db.prepare(
    `INSERT INTO app_secrets (key_name, encrypted_value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key_name) DO UPDATE SET encrypted_value = excluded.encrypted_value, updated_at = excluded.updated_at`
  ).run(keyName, encrypted, new Date().toISOString());
}

export function listApiKeyStatuses(): ApiKeyStatus[] {
  const keys: Array<{ keyName: KoraApiKeyName; label: string }> = [
    { keyName: 'TMDB_API_KEY', label: 'TMDB API (Métadonnées complémentaires)' },
    { keyName: 'OPENSUBTITLES_API_KEY', label: 'OpenSubtitles REST v1 (Sous-titres)' },
    { keyName: 'FOOTBALL_API_KEY', label: 'Football Data / API-Football (Optionnel)' },
    { keyName: 'PIXABAY_API_KEY', label: 'Pixabay Video API (Vidéos libres CC0)' },
    { keyName: 'PEXELS_API_KEY', label: 'Pexels Video API (Vidéos libres HD)' },
  ];
  return keys.map(({ keyName, label }) => {
    const envVal = process.env[keyName]?.trim();
    if (envVal) {
      return {
        keyName,
        label,
        configured: true,
        source: 'env',
        masked: maskSecret(envVal),
      };
    }
    const row = db.prepare('SELECT encrypted_value FROM app_secrets WHERE key_name = ?').get(keyName) as
      | { encrypted_value: string }
      | undefined;
    const decrypted = row ? decryptSecret(row.encrypted_value) : null;
    if (decrypted) {
      return {
        keyName,
        label,
        configured: true,
        source: 'vault',
        masked: maskSecret(decrypted),
      };
    }
    return {
      keyName,
      label,
      configured: false,
      source: 'none',
      masked: '',
    };
  });
}
