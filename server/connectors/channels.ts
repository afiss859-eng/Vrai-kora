import type { TvChannelItem } from '../../src/types/kora.js';

const IPTV_FRA_M3U_URL = 'https://iptv-org.github.io/iptv/languages/fra.m3u';

const FALLBACK_FRANCOPHONE_CHANNELS: TvChannelItem[] = [
  {
    id: 'tv-tv5monde-info',
    name: 'TV5Monde Info',
    group: 'Information & Francophonie',
    language: 'FRA',
    streamUrl: 'https://ott.tv5monde.com/Content/HLS/Live/channel(info)/index.m3u8',
    logo: '',
    isPublic: true,
  },
  {
    id: 'tv-6ter-fr',
    name: '6ter Français HD',
    group: 'Divertissement',
    language: 'FRA',
    streamUrl: 'https://r.eu.cdn-redge.media/livehls/oeu/mt/live/6ter_fr/live.livx/playlist.m3u8',
    logo: '',
    isPublic: true,
  },
  {
    id: 'tv-ab1-fr',
    name: 'AB1 Français',
    group: 'Séries & Culture',
    language: 'FRA',
    streamUrl: 'https://r.eu.cdn-redge.media/livehls/oeu/mt/live/ab1/live.livx/playlist.m3u8',
    logo: '',
    isPublic: true,
  },
  {
    id: 'tv-action-fr',
    name: 'Action Cinéma FR',
    group: 'Cinéma',
    language: 'FRA',
    streamUrl: 'https://r.eu.cdn-redge.media/livehls/oeu/mt/live/action/live.livx/playlist.m3u8',
    logo: '',
    isPublic: true,
  },
  {
    id: 'tv-2m-monde',
    name: '2M Monde HD',
    group: 'Généraliste Francophone',
    language: 'FRA',
    streamUrl: 'https://r.eu.cdn-redge.media/livehls/oeu/mt/live/2m_monde/live.livx/playlist.m3u8',
    logo: '',
    isPublic: true,
  },
  {
    id: 'tv-7info-fr',
    name: '7 Info Direct',
    group: 'Actualités',
    language: 'FRA',
    streamUrl: 'https://video1.getstreamhosting.com:1936/8042/8042/playlist.m3u8',
    logo: '',
    isPublic: true,
  },
  {
    id: 'tv-a2i-tv',
    name: 'A2i TV 1080p',
    group: 'Culture & Société',
    language: 'FRA',
    streamUrl: 'https://stream.sen-gt.com/A2itv/myStream/playlist.m3u8',
    logo: '',
    isPublic: true,
  },
  {
    id: 'tv-nasa-public',
    name: 'NASA TV UHD (International)',
    group: 'Sciences & Espace',
    language: 'INT',
    streamUrl: 'https://ntv1.akamaized.net/hls/live/2014075/NASA-NTV1-HLS/master.m3u8',
    logo: '',
    isPublic: true,
  },
];

let cachedChannels: { at: number; items: TvChannelItem[] } | null = null;
const CACHE_TTL_MS = 1000 * 60 * 15;

function parseAttr(line: string, attr: string): string {
  const regex = new RegExp(`${attr}="([^"]*)"`, 'i');
  const match = line.match(regex);
  return match?.[1]?.trim() ?? '';
}

function parseM3uChannels(raw: string): TvChannelItem[] {
  const lines = raw.split(/\r?\n/);
  const items: TvChannelItem[] = [];
  const seenUrls = new Set<string>();

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]?.trim() ?? '';
    if (!line.startsWith('#EXTINF:')) continue;

    // Find next non-empty, non-comment URL line
    let streamUrl = '';
    for (let j = i + 1; j < Math.min(lines.length, i + 5); j += 1) {
      const candidate = lines[j]?.trim() ?? '';
      if (!candidate || candidate.startsWith('#')) continue;
      streamUrl = candidate;
      i = j;
      break;
    }

    if (!streamUrl.startsWith('https://') || !streamUrl.includes('.m3u8')) continue;
    if (seenUrls.has(streamUrl)) continue;

    const commaIdx = line.lastIndexOf(',');
    const rawName = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : '';
    const cleanName = rawName.replace(/\s*\(\d+p\)/gi, '').replace(/\s*\[Not 24\/7\]/gi, '').trim();
    if (!cleanName || /adult|xxx|18\+|porn/i.test(cleanName)) continue;

    const group = parseAttr(line, 'group-title') || 'Chaîne Francophone';
    const logo = parseAttr(line, 'tvg-logo');
    const safeLogo = logo.startsWith('https://') ? logo : '';

    seenUrls.add(streamUrl);
    items.push({
      id: `iptv-${items.length + 1}`,
      name: cleanName,
      group,
      language: 'FRA',
      streamUrl,
      logo: safeLogo,
      isPublic: true,
    });

    if (items.length >= 56) break;
  }

  return items;
}

export async function fetchFrancophoneTvChannels(): Promise<TvChannelItem[]> {
  if (cachedChannels && Date.now() - cachedChannels.at < CACHE_TTL_MS) {
    return cachedChannels.items;
  }

  try {
    const res = await fetch(IPTV_FRA_M3U_URL, {
      headers: { 'User-Agent': 'KORA-TV-Directory/1.0' },
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const text = await res.text();
      const parsed = parseM3uChannels(text);
      if (parsed.length >= 4) {
        // Prepend reliable curated French channels first so top items always play smoothly
        const merged = [...FALLBACK_FRANCOPHONE_CHANNELS];
        const seenNames = new Set(merged.map((c) => c.name.toLowerCase()));
        for (const ch of parsed) {
          if (!seenNames.has(ch.name.toLowerCase())) {
            seenNames.add(ch.name.toLowerCase());
            merged.push(ch);
          }
        }
        const finalItems = merged.slice(0, 60);
        cachedChannels = { at: Date.now(), items: finalItems };
        return finalItems;
      }
    }
  } catch {
    // Graceful fallback below
  }

  cachedChannels = { at: Date.now(), items: FALLBACK_FRANCOPHONE_CHANNELS };
  return FALLBACK_FRANCOPHONE_CHANNELS;
}
