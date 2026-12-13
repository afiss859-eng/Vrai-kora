import { db } from '../db.js';
import { validateExternalUrl } from '../security.js';
import type {
  ProviderCategory,
  ResearchIntegrationRank,
  ResearchRegistryEntry,
  ResearchRegistryPayload,
  ResearchSectionId,
} from '../../src/types/kora.js';

const RESEARCH_ENTRIES: ResearchRegistryEntry[] = [
  // 0. Fournisseurs vidéo complémentaires (sources ouvertes légales 41 à 45)
  {
    id: 'reg-comp-mediaccc',
    section: 'complementary_video',
    sectionLabel: 'Vidéo ouverte (41-45)',
    name: 'Media.ccc.de',
    url: 'https://media.ccc.de',
    role: 'API publique & flux MP4 HD Creative Commons',
    status: 'active_in_kora',
    probeUrl: 'https://api.media.ccc.de/public/events?limit=1',
    wiredInKora: true,
    notes: 'Branché dans KORA : catalogue live, recherche et téléchargement MP4 HD/WebM sans clé API.',
  },
  {
    id: 'reg-comp-wikimedia',
    section: 'complementary_video',
    sectionLabel: 'Vidéo ouverte (41-45)',
    name: 'Wikimedia Commons',
    url: 'https://commons.wikimedia.org',
    role: 'API MediaWiki vidéos libres & animations',
    status: 'active_in_kora',
    probeUrl: 'https://commons.wikimedia.org/w/api.php?action=query&meta=siteinfo&format=json',
    wiredInKora: true,
    notes: 'Branché dans KORA : vidéos WebM/MP4 libres, détection directe et téléchargement sans clé API.',
  },
  {
    id: 'reg-comp-pixabay',
    section: 'complementary_video',
    sectionLabel: 'Vidéo ouverte (41-45)',
    name: 'Pixabay Videos',
    url: 'https://pixabay.com',
    role: 'API REST vidéos libres CC0',
    status: 'catalog_api_ready',
    probeUrl: 'https://pixabay.com/api/videos/',
    notes: 'Connecteur intégré dans KORA ; activé automatiquement dès ajout de PIXABAY_API_KEY dans Clés API.',
  },
  {
    id: 'reg-comp-pexels',
    section: 'complementary_video',
    sectionLabel: 'Vidéo ouverte (41-45)',
    name: 'Pexels Videos',
    url: 'https://www.pexels.com',
    role: 'API REST vidéos HD libres',
    status: 'catalog_api_ready',
    probeUrl: 'https://www.pexels.com/videos/',
    notes: 'Connecteur intégré dans KORA ; activé automatiquement dès ajout de PEXELS_API_KEY dans Clés API.',
  },
  {
    id: 'reg-comp-archive',
    section: 'complementary_video',
    sectionLabel: 'Vidéo ouverte (41-45)',
    name: 'Internet Archive',
    url: 'https://archive.org',
    role: 'Longs-métrages, séries & animés libres',
    status: 'active_in_kora',
    probeUrl: 'https://archive.org/metadata/Sintel',
    wiredInKora: true,
    notes: 'Source principale active dans KORA (streaming direct et téléchargement HTTP Range).',
  },

  // Fournisseurs & plateformes ajoutés tels quels (zéro modification)
  ...[
    { id: 'netnaija-film', name: 'NETNAIJA FILM', url: 'https://netnaijafilm.run' },
    { id: 'fz-movie-now', name: 'FZ MOVIE NOW', url: 'https://fzmovienow.top' },
    { id: 'moviebox-ng', name: 'MOVIEBOX', url: 'https://moviebox.ng' },
    { id: 'moviebox-ph', name: 'MOVIEBOX', url: 'https://moviebox.ph' },
    { id: 'moviebox-buzz', name: 'MOVIEBOX', url: 'https://moviebox.buzz' },
    { id: 'movie-box-co', name: 'MOVIEBOX', url: 'https://movie-box.co' },
    { id: '123movies', name: '123MOVIES', url: 'https://123moviesfreeto.pro' },
    { id: 'hianime', name: 'HIANIME', url: 'https://hianime123.me' },
    { id: 'sportslivenow-top', name: 'SPORTSLIVENOW', url: 'https://sportslivenow.top', active: true },
    { id: 'sportslive-run', name: 'SPORTSLIVENOW', url: 'https://sportslive.run', active: true },
    { id: 'moviesunblocked', name: 'MOVIESUNBLOCKED', url: 'https://moviesunblocked.net' },
    { id: 'fmoviesunblocked', name: 'FMOVIESUNBLOCKED', url: 'https://fmoviesunblocked.net' },
    { id: 'lok-lok', name: 'LOK-LOK', url: 'https://lok-lok.cc' },
    { id: 'dorpbox', name: 'DORPBOX', url: 'https://dorpbox.com' },
    { id: 'fzmovies', name: 'FZMOVIES', url: 'https://fzmovies.ng' },
    { id: 'afilmywap-giving', name: 'AFILMYWAP', url: 'https://www.afilmywap.giving' },
    { id: 'afilmywap-how', name: 'AFILMYWAP', url: 'https://www.afilmywap.how' },
    { id: 'awafim', name: 'AWAFIM', url: 'https://www.awafim.tv' },
    { id: 'downloadhub-uk', name: 'DOWNLOADHUB', url: 'https://www.downloadhub.uk' },
    { id: 'downloadhub-gift', name: 'DOWNLOADHUB', url: 'https://downloadhub.gift' },
    { id: '5movierulz', name: '5MOVIERULZ', url: 'https://www.5movierulz.rip' },
    { id: 'watch-movies', name: 'WATCH-MOVIES', url: 'https://www.watch-movies.com.pk' },
    { id: 'lulacloud', name: 'LULACLOUD', url: 'https://www.lulacloud.com' },
    { id: 'netnaija-video', name: 'NETNAIJA VIDEO', url: 'https://netnaija.video' },
    { id: 'youtube', name: 'YOUTUBE', url: 'https://www.youtube.com' },
    { id: 'youtube-music', name: 'YOUTUBE MUSIC', url: 'https://music.youtube.com' },
    { id: 'bilibili', name: 'BILIBILI', url: 'https://www.bilibili.com' },
    { id: 'soundcloud', name: 'SOUNDCLOUD', url: 'https://soundcloud.com' },
    { id: 'bandcamp', name: 'BANDCAMP', url: 'https://bandcamp.com' },
    { id: 'niconico', name: 'NICONICO', url: 'https://www.nicovideo.jp' },
    { id: 'media-ccc', name: 'MEDIA CCC', url: 'https://media.ccc.de', active: true },
    { id: 'opensubtitles', name: 'OPENSUBTITLES', url: 'https://www.opensubtitles.com', active: true },
  ].map(
    (entry): ResearchRegistryEntry => ({
      id: `reg-apk-${entry.id}`,
      section: 'apk_video_providers',
      sectionLabel: entry.name,
      name: entry.name,
      url: entry.url,
      role: entry.active ? 'Connecteur actif dans KORA' : 'Source inventoriée',
      status: entry.active ? 'active_in_kora' : 'unverified_research',
      probeUrl: entry.active ? entry.url : undefined,
      wiredInKora: Boolean(entry.active),
      notes: entry.active ? `Connecteur vérifié (${entry.url}).` : `${entry.name} (${entry.url}).`,
    })
  ),

  // API INMOVIEBOX, AONEROOM, CDN ET SERVEURS VIDÉO, LOOKR ET MWECloud
  ...[
    { id: 'api-inmoviebox', group: 'API INMOVIEBOX', url: 'https://api.inmoviebox.com' },
    { id: 'aoneroom-root', group: 'AONEROOM', url: 'https://aoneroom.com' },
    { id: 'aoneroom-api3', group: 'AONEROOM', url: 'https://api3.aoneroom.com' },
    { id: 'aoneroom-api4', group: 'AONEROOM', url: 'https://api4.aoneroom.com' },
    { id: 'aoneroom-api4sg', group: 'AONEROOM', url: 'https://api4sg.aoneroom.com' },
    { id: 'aoneroom-api5', group: 'AONEROOM', url: 'https://api5.aoneroom.com' },
    { id: 'aoneroom-api6', group: 'AONEROOM', url: 'https://api6.aoneroom.com' },
    { id: 'aoneroom-api6sg', group: 'AONEROOM', url: 'https://api6sg.aoneroom.com' },
    { id: 'aoneroom-api7', group: 'AONEROOM', url: 'https://api7.aoneroom.com' },
    { id: 'aoneroom-api8', group: 'AONEROOM', url: 'https://api8.aoneroom.com' },
    { id: 'aoneroom-h5', group: 'AONEROOM', url: 'https://h5.aoneroom.com' },
    { id: 'aoneroom-h5-api', group: 'AONEROOM', url: 'https://h5-api.aoneroom.com' },
    { id: 'aoneroom-gogo-h5-test', group: 'AONEROOM', url: 'https://gogo-h5-test.aoneroom.com' },
    { id: 'aoneroom-h5-test-mb', group: 'AONEROOM', url: 'https://h5-test-movieboxbuzz.aoneroom.com' },
    { id: 'cdn-acdn', group: 'CDN ET SERVEURS VIDÉO', url: 'https://acdn.aoneroom.com' },
    { id: 'cdn-pbcdn', group: 'CDN ET SERVEURS VIDÉO', url: 'https://pbcdn.aoneroom.com' },
    { id: 'cdn-pacdn', group: 'CDN ET SERVEURS VIDÉO', url: 'https://pacdn.aoneroom.com' },
    { id: 'cdn-test-acdn', group: 'CDN ET SERVEURS VIDÉO', url: 'https://test-acdn.aoneroom.com' },
    { id: 'cdn-lacdn', group: 'CDN ET SERVEURS VIDÉO', url: 'https://lacdn.aoneroom.com' },
    { id: 'cdn-macdn', group: 'CDN ET SERVEURS VIDÉO', url: 'https://macdn.aoneroom.com' },
    { id: 'cdn-msacdn', group: 'CDN ET SERVEURS VIDÉO', url: 'https://msacdn.aoneroom.com' },
    { id: 'cdn-msacdn-hkm', group: 'CDN ET SERVEURS VIDÉO', url: 'https://msacdn.hakunaymatata.com' },
    { id: 'cdn-live-pull', group: 'CDN ET SERVEURS VIDÉO', url: 'https://live-pull.aisports.mobi' },
    { id: 'lookr-api', group: 'LOOKR ET MWECloud', url: 'https://api.lookr.cloud' },
    { id: 'lookr-api-test', group: 'LOOKR ET MWECloud', url: 'https://api-test.lookr.cloud' },
    { id: 'lookr-static', group: 'LOOKR ET MWECloud', url: 'https://static.lookr.cloud' },
    { id: 'mwecloud-api', group: 'LOOKR ET MWECloud', url: 'https://api.mwecloud.com' },
    { id: 'mwecloud-api-test', group: 'LOOKR ET MWECloud', url: 'https://api-test.mwecloud.com' },
    { id: 'mwecloud-lapi', group: 'LOOKR ET MWECloud', url: 'https://lapi.mwecloud.com' },
  ].map(
    (infra): ResearchRegistryEntry => ({
      id: `reg-infra-${infra.id}`,
      section: 'apk_infra_hosts',
      sectionLabel: infra.group,
      name: infra.group,
      url: infra.url,
      role: `${infra.group} · Infrastructure`,
      status: 'unverified_research',
      notes: `${infra.group} — ${infra.url}`,
    })
  ),

  // SHALLTRY
  ...[
    'https://app-manage-api.shalltry.com',
    'https://gslb.shalltry.com',
    'https://ire-oneid.shalltry.com',
    'https://mi-pre.shalltry.com',
    'https://dsc.shalltry.com',
    'https://dsc-test.shalltry.com',
    'https://dsu.shalltry.com',
    'https://dsu-a.shalltry.com',
    'https://dsu-test.shalltry.com',
    'https://oneid-dev-sg.shalltry.com',
  ].map(
    (url, idx): ResearchRegistryEntry => ({
      id: `reg-shalltry-${idx + 1}`,
      section: 'shalltry_infra',
      sectionLabel: 'SHALLTRY',
      name: 'SHALLTRY',
      url,
      role: 'SHALLTRY · Point d’accès technique',
      status: 'unverified_research',
      notes: `SHALLTRY — ${url}`,
    })
  ),

  // AUTRES API DE PLATEFORMES
  ...[
    { id: 'sc-api-v2', url: 'https://api-v2.soundcloud.com' },
    { id: 'sc-api', url: 'https://api.soundcloud.com' },
    { id: 'sc-widget', url: 'https://api-widget.soundcloud.com' },
    { id: 'sc-w', url: 'https://w.soundcloud.com' },
    { id: 'bili-api', url: 'https://api.bilibili.com' },
    { id: 'bili-live', url: 'https://live.bilibili.com' },
    { id: 'bili-space', url: 'https://space.bilibili.com' },
    { id: 'ccc-api', url: 'https://api.media.ccc.de', active: true, probe: 'https://api.media.ccc.de/public/events?limit=1' },
    { id: 'ccc-stream', url: 'https://streaming.media.ccc.de', active: true },
    { id: 'os-vip', url: 'https://vip-api.opensubtitles.com' },
    { id: 'pipepipe', url: 'https://api.pipepipe.dev' },
  ].map(
    (apiItem): ResearchRegistryEntry => ({
      id: `reg-platapi-${apiItem.id}`,
      section: 'platform_apis',
      sectionLabel: 'AUTRES API DE PLATEFORMES',
      name: 'AUTRES API DE PLATEFORMES',
      url: apiItem.url,
      role: apiItem.active ? 'API active dans KORA' : 'API de plateforme externe',
      status: apiItem.active ? 'active_in_kora' : 'unverified_research',
      probeUrl: apiItem.probe,
      wiredInKora: Boolean(apiItem.active),
      notes: `AUTRES API DE PLATEFORMES — ${apiItem.url}`,
    })
  ),

  // 1. Fournisseurs anime (non validés — registre de recherche uniquement)
  {
    id: 'reg-anime-animeparadise',
    section: 'anime_providers',
    sectionLabel: '1. Fournisseurs anime',
    name: 'AnimeParadise',
    url: 'https://animeparadise.moe',
    role: 'Streaming anime externe',
    status: 'unverified_research',
    notes: 'Non validé pour la production ; conservé au registre de recherche sans branchement automatique.',
  },
  {
    id: 'reg-anime-allmanga',
    section: 'anime_providers',
    sectionLabel: '1. Fournisseurs anime',
    name: 'AllManga',
    url: 'https://allmanga.to',
    role: 'Streaming anime externe',
    status: 'unverified_research',
    notes: 'Non validé pour la production ; droits de redistribution non vérifiés.',
  },
  {
    id: 'reg-anime-anineko',
    section: 'anime_providers',
    sectionLabel: '1. Fournisseurs anime',
    name: 'AniNeko',
    url: 'https://anineko.to',
    role: 'Streaming anime externe',
    status: 'unverified_research',
    notes: 'Non validé pour la production ; conservé au registre de recherche.',
  },
  {
    id: 'reg-anime-anikoto',
    section: 'anime_providers',
    sectionLabel: '1. Fournisseurs anime',
    name: 'Anikoto',
    url: 'https://anikototv.to',
    role: 'Streaming anime externe',
    status: 'unverified_research',
    notes: 'Non validé pour la production ; conservé au registre de recherche.',
  },
  {
    id: 'reg-anime-megaplay',
    section: 'anime_providers',
    sectionLabel: '1. Fournisseurs anime',
    name: 'MegaPlay',
    url: 'https://megaplay.buzz',
    role: 'Streaming anime externe',
    status: 'unverified_research',
    notes: 'Non validé pour la production ; conservé au registre de recherche.',
  },
  {
    id: 'reg-anime-goyabu',
    section: 'anime_providers',
    sectionLabel: '1. Fournisseurs anime',
    name: 'Goyabu',
    url: 'https://goyabu.io',
    role: 'Streaming anime externe',
    status: 'unverified_research',
    notes: 'Non validé pour la production ; conservé au registre de recherche.',
  },

  // 2. Fournisseurs manga
  {
    id: 'reg-manga-mangadex',
    section: 'manga_providers',
    sectionLabel: '2. Fournisseurs manga',
    name: 'MangaDex',
    url: 'https://mangadex.org',
    role: 'Catalogue & Lecteur Manga officiel',
    status: 'active_in_kora',
    probeUrl: 'https://api.mangadex.org/manga?limit=1',
    wiredInKora: true,
    notes: 'Branché dans KORA : onglet Manga avec recherche, chapitres FR/EN et lecteur de pages intégré.',
  },
  {
    id: 'reg-manga-weebcentral',
    section: 'manga_providers',
    sectionLabel: '2. Fournisseurs manga',
    name: 'WeebCentral',
    url: 'https://weebcentral.com',
    role: 'Lecteur manga externe',
    status: 'unverified_research',
    notes: 'Référence de recherche ; non branché au catalogue de lecture.',
  },
  {
    id: 'reg-manga-mangapill',
    section: 'manga_providers',
    sectionLabel: '2. Fournisseurs manga',
    name: 'MangaPill',
    url: 'https://mangapill.com',
    role: 'Lecteur manga externe',
    status: 'unverified_research',
    notes: 'Référence de recherche ; non branché au catalogue de lecture.',
  },

  // 3. Sources de l'ancien ANIME-API
  {
    id: 'reg-legacy-animeland',
    section: 'legacy_anime_api',
    sectionLabel: '3. Ancien ANIME-API',
    name: 'AnimeLand',
    url: 'https://www.animeland.us/',
    role: 'Source historique ANIME-API',
    status: 'unverified_research',
    notes: 'Ancienne source répertoriée dans ANIME-API ; disponibilité et droits non validés.',
  },
  {
    id: 'reg-legacy-chiaanime',
    section: 'legacy_anime_api',
    sectionLabel: '3. Ancien ANIME-API',
    name: 'Chia-Anime',
    url: 'http://www.chia-anime.me/',
    role: 'Source historique ANIME-API',
    status: 'unverified_research',
    notes: 'Ancienne source HTTP ; non branchée.',
  },
  {
    id: 'reg-legacy-animeout',
    section: 'legacy_anime_api',
    sectionLabel: '3. Ancien ANIME-API',
    name: 'AnimeOut',
    url: 'https://www.animeout.xyz/',
    role: 'Source historique ANIME-API',
    status: 'unverified_research',
    notes: 'Ancienne source répertoriée ; non validée.',
  },
  {
    id: 'reg-legacy-gogoanime',
    section: 'legacy_anime_api',
    sectionLabel: '3. Ancien ANIME-API',
    name: 'GogoAnime (legacy)',
    url: 'https://www3.gogoanime.pro/',
    role: 'Source historique ANIME-API',
    status: 'unverified_research',
    notes: 'Ancienne source répertoriée ; non validée.',
  },
  {
    id: 'reg-legacy-animefreak',
    section: 'legacy_anime_api',
    sectionLabel: '3. Ancien ANIME-API',
    name: 'AnimeFreak',
    url: 'https://www.animefreak.tv/',
    role: 'Source historique ANIME-API',
    status: 'unverified_research',
    notes: 'Ancienne source répertoriée ; non validée.',
  },
  {
    id: 'reg-legacy-anime8',
    section: 'legacy_anime_api',
    sectionLabel: '3. Ancien ANIME-API',
    name: 'Anime8',
    url: 'https://anime8.ru/',
    role: 'Source historique ANIME-API',
    status: 'unverified_research',
    notes: 'Ancienne source répertoriée ; non validée.',
  },
  {
    id: 'reg-legacy-9anime',
    section: 'legacy_anime_api',
    sectionLabel: '3. Ancien ANIME-API',
    name: '9anime (legacy)',
    url: 'http://9anime.to/',
    role: 'Source historique ANIME-API',
    status: 'unverified_research',
    notes: 'Ancienne source répertoriée ; non validée.',
  },
  {
    id: 'reg-legacy-animedaisuki',
    section: 'legacy_anime_api',
    sectionLabel: '3. Ancien ANIME-API',
    name: 'AnimeDaisuki',
    url: 'https://animedaisuki.moe/',
    role: 'Source historique ANIME-API',
    status: 'unverified_research',
    notes: 'Ancienne source répertoriée ; non validée.',
  },

  // 4. Sources d'AniWorld Downloader
  {
    id: 'reg-aniworld-aniworld',
    section: 'aniworld_sources',
    sectionLabel: '4. AniWorld Downloader',
    name: 'AniWorld',
    url: 'https://aniworld.to/',
    role: 'Index externe AniWorld Downloader',
    status: 'unverified_research',
    notes: 'Non validé pour la redistribution ; conservé uniquement au registre de recherche.',
  },
  {
    id: 'reg-aniworld-serienstream',
    section: 'aniworld_sources',
    sectionLabel: '4. AniWorld Downloader',
    name: 'SerienStream',
    url: 'https://serienstream.to/',
    role: 'Index externe AniWorld Downloader',
    status: 'unverified_research',
    notes: 'Non validé ; conservé au registre de recherche.',
  },
  {
    id: 'reg-aniworld-megakino',
    section: 'aniworld_sources',
    sectionLabel: '4. AniWorld Downloader',
    name: 'MegaKino',
    url: 'https://megakino.co/',
    role: 'Index externe AniWorld Downloader',
    status: 'unverified_research',
    notes: 'Non validé ; conservé au registre de recherche.',
  },
  {
    id: 'reg-aniworld-filmo',
    section: 'aniworld_sources',
    sectionLabel: '4. AniWorld Downloader',
    name: 'Filmo',
    url: 'https://filmo.to/',
    role: 'Index externe AniWorld Downloader',
    status: 'unverified_research',
    notes: 'Non validé ; conservé au registre de recherche.',
  },
  {
    id: 'reg-aniworld-moflix',
    section: 'aniworld_sources',
    sectionLabel: '4. AniWorld Downloader',
    name: 'Moflix',
    url: 'https://moflix.com/',
    role: 'Index externe AniWorld Downloader',
    status: 'unverified_research',
    notes: 'Non validé ; conservé au registre de recherche.',
  },
  {
    id: 'reg-aniworld-mangafire',
    section: 'aniworld_sources',
    sectionLabel: '4. AniWorld Downloader',
    name: 'MangaFire',
    url: 'https://mangafire.to/',
    role: 'Index externe AniWorld Downloader',
    status: 'unverified_research',
    notes: 'Non validé ; conservé au registre de recherche.',
  },
  {
    id: 'reg-aniworld-filmpalast',
    section: 'aniworld_sources',
    sectionLabel: '4. AniWorld Downloader',
    name: 'FilmPalast',
    url: 'https://filmpalast.to/',
    role: 'Index externe AniWorld Downloader',
    status: 'unverified_research',
    notes: 'Non validé ; conservé au registre de recherche.',
  },
  {
    id: 'reg-aniworld-kinox',
    section: 'aniworld_sources',
    sectionLabel: '4. AniWorld Downloader',
    name: 'Kinox',
    url: 'https://kinox.to/',
    role: 'Index externe AniWorld Downloader',
    status: 'unverified_research',
    notes: 'Non validé ; conservé au registre de recherche.',
  },
  {
    id: 'reg-aniworld-burningseries',
    section: 'aniworld_sources',
    sectionLabel: '4. AniWorld Downloader',
    name: 'BurningSeries',
    url: 'https://burningseries.co/',
    role: 'Index externe AniWorld Downloader',
    status: 'unverified_research',
    notes: 'Non validé ; conservé au registre de recherche.',
  },

  // 5. Hébergeurs vidéo (identifiants de services + Internet Archive validé)
  ...[
    'VOE',
    'Filemoon',
    'Doodstream',
    'MegaKino',
    'Gupload',
    'MoflixClick',
    'Vidara',
    'Vidmoly',
    'Vidoza',
    'Vidly',
    'VidBolt',
    'Vidy',
    'EmbedWave',
    'Megavid',
  ].map(
    (hostName): ResearchRegistryEntry => ({
      id: `reg-host-${hostName.toLowerCase()}`,
      section: 'video_hosts',
      sectionLabel: '5. Hébergeurs vidéo',
      name: hostName,
      url: '',
      role: 'Identifiant d’hébergeur vidéo (non vérifié)',
      status: 'service_identifier_only',
      notes: 'Identifiant de service répertorié sans URL officielle ni autorisation vérifiée ; non branché.',
    })
  ),
  {
    id: 'reg-host-archive',
    section: 'video_hosts',
    sectionLabel: '5. Hébergeurs vidéo',
    name: 'Internet Archive',
    url: 'https://archive.org',
    role: 'Hébergeur vidéo ouvert & téléchargement direct',
    status: 'active_in_kora',
    probeUrl: 'https://archive.org/metadata/Sintel',
    notes: 'Source vidéo principale active dans KORA (Domaine Public & Creative Commons, streaming et téléchargement direct).',
  },

  // 6. API de catalogue et métadonnées
  {
    id: 'reg-api-anilist',
    section: 'metadata_apis',
    sectionLabel: '6. API de catalogue et métadonnées',
    name: 'AniList',
    url: 'https://anilist.co',
    role: 'API GraphQL catalogue anime & manga',
    status: 'active_in_kora',
    probeUrl: 'https://graphql.anilist.co',
    wiredInKora: true,
    notes: 'Branché dans KORA : catalogue et recherche anime en direct via GraphQL sans clé API.',
  },
  {
    id: 'reg-api-myanimelist',
    section: 'metadata_apis',
    sectionLabel: '6. API de catalogue et métadonnées',
    name: 'MyAnimeList',
    url: 'https://myanimelist.net',
    role: 'Base anime & manga',
    status: 'active_in_kora',
    probeUrl: 'https://myanimelist.net',
    wiredInKora: true,
    notes: 'Catalogue MAL connecté via la passerelle REST publique Jikan v4.',
  },
  {
    id: 'reg-api-kitsu',
    section: 'metadata_apis',
    sectionLabel: '6. API de catalogue et métadonnées',
    name: 'Kitsu',
    url: 'https://kitsu.app',
    role: 'API JSON:API catalogue anime & manga',
    status: 'active_in_kora',
    probeUrl: 'https://kitsu.io/api/edge/anime?page%5Blimit%5D=1',
    wiredInKora: true,
    notes: 'Branché dans KORA : recherche et fiches anime via kitsu.io/api/edge.',
  },
  {
    id: 'reg-api-jikan',
    section: 'metadata_apis',
    sectionLabel: '6. API de catalogue et métadonnées',
    name: 'Jikan (MAL REST)',
    url: 'https://api.jikan.moe',
    role: 'API REST publique MyAnimeList v4',
    status: 'active_in_kora',
    probeUrl: 'https://api.jikan.moe/v4/anime?limit=1',
    wiredInKora: true,
    notes: 'Branché dans KORA : passerelle Jikan v4 avec bascule automatique vers AniList/Kitsu.',
  },
  {
    id: 'reg-api-mangadex',
    section: 'metadata_apis',
    sectionLabel: '6. API de catalogue et métadonnées',
    name: 'MangaDex API',
    url: 'https://mangadex.org',
    role: 'API REST catalogue & chapitres manga',
    status: 'active_in_kora',
    probeUrl: 'https://api.mangadex.org/manga?limit=1',
    wiredInKora: true,
    notes: 'Branché dans KORA : API officielle api.mangadex.org + lecteur de chapitres intégré.',
  },
  {
    id: 'reg-api-tmdb',
    section: 'metadata_apis',
    sectionLabel: '6. API de catalogue et métadonnées',
    name: 'TMDB',
    url: 'https://www.themoviedb.org',
    role: 'Métadonnées films et séries',
    status: 'active_in_kora',
    probeUrl: 'https://api.themoviedb.org/3/configuration',
    notes: 'Connecteur TMDB v3 déjà intégré dans KORA (clé API configurable dans Clés API).',
  },
  {
    id: 'reg-api-archive',
    section: 'metadata_apis',
    sectionLabel: '6. API de catalogue et métadonnées',
    name: 'Internet Archive Metadata',
    url: 'https://archive.org',
    role: 'Catalogue & flux vidéo autorisés',
    status: 'active_in_kora',
    probeUrl: 'https://archive.org/metadata/charade-stanley-donen-1963-cary-grant-audrey-hepburn-comedie-policiere',
    notes: 'Source vérifiée active dans KORA pour films, séries et animés libres.',
  },

  // 7. Dépôts GitHub
  ...[
    { name: 'hexxt-git/anime-sdk', role: 'Architecture SDK multi-fournisseurs anime' },
    { name: 'JustalK/ANIME-API', role: 'Référence historique API anime' },
    { name: 'aryaniiil/anime-api', role: 'Référence API anime' },
    { name: 'lightswich2/usethisapi', role: 'Référence API agrégation' },
    { name: 'walterwhite-69/Anivexa-API', role: 'Référence API anime' },
    { name: 'phoenixthrush/AniWorld-Downloader', role: 'Référence CLI AniWorld' },
    { name: 'dab3333/AniVault', role: 'Base technique architecture anime' },
    { name: 'VirtueCore/NebulaStream', role: 'Référence lecteur / client streaming' },
    { name: 'Arct-Development/AniFox', role: 'Référence client anime' },
    { name: 'mataneorg/matane-anime', role: 'Référence projet anime' },
    { name: 'xcslys99/FootageFlow', role: 'Référence flux vidéo' },
  ].map(
    (repo): ResearchRegistryEntry => ({
      id: `reg-gh-${repo.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      section: 'github_repos',
      sectionLabel: '7. Dépôts GitHub',
      name: repo.name,
      url: `https://github.com/${repo.name}`,
      role: repo.role,
      status: 'github_reference',
      notes: 'Dépôt de référence technique conservé au registre KORA.',
    })
  ),

  // 8. Documentation et interfaces techniques
  {
    id: 'reg-doc-animesdk',
    section: 'docs_endpoints',
    sectionLabel: '8. Documentation et interfaces techniques',
    name: 'Anime-SDK Docs (Providers)',
    url: 'https://anime-sdk.hexxt.dev/docs/providers/',
    role: 'Documentation architecture multi-fournisseurs',
    status: 'technical_doc',
    probeUrl: 'https://anime-sdk.hexxt.dev/docs/providers/',
    notes: 'Documentation technique de référence pour adaptateurs fournisseurs.',
  },
  {
    id: 'reg-doc-animeparadise-api',
    section: 'docs_endpoints',
    sectionLabel: '8. Documentation et interfaces techniques',
    name: 'API AnimeParadise (non validée)',
    url: 'https://api.animeparadise.moe',
    role: 'Interface technique externe',
    status: 'unverified_research',
    probeUrl: 'https://api.animeparadise.moe',
    notes: 'Point d’interface répertorié à des fins d’étude ; non branché en production.',
  },
  {
    id: 'reg-doc-animeparadise-stream',
    section: 'docs_endpoints',
    sectionLabel: '8. Documentation et interfaces techniques',
    name: 'Stream AnimeParadise (non validé)',
    url: 'https://stream.animeparadise.moe',
    role: 'Interface flux externe',
    status: 'unverified_research',
    probeUrl: 'https://stream.animeparadise.moe',
    notes: 'Point d’interface répertorié à des fins d’étude ; non branché en production.',
  },
  {
    id: 'reg-doc-anikotoapi',
    section: 'docs_endpoints',
    sectionLabel: '8. Documentation et interfaces techniques',
    name: 'AnikotoAPI (non validée)',
    url: 'https://anikotoapi.site',
    role: 'Interface technique externe',
    status: 'unverified_research',
    probeUrl: 'https://anikotoapi.site',
    notes: 'Portail technique externe ; non branché en production.',
  },
];

const INTEGRATION_RANKING: ResearchIntegrationRank[] = [
  {
    source: 'Internet Archive',
    intendedUse: 'Vidéos autorisées & téléchargement direct',
    category: 'Vidéo & Catalogue',
    statusLabel: 'Actif dans KORA',
  },
  {
    source: 'Media.ccc.de',
    intendedUse: 'Conférences & documentaires MP4 HD libres',
    category: 'Vidéo ouverte (41)',
    statusLabel: 'Actif dans KORA',
  },
  {
    source: 'Wikimedia Commons',
    intendedUse: 'Vidéos & animations WebM/MP4 libres',
    category: 'Vidéo ouverte (42)',
    statusLabel: 'Actif dans KORA',
  },
  {
    source: 'Pixabay / Pexels',
    intendedUse: 'Vidéos HD libres CC0 (clés optionnelles)',
    category: 'Vidéo ouverte (43-44)',
    statusLabel: 'Prêt (Clés API)',
  },
  {
    source: 'TMDB',
    intendedUse: 'Films et séries (métadonnées)',
    category: 'Métadonnées',
    statusLabel: 'Intégré (clé optionnelle)',
  },
  {
    source: 'AniList',
    intendedUse: 'Catalogue anime (GraphQL publique)',
    category: 'Catalogue anime',
    statusLabel: 'Branché dans KORA',
  },
  {
    source: 'Kitsu',
    intendedUse: 'Catalogue complémentaire anime',
    category: 'Catalogue anime',
    statusLabel: 'Branché dans KORA',
  },
  {
    source: 'MangaDex',
    intendedUse: 'Mangas & chapitres officiels (.cbz)',
    category: 'Catalogue manga',
    statusLabel: 'Branché dans KORA',
  },
  {
    source: 'Jikan',
    intendedUse: 'Informations anime (MAL v4)',
    category: 'Métadonnées anime',
    statusLabel: 'Branché dans KORA',
  },
  {
    source: 'SportsLiveNow',
    intendedUse: 'Scores & flux sportifs (SportsNow BFF)',
    category: 'Sport (6)',
    statusLabel: 'Détecteur actif',
  },
];

let lastProbeMap = new Map<
  string,
  { reachable: boolean; httpStatus: number | null; latencyMs: number; checkedAt: string; error?: string }
>();

function inferCategoriesForSection(section: ResearchSectionId): ProviderCategory[] {
  if (section === 'complementary_video') return ['Films', 'Téléchargements autorisés'];
  if (section === 'apk_video_providers' || section === 'apk_infra_hosts') return ['Films', 'Séries'];
  if (section === 'shalltry_infra' || section === 'platform_apis') return ['Métadonnées'];
  if (section === 'anime_providers' || section === 'legacy_anime_api') return ['Anime'];
  if (section === 'manga_providers') return ['Manga'];
  if (section === 'aniworld_sources') return ['Films', 'Séries', 'Anime'];
  if (section === 'video_hosts') return ['Lecteurs vidéo', 'Films'];
  if (section === 'metadata_apis') return ['Métadonnées', 'Anime', 'Manga'];
  return ['Métadonnées'];
}

function getWiredProviderIdSet(): Set<string> {
  const rows = db.prepare('SELECT id FROM providers WHERE enabled = 1').all() as Array<{ id: string }>;
  return new Set(rows.map((r) => r.id));
}

export function getResearchRegistryPayload(sectionFilter?: ResearchSectionId): ResearchRegistryPayload {
  const wiredIds = getWiredProviderIdSet();
  const entries = RESEARCH_ENTRIES.filter((e) => !sectionFilter || e.section === sectionFilter).map((entry) => {
    const isWired =
      Boolean(entry.wiredInKora) ||
      entry.status === 'active_in_kora' ||
      wiredIds.has(`reg-${entry.id}`);
    return {
      ...entry,
      wiredInKora: isWired,
      probeResult: lastProbeMap.get(entry.id),
    };
  });

  return {
    entries,
    ranking: INTEGRATION_RANKING.map((r) => ({
      ...r,
      statusLabel:
        r.source === 'AniList' || r.source === 'Kitsu' || r.source === 'MangaDex' || r.source === 'Jikan'
          ? 'Branché dans KORA'
          : r.statusLabel,
    })),
    policyNotice:
      'Connecteurs vidéo actifs : Media.ccc.de, Wikimedia Commons, Internet Archive, SportsNow/SportsLiveNow, MangaDex (.cbz), AniList, Kitsu, Jikan, TMDB et Pixabay/Pexels (si clés API configurées). Les fournisseurs APK non vérifiés et domaines incomplets restent isolés en registre d’audit.',
    lastProbedAt:
      lastProbeMap.size > 0
        ? Array.from(lastProbeMap.values())[0]?.checkedAt ?? null
        : null,
  };
}

export function wireSingleResearchEntry(entryId: string): { ok: boolean; error?: string; payload: ResearchRegistryPayload } {
  const entry = RESEARCH_ENTRIES.find((e) => e.id === entryId);
  if (!entry) {
    return { ok: false, error: 'Source introuvable dans le registre.', payload: getResearchRegistryPayload() };
  }

  const targetUrl = entry.probeUrl || entry.url;
  if (!targetUrl || entry.status === 'service_identifier_only') {
    return {
      ok: false,
      error: `${entry.name} possède un domaine incomplet ou sans URL exploitable : résolvez le domaine complet avant intégration.`,
      payload: getResearchRegistryPayload(),
    };
  }

  if (entry.status === 'unverified_research') {
    return {
      ok: false,
      error: `${entry.name} est marqué non vérifié (droits et API non validés) et ne peut pas être activé automatiquement.`,
      payload: getResearchRegistryPayload(),
    };
  }

  const urlCheck = validateExternalUrl(targetUrl);
  if (!urlCheck.ok) {
    return { ok: false, error: urlCheck.reason, payload: getResearchRegistryPayload() };
  }

  db.prepare(
    `INSERT INTO providers (
      id, name, kind, base_url, categories_json, enabled,
      authorization_status, license_note, health_status, last_checked_at,
      latency_ms, priority, capabilities_json
    ) VALUES (?, ?, 'custom', ?, ?, 1, 'custom_licensed', ?, 'unverified', NULL, NULL, 30, ?)
    ON CONFLICT(id) DO UPDATE SET
      enabled = 1,
      authorization_status = 'custom_licensed',
      base_url = excluded.base_url`
  ).run(
    `reg-${entry.id}`,
    entry.name,
    urlCheck.url.toString(),
    JSON.stringify(inferCategoriesForSection(entry.section)),
    `${entry.role} — Branché depuis le Registre KORA`,
    JSON.stringify([entry.section])
  );

  return { ok: true, payload: getResearchRegistryPayload() };
}

export function syncVerifiedResearchProviders(): number {
  let wiredCount = 0;
  const upsert = db.prepare(
    `INSERT INTO providers (
      id, name, kind, base_url, categories_json, enabled,
      authorization_status, license_note, health_status, last_checked_at,
      latency_ms, priority, capabilities_json
    ) VALUES (?, ?, 'custom', ?, ?, 1, 'custom_licensed', ?, 'unverified', NULL, NULL, 35, ?)
    ON CONFLICT(id) DO UPDATE SET
      enabled = 1,
      authorization_status = 'custom_licensed'`
  );

  const tx = db.transaction(() => {
    db.prepare('UPDATE adapter_configs SET enabled = 1, updated_at = ?').run(new Date().toISOString());
    db.prepare("UPDATE providers SET enabled = 1 WHERE authorization_status != 'requires_authorization'").run();
    db.prepare("UPDATE players SET enabled = 1 WHERE authorization_status != 'requires_authorization'").run();

    for (const entry of RESEARCH_ENTRIES) {
      if (entry.status === 'unverified_research' || entry.status === 'service_identifier_only') {
        continue;
      }
      const targetUrl = entry.probeUrl || entry.url;
      if (!targetUrl) continue;
      const check = validateExternalUrl(targetUrl);
      if (!check.ok) continue;
      upsert.run(
        `reg-${entry.id}`,
        entry.name,
        check.url.toString(),
        JSON.stringify(inferCategoriesForSection(entry.section)),
        `${entry.role} — Branché automatiquement`,
        JSON.stringify([entry.section])
      );
      wiredCount += 1;
    }
  });
  tx();
  return wiredCount;
}

export async function wireAllResearchEntries(): Promise<{ wiredCount: number; payload: ResearchRegistryPayload }> {
  const wiredCount = syncVerifiedResearchProviders();
  const payload = await probeCatalogResearchApis();
  return { wiredCount, payload };
}

export async function probeCatalogResearchApis(): Promise<ResearchRegistryPayload> {
  const targets = RESEARCH_ENTRIES.filter((e) => Boolean(e.probeUrl));
  const checkedAt = new Date().toISOString();

  await Promise.all(
    targets.map(async (entry) => {
      const target = entry.probeUrl!;
      const check = validateExternalUrl(target);
      if (!check.ok) {
        lastProbeMap.set(entry.id, {
          reachable: false,
          httpStatus: null,
          latencyMs: 0,
          checkedAt,
          error: check.reason,
        });
        return;
      }

      const start = Date.now();
      try {
        const isGraphQl = target.includes('graphql.anilist.co');
        const res = await fetch(check.url.toString(), {
          method: isGraphQl ? 'POST' : 'GET',
          headers: {
            'User-Agent': 'KORA-RegistryProbe/1.0',
            Accept: 'application/json, text/html;q=0.8',
            ...(isGraphQl ? { 'Content-Type': 'application/json' } : {}),
          },
          body: isGraphQl ? JSON.stringify({ query: '{ Page(perPage:1) { media { id } } }' }) : undefined,
          signal: AbortSignal.timeout(5000),
        });
        await res.body?.cancel().catch(() => {});
        lastProbeMap.set(entry.id, {
          reachable: res.status >= 200 && res.status < 400,
          httpStatus: res.status,
          latencyMs: Date.now() - start,
          checkedAt,
        });
      } catch (err) {
        lastProbeMap.set(entry.id, {
          reachable: false,
          httpStatus: null,
          latencyMs: Date.now() - start,
          checkedAt,
          error: err instanceof Error ? err.message : 'Délai dépassé',
        });
      }
    })
  );

  return getResearchRegistryPayload();
}
