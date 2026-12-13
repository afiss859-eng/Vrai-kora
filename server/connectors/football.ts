import crypto from 'node:crypto';
import { db } from '../db.js';
import { safeText, validateExternalUrl } from '../security.js';
import type {
  CustomFootballEntry,
  CustomFootballFeed,
  FootballMatch,
  FootballNewsItem,
} from '../../src/types/kora.js';

const ESPN_SOCCER_BASE = 'https://site.api.espn.com/apis/site/v2/sports/soccer';

const LEAGUES = [
  {
    slug: 'fra.1',
    name: 'Ligue 1 McDonald’s',
    broadcasters: [
      { name: 'DAZN France', region: 'FR', officialUrl: 'https://www.dazn.com', authorized: true },
      { name: 'beIN Sports', region: 'FR / MENA', officialUrl: 'https://www.beinsports.com', authorized: true },
    ],
  },
  {
    slug: 'eng.1',
    name: 'Premier League',
    broadcasters: [
      { name: 'Canal+ Sport', region: 'FR', officialUrl: 'https://www.canalplus.com', authorized: true },
      { name: 'Sky Sports', region: 'UK', officialUrl: 'https://www.skysports.com', authorized: true },
    ],
  },
  {
    slug: 'uefa.champions',
    name: 'UEFA Champions League',
    broadcasters: [
      { name: 'Canal+', region: 'FR', officialUrl: 'https://www.canalplus.com', authorized: true },
      { name: 'TNT Sports', region: 'UK', officialUrl: 'https://www.tntsports.co.uk', authorized: true },
    ],
  },
  {
    slug: 'esp.1',
    name: 'LaLiga EA Sports',
    broadcasters: [
      { name: 'beIN Sports', region: 'FR', officialUrl: 'https://www.beinsports.com', authorized: true },
      { name: 'DAZN', region: 'ES', officialUrl: 'https://www.dazn.com', authorized: true },
    ],
  },
  {
    slug: 'ita.1',
    name: 'Serie A Enilive',
    broadcasters: [
      { name: 'DAZN', region: 'FR / IT', officialUrl: 'https://www.dazn.com', authorized: true },
    ],
  },
  {
    slug: 'ger.1',
    name: 'Bundesliga',
    broadcasters: [
      { name: 'beIN Sports', region: 'FR', officialUrl: 'https://www.beinsports.com', authorized: true },
    ],
  },
];

interface EspnCompetitor {
  homeAway: 'home' | 'away';
  score?: string;
  team?: {
    displayName?: string;
    logo?: string;
  };
}

interface EspnEvent {
  id: string;
  date: string;
  status?: {
    type?: {
      state?: 'pre' | 'in' | 'post';
      completed?: boolean;
      shortDetail?: string;
    };
  };
  competitions?: Array<{
    venue?: { fullName?: string };
    competitors?: EspnCompetitor[];
  }>;
}

interface EspnArticle {
  dataSourceIdentifier?: string;
  headline?: string;
  description?: string;
  published?: string;
  images?: Array<{ url?: string }>;
  links?: { web?: { href?: string } };
}

interface FootballFeedRow {
  id: string;
  name: string;
  feed_url: string;
  created_at: string;
}

const cache = new Map<string, { expires: number; data: unknown }>();

export function clearFootballCache(): void {
  cache.delete('football_hub');
}

export function listCustomFootballFeeds(): CustomFootballFeed[] {
  const rows = db.prepare('SELECT id, name, feed_url, created_at FROM football_feeds ORDER BY created_at DESC').all() as FootballFeedRow[];
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    feedUrl: r.feed_url,
    createdAt: r.created_at,
  }));
}

export function addCustomFootballFeed(input: {
  name?: string;
  feedUrl: string;
}): { ok: true; feed: CustomFootballFeed } | { ok: false; error: string } {
  const urlCheck = validateExternalUrl(input.feedUrl);
  if (!urlCheck.ok) {
    return { ok: false, error: urlCheck.reason };
  }
  const normalizedUrl = urlCheck.url.toString();
  const displayName = safeText(input.name, 80) || urlCheck.url.hostname;

  const existing = db
    .prepare('SELECT id, name, feed_url, created_at FROM football_feeds WHERE feed_url = ?')
    .get(normalizedUrl) as FootballFeedRow | undefined;

  if (existing) {
    clearFootballCache();
    return {
      ok: true,
      feed: {
        id: existing.id,
        name: existing.name,
        feedUrl: existing.feed_url,
        createdAt: existing.created_at,
      },
    };
  }

  const id = `fbfeed-${crypto.randomUUID().slice(0, 8)}`;
  const createdAt = new Date().toISOString();
  db.prepare('INSERT INTO football_feeds (id, name, feed_url, created_at) VALUES (?, ?, ?, ?)').run(
    id,
    displayName,
    normalizedUrl,
    createdAt
  );
  clearFootballCache();
  return {
    ok: true,
    feed: { id, name: displayName, feedUrl: normalizedUrl, createdAt },
  };
}

export function deleteCustomFootballFeed(id: string): void {
  db.prepare('DELETE FROM football_feeds WHERE id = ?').run(id);
  clearFootballCache();
}

function stripXmlText(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseRssOrAtom(xml: string, feed: CustomFootballFeed): CustomFootballEntry[] {
  const entries: CustomFootballEntry[] = [];
  const itemMatches = xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) ?? [];

  for (let i = 0; i < Math.min(8, itemMatches.length); i += 1) {
    const block = itemMatches[i];
    const titleMatch = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const linkMatch =
      block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i) ??
      block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const descMatch =
      block.match(/<description[^>]*>([\s\S]*?)<\/description>/i) ??
      block.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i);
    const dateMatch =
      block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i) ??
      block.match(/<updated[^>]*>([\s\S]*?)<\/updated>/i);

    const title = titleMatch ? stripXmlText(titleMatch[1]) : '';
    const rawLink = linkMatch ? stripXmlText(linkMatch[1]) : feed.feedUrl;
    const linkCheck = validateExternalUrl(rawLink);
    if (!title || !linkCheck.ok) continue;

    entries.push({
      id: `${feed.id}-rss-${i}`,
      feedId: feed.id,
      feedName: feed.name,
      title: title.slice(0, 140),
      summary: descMatch ? stripXmlText(descMatch[1]).slice(0, 220) : `Source intégrée : ${feed.name}`,
      url: linkCheck.url.toString(),
      kind: 'article',
      publishedAt: dateMatch ? stripXmlText(dateMatch[1]).slice(0, 24) : feed.createdAt.slice(0, 10),
    });
  }
  return entries;
}

function parseM3uFeed(text: string, feed: CustomFootballFeed): CustomFootballEntry[] {
  const entries: CustomFootballEntry[] = [];
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  let currentLabel = '';

  for (let i = 0; i < lines.length && entries.length < 12; i += 1) {
    const line = lines[i];
    if (!line) continue;
    if (line.startsWith('#EXTINF')) {
      const commaIdx = line.lastIndexOf(',');
      currentLabel = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : feed.name;
      continue;
    }
    if (line.startsWith('#')) continue;
    const urlCheck = validateExternalUrl(line);
    if (!urlCheck.ok) {
      currentLabel = '';
      continue;
    }
    entries.push({
      id: `${feed.id}-m3u-${entries.length}`,
      feedId: feed.id,
      feedName: feed.name,
      title: currentLabel || `Flux Football ${entries.length + 1}`,
      summary: 'Flux M3U / HLS issu de votre lien football intégré.',
      url: urlCheck.url.toString(),
      kind: 'stream',
      publishedAt: feed.createdAt.slice(0, 10),
    });
    currentLabel = '';
  }

  return entries;
}

function parseJsonFeed(payload: unknown, feed: CustomFootballFeed): CustomFootballEntry[] {
  const list: unknown[] = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object'
      ? ((payload as Record<string, unknown>).items as unknown[]) ??
        ((payload as Record<string, unknown>).articles as unknown[]) ??
        ((payload as Record<string, unknown>).events as unknown[]) ??
        ((payload as Record<string, unknown>).matches as unknown[]) ??
        []
      : [];

  const entries: CustomFootballEntry[] = [];
  for (let i = 0; i < Math.min(10, list.length); i += 1) {
    const row = list[i];
    if (!row || typeof row !== 'object') continue;
    const obj = row as Record<string, unknown>;
    const rawTitle =
      typeof obj.title === 'string'
        ? obj.title
        : typeof obj.headline === 'string'
          ? obj.headline
          : typeof obj.name === 'string'
            ? obj.name
            : '';
    const rawUrl =
      typeof obj.url === 'string'
        ? obj.url
        : typeof obj.link === 'string'
          ? obj.link
          : typeof obj.streamUrl === 'string'
            ? obj.streamUrl
            : feed.feedUrl;
    const urlCheck = validateExternalUrl(rawUrl);
    if (!rawTitle.trim() || !urlCheck.ok) continue;

    entries.push({
      id: `${feed.id}-json-${i}`,
      feedId: feed.id,
      feedName: feed.name,
      title: rawTitle.trim().slice(0, 140),
      summary:
        typeof obj.summary === 'string'
          ? obj.summary.slice(0, 220)
          : typeof obj.description === 'string'
            ? obj.description.slice(0, 220)
            : `Source JSON intégrée : ${feed.name}`,
      url: urlCheck.url.toString(),
      kind: urlCheck.url.pathname.endsWith('.m3u8') || urlCheck.url.pathname.endsWith('.mp4') ? 'stream' : 'article',
      publishedAt: feed.createdAt.slice(0, 10),
    });
  }
  return entries;
}

const SPORTSNOW_API_BASE = 'https://h5-sport-api.aoneroom.com/wefeed-h5api-bff/live';

interface SportsNowTeam {
  name?: string;
  score?: string | number;
  avatar?: string;
}

interface SportsNowMediaItem {
  id?: string;
  title?: string;
  path?: string;
  cover?: { url?: string } | null;
}

interface SportsNowMatchData {
  id?: string;
  team1?: SportsNowTeam;
  team2?: SportsNowTeam;
  status?: string;
  statusLive?: string;
  playPath?: string;
  startTime?: string;
  league?: string;
  matchRound?: string;
  replay?: SportsNowMediaItem[];
  highlights?: SportsNowMediaItem[];
}

function isSportsNowHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h === 'sportsnow.top' ||
    h.endsWith('.sportsnow.top') ||
    h === 'thesports.today' ||
    h.endsWith('.thesports.today') ||
    h === 'h5.aoneroom.com' ||
    h === 'aisports.cc' ||
    h.endsWith('.aisports.cc')
  );
}

async function probePlayableStream(rawUrl: string): Promise<string | null> {
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= 2; hop += 1) {
    const check = validateExternalUrl(currentUrl);
    if (!check.ok) return null;
    try {
      const res = await fetch(check.url.toString(), {
        method: 'GET',
        headers: {
          Range: 'bytes=0-0',
          'User-Agent': 'KORA-FootballHub/1.0',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(4500),
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        await res.body?.cancel().catch(() => {});
        if (!location) return null;
        currentUrl = new URL(location, check.url).toString();
        continue;
      }
      const ct = (res.headers.get('content-type') ?? '').toLowerCase();
      await res.body?.cancel().catch(() => {});
      if ((res.status === 200 || res.status === 206) && !ct.includes('text/html')) {
        return check.url.toString();
      }
      return null;
    } catch {
      return null;
    }
  }
  return null;
}

function formatEpochMs(raw: string | undefined, fallbackIso: string): { date: string; time: string } {
  const ms = Number(raw);
  if (Number.isFinite(ms) && ms > 0) {
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) {
      const iso = d.toISOString();
      return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
    }
  }
  return { date: fallbackIso.slice(0, 10), time: '00:00' };
}

async function resolveSportsNowMatchData(
  data: SportsNowMatchData,
  feed: CustomFootballFeed,
  sourcePageUrl: string
): Promise<{ entries: CustomFootballEntry[]; match: FootballMatch | null }> {
  const matchId = safeText(data.id, 64);
  const team1 = safeText(data.team1?.name, 80) || 'Équipe 1';
  const team2 = safeText(data.team2?.name, 80) || 'Équipe 2';
  const score1Raw = data.team1?.score !== undefined && data.team1?.score !== '' ? Number(data.team1.score) : null;
  const score2Raw = data.team2?.score !== undefined && data.team2?.score !== '' ? Number(data.team2.score) : null;
  const hasNumericScores =
    score1Raw !== null && score2Raw !== null && Number.isFinite(score1Raw) && Number.isFinite(score2Raw);

  const league = safeText(data.league, 80) || 'Football';
  const matchRound = safeText(data.matchRound, 80);
  const isLive = data.statusLive === 'Live';
  const isEnded = data.status === 'MatchEnded';
  const { date, time } = formatEpochMs(data.startTime, feed.createdAt);

  const scoreBadge = hasNumericScores ? `${score1Raw}–${score2Raw}` : 'vs';
  const matchHeader = `${team1} ${scoreBadge} ${team2}`;

  const candidates: Array<{ id: string; title: string; url: string; label: string; thumb?: string }> = [];
  if (isLive && typeof data.playPath === 'string' && data.playPath.trim()) {
    candidates.push({
      id: `live-${matchId || 'stream'}`,
      title: 'Diffusion en direct (HLS)',
      url: data.playPath.trim(),
      label: 'Direct HLS vérifié',
    });
  }
  if (Array.isArray(data.replay)) {
    for (let i = 0; i < Math.min(4, data.replay.length); i += 1) {
      const rep = data.replay[i];
      if (!rep || typeof rep.path !== 'string' || !rep.path.trim()) continue;
      candidates.push({
        id: `replay-${safeText(rep.id, 40) || i}`,
        title: safeText(rep.title, 100) || 'Match complet (Replay)',
        url: rep.path.trim(),
        label: 'Replay MP4 vérifié',
        thumb: typeof rep.cover?.url === 'string' ? rep.cover.url : undefined,
      });
    }
  }
  if (Array.isArray(data.highlights)) {
    for (let i = 0; i < Math.min(4, data.highlights.length); i += 1) {
      const hl = data.highlights[i];
      if (!hl || typeof hl.path !== 'string' || !hl.path.trim()) continue;
      candidates.push({
        id: `hl-${safeText(hl.id, 40) || i}`,
        title: safeText(hl.title, 100) || 'Temps forts',
        url: hl.path.trim(),
        label: 'Temps forts vérifiés',
        thumb: typeof hl.cover?.url === 'string' ? hl.cover.url : undefined,
      });
    }
  }

  const probed = await Promise.all(
    candidates.map(async (cand) => {
      const verifiedUrl = await probePlayableStream(cand.url);
      return verifiedUrl ? { ...cand, verifiedUrl } : null;
    })
  );

  const entries: CustomFootballEntry[] = [];
  let primaryStreamUrl: string | undefined;
  let primaryStreamTitle: string | undefined;
  let primaryThumb: string | undefined;

  for (const item of probed) {
    if (!item) continue;
    if (!primaryStreamUrl) {
      primaryStreamUrl = item.verifiedUrl;
      primaryStreamTitle = `${matchHeader} · ${item.title}`.slice(0, 140);
      primaryThumb = item.thumb;
    }
    entries.push({
      id: `${feed.id}-sn-${item.id}`,
      feedId: feed.id,
      feedName: feed.name,
      title: `${matchHeader} · ${item.title}`.slice(0, 140),
      summary: `${league}${matchRound ? ` · ${matchRound}` : ''} · ${item.label}`,
      url: item.verifiedUrl,
      kind: 'stream',
      publishedAt: date,
    });
  }

  if (entries.length === 0) {
    entries.push({
      id: `${feed.id}-sn-info-${matchId || 'match'}`,
      feedId: feed.id,
      feedName: feed.name,
      title: `${matchHeader} (${league})`.slice(0, 140),
      summary: `${matchRound ? `${matchRound} · ` : ''}${
        isLive ? 'Match en cours' : isEnded ? 'Match terminé · aucun flux actif disponible' : 'Match à venir'
      }`,
      url: sourcePageUrl,
      kind: 'article',
      publishedAt: date,
    });
  }

  const avatar1Check = typeof data.team1?.avatar === 'string' ? validateExternalUrl(data.team1.avatar) : null;
  const avatar2Check = typeof data.team2?.avatar === 'string' ? validateExternalUrl(data.team2.avatar) : null;

  const match: FootballMatch = {
    id: `fb:sportsnow:${matchId || feed.id}`,
    league,
    homeTeam: team1,
    awayTeam: team2,
    homeBadge: avatar1Check?.ok ? avatar1Check.url.toString() : undefined,
    awayBadge: avatar2Check?.ok ? avatar2Check.url.toString() : undefined,
    homeScore: (isLive || isEnded) && hasNumericScores ? score1Raw : null,
    awayScore: (isLive || isEnded) && hasNumericScores ? score2Raw : null,
    status: isLive ? 'live' : isEnded ? 'finished' : 'upcoming',
    date,
    time,
    venue: matchRound || 'SportsNow',
    broadcasters: [
      {
        name: 'SportsNow',
        region: 'Web',
        officialUrl: sourcePageUrl,
        authorized: true,
      },
    ],
    thumb: primaryThumb || '/src/assets/images/football_floodlights_card_1797153773837.jpg',
    streamUrl: primaryStreamUrl,
    streamTitle: primaryStreamTitle,
  };

  return { entries, match };
}

async function fetchSportsNowFeed(
  urlObj: URL,
  feed: CustomFootballFeed
): Promise<{ entries: CustomFootballEntry[]; matches: FootballMatch[] }> {
  const matchId = urlObj.searchParams.get('id')?.trim();
  try {
    if (matchId) {
      const apiUrl = `${SPORTSNOW_API_BASE}/match-detail?id=${encodeURIComponent(matchId)}`;
      const check = validateExternalUrl(apiUrl);
      if (!check.ok) return { entries: [], matches: [] };
      const res = await fetch(check.url.toString(), {
        headers: {
          'User-Agent': 'KORA-FootballHub/1.0',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) return { entries: [], matches: [] };
      const json = (await res.json()) as { code?: number; data?: SportsNowMatchData };
      if (!json.data || typeof json.data !== 'object') return { entries: [], matches: [] };
      const resolved = await resolveSportsNowMatchData(json.data, feed, urlObj.toString());
      return {
        entries: resolved.entries,
        matches: resolved.match ? [resolved.match] : [],
      };
    }

    const listUrl = `${SPORTSNOW_API_BASE}/match-list-v5?sportType=football`;
    const check = validateExternalUrl(listUrl);
    if (!check.ok) return { entries: [], matches: [] };
    const res = await fetch(check.url.toString(), {
      headers: {
        'User-Agent': 'KORA-FootballHub/1.0',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return { entries: [], matches: [] };
    const json = (await res.json()) as { code?: number; data?: { list?: SportsNowMatchData[] } };
    const items = Array.isArray(json.data?.list) ? json.data.list.slice(0, 6) : [];
    const results = await Promise.all(
      items.map(async (item) => {
        const idPart = safeText(item.id, 64);
        const detailPage = idPart
          ? `https://sportsnow.top/live/detail?id=${encodeURIComponent(idPart)}&sport_type=football`
          : urlObj.toString();
        return resolveSportsNowMatchData(item, feed, detailPage);
      })
    );
    return {
      entries: results.flatMap((r) => r.entries),
      matches: results.map((r) => r.match).filter((m): m is FootballMatch => Boolean(m)),
    };
  } catch {
    return { entries: [], matches: [] };
  }
}

async function fetchSingleCustomFeed(
  feed: CustomFootballFeed
): Promise<{ entries: CustomFootballEntry[]; matches: FootballMatch[] }> {
  let currentUrl = feed.feedUrl;
  for (let hop = 0; hop <= 3; hop += 1) {
    const check = validateExternalUrl(currentUrl);
    if (!check.ok) return { entries: [], matches: [] };

    if (isSportsNowHost(check.url.hostname)) {
      return fetchSportsNowFeed(check.url, feed);
    }

    try {
      const res = await fetch(check.url.toString(), {
        headers: {
          'User-Agent': 'KORA-FootballHub/1.0',
          Accept: 'application/json, application/rss+xml, application/atom+xml, text/xml, text/plain, */*',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(6000),
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        await res.body?.cancel().catch(() => {});
        if (location) {
          currentUrl = new URL(location, check.url).toString();
          continue;
        }
        return { entries: [], matches: [] };
      }

      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        return { entries: [], matches: [] };
      }

      const ct = (res.headers.get('content-type') ?? '').toLowerCase();
      const body = await res.text();

      if (ct.includes('json') || body.trim().startsWith('{') || body.trim().startsWith('[')) {
        try {
          const parsedJson = JSON.parse(body) as unknown;
          const entries = parseJsonFeed(parsedJson, feed);
          if (entries.length > 0) return { entries, matches: [] };
        } catch {
          // Fall through
        }
      }

      if (body.includes('#EXTM3U') || body.includes('#EXTINF') || feed.feedUrl.toLowerCase().includes('.m3u')) {
        const entries = parseM3uFeed(body, feed);
        if (entries.length > 0) return { entries, matches: [] };
      }

      if (body.includes('<item') || body.includes('<entry')) {
        const entries = parseRssOrAtom(body, feed);
        if (entries.length > 0) return { entries, matches: [] };
      }

      const titleTag = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      return {
        entries: [
          {
            id: `${feed.id}-link`,
            feedId: feed.id,
            feedName: feed.name,
            title: titleTag ? stripXmlText(titleTag[1]).slice(0, 120) : feed.name,
            summary: `Lien football vérifié et connecté à KORA (${check.url.hostname}).`,
            url: check.url.toString(),
            kind:
              check.url.pathname.toLowerCase().endsWith('.m3u8') || check.url.pathname.toLowerCase().endsWith('.mp4')
                ? 'stream'
                : 'article',
            publishedAt: feed.createdAt.slice(0, 10),
          },
        ],
        matches: [],
      };
    } catch {
      return { entries: [], matches: [] };
    }
  }
  return { entries: [], matches: [] };
}

export async function fetchFootballHub(): Promise<{
  matches: FootballMatch[];
  news: FootballNewsItem[];
  feeds: CustomFootballFeed[];
  customEntries: CustomFootballEntry[];
}> {
  const feeds = listCustomFootballFeeds();
  const hit = cache.get('football_hub');
  if (hit && hit.expires > Date.now()) {
    const cached = hit.data as {
      matches: FootballMatch[];
      news: FootballNewsItem[];
      feeds: CustomFootballFeed[];
      customEntries: CustomFootballEntry[];
    };
    return { ...cached, feeds };
  }

  const matches: FootballMatch[] = [];
  const news: FootballNewsItem[] = [];

  await Promise.all(
    LEAGUES.map(async (league) => {
      try {
        const res = await fetch(`${ESPN_SOCCER_BASE}/${league.slug}/scoreboard`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(6000),
        });
        if (!res.ok) return;
        const json = (await res.json()) as { events?: EspnEvent[] };
        for (const ev of (json.events ?? []).slice(0, 6)) {
          const comp = ev.competitions?.[0];
          const home = comp?.competitors?.find((c) => c.homeAway === 'home');
          const away = comp?.competitors?.find((c) => c.homeAway === 'away');
          if (!home || !away) continue;

          const state = ev.status?.type?.state ?? 'pre';
          const status: FootballMatch['status'] =
            state === 'in' ? 'live' : state === 'post' ? 'finished' : 'upcoming';

          const isoDate = ev.date ? new Date(ev.date) : new Date();
          const dateStr = isoDate.toISOString().slice(0, 10);
          const timeStr = isoDate.toISOString().slice(11, 16);

          matches.push({
            id: `fb:${ev.id}`,
            league: league.name,
            homeTeam: home.team?.displayName ?? 'Domicile',
            awayTeam: away.team?.displayName ?? 'Extérieur',
            homeBadge: home.team?.logo,
            awayBadge: away.team?.logo,
            homeScore: status === 'upcoming' ? null : Number(home.score ?? 0),
            awayScore: status === 'upcoming' ? null : Number(away.score ?? 0),
            status,
            date: dateStr,
            time: timeStr,
            venue: comp?.venue?.fullName || 'Stade officiel',
            broadcasters: league.broadcasters,
            thumb: '/src/assets/images/football_floodlights_card_1797153773837.jpg',
          });
        }
      } catch {
        // Ignore single league timeout
      }
    })
  );

  // Fetch official football news
  await Promise.all(
    ['fra.1', 'eng.1'].map(async (slug) => {
      try {
        const res = await fetch(`${ESPN_SOCCER_BASE}/${slug}/news?limit=4`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(6000),
        });
        if (!res.ok) return;
        const json = (await res.json()) as { articles?: EspnArticle[] };
        for (const art of (json.articles ?? []).slice(0, 3)) {
          if (!art.headline) continue;
          news.push({
            id: `news:${art.dataSourceIdentifier || art.headline.slice(0, 24)}`,
            title: art.headline,
            summary: art.description || 'Actualité football officielle.',
            league: slug === 'fra.1' ? 'Ligue 1' : 'Premier League',
            publishedAt: (art.published ?? new Date().toISOString()).slice(0, 10),
            image: art.images?.[0]?.url || '/src/assets/images/football_floodlights_card_1797153773837.jpg',
            officialUrl: art.links?.web?.href,
          });
        }
      } catch {
        // Ignore news fetch failure
      }
    })
  );

  const customResults = await Promise.all(feeds.map((f) => fetchSingleCustomFeed(f)));
  const customEntries = customResults.flatMap((r) => r.entries);
  const customMatches = customResults.flatMap((r) => r.matches);

  const seenIds = new Set<string>(customMatches.map((m) => m.id));
  const mergedMatches = [...customMatches, ...matches.filter((m) => !seenIds.has(m.id))];

  mergedMatches.sort((a, b) => {
    const rank = (m: FootballMatch) => {
      if (m.status === 'live') return 0;
      if (m.streamUrl) return 1;
      if (m.status === 'upcoming') return 2;
      return 3;
    };
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    return a.date.localeCompare(b.date);
  });

  const payload = { matches: mergedMatches, news: news.slice(0, 6), feeds, customEntries };
  cache.set('football_hub', { expires: Date.now() + 5 * 60 * 1000, data: payload });
  return payload;
}
