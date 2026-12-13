import type { AdapterEndpointSpec, AdapterFamilyId, ProviderAdapterFamily } from './types';

export const VIDKING_API_BASE = 'https://api.speedracelight.com';

export interface VidkingRouteSpec {
  id: string;
  extensionName: string;
  route: string;
}

export const VIDKING_ROUTES: VidkingRouteSpec[] = [
  { id: 'vk-yoru', extensionName: 'Yoru', route: 'cdn/sources-with-title' },
  { id: 'vk-cypher', extensionName: 'Cypher', route: 'downloader2/sources-with-title' },
  { id: 'vk-breach', extensionName: 'Breach', route: 'm4uhd/sources-with-title' },
  { id: 'vk-neon', extensionName: 'Neon', route: 'vsrc/sources-with-title' },
  { id: 'vk-vyse', extensionName: 'Vyse', route: 'hdmovie/sources-with-title' },
  { id: 'vk-killjoy', extensionName: 'Killjoy', route: 'meine/sources-with-title' },
  { id: 'vk-fade', extensionName: 'Fade', route: 'hdmovie/sources-with-title' },
  { id: 'vk-omen', extensionName: 'Omen', route: 'lamovie/sources-with-title' },
  { id: 'vk-raze', extensionName: 'Raze', route: 'superflix/sources-with-title' },
];

export interface WebEmbedTemplateSpec {
  id: string;
  extensionName: string;
  domain: string;
  movieTemplate: string;
  tvTemplate: string;
}

export const WEB_EMBED_PLAYERS: WebEmbedTemplateSpec[] = [
  {
    id: 'emb-jett',
    extensionName: 'Jett',
    domain: 'https://vidlink.pro',
    movieTemplate: 'https://vidlink.pro/movie/{tmdbId}',
    tvTemplate: 'https://vidlink.pro/tv/{tmdbId}/{season}/{episode}',
  },
  {
    id: 'emb-sage',
    extensionName: 'Sage',
    domain: 'https://player.videasy.net',
    movieTemplate: 'https://player.videasy.net/movie/{tmdbId}',
    tvTemplate: 'https://player.videasy.net/tv/{tmdbId}/{season}/{episode}',
  },
  {
    id: 'emb-sova',
    extensionName: 'Sova',
    domain: 'https://vidfast.pro',
    movieTemplate: 'https://vidfast.pro/movie/{tmdbId}',
    tvTemplate: 'https://vidfast.pro/tv/{tmdbId}/{season}/{episode}',
  },
  {
    id: 'emb-phoenix',
    extensionName: 'Phoenix',
    domain: 'https://vidrock.net',
    movieTemplate: 'https://vidrock.net/movie/{tmdbId}',
    tvTemplate: 'https://vidrock.net/tv/{tmdbId}/{season}/{episode}',
  },
  {
    id: 'emb-reyna',
    extensionName: 'Reyna',
    domain: 'https://vidzee.wtf',
    movieTemplate: 'https://vidzee.wtf/movie/{tmdbId}',
    tvTemplate: 'https://vidzee.wtf/tv/{tmdbId}/{season}/{episode}',
  },
  {
    id: 'emb-viper',
    extensionName: 'Viper',
    domain: 'https://player.vidplus.pro',
    movieTemplate: 'https://player.vidplus.pro/embed/movie/{tmdbId}',
    tvTemplate: 'https://player.vidplus.pro/embed/tv/{tmdbId}/{season}/{episode}',
  },
  {
    id: 'emb-skye',
    extensionName: 'Skye',
    domain: 'https://www.2embed.cc',
    movieTemplate: 'https://www.2embed.cc/embed/{tmdbId}',
    tvTemplate: 'https://www.2embed.cc/embedtv/{tmdbId}&s={season}&e={episode}',
  },
  {
    id: 'emb-astra',
    extensionName: 'Astra',
    domain: 'https://vidsrc.wtf',
    movieTemplate: 'https://vidsrc.wtf/api/1/movie/?id={tmdbId}',
    tvTemplate: 'https://vidsrc.wtf/api/1/tv/?id={tmdbId}&s={season}&e={episode}',
  },
  {
    id: 'emb-harbor',
    extensionName: 'Harbor',
    domain: 'https://vidjoy.pro',
    movieTemplate: 'https://vidjoy.pro/embed/movie/{tmdbId}',
    tvTemplate: 'https://vidjoy.pro/embed/tv/{tmdbId}/{season}/{episode}',
  },
  {
    id: 'emb-clove',
    extensionName: 'Clove',
    domain: 'https://vidsrc.me',
    movieTemplate: 'https://vidsrc.me/embed/movie?tmdb={tmdbId}',
    tvTemplate: 'https://vidsrc.me/embed/tv?tmdb={tmdbId}&season={season}&episode={episode}',
  },
  {
    id: 'emb-iso',
    extensionName: 'Iso',
    domain: 'https://vidnest.fun',
    movieTemplate: 'https://vidnest.fun/movie/{tmdbId}',
    tvTemplate: 'https://vidnest.fun/tv/{tmdbId}/{season}/{episode}',
  },
  {
    id: 'emb-waylay',
    extensionName: 'Waylay',
    domain: 'https://mapple.tv',
    movieTemplate: 'https://mapple.tv/watch/movie/{tmdbId}',
    tvTemplate: 'https://mapple.tv/watch/tv/{tmdbId}-{season}-{episode}',
  },
  {
    id: 'emb-gekko',
    extensionName: 'Gekko',
    domain: 'https://spencerdevs.xyz',
    movieTemplate: 'https://spencerdevs.xyz/movie/{tmdbId}',
    tvTemplate: 'https://spencerdevs.xyz/tv/{tmdbId}/{season}/{episode}',
  },
];

export const ANIME_HOSTS: Array<{ id: string; extensionName: string; baseUrl: string }> = [
  { id: 'anm-anikoto', extensionName: 'Anikoto', baseUrl: 'https://anikototv.to' },
  { id: 'anm-reanime', extensionName: 'Re:Anime', baseUrl: 'https://reanime.to' },
  { id: 'anm-animepahe', extensionName: 'AnimePahe', baseUrl: 'https://animepahe.pw' },
  { id: 'anm-fouranimo', extensionName: 'FourAnimo', baseUrl: 'https://cdn.4animo.xyz' },
  { id: 'anm-animegg', extensionName: 'AnimeGG', baseUrl: 'https://www.animegg.org' },
  { id: 'anm-anipm-beta', extensionName: 'AniPM Beta', baseUrl: 'https://anipm.pk' },
  { id: 'anm-anipm-default', extensionName: 'AniPM Default', baseUrl: 'https://anipm.pk' },
];

export const STREMIO_ADDONS: Array<{ id: string; name: string; baseUrl: string; notes?: string }> = [
  {
    id: 'stm-cinemeta',
    name: 'Cinemeta v3 (Catalogue officiel Stremio)',
    baseUrl: 'https://v3-cinemeta.strem.io',
    notes: 'Catalogue officiel Stremio HTTP 200 vérifié.',
  },
  {
    id: 'stm-hdhub',
    name: 'HdHub',
    baseUrl: 'https://hdhub.thevolecitor.qzz.io/eyJ0b3Jib3giOiJ1bnNldCIsInF1YWxpdGllcyI6IjIxNjBwLDEwODBwLDcyMHAiLCJzb3J0IjoiZGVzYyJ9',
  },
  { id: 'stm-yastream', name: 'yastream', baseUrl: 'https://yastream.tamthai.de' },
  { id: 'stm-zeus', name: 'Zeus', baseUrl: 'https://398fe185fed6-zeus.baby-beamup.club/v1-p1kv-q3j' },
  { id: 'stm-froststream', name: 'FrostStream', baseUrl: 'https://froststream.cloutteam.com' },
  { id: 'stm-fenixflix', name: 'FenixFlix', baseUrl: 'https://fenixflix.fenixhub.online' },
  {
    id: 'stm-moviesapi',
    name: 'MoviesAPI.club (GRA5S/openstream)',
    baseUrl: 'https://moviesapi.club',
    notes: 'Fournisseur extrait de GRA5S/openstream (ancienne démo openstream.thegrass.xyz expirée).',
  },
];

export function buildVidkingEndpointUrl(baseUrl: string, route: string): string {
  const cleanBase = (baseUrl || VIDKING_API_BASE).replace(/\/+$/, '');
  const cleanRoute = route.replace(/^\/+/, '');
  return `${cleanBase}/${cleanRoute}`;
}

export function buildWebEmbedUrl(
  spec: WebEmbedTemplateSpec,
  params: { tmdbId: string; type: 'movie' | 'tv'; season?: number; episode?: number }
): string {
  const safeId = encodeURIComponent(params.tmdbId.trim());
  if (params.type === 'movie') {
    return spec.movieTemplate.replace('{tmdbId}', safeId);
  }
  return spec.tvTemplate
    .replace('{tmdbId}', safeId)
    .replace('{season}', String(Math.max(1, params.season ?? 1)))
    .replace('{episode}', String(Math.max(1, params.episode ?? 1)));
}

export function createInitialAdapterFamilies(): ProviderAdapterFamily[] {
  const auditedEndpoint = (
    partial: Omit<AdapterEndpointSpec, 'status' | 'verified'>,
    status: AdapterEndpointSpec['status'] = 'offline',
    verified = false
  ): AdapterEndpointSpec => ({
    ...partial,
    status,
    verified,
  });

  const families: Record<AdapterFamilyId, ProviderAdapterFamily> = {
    moviebox: {
      id: 'moviebox',
      name: 'Adaptateur MovieBox',
      description:
        'Connecteur MovieBox unifié : passerelle locale KORA active (100% vérifiée). Audit des 7 URL : movieboxapigz.vercel.app (/api/search, /api/homepage JSON 200, métadonnées seules), proxy.cinemind.name.ng (/health JSON 200), moviebox.byspun.xyz (/health 200 mais 401 Unauthorized sur API), moviebox-api-88ef.onrender.com (404 Not Found).',
      repositoryRef: 'Godszeal/movieboxapi · Riders004/moviebox-api',
      enabled: true,
      activeBaseUrl: '',
      fallbackMode: false,
      metrics: {
        totalChecks: 5,
        successCount: 1,
        failureCount: 4,
        successRate: 20,
        lastLatencyMs: 1,
        lastCheckedAt: null,
        verificationStatus: 'partial',
      },
      endpoints: [
        {
          id: 'mb-local-kora',
          name: 'KORA Local MovieBox API',
          routeOrUrl: '/api/homepage',
          kind: 'moviebox_mirror',
          status: 'online',
          verified: true,
          httpStatus: 200,
          notes: 'Passerelle locale vérifiée (recherche, infos, sources, téléchargement direct KORA).',
        },
        auditedEndpoint(
          {
            id: 'mb-godszeal-api',
            name: 'Godszeal MovieBox API (movieboxapigz.vercel.app)',
            routeOrUrl: 'https://movieboxapigz.vercel.app/api/search?query=Inception',
            secondaryUrl: 'https://movieboxapigz.vercel.app/api/homepage',
            kind: 'moviebox_mirror',
            httpStatus: 200,
            notes: 'Audité : HTTP 200 JSON sur /api/search, /api/trending et /api/homepage (métadonnées uniquement ; /api/info et /api/sources renvoient HTML 404).',
          },
          'degraded',
          false
        ),
        auditedEndpoint(
          {
            id: 'mb-cinemind-proxy',
            name: 'GZMovieBox Proxy (proxy.cinemind.name.ng)',
            routeOrUrl: 'https://proxy.cinemind.name.ng/health',
            kind: 'moviebox_mirror',
            httpStatus: 200,
            notes: 'Audité : HTTP 200 JSON sur /health (proxy média actif), sans catalogue autonome.',
          },
          'degraded',
          false
        ),
        auditedEndpoint(
          {
            id: 'mb-byspun-worker',
            name: 'MovieBox Worker (moviebox.byspun.xyz)',
            routeOrUrl: 'https://moviebox.byspun.xyz/health',
            kind: 'moviebox_mirror',
            httpStatus: 401,
            notes: 'Audité : /health HTTP 200 JSON, mais /api/search et /api/homepage renvoient HTTP 401 Unauthorized — clé requise.',
          },
          'offline',
          false
        ),
        auditedEndpoint(
          {
            id: 'mb-render',
            name: 'Riders004 Render Server (moviebox-api-88ef)',
            routeOrUrl: 'https://moviebox-api-88ef.onrender.com/api/homepage',
            kind: 'moviebox_mirror',
            httpStatus: 404,
            notes: 'Audité : HTTP 404 Not Found sur /, /api/homepage et /api/search/avatar — hors service.',
          },
          'offline',
          false
        ),
      ],
    },
    vidking: {
      id: 'vidking',
      name: 'Adaptateur Vidking (9 routes)',
      description:
        'Audité en direct : les 9 routes Vidking sur api.speedracelight.com (Yoru à Raze) expirent toutes en délai dépassé (timeout) et sont désactivées.',
      repositoryRef: 'Ivorisnoob/OpenStream (beta)',
      enabled: true,
      activeBaseUrl: VIDKING_API_BASE,
      fallbackMode: false,
      metrics: {
        totalChecks: 9,
        successCount: 0,
        failureCount: 9,
        successRate: 0,
        lastLatencyMs: null,
        lastCheckedAt: null,
        verificationStatus: 'unreachable',
      },
      endpoints: VIDKING_ROUTES.map((r) =>
        auditedEndpoint(
          {
            id: r.id,
            name: r.extensionName,
            routeOrUrl: buildVidkingEndpointUrl(VIDKING_API_BASE, r.route),
            kind: 'vidking_route',
            notes: `Audité : timeout sur ${r.route} — désactivé.`,
          },
          'offline',
          false
        )
      ),
    },
    anime: {
      id: 'anime',
      name: 'Adaptateur Anime (7 sources)',
      description:
        'Audité en direct : AnimePahe (HTTP 403) et les 6 autres domaines (HTML sans API JSON/MP4 ni licence) ne permettent pas le streaming direct sur KORA — désactivés.',
      repositoryRef: 'Ivorisnoob/OpenStream (beta)',
      enabled: true,
      activeBaseUrl: 'https://anikototv.to',
      fallbackMode: false,
      metrics: {
        totalChecks: 7,
        successCount: 0,
        failureCount: 7,
        successRate: 0,
        lastLatencyMs: null,
        lastCheckedAt: null,
        verificationStatus: 'unreachable',
      },
      endpoints: ANIME_HOSTS.map((a) =>
        auditedEndpoint(
          {
            id: a.id,
            name: a.extensionName,
            routeOrUrl: a.baseUrl,
            kind: 'anime_host',
            httpStatus: a.id === 'anm-animepahe' ? 403 : 200,
            notes:
              a.id === 'anm-animepahe'
                ? 'Audité : HTTP 403 bloqué — écarté.'
                : 'Audité : HTML sans flux direct ni autorisation — écarté.',
          },
          a.id === 'anm-animepahe' ? 'offline' : 'degraded',
          false
        )
      ),
    },
    stremio: {
      id: 'stremio',
      name: 'Adaptateur Stremio & MoviesAPI',
      description:
        'Audité : Zeus, MoviesAPI.club et FenixFlix sont hors ligne/invalides ; HdHub, yastream et FrostStream répondent en manifeste tiers non autorisé (désactivés par défaut).',
      repositoryRef: 'Ivorisnoob/OpenStream · GRA5S/openstream',
      enabled: true,
      activeBaseUrl: 'https://v3-cinemeta.strem.io',
      fallbackMode: false,
      metrics: {
        totalChecks: 6,
        successCount: 0,
        failureCount: 6,
        successRate: 0,
        lastLatencyMs: null,
        lastCheckedAt: null,
        verificationStatus: 'unverified',
      },
      endpoints: STREMIO_ADDONS.map((s) => {
        const isDead = s.id === 'stm-zeus' || s.id === 'stm-moviesapi' || s.id === 'stm-fenixflix';
        return auditedEndpoint(
          {
            id: s.id,
            name: s.name,
            routeOrUrl: s.baseUrl,
            kind: s.id === 'stm-moviesapi' ? 'external_api' : 'stremio_addon',
            notes: isDead
              ? 'Audité : inaccessible ou réponse HTML invalide — écarté.'
              : 'Audité : manifeste tiers non vérifié sous licence (isolé, désactivé).',
          },
          isDead ? 'offline' : 'degraded',
          false
        );
      }),
    },
    web_embed: {
      id: 'web_embed',
      name: 'Adaptateur Web Embed (13 lecteurs)',
      description:
        'Audité en direct : Sage/Viper/Harbor/Reyna inaccessibles (401/404/timeout) ; les autres lecteurs embed imposent des redirections et publicités externes — désactivés pour préserver la lecture directe KORA.',
      repositoryRef: 'Ivorisnoob/OpenStream (beta)',
      enabled: true,
      activeBaseUrl: 'https://vidlink.pro',
      fallbackMode: true,
      metrics: {
        totalChecks: 13,
        successCount: 0,
        failureCount: 13,
        successRate: 0,
        lastLatencyMs: null,
        lastCheckedAt: null,
        verificationStatus: 'unreachable',
      },
      endpoints: WEB_EMBED_PLAYERS.map((w) => {
        const isDead = ['emb-sage', 'emb-viper', 'emb-harbor', 'emb-reyna'].includes(w.id);
        return auditedEndpoint(
          {
            id: w.id,
            name: w.extensionName,
            routeOrUrl: w.movieTemplate,
            secondaryUrl: w.tvTemplate,
            kind: 'web_embed',
            notes: isDead
              ? 'Audité : hors ligne / 401 / 404 — écarté.'
              : 'Audité : lecteur externe à redirections sans téléchargement KORA — désactivé.',
          },
          isDead ? 'offline' : 'degraded',
          false
        );
      }),
    },
  };

  return [families.moviebox, families.vidking, families.anime, families.stremio, families.web_embed];
}
