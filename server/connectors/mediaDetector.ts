import crypto from 'node:crypto';
import { createDownloadTicket, safeText, validateExternalUrl } from '../security.js';
import type {
  DetectedMediaFormat,
  DetectedMediaResource,
  MediaDetectionReport,
} from '../../src/types/kora.js';

const RESTRICTED_DRM_HOSTS = [
  'netflix.com',
  'primevideo.com',
  'amazon.com',
  'hulu.com',
  'hbo.com',
  'hbomax.com',
  'max.com',
  'disneyplus.com',
  'spotify.com',
  'youtube.com',
  'youtu.be',
  'tiktok.com',
  'instagram.com',
  'facebook.com',
  'fb.com',
  'x.com',
  'twitter.com',
  'pornhub.com',
  'xnxx.com',
  'twitch.tv',
];

function isRestrictedHost(hostname: string): string | null {
  const h = hostname.toLowerCase();
  for (const domain of RESTRICTED_DRM_HOSTS) {
    if (h === domain || h.endsWith(`.${domain}`)) {
      return domain;
    }
  }
  return null;
}

function formatFromMimeOrUrl(mimeType: string, urlStr: string): DetectedMediaFormat | null {
  const mime = mimeType.toLowerCase().split(';')[0].trim();
  const pathname = (() => {
    try {
      return new URL(urlStr).pathname.toLowerCase();
    } catch {
      return urlStr.toLowerCase();
    }
  })();

  if (mime === 'video/mp4' || pathname.endsWith('.mp4') || pathname.endsWith('.m4v')) return 'mp4';
  if (mime === 'video/webm' || mime === 'audio/webm' || pathname.endsWith('.webm')) return 'webm';
  if (mime === 'audio/mpeg' || mime === 'audio/mp3' || pathname.endsWith('.mp3')) return 'mp3';
  if (
    mime === 'application/vnd.apple.mpegurl' ||
    mime === 'application/x-mpegurl' ||
    mime === 'audio/mpegurl' ||
    pathname.endsWith('.m3u8') ||
    pathname.endsWith('.m3u')
  ) {
    return 'm3u8';
  }
  if (mime === 'application/dash+xml' || pathname.endsWith('.mpd')) return 'mpd';
  if (mime === 'text/vtt' || pathname.endsWith('.vtt')) return 'vtt';
  if (mime === 'application/x-subrip' || pathname.endsWith('.srt')) return 'srt';
  if (
    mime.startsWith('image/') ||
    pathname.endsWith('.jpg') ||
    pathname.endsWith('.jpeg') ||
    pathname.endsWith('.png') ||
    pathname.endsWith('.webp')
  ) {
    return 'image';
  }
  return null;
}

function makeTicketUrl(targetUrl: string, title: string, format: DetectedMediaFormat): string {
  const safeSlug =
    title
      .replace(/[^a-zA-Z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'kora-media';
  const filename = `${safeSlug}.${format === 'image' ? 'jpg' : format}`;
  const { ticket } = createDownloadTicket(targetUrl, filename, 30 * 60 * 1000, 'detected:open');
  return `/api/media/fetch?ticket=${encodeURIComponent(ticket)}`;
}

async function fetchSafeWithRedirects(
  rawUrl: string,
  options: { method?: 'GET' | 'HEAD'; range?: string; timeoutMs?: number } = {}
): Promise<{
  ok: boolean;
  finalUrl: string;
  status: number;
  headers: Headers;
  text?: string;
  error?: string;
}> {
  let current = rawUrl;
  for (let hop = 0; hop <= 3; hop += 1) {
    const check = validateExternalUrl(current);
    if (!check.ok) {
      return { ok: false, finalUrl: current, status: 400, headers: new Headers(), error: check.reason };
    }
    try {
      const headers: Record<string, string> = {
        'User-Agent': 'KORA-MediaDetector/1.0',
        Accept: 'application/json, application/vnd.apple.mpegurl, application/dash+xml, text/html, */*',
      };
      if (options.range) headers.Range = options.range;

      const res = await fetch(check.url.toString(), {
        method: options.method ?? 'GET',
        headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(options.timeoutMs ?? 6500),
      });

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        await res.body?.cancel().catch(() => {});
        if (!loc) {
          return { ok: false, finalUrl: check.url.toString(), status: res.status, headers: res.headers };
        }
        current = new URL(loc, check.url).toString();
        continue;
      }

      const ct = (res.headers.get('content-type') ?? '').toLowerCase();
      const shouldReadText =
        (options.method ?? 'GET') === 'GET' &&
        !options.range &&
        (ct.includes('text/') ||
          ct.includes('json') ||
          ct.includes('xml') ||
          ct.includes('mpegurl') ||
          ct.includes('m3u'));

      let text: string | undefined;
      if (shouldReadText && res.ok) {
        text = await res.text();
      } else {
        await res.body?.cancel().catch(() => {});
      }

      return {
        ok: res.ok,
        finalUrl: check.url.toString(),
        status: res.status,
        headers: res.headers,
        text,
      };
    } catch (err) {
      return {
        ok: false,
        finalUrl: current,
        status: 502,
        headers: new Headers(),
        error: err instanceof Error ? err.message : 'Erreur réseau lors de l’analyse.',
      };
    }
  }
  return { ok: false, finalUrl: current, status: 400, headers: new Headers(), error: 'Trop de redirections.' };
}

function parseContentLength(headers: Headers): number | null {
  const cr = headers.get('content-range');
  if (cr) {
    const m = cr.match(/\/(\d+)$/);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  const cl = headers.get('content-length');
  if (cl) {
    const n = Number(cl);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

async function probeMediaCandidate(
  candidateUrl: string,
  title: string,
  hintFormat?: DetectedMediaFormat,
  qualityHint = 'Auto'
): Promise<DetectedMediaResource | null> {
  const res = await fetchSafeWithRedirects(candidateUrl, {
    method: 'GET',
    range: 'bytes=0-0',
    timeoutMs: 4500,
  });
  if (!res.ok) return null;

  const mime = (res.headers.get('content-type') ?? '').split(';')[0].trim() || 'application/octet-stream';
  if (mime.toLowerCase().includes('text/html')) return null;

  const detectedFormat = formatFromMimeOrUrl(mime, res.finalUrl) ?? hintFormat ?? null;
  if (!detectedFormat) return null;

  const sizeBytes = parseContentLength(res.headers);
  const acceptRanges =
    res.status === 206 || (res.headers.get('accept-ranges') ?? '').toLowerCase().includes('bytes');
  const playableInKora =
    detectedFormat === 'mp4' ||
    detectedFormat === 'webm' ||
    detectedFormat === 'mp3' ||
    detectedFormat === 'm3u8';
  const downloadable = detectedFormat !== 'mpd';

  return {
    id: `det-${crypto.createHash('sha1').update(res.finalUrl).digest('hex').slice(0, 10)}`,
    url: res.finalUrl,
    title: safeText(title, 120) || 'Ressource média détectée',
    format: detectedFormat,
    mimeType: mime,
    quality: qualityHint,
    sizeBytes,
    acceptRanges,
    downloadable,
    playableInKora,
    drmProtected: false,
    licenseNote: 'Flux public vérifié (sans DRM)',
    downloadTicketUrl: downloadable ? makeTicketUrl(res.finalUrl, title, detectedFormat) : undefined,
  };
}

function parseHlsPlaylist(
  body: string,
  baseUrl: string,
  titlePrefix: string
): { hasEncryption: boolean; resources: DetectedMediaResource[] } {
  const hasEncryption = /#EXT-X-KEY:(?!METHOD=NONE)/i.test(body);
  const lines = body.split(/\r?\n/).map((l) => l.trim());
  const resources: DetectedMediaResource[] = [];

  // Master playlist variants
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.startsWith('#EXT-X-STREAM-INF:')) {
      const resMatch = line.match(/RESOLUTION=(\d+x\d+)/i);
      const bwMatch = line.match(/BANDWIDTH=(\d+)/i);
      const nextLine = lines[i + 1];
      if (!nextLine || nextLine.startsWith('#')) continue;
      let resolved: string;
      try {
        resolved = new URL(nextLine, baseUrl).toString();
      } catch {
        continue;
      }
      const check = validateExternalUrl(resolved);
      if (!check.ok) continue;

      const quality = resMatch
        ? `${resMatch[1].split('x')[1]}p (${resMatch[1]})`
        : bwMatch
          ? `${Math.round(Number(bwMatch[1]) / 1000)} kbps`
          : 'HLS';
      const title = `${titlePrefix} · ${quality}`;
      resources.push({
        id: `hls-${crypto.createHash('sha1').update(check.url.toString()).digest('hex').slice(0, 10)}`,
        url: check.url.toString(),
        title,
        format: 'm3u8',
        mimeType: 'application/vnd.apple.mpegurl',
        quality,
        sizeBytes: null,
        acceptRanges: false,
        downloadable: !hasEncryption,
        playableInKora: !hasEncryption,
        drmProtected: hasEncryption,
        licenseNote: hasEncryption ? 'Flux HLS chiffré (#EXT-X-KEY) — protégé' : 'Flux HLS M3U8 ouvert',
        downloadTicketUrl: !hasEncryption ? makeTicketUrl(check.url.toString(), title, 'm3u8') : undefined,
      });
    }
  }

  // Always include root media playlist if no variants listed
  if (resources.length === 0 && body.includes('#EXTM3U')) {
    resources.push({
      id: `hls-root-${crypto.createHash('sha1').update(baseUrl).digest('hex').slice(0, 10)}`,
      url: baseUrl,
      title: `${titlePrefix} · Flux HLS`,
      format: 'm3u8',
      mimeType: 'application/vnd.apple.mpegurl',
      quality: 'Auto HLS',
      sizeBytes: null,
      acceptRanges: false,
      downloadable: !hasEncryption,
      playableInKora: !hasEncryption,
      drmProtected: hasEncryption,
      licenseNote: hasEncryption ? 'Flux HLS chiffré (#EXT-X-KEY) — protégé' : 'Flux HLS M3U8 ouvert',
      downloadTicketUrl: !hasEncryption ? makeTicketUrl(baseUrl, titlePrefix, 'm3u8') : undefined,
    });
  }

  return { hasEncryption, resources: resources.slice(0, 8) };
}

function parseDashManifest(body: string, baseUrl: string, titlePrefix: string): DetectedMediaResource[] {
  const hasDrm = /<ContentProtection\b/i.test(body);
  const representations: DetectedMediaResource[] = [];
  const repMatches = body.match(/<Representation\b[^>]*>/gi) ?? [];

  for (let i = 0; i < Math.min(6, repMatches.length); i += 1) {
    const tag = repMatches[i];
    const width = tag.match(/width=["'](\d+)["']/i)?.[1];
    const height = tag.match(/height=["'](\d+)["']/i)?.[1];
    const bw = tag.match(/bandwidth=["'](\d+)["']/i)?.[1];
    const quality = height
      ? `${height}p${width ? ` (${width}x${height})` : ''}`
      : bw
        ? `${Math.round(Number(bw) / 1000)} kbps`
        : 'DASH';
    representations.push({
      id: `mpd-${i}-${crypto.createHash('sha1').update(baseUrl).digest('hex').slice(0, 8)}`,
      url: baseUrl,
      title: `${titlePrefix} · Piste DASH ${quality}`,
      format: 'mpd',
      mimeType: 'application/dash+xml',
      quality,
      sizeBytes: null,
      acceptRanges: false,
      downloadable: false,
      playableInKora: false,
      drmProtected: hasDrm,
      licenseNote: hasDrm
        ? 'Manifeste DASH protégé par DRM (ContentProtection) — téléchargement bloqué'
        : 'Manifeste DASH détecté (inspection technique)',
    });
  }

  if (representations.length === 0) {
    representations.push({
      id: `mpd-root-${crypto.createHash('sha1').update(baseUrl).digest('hex').slice(0, 8)}`,
      url: baseUrl,
      title: `${titlePrefix} · Manifeste MPD`,
      format: 'mpd',
      mimeType: 'application/dash+xml',
      quality: 'DASH',
      sizeBytes: null,
      acceptRanges: false,
      downloadable: false,
      playableInKora: false,
      drmProtected: hasDrm,
      licenseNote: hasDrm ? 'Manifeste DASH protégé par DRM' : 'Manifeste DASH détecté',
    });
  }

  return representations;
}

async function detectInternetArchivePage(urlObj: URL): Promise<MediaDetectionReport | null> {
  const m = urlObj.pathname.match(/^\/details\/([^/?#]+)/i);
  if (!m) return null;
  const identifier = decodeURIComponent(m[1]);
  const metaRes = await fetchSafeWithRedirects(`https://archive.org/metadata/${encodeURIComponent(identifier)}`, {
    method: 'GET',
    timeoutMs: 6500,
  });
  if (!metaRes.ok || !metaRes.text) return null;

  try {
    const json = JSON.parse(metaRes.text) as {
      metadata?: { title?: string | string[]; licenseurl?: string };
      files?: Array<{ name?: string; format?: string; size?: string; length?: string }>;
    };
    const rawTitle = Array.isArray(json.metadata?.title)
      ? json.metadata?.title[0]
      : json.metadata?.title;
    const title = safeText(rawTitle, 120) || identifier;
    const files = Array.isArray(json.files) ? json.files : [];
    const primaryMedia: DetectedMediaResource[] = [];
    const subtitles: DetectedMediaResource[] = [];
    const images: DetectedMediaResource[] = [];

    for (const f of files) {
      if (!f.name) continue;
      const lower = f.name.toLowerCase();
      let fmt: DetectedMediaFormat | null = null;
      let mime = 'application/octet-stream';
      if (lower.endsWith('.mp4')) {
        fmt = 'mp4';
        mime = 'video/mp4';
      } else if (lower.endsWith('.webm')) {
        fmt = 'webm';
        mime = 'video/webm';
      } else if (lower.endsWith('.mp3')) {
        fmt = 'mp3';
        mime = 'audio/mpeg';
      } else if (lower.endsWith('.vtt')) {
        fmt = 'vtt';
        mime = 'text/vtt';
      } else if (lower.endsWith('.srt')) {
        fmt = 'srt';
        mime = 'application/x-subrip';
      } else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.png')) {
        fmt = 'image';
        mime = lower.endsWith('.png') ? 'image/png' : 'image/jpeg';
      }
      if (!fmt) continue;

      if (fmt === 'image' && images.length >= 2) continue;
      if ((fmt === 'vtt' || fmt === 'srt') && subtitles.length >= 4) continue;
      if ((fmt === 'mp4' || fmt === 'webm' || fmt === 'mp3') && primaryMedia.length >= 8) continue;

      const fileUrl = `https://archive.org/download/${encodeURIComponent(identifier)}/${encodeURI(f.name)}`;
      const check = validateExternalUrl(fileUrl);
      if (!check.ok) continue;

      const sizeBytes = f.size && Number.isFinite(Number(f.size)) ? Number(f.size) : null;
      const durationSec = f.length && Number.isFinite(Number(f.length)) ? Math.round(Number(f.length)) : undefined;
      const quality =
        lower.includes('1080')
          ? '1080p'
          : lower.includes('720')
            ? '720p'
            : lower.includes('512kb') || lower.includes('480')
              ? '480p'
              : fmt.toUpperCase();

      const item: DetectedMediaResource = {
        id: `ia-${crypto.createHash('sha1').update(fileUrl).digest('hex').slice(0, 10)}`,
        url: fileUrl,
        title: `${title} · ${f.name.split('/').pop() || fmt.toUpperCase()}`,
        format: fmt,
        mimeType: mime,
        quality,
        sizeBytes,
        acceptRanges: true,
        downloadable: true,
        playableInKora: fmt === 'mp4' || fmt === 'webm' || fmt === 'mp3',
        drmProtected: false,
        licenseNote: 'Internet Archive (Domaine public / CC)',
        downloadTicketUrl: makeTicketUrl(fileUrl, `${title}-${quality}`, fmt),
        durationSeconds: durationSec,
      };

      if (fmt === 'mp4' || fmt === 'webm' || fmt === 'mp3') {
        primaryMedia.push(item);
      } else if (fmt === 'vtt' || fmt === 'srt') {
        subtitles.push(item);
      } else {
        images.push(item);
      }
    }

    const resources = [...primaryMedia, ...subtitles, ...images].slice(0, 14);

    return {
      sourceUrl: urlObj.toString(),
      resolvedTitle: title,
      compatible: resources.length > 0,
      policyStatus: 'open',
      extractorId: 'internet_archive',
      errorMessage:
        resources.length === 0 ? 'Aucun fichier média lisible trouvé sur cette fiche Internet Archive.' : undefined,
      resources,
      detectedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

async function detectSportsNowPage(urlObj: URL): Promise<MediaDetectionReport | null> {
  const h = urlObj.hostname.toLowerCase();
  if (
    h !== 'sportsnow.top' &&
    !h.endsWith('.sportsnow.top') &&
    h !== 'sportslivenow.top' &&
    !h.endsWith('.sportslivenow.top') &&
    h !== 'sportslive.run' &&
    !h.endsWith('.sportslive.run') &&
    h !== 'thesports.today' &&
    !h.endsWith('.thesports.today') &&
    h !== 'h5.aoneroom.com'
  ) {
    return null;
  }
  const matchId = urlObj.searchParams.get('id')?.trim();
  if (!matchId) return null;

  const apiRes = await fetchSafeWithRedirects(
    `https://h5-sport-api.aoneroom.com/wefeed-h5api-bff/live/match-detail?id=${encodeURIComponent(matchId)}`,
    { method: 'GET', timeoutMs: 6000 }
  );
  if (!apiRes.ok || !apiRes.text) return null;

  try {
    const json = JSON.parse(apiRes.text) as {
      data?: {
        team1?: { name?: string; score?: string };
        team2?: { name?: string; score?: string };
        league?: string;
        statusLive?: string;
        playPath?: string;
        replay?: Array<{ title?: string; path?: string; cover?: { url?: string } }>;
        highlights?: Array<{ title?: string; path?: string; cover?: { url?: string } }>;
      };
    };
    const d = json.data;
    if (!d) return null;
    const t1 = d.team1?.name || 'Équipe 1';
    const t2 = d.team2?.name || 'Équipe 2';
    const matchTitle = `${t1} vs ${t2}${d.league ? ` · ${d.league}` : ''}`;

    const candidateUrls: Array<{ title: string; url: string; fmt?: DetectedMediaFormat }> = [];
    if (d.statusLive === 'Live' && d.playPath) {
      candidateUrls.push({ title: `${matchTitle} (Direct HLS)`, url: d.playPath, fmt: 'm3u8' });
    }
    for (const r of d.replay ?? []) {
      if (r.path) candidateUrls.push({ title: r.title || `${matchTitle} · Replay`, url: r.path, fmt: 'mp4' });
    }
    for (const hl of d.highlights ?? []) {
      if (hl.path) candidateUrls.push({ title: hl.title || `${matchTitle} · Temps forts`, url: hl.path, fmt: 'mp4' });
    }

    const probed = await Promise.all(
      candidateUrls.slice(0, 6).map((c) => probeMediaCandidate(c.url, c.title, c.fmt, 'HD'))
    );
    const resources = probed.filter((r): r is DetectedMediaResource => Boolean(r));

    return {
      sourceUrl: urlObj.toString(),
      resolvedTitle: matchTitle,
      compatible: resources.length > 0,
      policyStatus: 'open',
      extractorId: 'sportsnow',
      errorMessage:
        resources.length === 0 ? 'Aucun flux actif ou replay vérifié disponible pour ce match actuellement.' : undefined,
      resources,
      detectedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

async function detectMediaCccPage(urlObj: URL): Promise<MediaDetectionReport | null> {
  const h = urlObj.hostname.toLowerCase();
  if (h !== 'media.ccc.de' && h !== 'api.media.ccc.de') return null;

  let slugOrGuid = '';
  const vMatch = urlObj.pathname.match(/^\/v\/([^/?#]+)/i);
  const apiMatch = urlObj.pathname.match(/^\/public\/events\/([^/?#]+)/i);
  if (vMatch) slugOrGuid = decodeURIComponent(vMatch[1]);
  else if (apiMatch) slugOrGuid = decodeURIComponent(apiMatch[1]);
  if (!slugOrGuid) return null;

  let eventJson: {
    guid?: string;
    title?: string;
    recordings?: Array<{
      mime_type?: string;
      high_quality?: boolean;
      recording_url?: string;
      size?: number | null;
      length?: number | null;
      height?: number | null;
    }>;
  } | null = null;

  const directApi = await fetchSafeWithRedirects(
    `https://api.media.ccc.de/public/events/${encodeURIComponent(slugOrGuid)}`,
    { method: 'GET', timeoutMs: 5500 }
  );
  if (directApi.ok && directApi.text) {
    try {
      eventJson = JSON.parse(directApi.text);
    } catch {
      eventJson = null;
    }
  }

  if (!eventJson?.recordings && urlObj.hostname.toLowerCase() === 'media.ccc.de') {
    const pageRes = await fetchSafeWithRedirects(urlObj.toString(), { method: 'GET', timeoutMs: 5500 });
    if (pageRes.ok && pageRes.text) {
      const guidMatch =
        pageRes.text.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i) ??
        pageRes.text.match(/\b(import-[0-9a-f]{10,32})\b/i);
      if (guidMatch?.[1]) {
        const byGuid = await fetchSafeWithRedirects(
          `https://api.media.ccc.de/public/events/${encodeURIComponent(guidMatch[1])}`,
          { method: 'GET', timeoutMs: 5500 }
        );
        if (byGuid.ok && byGuid.text) {
          try {
            eventJson = JSON.parse(byGuid.text);
          } catch {
            eventJson = null;
          }
        }
      }
    }
  }

  if (!eventJson?.recordings) {
    const searchSlug = slugOrGuid.replace(/[-_]+/g, ' ');
    const searchApi = await fetchSafeWithRedirects(
      `https://api.media.ccc.de/public/events/search?q=${encodeURIComponent(searchSlug)}`,
      { method: 'GET', timeoutMs: 5500 }
    );
    if (searchApi.ok && searchApi.text) {
      try {
        const parsed = JSON.parse(searchApi.text) as { events?: Array<{ url?: string; slug?: string }> };
        const matched = (parsed.events ?? []).find((e) => e.slug === slugOrGuid) ?? parsed.events?.[0];
        if (matched?.url) {
          const detailRes = await fetchSafeWithRedirects(matched.url, { method: 'GET', timeoutMs: 5500 });
          if (detailRes.ok && detailRes.text) {
            eventJson = JSON.parse(detailRes.text);
          }
        }
      } catch {
        eventJson = null;
      }
    }
  }

  if (!eventJson?.recordings) return null;

  const title = safeText(eventJson.title, 120) || slugOrGuid;
  const resources: DetectedMediaResource[] = [];
  for (const rec of eventJson.recordings) {
    if (!rec.recording_url) continue;
    const mime = (rec.mime_type || '').toLowerCase();
    let fmt: DetectedMediaFormat | null = null;
    if (mime === 'video/mp4') fmt = 'mp4';
    else if (mime === 'video/webm') fmt = 'webm';
    else if (mime === 'audio/mpeg' || mime === 'audio/mp3') fmt = 'mp3';
    if (!fmt) continue;

    const check = validateExternalUrl(rec.recording_url);
    if (!check.ok) continue;

    const quality = rec.high_quality
      ? (rec.height && rec.height >= 1000 ? '1080p' : '720p')
      : fmt === 'mp3'
        ? 'Audio'
        : '480p';
    resources.push({
      id: `ccc-${crypto.createHash('sha1').update(check.url.toString()).digest('hex').slice(0, 10)}`,
      url: check.url.toString(),
      title: `${title} · ${quality} (${fmt.toUpperCase()})`,
      format: fmt,
      mimeType: mime,
      quality,
      sizeBytes: typeof rec.size === 'number' && rec.size > 0 ? rec.size * 1024 * 1024 : null,
      acceptRanges: true,
      downloadable: true,
      playableInKora: true,
      drmProtected: false,
      licenseNote: 'Media.ccc.de (Creative Commons)',
      downloadTicketUrl: makeTicketUrl(check.url.toString(), `${title}-${quality}`, fmt),
      durationSeconds: typeof rec.length === 'number' ? rec.length : undefined,
    });
    if (resources.length >= 8) break;
  }

  return {
    sourceUrl: urlObj.toString(),
    resolvedTitle: title,
    compatible: resources.length > 0,
    policyStatus: 'open',
    extractorId: 'media_ccc',
    errorMessage: resources.length === 0 ? 'Aucun flux vidéo MP4/WebM trouvé sur cet événement Media.ccc.de.' : undefined,
    resources,
    detectedAt: new Date().toISOString(),
  };
}

async function detectWikimediaPage(urlObj: URL): Promise<MediaDetectionReport | null> {
  if (urlObj.hostname.toLowerCase() !== 'commons.wikimedia.org') return null;
  const m = urlObj.pathname.match(/^\/wiki\/(File:[^?#]+)/i);
  if (!m) return null;
  const fileTitle = decodeURIComponent(m[1]).replace(/_/g, ' ');

  const apiUrl =
    `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(fileTitle)}` +
    `&prop=videoinfo&viprop=url|mime|size|duration&format=json&origin=*`;
  const apiRes = await fetchSafeWithRedirects(apiUrl, { method: 'GET', timeoutMs: 5500 });
  if (!apiRes.ok || !apiRes.text) return null;

  try {
    const json = JSON.parse(apiRes.text) as {
      query?: {
        pages?: Record<
          string,
          {
            title?: string;
            videoinfo?: Array<{ url?: string; mime?: string; size?: number; duration?: number }>;
          }
        >;
      };
    };
    const page = Object.values(json.query?.pages ?? {})[0];
    const info = page?.videoinfo?.[0];
    if (!info?.url) return null;
    const fmt = formatFromMimeOrUrl(info.mime || '', info.url);
    if (!fmt) return null;
    const check = validateExternalUrl(info.url);
    if (!check.ok) return null;

    const cleanTitle = safeText((page?.title || fileTitle).replace(/^File:/i, ''), 120);
    const resource: DetectedMediaResource = {
      id: `wmc-${crypto.createHash('sha1').update(check.url.toString()).digest('hex').slice(0, 10)}`,
      url: check.url.toString(),
      title: cleanTitle,
      format: fmt,
      mimeType: info.mime || 'video/webm',
      quality: 'HD',
      sizeBytes: typeof info.size === 'number' ? info.size : null,
      acceptRanges: true,
      downloadable: true,
      playableInKora: fmt === 'mp4' || fmt === 'webm' || fmt === 'mp3',
      drmProtected: false,
      licenseNote: 'Wikimedia Commons (Licence libre)',
      downloadTicketUrl: makeTicketUrl(check.url.toString(), cleanTitle, fmt),
      durationSeconds: typeof info.duration === 'number' ? Math.round(info.duration) : undefined,
    };

    return {
      sourceUrl: urlObj.toString(),
      resolvedTitle: cleanTitle,
      compatible: true,
      policyStatus: 'open',
      extractorId: 'wikimedia_commons',
      resources: [resource],
      detectedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function detectMediaResources(rawUrl: string): Promise<MediaDetectionReport> {
  const check = validateExternalUrl(rawUrl);
  const now = new Date().toISOString();
  if (!check.ok) {
    return {
      sourceUrl: rawUrl,
      resolvedTitle: 'URL invalide',
      compatible: false,
      policyStatus: 'error',
      extractorId: 'none',
      errorMessage: check.reason,
      resources: [],
      detectedAt: now,
    };
  }

  const restrictedDomain = isRestrictedHost(check.url.hostname);
  if (restrictedDomain) {
    return {
      sourceUrl: check.url.toString(),
      resolvedTitle: restrictedDomain,
      compatible: false,
      policyStatus: 'drm_restricted',
      extractorId: 'policy_guard',
      errorMessage: `Site non compatible (${restrictedDomain}) : cette plateforme applique des restrictions d’accès ou une protection DRM. KORA n’autorise ni l’extraction ni le téléchargement sur ce domaine.`,
      resources: [],
      detectedAt: now,
    };
  }

  const iaReport = await detectInternetArchivePage(check.url);
  if (iaReport) return iaReport;

  const cccReport = await detectMediaCccPage(check.url);
  if (cccReport) return cccReport;

  const wmcReport = await detectWikimediaPage(check.url);
  if (wmcReport) return wmcReport;

  const snReport = await detectSportsNowPage(check.url);
  if (snReport) return snReport;

  // Probe direct binary / playlist URL first via Range
  const directGuess = formatFromMimeOrUrl('', check.url.toString());
  if (directGuess && directGuess !== 'm3u8' && directGuess !== 'mpd') {
    const probedDirect = await probeMediaCandidate(
      check.url.toString(),
      check.url.pathname.split('/').pop() || check.url.hostname,
      directGuess,
      directGuess.toUpperCase()
    );
    if (probedDirect) {
      return {
        sourceUrl: check.url.toString(),
        resolvedTitle: probedDirect.title,
        compatible: true,
        policyStatus: 'open',
        extractorId: 'generic_media_detector',
        resources: [probedDirect],
        detectedAt: now,
      };
    }
  }

  // Fetch page / playlist / manifest text
  const res = await fetchSafeWithRedirects(check.url.toString(), { method: 'GET', timeoutMs: 6500 });
  if (!res.ok) {
    // Fallback Range probe in case GET without Range wasn't accepted
    const rangeFallback = await probeMediaCandidate(
      check.url.toString(),
      check.url.pathname.split('/').pop() || check.url.hostname
    );
    if (rangeFallback) {
      return {
        sourceUrl: check.url.toString(),
        resolvedTitle: rangeFallback.title,
        compatible: true,
        policyStatus: 'open',
        extractorId: 'generic_media_detector',
        resources: [rangeFallback],
        detectedAt: now,
      };
    }
    return {
      sourceUrl: check.url.toString(),
      resolvedTitle: check.url.hostname,
      compatible: false,
      policyStatus: 'error',
      extractorId: 'generic_media_detector',
      errorMessage: res.error || `Impossible d’analyser cette adresse (HTTP ${res.status}).`,
      resources: [],
      detectedAt: now,
    };
  }

  const ct = (res.headers.get('content-type') ?? '').toLowerCase();
  const body = res.text ?? '';

  // HLS Playlist
  if (body.includes('#EXTM3U') || ct.includes('mpegurl') || res.finalUrl.toLowerCase().includes('.m3u8')) {
    const { hasEncryption, resources } = parseHlsPlaylist(body, res.finalUrl, check.url.hostname);
    return {
      sourceUrl: res.finalUrl,
      resolvedTitle: `${check.url.hostname} (HLS)`,
      compatible: resources.length > 0 && !hasEncryption,
      policyStatus: hasEncryption ? 'drm_restricted' : 'open',
      extractorId: 'generic_media_detector',
      errorMessage: hasEncryption
        ? 'Flux HLS chiffré (#EXT-X-KEY) : téléchargement non autorisé.'
        : resources.length === 0
          ? 'Aucune piste HLS exploitable dans cette playlist.'
          : undefined,
      resources,
      detectedAt: now,
    };
  }

  // DASH Manifest
  if (body.includes('<MPD') || ct.includes('dash+xml') || res.finalUrl.toLowerCase().includes('.mpd')) {
    const resources = parseDashManifest(body, res.finalUrl, check.url.hostname);
    const hasDrm = resources.some((r) => r.drmProtected);
    return {
      sourceUrl: res.finalUrl,
      resolvedTitle: `${check.url.hostname} (DASH)`,
      compatible: !hasDrm && resources.length > 0,
      policyStatus: hasDrm ? 'drm_restricted' : 'open',
      extractorId: 'generic_media_detector',
      errorMessage: hasDrm ? 'Flux DASH protégé par DRM (ContentProtection).' : undefined,
      resources,
      detectedAt: now,
    };
  }

  // HTML page inspection: strictly concrete media tags & OpenGraph/JSON-LD URLs (never word heuristics)
  const titleMatch = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const pageTitle = titleMatch ? safeText(titleMatch[1].replace(/\s+/g, ' '), 120) : check.url.hostname;

  const candidateSet = new Map<string, { fmt?: DetectedMediaFormat; label: string }>();
  const addCandidate = (raw: string | undefined, label: string, fmt?: DetectedMediaFormat) => {
    if (!raw || raw.startsWith('data:') || raw.startsWith('blob:')) return;
    try {
      const abs = new URL(raw, res.finalUrl).toString();
      if (!candidateSet.has(abs)) {
        candidateSet.set(abs, { fmt, label });
      }
    } catch {
      // Ignore malformed href
    }
  };

  const tagUrlRegex = /<(?:video|source|audio|track)\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = tagUrlRegex.exec(body)) !== null) {
    addCandidate(m[1], `${pageTitle} · Balise média`);
  }

  const ogVideoRegex = /<meta\b[^>]*property=["']og:video(?::url|:secure_url)?["'][^>]*content=["']([^"']+)["'][^>]*>/gi;
  while ((m = ogVideoRegex.exec(body)) !== null) {
    addCandidate(m[1], `${pageTitle} · OpenGraph Video`);
  }

  const contentUrlRegex = /"contentUrl"\s*:\s*"([^"]+)"/gi;
  while ((m = contentUrlRegex.exec(body)) !== null) {
    addCandidate(m[1].replace(/\\\//g, '/'), `${pageTitle} · JSON-LD`);
  }

  const probedCandidates = await Promise.all(
    Array.from(candidateSet.entries())
      .slice(0, 8)
      .map(([url, info]) => probeMediaCandidate(url, info.label, info.fmt))
  );
  const verified = probedCandidates.filter((r): r is DetectedMediaResource => Boolean(r));

  return {
    sourceUrl: res.finalUrl,
    resolvedTitle: pageTitle,
    compatible: verified.length > 0,
    policyStatus: verified.length > 0 ? 'open' : 'unsupported',
    extractorId: 'generic_media_detector',
    errorMessage:
      verified.length === 0
        ? 'Aucune ressource média directe vérifiée (MP4, WebM, MP3, M3U8, VTT/SRT) n’a été détectée sur cette page.'
        : undefined,
    resources: verified,
    detectedAt: now,
  };
}

export async function inspectHlsSegmentsForDownload(playlistUrl: string): Promise<
  | {
      ok: true;
      segments: Array<{ index: number; ticketUrl: string }>;
      totalSegments: number;
    }
  | { ok: false; error: string }
> {
  let currentUrl = playlistUrl;
  for (let depth = 0; depth < 2; depth += 1) {
    const res = await fetchSafeWithRedirects(currentUrl, { method: 'GET', timeoutMs: 6500 });
    if (!res.ok || !res.text) {
      return { ok: false, error: res.error || `Playlist HLS inaccessible (HTTP ${res.status}).` };
    }
    const body = res.text;
    if (/#EXT-X-KEY:(?!METHOD=NONE)/i.test(body)) {
      return { ok: false, error: 'Flux HLS chiffré (#EXT-X-KEY) — téléchargement non autorisé.' };
    }

    const lines = body.split(/\r?\n/).map((l) => l.trim());
    // If master playlist, pick first non-comment variant URL
    if (body.includes('#EXT-X-STREAM-INF:')) {
      let picked: string | null = null;
      for (let i = 0; i < lines.length; i += 1) {
        if (lines[i].startsWith('#EXT-X-STREAM-INF:') && lines[i + 1] && !lines[i + 1].startsWith('#')) {
          try {
            picked = new URL(lines[i + 1], res.finalUrl).toString();
            break;
          } catch {
            continue;
          }
        }
      }
      if (!picked) return { ok: false, error: 'Aucune variante HLS valide dans la playlist maître.' };
      currentUrl = picked;
      continue;
    }

    // Media playlist -> extract segments (cap at 300 segments for mobile browser memory safety)
    const segments: Array<{ index: number; ticketUrl: string }> = [];
    for (const line of lines) {
      if (!line || line.startsWith('#')) continue;
      let segUrl: string;
      try {
        segUrl = new URL(line, res.finalUrl).toString();
      } catch {
        continue;
      }
      const check = validateExternalUrl(segUrl);
      if (!check.ok) continue;
      const idx = segments.length;
      const { ticket } = createDownloadTicket(
        check.url.toString(),
        `segment-${idx}.ts`,
        30 * 60 * 1000,
        'detected:open'
      );
      segments.push({
        index: idx,
        ticketUrl: `/api/media/fetch?ticket=${encodeURIComponent(ticket)}`,
      });
      if (segments.length >= 300) break;
    }

    if (segments.length === 0) {
      return { ok: false, error: 'Aucun segment média trouvé dans cette playlist HLS.' };
    }
    return { ok: true, segments, totalSegments: segments.length };
  }
  return { ok: false, error: 'Imbrication HLS trop profonde.' };
}
