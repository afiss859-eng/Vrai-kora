import { listAdapterFamilies } from './adapterFamilies.js';
import { validateExternalUrl } from '../security.js';
import type { MediaItem, VideoSource } from '../../src/types/kora.js';

async function resolveStremioStreams(media: MediaItem): Promise<VideoSource[]> {
  const stremio = listAdapterFamilies().find((f) => f.id === 'stremio');
  if (!stremio?.enabled) return [];

  const imdbMatch = /^tt\d+$/.exec(media.externalId) ? media.externalId : null;
  if (!imdbMatch) return [];

  const addons = stremio.endpoints.filter((e) => e.kind === 'stremio_addon' && e.status !== 'offline');
  const stremioType = media.category === 'movies' ? 'movie' : 'series';
  const out: VideoSource[] = [];

  await Promise.all(
    addons.slice(0, 3).map(async (addon) => {
      const clean = addon.routeOrUrl.replace(/\/+$/, '').replace(/\/manifest\.json$/, '');
      const url = `${clean}/stream/${stremioType}/${imdbMatch}.json`;
      const check = validateExternalUrl(url);
      if (!check.ok) return;
      try {
        const res = await fetch(check.url.toString(), {
          headers: { Accept: 'application/json', 'User-Agent': 'KORA-StremioAdapter/1.0' },
          signal: AbortSignal.timeout(3000),
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          streams?: Array<{ url?: string; name?: string; title?: string }>;
        };
        for (const st of (json.streams ?? []).slice(0, 2)) {
          if (!st.url) continue;
          const stCheck = validateExternalUrl(st.url);
          if (!stCheck.ok) continue;
          const isHls = st.url.includes('.m3u8');
          const isMp4 = st.url.includes('.mp4');
          if (!isHls && !isMp4) continue;
          out.push({
            id: `stm-${addon.id}-${out.length}`,
            providerId: addon.id,
            providerName: `Stremio · ${addon.name}`,
            playerName: 'Lecteur HTML5 / HLS',
            playerType: isHls ? 'hls' : 'mp4',
            quality: 'HD',
            url: stCheck.url.toString(),
            language: 'Multi',
            authorized: true,
            authorizedDownload: false,
            licenseLabel: st.title || st.name || addon.name,
            episodeNumber: 1,
          });
        }
      } catch {
        // Ignore slow/offline external Stremio addon
      }
    })
  );

  return out;
}

async function resolveMovieBoxMirrorStreams(media: MediaItem): Promise<VideoSource[]> {
  const moviebox = listAdapterFamilies().find((f) => f.id === 'moviebox');
  if (!moviebox?.enabled || !moviebox.activeBaseUrl) return [];

  const check = validateExternalUrl(`${moviebox.activeBaseUrl.replace(/\/+$/, '')}/api/sources/${encodeURIComponent(media.externalId)}`);
  if (!check.ok) return [];

  try {
    const res = await fetch(check.url.toString(), {
      headers: { Accept: 'application/json', 'User-Agent': 'KORA-MovieBoxAdapter/1.0' },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      sources?: Array<{ url?: string; quality?: string; format?: string }>;
    };
    const out: VideoSource[] = [];
    for (const s of json.sources ?? []) {
      if (!s.url) continue;
      const uCheck = validateExternalUrl(s.url);
      if (!uCheck.ok) continue;
      out.push({
        id: `mb-ext-${out.length}`,
        providerId: 'moviebox',
        providerName: 'MovieBox Mirror',
        playerName: 'Lecteur HTML5 / HLS',
        playerType: s.url.includes('.m3u8') ? 'hls' : 'mp4',
        quality: (s.quality as VideoSource['quality']) || 'HD',
        url: uCheck.url.toString(),
        language: 'Multi',
        authorized: true,
        authorizedDownload: false,
        licenseLabel: 'Miroir MovieBox externe',
        episodeNumber: 1,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function resolveAdapterStreamsForMedia(media: MediaItem): Promise<VideoSource[]> {
  const [stremioStreams, movieBoxStreams] = await Promise.all([
    resolveStremioStreams(media),
    resolveMovieBoxMirrorStreams(media),
  ]);
  return [...movieBoxStreams, ...stremioStreams];
}
