import {
  ArrowDownToLine,
  Bookmark,
  ChevronRight,
  Compass,
  Download,
  Film,
  Home,
  Lock,
  LogOut,
  Play,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AdminConsole } from './components/AdminConsole';
import { AuthModal } from './components/AuthModal';
import { BrowserDetectorView } from './components/BrowserDetectorView';
import { DownloadsHubView } from './components/DownloadsHubView';
import { FeaturedBannerCarousel } from './components/FeaturedBannerCarousel';
import { FootballHub } from './components/FootballHub';
import { KoraLogo } from './components/KoraLogo';
import { LiveTvChannelsView } from './components/LiveTvChannelsView';
import { MangaHubView } from './components/MangaHubView';
import { MediaPosterCard } from './components/MediaPosterCard';
import { MediaWatchView } from './components/MediaWatchView';
import { ProfileHubView } from './components/ProfileHubView';
import { ResilientImage } from './components/ResilientImage';
import { SearchOverlay } from './components/SearchOverlay';
import { ShortTvView } from './components/ShortTvView';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { koraApi, setMemoryAuthToken, type HomepagePayload } from './lib/api';
import { koraDownloadEngine } from './lib/downloadEngine';
import type {
  CustomFootballEntry,
  CustomFootballFeed,
  DownloadRecord,
  FavoriteEntry,
  FootballMatch,
  FootballNewsItem,
  MangaItem,
  MediaItem,
  SubtitleTrack,
  TvChannelItem,
  UserProfile,
  VideoSource,
  WatchHistoryEntry,
} from './types/kora';

type ViewTab =
  | 'football'
  | 'home'
  | 'anime'
  | 'manga'
  | 'movies'
  | 'series'
  | 'tv'
  | 'adult'
  | 'shorts'
  | 'kids'
  | 'downloads'
  | 'browser'
  | 'library'
  | 'admin';

const SEARCH_HINTS = [
  'Charade',
  'Morevna Anime',
  'Pioneer One',
  'Sintel',
  'Chainsaw Man',
  'Pepper & Carrot',
];

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function readLocalStorageList<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [view, setView] = useState<ViewTab>('home');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [guestMode, setGuestMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('kora_guest_mode') === '1';
    } catch {
      return false;
    }
  });
  const [pendingFavorite, setPendingFavorite] = useState<MediaItem | null>(null);
  const [homepage, setHomepage] = useState<HomepagePayload | null>(null);
  const [loadingHome, setLoadingHome] = useState(true);

  const [searchHintIdx, setSearchHintIdx] = useState(0);
  const [homeSeriesFilter, setHomeSeriesFilter] = useState<string>('Tous');

  const [categoryItems, setCategoryItems] = useState<MediaItem[]>([]);
  const [loadingCategory, setLoadingCategory] = useState(false);
  const [genreFilter, setGenreFilter] = useState<string>('Tous');

  const [tvChannels, setTvChannels] = useState<TvChannelItem[]>([]);
  const [loadingTvChannels, setLoadingTvChannels] = useState(false);

  const [footballData, setFootballData] = useState<{
    matches: FootballMatch[];
    news: FootballNewsItem[];
    feeds: CustomFootballFeed[];
    customEntries: CustomFootballEntry[];
  }>({
    matches: [],
    news: [],
    feeds: [],
    customEntries: [],
  });
  const [loadingFootball, setLoadingFootball] = useState(false);

  const [matureItems, setMatureItems] = useState<MediaItem[]>([]);
  const [loadingMature, setLoadingMature] = useState(false);
  const [adultVerified, setAdultVerified] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('kora_adult_verified') === '1';
    } catch {
      return false;
    }
  });

  const [recommendations, setRecommendations] = useState<MediaItem[]>([]);
  const [favorites, setFavorites] = useState<FavoriteEntry[]>(() =>
    readLocalStorageList<FavoriteEntry>('kora_guest_favorites')
  );
  const [history, setHistory] = useState<WatchHistoryEntry[]>(() =>
    readLocalStorageList<WatchHistoryEntry>('kora_guest_history')
  );
  const [downloads, setDownloads] = useState<DownloadRecord[]>(() =>
    readLocalStorageList<DownloadRecord>('kora_downloads_history')
  );

  const [selectedMedia, setSelectedMedia] = useState<MediaItem | null>(null);
  const [offlinePlaybackId, setOfflinePlaybackId] = useState<string | null>(null);
  const [selectedManga, setSelectedManga] = useState<MangaItem | null>(null);
  const [discoveryAnime, setDiscoveryAnime] = useState<MediaItem[]>([]);
  const [animeDiscoveryGenre, setAnimeDiscoveryGenre] = useState<string>('Tous');
  const [animeDiscoveryPage, setAnimeDiscoveryPage] = useState<number>(1);
  const [animeDiscoveryHasMore, setAnimeDiscoveryHasMore] = useState<boolean>(true);
  const [loadingDiscoveryAnime, setLoadingDiscoveryAnime] = useState<boolean>(false);
  const [loadingMoreAnime, setLoadingMoreAnime] = useState<boolean>(false);
  const [autoOpenDownload, setAutoOpenDownload] = useState(false);
  const [playerState, setPlayerState] = useState<{
    media: MediaItem;
    sources: VideoSource[];
    subtitles: SubtitleTrack[];
    resumeSeconds: number;
  } | null>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const [authModal, setAuthModal] = useState<{ open: boolean; defaultTab: 'login' | 'register' | 'claim_admin' }>({
    open: false,
    defaultTab: 'login',
  });
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  const favoriteIds = useMemo(() => new Set(asArray<FavoriteEntry>(favorites).map((f) => f.mediaId)), [favorites]);

  useEffect(() => {
    const id = setInterval(() => {
      setSearchHintIdx((prev) => (prev + 1) % SEARCH_HINTS.length);
    }, 3600);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    void koraDownloadEngine.init().then(() => koraDownloadEngine.purgeExpiredOfflineDownloads());
    return koraDownloadEngine.subscribe((items) => setDownloads(items));
  }, []);

  const openMediaWatch = useCallback((item: MediaItem, openDownload = false) => {
    setOfflinePlaybackId(null);
    setAutoOpenDownload(openDownload);
    setSelectedMedia(item);
  }, []);

  const openOfflinePlayback = useCallback((rec: DownloadRecord) => {
    const asMedia: MediaItem = {
      id: rec.mediaId,
      externalId: rec.mediaId,
      sourceService: 'open_cinema',
      category: rec.category,
      title: rec.title,
      overview: '',
      poster: rec.poster,
      backdrop: rec.backdrop,
      year: '',
      rating: 0,
      genres: [],
      authorizedPlayback: true,
      authorizedDownload: true,
    };
    setAutoOpenDownload(false);
    setOfflinePlaybackId(rec.id);
    setSelectedMedia(asMedia);
  }, []);

  const recordDownload = useCallback((_record: DownloadRecord) => {
    setDownloads(koraDownloadEngine.getItems());
  }, []);

  const loadUserLibrary = useCallback(async (activeUser: UserProfile | null) => {
    if (!activeUser) {
      setFavorites(readLocalStorageList<FavoriteEntry>('kora_guest_favorites'));
      setHistory(readLocalStorageList<WatchHistoryEntry>('kora_guest_history'));
      return;
    }
    try {
      const [favRes, histRes, recRes] = await Promise.all([
        koraApi.getFavorites(),
        koraApi.getUserHistory(activeUser.id),
        koraApi.getRecommendations(activeUser.id),
      ]);
      setFavorites(asArray<FavoriteEntry>(favRes?.favorites));
      setHistory(asArray<WatchHistoryEntry>(histRes?.history));
      setRecommendations(asArray<MediaItem>(recRes?.items));
    } catch {
      // Ignore transient errors
    }
  }, []);

  const loadHomepage = useCallback(async () => {
    setLoadingHome(true);
    try {
      const [home, recs] = await Promise.all([
        koraApi.getHomepage(),
        koraApi.getRecommendations(user?.id ?? 'guest'),
      ]);
      setHomepage({
        hero: home?.hero,
        trending: asArray<MediaItem>(home?.trending),
        movies: asArray<MediaItem>(home?.movies),
        series: asArray<MediaItem>(home?.series),
        anime: asArray<MediaItem>(home?.anime),
        footballMatches: asArray<FootballMatch>(home?.footballMatches),
        footballNews: asArray<FootballNewsItem>(home?.footballNews),
        continueWatching: asArray<WatchHistoryEntry>(home?.continueWatching),
        tmdbConfigured: Boolean(home?.tmdbConfigured),
      });
      setRecommendations(asArray<MediaItem>(recs?.items));
      if (Array.isArray(home?.continueWatching) && home.continueWatching.length > 0) {
        setHistory(home.continueWatching);
      }
    } catch {
      // Keep graceful empty state
    } finally {
      setLoadingHome(false);
    }
  }, [user?.id]);

  const loadTvChannels = useCallback(async () => {
    setLoadingTvChannels(true);
    try {
      const res = await koraApi.getTvChannels();
      setTvChannels(asArray<TvChannelItem>(res?.channels));
    } catch {
      setTvChannels([]);
    } finally {
      setLoadingTvChannels(false);
    }
  }, []);

  useEffect(() => {
    void loadHomepage();
  }, [loadHomepage]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const loadAnimeDiscovery = useCallback(async (genre: string, page: number, append = false) => {
    if (append) {
      setLoadingMoreAnime(true);
    } else {
      setLoadingDiscoveryAnime(true);
    }
    try {
      const res = await koraApi.getDiscoveryCatalog('anime', '', page, genre, 36);
      const fetched = asArray<MediaItem>(res?.items);
      setAnimeDiscoveryHasMore(fetched.length >= 12);
      setDiscoveryAnime((prev) => {
        if (!append) return fetched;
        const seen = new Set(prev.map((m) => m.id));
        return [...prev, ...fetched.filter((m) => !seen.has(m.id))];
      });
    } catch {
      if (!append) setDiscoveryAnime([]);
      setAnimeDiscoveryHasMore(false);
    } finally {
      setLoadingDiscoveryAnime(false);
      setLoadingMoreAnime(false);
    }
  }, []);

  useEffect(() => {
    setGenreFilter('Tous');
    if (view === 'movies' || view === 'series' || view === 'anime') {
      setLoadingCategory(true);
      koraApi
        .getCategoryCatalog(view)
        .then((res) => setCategoryItems(asArray<MediaItem>(res?.items)))
        .catch(() => setCategoryItems([]))
        .finally(() => setLoadingCategory(false));
      if (view === 'anime') {
        setAnimeDiscoveryGenre('Tous');
        setAnimeDiscoveryPage(1);
        void loadAnimeDiscovery('Tous', 1);
      }
    } else if (view === 'football') {
      setLoadingFootball(true);
      koraApi
        .getFootballHub()
        .then((res) =>
          setFootballData({
            matches: asArray<FootballMatch>(res?.matches),
            news: asArray<FootballNewsItem>(res?.news),
            feeds: asArray<CustomFootballFeed>(res?.feeds),
            customEntries: asArray<CustomFootballEntry>(res?.customEntries),
          })
        )
        .catch(() => {})
        .finally(() => setLoadingFootball(false));
    } else if (view === 'adult') {
      setLoadingMature(true);
      koraApi
        .getMatureCatalog()
        .then((res) => setMatureItems(asArray<MediaItem>(res?.items)))
        .catch(() => setMatureItems([]))
        .finally(() => setLoadingMature(false));
    } else if (view === 'tv' && tvChannels.length === 0) {
      void loadTvChannels();
    }
  }, [view, tvChannels.length, loadTvChannels, loadAnimeDiscovery]);

  const allCatalogItems = useMemo(() => {
    const combined = [
      ...(homepage?.trending ?? []),
      ...(homepage?.movies ?? []),
      ...(homepage?.series ?? []),
      ...(homepage?.anime ?? []),
    ];
    const seen = new Set<string>();
    return combined.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }, [homepage]);

  const kidsItems = useMemo(() => {
    return allCatalogItems.filter((item) => {
      if (item.isMature) return false;
      const genresLower = (item.genres ?? []).map((g) => g.toLowerCase());
      const titleLower = item.title.toLowerCase();
      return (
        item.category === 'anime' ||
        genresLower.some((g) => g.includes('animation') || g.includes('aventure') || g.includes('comédie')) ||
        titleLower.includes('popeye') ||
        titleLower.includes('superman') ||
        titleLower.includes('gulliver') ||
        titleLower.includes('pepper')
      );
    });
  }, [allCatalogItems]);

  const homeFeaturedItems = useMemo(() => {
    const pool = allCatalogItems.filter((item) => !item.isMature);
    const featured = pool.filter((item) => item.isFeatured);
    return (featured.length > 0 ? featured : pool).slice(0, 6);
  }, [allCatalogItems]);

  const availableGenres = useMemo(() => {
    const set = new Set<string>(['Tous']);
    for (const item of asArray<MediaItem>(categoryItems)) {
      for (const g of asArray<string>(item?.genres)) set.add(g);
    }
    return Array.from(set).slice(0, 10);
  }, [categoryItems]);

  const filteredCategoryItems = useMemo(() => {
    const list = asArray<MediaItem>(categoryItems);
    if (genreFilter === 'Tous') return list;
    return list.filter((item) => asArray<string>(item?.genres).includes(genreFilter));
  }, [categoryItems, genreFilter]);

  const filteredHomeSeries = useMemo(() => {
    const pool = [...(homepage?.series ?? []), ...(homepage?.anime ?? [])];
    if (homeSeriesFilter === 'Tous') return pool.slice(0, 6);
    const q = homeSeriesFilter.toLowerCase();
    const matched = pool.filter(
      (item) =>
        (item.genres ?? []).some((g) => g.toLowerCase().includes(q)) ||
        (q === 'animés' && item.category === 'anime')
    );
    return (matched.length > 0 ? matched : pool).slice(0, 6);
  }, [homepage, homeSeriesFilter]);

  const toggleGuestFavorite = useCallback((item: MediaItem) => {
    setFavorites((prev) => {
      const exists = prev.some((f) => f.mediaId === item.id);
      const next = exists
        ? prev.filter((f) => f.mediaId !== item.id)
        : [
            {
              mediaId: item.id,
              mediaType: item.category,
              title: item.title,
              poster: item.poster,
              backdrop: item.backdrop,
              year: item.year,
              rating: item.rating,
              genres: item.genres,
              overview: item.overview,
              createdAt: new Date().toISOString(),
            },
            ...prev,
          ];
      try {
        localStorage.setItem('kora_guest_favorites', JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const activateGuestMode = useCallback(() => {
    setGuestMode(true);
    try {
      localStorage.setItem('kora_guest_mode', '1');
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleToggleFavorite = async (item: MediaItem) => {
    if (!user) {
      if (guestMode) {
        toggleGuestFavorite(item);
        return;
      }
      setPendingFavorite(item);
      setAuthModal({ open: true, defaultTab: 'login' });
      return;
    }
    const exists = favoriteIds.has(item.id);
    if (exists) {
      setFavorites((prev) => prev.filter((f) => f.mediaId !== item.id));
      await koraApi.removeFavorite(item.id).catch(() => {});
    } else {
      await koraApi
        .addFavorite({
          mediaId: item.id,
          mediaType: item.category,
          title: item.title,
          poster: item.poster,
          backdrop: item.backdrop,
          year: item.year,
          rating: item.rating,
          genres: item.genres,
          overview: item.overview,
        })
        .then(() => loadUserLibrary(user))
        .catch(() => {});
    }
  };

  const handleResumeHistory = (entry: WatchHistoryEntry) => {
    const item: MediaItem = {
      id: entry.mediaId,
      externalId: entry.mediaId,
      sourceService: 'open_cinema',
      category: entry.mediaType,
      title: entry.title,
      overview: '',
      poster: entry.poster,
      backdrop: entry.backdrop,
      year: '',
      rating: 0,
      genres: [],
      authorizedPlayback: true,
      authorizedDownload: true,
    };
    openMediaWatch(item, false);
  };

  const navigateTo = (nextView: ViewTab) => {
    setSelectedMedia(null);
    setOfflinePlaybackId(null);
    setAutoOpenDownload(false);
    setUserMenuOpen(false);
    setView(nextView);
  };

  const handleLogout = async () => {
    await koraApi.logout().catch(() => {});
    setMemoryAuthToken(null);
    setUser(null);
    setUserMenuOpen(false);
    if (guestMode) {
      setFavorites(readLocalStorageList<FavoriteEntry>('kora_guest_favorites'));
      setHistory(readLocalStorageList<WatchHistoryEntry>('kora_guest_history'));
    } else {
      setFavorites([]);
      setHistory([]);
    }
    if (view === 'admin') setView('home');
  };

  const resumeMap = useMemo(() => {
    const map = new Map<string, WatchHistoryEntry>();
    for (const h of history) map.set(h.mediaId, h);
    return map;
  }, [history]);

  const spotlightFeed = useMemo(() => {
    const combined = [
      ...(homepage?.anime ?? []).slice(0, 2),
      ...(homepage?.movies ?? []).slice(0, 2),
      ...(homepage?.series ?? []).slice(0, 2),
    ];
    const seen = new Set<string>();
    return combined
      .filter((item) => {
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      })
      .slice(0, 6);
  }, [homepage]);

  // Strict 3-zone desktop header: max 5 concise single-line links
  const desktopNavLinks: Array<{ id: ViewTab; label: string }> = [
    { id: 'home', label: 'Accueil' },
    { id: 'movies', label: 'Films' },
    { id: 'series', label: 'Séries' },
    { id: 'anime', label: 'Anime' },
    { id: 'manga', label: 'Manga' },
  ];

  // Non-sticky architectural universe switcher rendered inside <main>
  const secondaryTabs: Array<{ id: ViewTab; label: string }> = [
    { id: 'home', label: 'Tendance' },
    { id: 'football', label: 'Football' },
    { id: 'movies', label: 'Films' },
    { id: 'series', label: 'Séries' },
    { id: 'anime', label: 'Anime' },
    { id: 'manga', label: 'Manga' },
    { id: 'tv', label: 'Chaîne TV' },
    { id: 'shorts', label: 'TV courte' },
    { id: 'kids', label: 'Enfants' },
    { id: 'browser', label: 'Navigateur' },
    { id: 'adult', label: '18+' },
  ];

  return (
    <div className="min-h-screen bg-[#09090B] text-[#F4EFE6] pb-14 md:pb-0">
      {/* Top Navigation (Strict 3-Zone Desktop Contract & Ultra-Compact Mobile Top Bar <= 48px) */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#09090B]/95 backdrop-blur-md">
        {/* Desktop 3-Zone Top Bar */}
        <div className="mx-auto hidden h-16 max-w-7xl items-center justify-between gap-8 px-8 md:flex">
          {/* Zone 1: Architectural KORA Brand Mark */}
          <button
            type="button"
            onClick={() => navigateTo('home')}
            className="flex items-center gap-2.5 font-display text-xl font-extrabold tracking-tight text-[#F4EFE6] whitespace-nowrap shrink-0 focus-visible:outline-none"
          >
            <KoraLogo size={32} />
            <span>KORA</span>
          </button>

          {/* Zone 2: 5 concise single-line navigation links */}
          <nav className="flex items-center gap-7 text-sm font-medium" aria-label="Navigation principale">
            {desktopNavLinks.map((nav) => {
              const active = !selectedMedia && view === nav.id;
              return (
                <button
                  key={nav.id}
                  type="button"
                  onClick={() => navigateTo(nav.id)}
                  className={`relative py-1 transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'font-bold text-[#F4EFE6]' : 'text-zinc-400 hover:text-[#F4EFE6]'
                  }`}
                >
                  <span>{nav.label}</span>
                  {active && <span className="absolute inset-x-0 -bottom-[21px] h-0.5 bg-[#FF5533]" />}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Unified Search + Account CTA */}
          <div className="relative flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Rechercher"
              className="flex h-10 items-center gap-2.5 rounded-lg border border-white/12 bg-[#131214] px-3.5 text-xs font-medium text-zinc-300 transition-colors hover:border-[#FF5533]/60 hover:text-[#F4EFE6] whitespace-nowrap shrink-0"
            >
              <Search className="h-3.5 w-3.5 text-[#FF6F52]" aria-hidden="true" />
              <span className="max-w-[110px] truncate">{SEARCH_HINTS[searchHintIdx]}</span>
              <span className="font-mono-nums text-[10px] text-zinc-500">⌘K</span>
            </button>

            {user ? (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setUserMenuOpen((prev) => !prev)}
                  className="flex h-10 items-center gap-2 rounded-lg border border-white/12 bg-[#131214] px-3 text-xs font-medium text-[#F4EFE6] hover:border-[#FF5533]/60 whitespace-nowrap shrink-0"
                >
                  <span
                    className="flex h-6 w-6 items-center justify-center rounded-md text-[11px] font-bold text-[#09090B]"
                    style={{ backgroundColor: user.avatarColor || '#FF5533' }}
                  >
                    {user.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="max-w-[96px] truncate">{user.name}</span>
                </button>

                {userMenuOpen && (
                  <div className="absolute right-0 mt-2 w-56 rounded-xl border border-white/15 bg-[#131214] p-1.5 shadow-2xl">
                    <button
                      type="button"
                      onClick={() => navigateTo('library')}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-white/5"
                    >
                      <Bookmark className="h-3.5 w-3.5 text-[#FF6F52]" />
                      <span>Profil &amp; Bibliothèque</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateTo('downloads')}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-white/5"
                    >
                      <Download className="h-3.5 w-3.5 text-[#FF6F52]" />
                      <span>Téléchargements ({downloads.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateTo('browser')}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-white/5"
                    >
                      <Compass className="h-3.5 w-3.5 text-[#FF6F52]" />
                      <span>Navigateur &amp; Détecteur</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateTo('adult')}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-white/5"
                    >
                      <ShieldAlert className="h-3.5 w-3.5 text-[#F5A623]" />
                      <span>Espace 18+</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateTo('admin')}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-white/5"
                    >
                      <Settings className="h-3.5 w-3.5 text-[#FF6F52]" />
                      <span>Administration</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-red-400 hover:bg-white/5"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Déconnexion</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModal({ open: true, defaultTab: 'login' })}
                className="flex h-10 items-center gap-1.5 rounded-lg bg-[#FF5533] px-4 text-xs font-bold text-[#09090B] transition-colors hover:bg-[#FF6B4D] whitespace-nowrap shrink-0"
              >
                <User className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Connexion</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile Compact Header (strictly 48px h-12 to respect <= 15% mobile sticky cap) */}
        {!selectedMedia && (
          <div className="flex h-12 items-center gap-2 px-3 md:hidden">
            <button
              type="button"
              onClick={() => navigateTo('home')}
              aria-label="KORA Accueil"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
            >
              <KoraLogo size={30} />
            </button>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="flex h-9 flex-1 items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#131214] px-3 text-xs"
            >
              <span className="flex min-w-0 items-center gap-2 text-zinc-400">
                <Search className="h-3.5 w-3.5 shrink-0 text-[#FF6F52]" aria-hidden="true" />
                <span className="truncate">{SEARCH_HINTS[searchHintIdx]}</span>
              </span>
              <span className="shrink-0 font-semibold text-[#FF6F52]">Chercher</span>
            </button>

            <button
              type="button"
              onClick={() => navigateTo('downloads')}
              aria-label="Téléchargements"
              className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#131214] text-[#F4EFE6]"
            >
              <ArrowDownToLine className="h-4 w-4 text-[#FF6F52]" aria-hidden="true" />
              {downloads.length > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-md bg-[#FF5533] px-1 text-[9px] font-extrabold text-[#09090B] font-mono-nums">
                  {downloads.length > 9 ? '9+' : downloads.length}
                </span>
              )}
            </button>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main>
        {/* Non-sticky Universe / Category Rail inside <main> */}
        {!selectedMedia && (
          <div className="border-b border-white/[0.06] bg-[#0D0C0E]">
            <nav
              className="no-scrollbar mx-auto flex max-w-7xl items-center gap-1.5 overflow-x-auto px-4 py-2 sm:px-8"
              aria-label="Univers KORA"
            >
              {secondaryTabs.map((tab) => {
                const active = view === tab.id;
                return (
                  <button
                    key={`univ-${tab.id}`}
                    type="button"
                    onClick={() => navigateTo(tab.id)}
                    className={`min-h-[34px] shrink-0 rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-[#FF5533] font-bold text-[#09090B]'
                        : 'text-zinc-400 hover:bg-white/[0.04] hover:text-[#F4EFE6]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </nav>
          </div>
        )}

        {selectedMedia ? (
          <MediaWatchView
            initialMedia={selectedMedia}
            autoOpenDownload={autoOpenDownload}
            offlinePlaybackRecordId={offlinePlaybackId}
            user={user}
            favoriteIds={favoriteIds}
            resumeSeconds={resumeMap.get(selectedMedia.id)?.positionSeconds ?? 0}
            recommendations={
              asArray(recommendations).length > 0 ? asArray(recommendations) : asArray(homepage?.trending)
            }
            onBack={() => {
              setSelectedMedia(null);
              setOfflinePlaybackId(null);
              setAutoOpenDownload(false);
            }}
            onSelectMedia={(next) => openMediaWatch(next, false)}
            onToggleFavorite={handleToggleFavorite}
            onDownloadCompleted={recordDownload}
            onProgressSaved={(progress) => {
              if (user) {
                void loadUserLibrary(user);
              } else if (guestMode) {
                setHistory((prev) => {
                  const entry: WatchHistoryEntry = {
                    id: `guest-${progress.media.id}`,
                    userId: 'guest',
                    mediaId: progress.media.id,
                    mediaType: progress.media.category,
                    title: progress.media.title,
                    poster: progress.media.poster,
                    backdrop: progress.media.backdrop,
                    episodeLabel: progress.episodeLabel,
                    positionSeconds: progress.positionSeconds,
                    durationSeconds: progress.durationSeconds,
                    completed:
                      progress.durationSeconds > 0 && progress.positionSeconds >= progress.durationSeconds * 0.92,
                    updatedAt: new Date().toISOString(),
                  };
                  const next = [entry, ...prev.filter((h) => h.mediaId !== progress.media.id)].slice(0, 24);
                  try {
                    localStorage.setItem('kora_guest_history', JSON.stringify(next));
                  } catch {
                    // Ignore storage errors
                  }
                  return next;
                });
              }
            }}
          />
        ) : null}

        {/* HOME / TENDANCE FEED */}
        {!selectedMedia && view === 'home' && (
          <div className="pb-8">
            {loadingHome && homeFeaturedItems.length === 0 ? (
              <div className="mx-auto max-w-7xl px-4 pt-4 sm:px-8">
                <div className="h-[340px] animate-pulse rounded-2xl border border-white/10 bg-[#131214]" />
              </div>
            ) : (
              <FeaturedBannerCarousel
                items={homeFeaturedItems}
                onSelect={(m) => openMediaWatch(m, false)}
                onDownload={(m) => openMediaWatch(m, true)}
              />
            )}

            {/* Architectural Sources & Offline Banner */}
            <div className="mx-auto mt-4 max-w-7xl px-4 sm:px-8">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#131214] px-4 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Sparkles className="h-4 w-4 shrink-0 text-[#FF5533]" aria-hidden="true" />
                  <p className="truncate text-xs font-medium text-[#F4EFE6]">
                    KORA Direct · Lecture HD sans publicité · Hors connexion &amp; basculeur automatique actifs
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => navigateTo('browser')}
                    className="rounded-md border border-white/12 bg-[#1C1A1E] px-3 py-1.5 text-[11px] font-semibold text-zinc-200 hover:border-[#FF5533]/60 whitespace-nowrap"
                  >
                    Détecteur web
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateTo(user?.role === 'admin' ? 'admin' : 'library')}
                    className="rounded-md bg-[#F4EFE6] px-3 py-1.5 text-[11px] font-bold text-[#09090B] hover:opacity-90 whitespace-nowrap"
                  >
                    Sources
                  </button>
                </div>
              </div>
            </div>

            <div className="mx-auto max-w-7xl space-y-9 px-4 py-7 sm:px-8">
              {/* Continue Watching */}
              {(history?.length ?? 0) > 0 && (
                <section>
                  <div className="flex items-center justify-between gap-4">
                    <h2 className="font-display text-lg font-bold text-[#F4EFE6] sm:text-xl">
                      Reprendre la lecture
                    </h2>
                    <button
                      type="button"
                      onClick={() => navigateTo('library')}
                      className="flex items-center gap-0.5 text-xs font-medium text-zinc-400 hover:text-[#FF6F52]"
                    >
                      <span>Tous</span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="kora-scroll mt-3.5 flex gap-3 overflow-x-auto pb-2 sm:grid sm:grid-cols-2 sm:overflow-visible lg:grid-cols-4">
                    {history.slice(0, 4).map((h) => {
                      const pct =
                        h.durationSeconds > 0 ? Math.round((h.positionSeconds / h.durationSeconds) * 100) : 15;
                      const asMedia: MediaItem = {
                        id: h.mediaId,
                        externalId: h.mediaId,
                        sourceService: 'open_cinema',
                        category: h.mediaType,
                        title: h.title,
                        overview: '',
                        poster: h.poster,
                        backdrop: h.backdrop,
                        year: '',
                        rating: 0,
                        genres: [],
                        authorizedPlayback: true,
                        authorizedDownload: true,
                      };
                      return (
                        <div key={h.id} className="w-[240px] shrink-0 sm:w-auto">
                          <MediaPosterCard
                            item={asMedia}
                            variant="wide"
                            progressPercent={pct}
                            episodeLabel={`${Math.floor(h.positionSeconds / 60)}m · ${pct}%`}
                            onSelect={() => handleResumeHistory(h)}
                            onQuickPlay={() => handleResumeHistory(h)}
                          />
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Séries Tendance */}
              {(homepage?.series?.length ?? 0) > 0 && (
                <section>
                  <div className="flex items-center justify-between gap-4">
                    <h2 className="font-display text-lg font-bold text-[#F4EFE6] sm:text-xl">
                      Séries Tendance
                    </h2>
                    <button
                      type="button"
                      onClick={() => navigateTo('series')}
                      className="flex items-center gap-0.5 text-xs font-medium text-zinc-400 hover:text-[#FF6F52]"
                    >
                      <span>Tous</span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="no-scrollbar mt-3 flex items-center gap-1.5 overflow-x-auto pb-1">
                    {['Tous', 'Action', 'Science-Fiction', 'Animation', 'Thriller'].map((chip) => {
                      const active = homeSeriesFilter === chip;
                      return (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => setHomeSeriesFilter(chip)}
                          className={`min-h-[34px] shrink-0 rounded-md border px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                            active
                              ? 'border-[#FF5533] bg-[#FF5533] font-bold text-[#09090B]'
                              : 'border-white/10 bg-[#131214] text-zinc-300 hover:border-white/25 hover:text-[#F4EFE6]'
                          }`}
                        >
                          {chip}
                        </button>
                      );
                    })}
                  </div>

                  <div className="kora-scroll mt-3.5 flex gap-3 overflow-x-auto pb-2 sm:grid sm:grid-cols-3 sm:overflow-visible md:grid-cols-4 lg:grid-cols-6">
                    {filteredHomeSeries.map((item) => (
                      <div key={`hs-${item.id}`} className="w-[132px] shrink-0 sm:w-auto">
                        <MediaPosterCard
                          item={item}
                          isFavorite={favoriteIds.has(item.id)}
                          onSelect={(m) => openMediaWatch(m, false)}
                          onQuickPlay={(m) => openMediaWatch(m, false)}
                          onToggleFavorite={handleToggleFavorite}
                        />
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Animes Tendance */}
              {(homepage?.anime?.length ?? 0) > 0 && (
                <section>
                  <div className="flex items-center justify-between gap-4">
                    <h2 className="font-display text-lg font-bold text-[#F4EFE6] sm:text-xl">
                      Animes Tendance
                    </h2>
                    <button
                      type="button"
                      onClick={() => navigateTo('anime')}
                      className="flex items-center gap-0.5 text-xs font-medium text-zinc-400 hover:text-[#FF6F52]"
                    >
                      <span>Tous</span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="kora-scroll mt-3.5 flex gap-3 overflow-x-auto pb-2 sm:grid sm:grid-cols-3 sm:overflow-visible md:grid-cols-4 lg:grid-cols-6">
                    {(homepage?.anime ?? []).slice(0, 6).map((item) => (
                      <div key={`ha-${item.id}`} className="w-[132px] shrink-0 sm:w-auto">
                        <MediaPosterCard
                          item={item}
                          isFavorite={favoriteIds.has(item.id)}
                          onSelect={(m) => openMediaWatch(m, false)}
                          onQuickPlay={(m) => openMediaWatch(m, false)}
                          onToggleFavorite={handleToggleFavorite}
                        />
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* TV courte Preview Strip */}
              {allCatalogItems.length > 0 && (
                <section>
                  <div className="flex items-center justify-between gap-4">
                    <h2 className="font-display text-lg font-bold text-[#F4EFE6] sm:text-xl">
                      TV courte
                    </h2>
                    <button
                      type="button"
                      onClick={() => navigateTo('shorts')}
                      className="flex items-center gap-0.5 text-xs font-medium text-zinc-400 hover:text-[#FF6F52]"
                    >
                      <span>Tous</span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="kora-scroll mt-3.5 flex gap-3 overflow-x-auto pb-2 sm:grid sm:grid-cols-3 sm:overflow-visible md:grid-cols-4 lg:grid-cols-6">
                    {allCatalogItems
                      .filter((m) => (m.durationMinutes ?? 99) <= 35 || m.category === 'anime')
                      .slice(0, 6)
                      .map((item) => (
                        <button
                          key={`short-prev-${item.id}`}
                          type="button"
                          onClick={() => openMediaWatch(item, false)}
                          className="group relative w-[132px] shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#131214] text-left transition-colors hover:border-[#FF5533]/60 sm:w-auto"
                        >
                          <div className="relative aspect-[2/3] w-full overflow-hidden">
                            <ResilientImage
                              src={item.poster || item.backdrop}
                              alt={item.title}
                              fallbackTitle={item.title}
                              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/15" />
                            <span className="absolute bottom-2 left-2 flex h-8 w-8 items-center justify-center rounded-lg bg-[#FF5533] text-[#09090B] shadow-md">
                              <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                            </span>
                            <span className="absolute right-2 bottom-2.5 max-w-[65%] truncate text-[11px] font-semibold text-[#F4EFE6] font-mono-nums">
                              {item.durationMinutes ? `${item.durationMinutes} min` : 'Court'}
                            </span>
                          </div>
                        </button>
                      ))}
                  </div>
                </section>
              )}

              {/* Films Tendance */}
              {(homepage?.movies?.length ?? 0) > 0 && (
                <section>
                  <div className="flex items-center justify-between gap-4">
                    <h2 className="font-display text-lg font-bold text-[#F4EFE6] sm:text-xl">
                      Films &amp; Cinéma Direct
                    </h2>
                    <button
                      type="button"
                      onClick={() => navigateTo('movies')}
                      className="flex items-center gap-0.5 text-xs font-medium text-zinc-400 hover:text-[#FF6F52]"
                    >
                      <span>Tous</span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="kora-scroll mt-3.5 flex gap-3 overflow-x-auto pb-2 sm:grid sm:grid-cols-3 sm:overflow-visible md:grid-cols-4 lg:grid-cols-6">
                    {(homepage?.movies ?? []).slice(0, 6).map((item) => (
                      <div key={`hm-${item.id}`} className="w-[132px] shrink-0 sm:w-auto">
                        <MediaPosterCard
                          item={item}
                          isFavorite={favoriteIds.has(item.id)}
                          onSelect={(m) => openMediaWatch(m, false)}
                          onQuickPlay={(m) => openMediaWatch(m, false)}
                          onToggleFavorite={handleToggleFavorite}
                        />
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Featured Wide Spotlight Feed */}
              {spotlightFeed.length > 0 && (
                <section>
                  <div className="flex items-center justify-between gap-4">
                    <h2 className="font-display text-lg font-bold text-[#F4EFE6] sm:text-xl">
                      Lecture &amp; Téléchargement Direct
                    </h2>
                    <button
                      type="button"
                      onClick={() => void loadHomepage()}
                      className="flex items-center gap-1.5 text-xs font-semibold text-[#FF6F52] hover:opacity-85"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${loadingHome ? 'animate-spin' : ''}`} />
                      <span>Actualiser</span>
                    </button>
                  </div>
                  <div className="mt-3.5 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                    {spotlightFeed.map((item) => (
                      <MediaPosterCard
                        key={`spot-${item.id}`}
                        item={item}
                        variant="spotlight"
                        onSelect={(m) => openMediaWatch(m, false)}
                        onQuickPlay={(m) => openMediaWatch(m, false)}
                        onDownload={(m) => openMediaWatch(m, true)}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* Enfants & Famille Preview */}
              {kidsItems.length > 0 && (
                <section>
                  <div className="flex items-center justify-between gap-4">
                    <h2 className="font-display text-lg font-bold text-[#F4EFE6] sm:text-xl">
                      Animation en famille
                    </h2>
                    <button
                      type="button"
                      onClick={() => navigateTo('kids')}
                      className="flex items-center gap-0.5 text-xs font-medium text-zinc-400 hover:text-[#FF6F52]"
                    >
                      <span>Tous</span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="kora-scroll mt-3.5 flex gap-3 overflow-x-auto pb-2 sm:grid sm:grid-cols-3 sm:overflow-visible md:grid-cols-4 lg:grid-cols-6">
                    {kidsItems.slice(0, 6).map((item) => (
                      <div key={`hk-${item.id}`} className="w-[132px] shrink-0 sm:w-auto">
                        <MediaPosterCard
                          item={item}
                          isFavorite={favoriteIds.has(item.id)}
                          onSelect={(m) => openMediaWatch(m, false)}
                          onQuickPlay={(m) => openMediaWatch(m, false)}
                          onToggleFavorite={handleToggleFavorite}
                        />
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Football Matchday Preview */}
              {(homepage?.footballMatches?.length ?? 0) > 0 && (
                <section className="rounded-2xl border border-white/10 bg-[#131214] p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h2 className="font-display text-lg font-bold text-[#F4EFE6] sm:text-xl">
                        Football · Matchs &amp; Diffuseurs
                      </h2>
                      <p className="mt-1 text-xs text-zinc-400">
                        Calendriers en direct, flux personnalisés et diffuseurs officiels.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigateTo('football')}
                      className="min-h-[38px] rounded-lg bg-[#FF5533] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-[#FF6B4D] whitespace-nowrap"
                    >
                      Ouvrir Football
                    </button>
                  </div>

                  <div className="mt-4 grid gap-3 md:grid-cols-3">
                    {(homepage?.footballMatches ?? []).slice(0, 3).map((m) => (
                      <div
                        key={m.id}
                        className="flex flex-col justify-between rounded-xl border border-white/10 bg-[#09090B] p-4"
                      >
                        <div className="flex items-center justify-between text-xs text-zinc-400 font-mono-nums">
                          <span className="truncate font-semibold text-[#FF6F52]">{m.league}</span>
                          <span>{m.date}</span>
                        </div>
                        <div className="my-3 flex items-center justify-between gap-2 text-sm font-semibold text-[#F4EFE6]">
                          <span className="truncate">{m.homeTeam}</span>
                          <span className="shrink-0 font-mono-nums text-[#F5A623]">
                            {m.homeScore !== null && m.awayScore !== null ? `${m.homeScore} – ${m.awayScore}` : m.time}
                          </span>
                          <span className="truncate text-right">{m.awayTeam}</span>
                        </div>
                        <div className="text-xs text-zinc-400">
                          Diffuseurs : {(m.broadcasters ?? []).map((b) => b.name).join(' · ')}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Recommendations */}
              {(recommendations?.length ?? 0) > 0 && (
                <section>
                  <div className="flex items-center justify-between gap-4">
                    <h2 className="font-display text-lg font-bold text-[#F4EFE6] sm:text-xl">
                      Recommandations pour vous
                    </h2>
                    <button
                      type="button"
                      onClick={() => void loadHomepage()}
                      className="flex items-center gap-1.5 text-xs font-semibold text-[#FF6F52] hover:opacity-85"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${loadingHome ? 'animate-spin' : ''}`} />
                      <span>Mélanger</span>
                    </button>
                  </div>
                  <div className="mt-3.5 grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-6 md:gap-4">
                    {recommendations.slice(0, 6).map((item) => (
                      <MediaPosterCard
                        key={`rec-${item.id}`}
                        item={item}
                        isFavorite={favoriteIds.has(item.id)}
                        onSelect={(m) => openMediaWatch(m, false)}
                        onQuickPlay={(m) => openMediaWatch(m, false)}
                        onToggleFavorite={handleToggleFavorite}
                      />
                    ))}
                  </div>
                </section>
              )}
            </div>
          </div>
        )}

        {/* MOVIES / SERIES / ANIME CATEGORY TABS */}
        {!selectedMedia && (view === 'movies' || view === 'series' || view === 'anime') && (
          <div className="pb-8">
            {categoryItems.length > 0 && (
              <FeaturedBannerCarousel
                items={categoryItems.slice(0, 5)}
                onSelect={(m) => openMediaWatch(m, false)}
                onDownload={(m) => openMediaWatch(m, true)}
              />
            )}

            <section className="mx-auto max-w-7xl px-4 py-6 sm:px-8">
              <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-4">
                <div>
                  <h1 className="font-display text-xl font-bold text-[#F4EFE6] sm:text-3xl">
                    {view === 'movies' ? 'Films' : view === 'series' ? 'Séries TV' : 'Anime'}
                  </h1>
                  <p className="mt-1 text-xs text-zinc-400 sm:text-sm">
                    {view === 'movies'
                      ? 'Films complets VF & VOSTFR en lecture et téléchargement direct.'
                      : view === 'series'
                        ? 'Séries complètes multi-épisodes avec lecture et téléchargement direct.'
                        : 'Animés complets et films d’animation VF & VOSTFR.'}
                  </p>
                </div>
                <span className="text-xs text-zinc-400 font-mono-nums">{filteredCategoryItems.length} titre(s)</span>
              </div>

              {(availableGenres?.length ?? 0) > 1 && (
                <div className="no-scrollbar mt-4 flex items-center gap-1.5 overflow-x-auto pb-1">
                  {availableGenres.map((genre) => (
                    <button
                      key={genre}
                      type="button"
                      onClick={() => setGenreFilter(genre)}
                      className={`min-h-[36px] shrink-0 rounded-md border px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        genreFilter === genre
                          ? 'border-[#FF5533] bg-[#FF5533] text-[#09090B]'
                          : 'border-white/10 bg-[#131214] text-zinc-300 hover:border-white/25 hover:text-[#F4EFE6]'
                      }`}
                    >
                      {genre}
                    </button>
                  ))}
                </div>
              )}

              {loadingCategory ? (
                <div className="mt-6 grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
                  {Array.from({ length: 12 }).map((_, idx) => (
                    <div key={idx} className="aspect-[2/3] animate-pulse rounded-xl bg-[#131214]" />
                  ))}
                </div>
              ) : (
                <div className="mt-6 grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 md:gap-4">
                  {filteredCategoryItems.map((item) => (
                    <MediaPosterCard
                      key={item.id}
                      item={item}
                      isFavorite={favoriteIds.has(item.id)}
                      onSelect={(m) => openMediaWatch(m, false)}
                      onQuickPlay={(m) => openMediaWatch(m, false)}
                      onToggleFavorite={handleToggleFavorite}
                    />
                  ))}
                </div>
              )}

              {view === 'anime' && (discoveryAnime.length > 0 || loadingDiscoveryAnime) && (
                <div className="mt-10 border-t border-white/10 pt-7">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-lg font-bold text-[#F4EFE6] sm:text-xl">
                        Index Anime Connecté · AniList, Kitsu &amp; Jikan
                      </h2>
                      <p className="mt-0.5 text-xs text-zinc-400">
                        Fiches anime synchronisées en direct avec lecture &amp; téléchargement Internet Archive quand disponibles.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigateTo('manga')}
                      className="rounded-lg border border-[#FF5533]/50 bg-[#FF5533]/12 px-4 py-1.5 text-xs font-bold text-[#FF6F52] hover:bg-[#FF5533]/20 whitespace-nowrap"
                    >
                      Ouvrir Manga (MangaDex)
                    </button>
                  </div>

                  <div className="no-scrollbar mt-3 flex items-center gap-1.5 overflow-x-auto pb-1">
                    {['Tous', 'Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Sci-Fi', 'Horror'].map((g) => (
                      <button
                        key={`anm-gen-${g}`}
                        type="button"
                        onClick={() => {
                          setAnimeDiscoveryGenre(g);
                          setAnimeDiscoveryPage(1);
                          void loadAnimeDiscovery(g, 1);
                        }}
                        className={`min-h-[34px] shrink-0 rounded-md border px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                          animeDiscoveryGenre === g
                            ? 'border-[#FF5533] bg-[#FF5533] text-[#09090B]'
                            : 'border-white/10 bg-[#131214] text-zinc-300 hover:text-[#F4EFE6]'
                        }`}
                      >
                        {g}
                      </button>
                    ))}
                  </div>

                  {loadingDiscoveryAnime ? (
                    <div className="mt-4 grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 md:gap-4">
                      {Array.from({ length: 12 }).map((_, idx) => (
                        <div key={idx} className="aspect-[2/3] animate-pulse rounded-xl bg-[#131214]" />
                      ))}
                    </div>
                  ) : (
                    <div className="mt-4 grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 md:gap-4">
                      {discoveryAnime.map((item) => (
                        <MediaPosterCard
                          key={`disc-anm-${item.id}`}
                          item={item}
                          isFavorite={favoriteIds.has(item.id)}
                          onSelect={(m) => openMediaWatch(m, false)}
                          onQuickPlay={(m) => openMediaWatch(m, false)}
                          onToggleFavorite={handleToggleFavorite}
                        />
                      ))}
                    </div>
                  )}

                  {animeDiscoveryHasMore && !loadingDiscoveryAnime && (
                    <div className="mt-6 flex items-center justify-center">
                      <button
                        type="button"
                        disabled={loadingMoreAnime}
                        onClick={() => {
                          const next = animeDiscoveryPage + 1;
                          setAnimeDiscoveryPage(next);
                          void loadAnimeDiscovery(animeDiscoveryGenre, next, true);
                        }}
                        className="flex min-h-[40px] items-center gap-2 rounded-lg border border-[#FF5533]/50 bg-[#FF5533]/12 px-6 text-xs font-bold text-[#FF6F52] hover:bg-[#FF5533]/20 disabled:opacity-50"
                      >
                        <span>
                          {loadingMoreAnime
                            ? 'Chargement du catalogue...'
                            : `Charger plus d’animes (${discoveryAnime.length} affichés)`}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}

        {/* MANGA TAB */}
        {!selectedMedia && view === 'manga' && (
          <MangaHubView
            initialManga={selectedManga}
            onClearInitialManga={() => setSelectedManga(null)}
          />
        )}

        {/* KIDS / ENFANTS TAB */}
        {!selectedMedia && view === 'kids' && (
          <div className="pb-8">
            {kidsItems.length > 0 && (
              <FeaturedBannerCarousel
                items={kidsItems.slice(0, 5)}
                onSelect={(m) => openMediaWatch(m, false)}
                onDownload={(m) => openMediaWatch(m, true)}
              />
            )}

            <section className="mx-auto max-w-7xl space-y-8 px-4 py-6 sm:px-8">
              <div className="border-b border-white/10 pb-4">
                <h1 className="font-display text-xl font-bold text-[#F4EFE6] sm:text-3xl">
                  Enfants · Mondes Aventure
                </h1>
                <p className="mt-1 text-xs text-zinc-400 sm:text-sm">
                  Dessins animés classiques et films d’animation familiaux sans publicité.
                </p>
              </div>

              <div>
                <h2 className="font-display text-base font-bold text-[#F4EFE6] sm:text-lg">
                  Animation famille &amp; classiques
                </h2>
                <div className="mt-3.5 grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 md:gap-4">
                  {kidsItems.map((item) => (
                    <MediaPosterCard
                      key={`kid-${item.id}`}
                      item={item}
                      isFavorite={favoriteIds.has(item.id)}
                      onSelect={(m) => openMediaWatch(m, false)}
                      onQuickPlay={(m) => openMediaWatch(m, false)}
                      onToggleFavorite={handleToggleFavorite}
                    />
                  ))}
                </div>
              </div>
            </section>
          </div>
        )}

        {/* CHAÎNE TV TAB */}
        {!selectedMedia && view === 'tv' && (
          <LiveTvChannelsView
            channels={tvChannels}
            loading={loadingTvChannels}
            onRefresh={() => void loadTvChannels()}
          />
        )}

        {/* TV COURTE TAB */}
        {!selectedMedia && view === 'shorts' && (
          <ShortTvView
            items={allCatalogItems}
            onSelect={(m) => openMediaWatch(m, false)}
            onDownload={(m) => openMediaWatch(m, true)}
          />
        )}

        {/* FOOTBALL TAB */}
        {!selectedMedia && view === 'football' && (
          <FootballHub
            matches={footballData.matches}
            news={footballData.news}
            feeds={footballData.feeds}
            customEntries={footballData.customEntries}
            loading={loadingFootball}
            onAddFeed={async (name, feedUrl) => {
              const res = await koraApi.addFootballFeed({ name, feedUrl });
              setFootballData({
                matches: asArray<FootballMatch>(res?.matches),
                news: asArray<FootballNewsItem>(res?.news),
                feeds: asArray<CustomFootballFeed>(res?.feeds),
                customEntries: asArray<CustomFootballEntry>(res?.customEntries),
              });
            }}
            onDeleteFeed={async (id) => {
              const res = await koraApi.deleteFootballFeed(id);
              setFootballData({
                matches: asArray<FootballMatch>(res?.matches),
                news: asArray<FootballNewsItem>(res?.news),
                feeds: asArray<CustomFootballFeed>(res?.feeds),
                customEntries: asArray<CustomFootballEntry>(res?.customEntries),
              });
            }}
          />
        )}

        {/* 18+ MATURE CINEMA TAB */}
        {!selectedMedia && view === 'adult' && (
          <section className="mx-auto max-w-7xl px-4 py-8 sm:px-8">
            {!adultVerified ? (
              <div className="mx-auto max-w-xl rounded-2xl border border-[#FF5533]/35 bg-[#131214] p-8 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#FF5533]/40 bg-[#FF5533]/12 text-[#FF6F52]">
                  <ShieldAlert className="h-6 w-6" aria-hidden="true" />
                </div>
                <h1 className="mt-4 font-display text-2xl font-bold text-[#F4EFE6]">
                  Espace 18+ · Cinéma &amp; Animation Matures
                </h1>
                <p className="mt-2.5 text-sm leading-relaxed text-zinc-300">
                  Cette section regroupe des œuvres réservées à un public adulte averti (horreur, thriller, fantastique sombre et classiques passionnels du Domaine Public et Creative Commons), toutes lisibles et téléchargeables directement sur KORA.
                </p>
                <p className="mt-2 rounded-xl border border-white/10 bg-[#09090B] px-4 py-2.5 text-xs text-zinc-400">
                  Par respect des licences libres et de la sécurité, KORA n’héberge pas de pornographie explicite ni de contenus commerciaux protégés par droits d’auteur.
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setAdultVerified(true);
                      try {
                        sessionStorage.setItem('kora_adult_verified', '1');
                      } catch {
                        // Ignore storage errors
                      }
                    }}
                    className="min-h-[44px] rounded-lg bg-[#FF5533] px-6 py-2.5 text-xs font-bold text-[#09090B]"
                  >
                    J’ai 18 ans ou plus — Accéder
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateTo('home')}
                    className="min-h-[44px] rounded-lg border border-white/15 bg-white/5 px-5 py-2.5 text-xs font-medium text-zinc-300 hover:text-white"
                  >
                    Revenir à l’accueil
                  </button>
                </div>
              </div>
            ) : (
              <div>
                {matureItems.length > 0 && (
                  <div className="-mx-4 mb-6 sm:-mx-8">
                    <FeaturedBannerCarousel
                      items={matureItems.slice(0, 4)}
                      onSelect={(m) => openMediaWatch(m, false)}
                      onDownload={(m) => openMediaWatch(m, true)}
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-6">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#FF6F52]">
                      <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                      <span>Vérifié 18+ · Domaine Public &amp; CC-BY</span>
                    </div>
                    <h1 className="mt-1 font-display text-2xl font-bold text-[#F4EFE6] sm:text-3xl">
                      Espace 18+ (Cinéma Mature)
                    </h1>
                    <p className="mt-1 text-xs text-zinc-400 sm:text-sm">
                      Œuvres d’horreur, suspense et drames matures complets, disponibles en streaming et téléchargement direct KORA.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAdultVerified(false);
                      try {
                        sessionStorage.removeItem('kora_adult_verified');
                      } catch {
                        // Ignore storage errors
                      }
                    }}
                    className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#131214] px-3 py-1.5 text-xs font-medium text-zinc-300 hover:border-[#FF5533]"
                  >
                    <Lock className="h-3.5 w-3.5 text-[#FF6F52]" />
                    <span>Verrouiller 18+</span>
                  </button>
                </div>

                {loadingMature ? (
                  <div className="mt-6 grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5">
                    {Array.from({ length: 6 }).map((_, idx) => (
                      <div key={idx} className="aspect-[2/3] animate-pulse rounded-xl bg-[#131214]" />
                    ))}
                  </div>
                ) : (
                  <div className="mt-6 grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-5 md:gap-4">
                    {matureItems.map((item) => (
                      <MediaPosterCard
                        key={item.id}
                        item={item}
                        isFavorite={favoriteIds.has(item.id)}
                        onSelect={(m) => openMediaWatch(m, false)}
                        onQuickPlay={(m) => openMediaWatch(m, false)}
                        onToggleFavorite={handleToggleFavorite}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* TÉLÉCHARGEMENTS HUB */}
        {!selectedMedia && view === 'downloads' && (
          <DownloadsHubView
            downloads={downloads}
            availableCatalog={allCatalogItems}
            onOpenMedia={openMediaWatch}
            onPlayOffline={(rec) => openOfflinePlayback(rec)}
            onPauseDownload={(id) => void koraDownloadEngine.pauseOfflineDownload(id)}
            onResumeDownload={(id) => void koraDownloadEngine.resumeOfflineDownload(id).catch(() => {})}
            onExportDownload={(id) => void koraDownloadEngine.exportOfflineDownloadToDevice(id).catch(() => {})}
            onPurgeExpired={() => void koraDownloadEngine.purgeExpiredOfflineDownloads()}
            onRemoveDownload={(id) => void koraDownloadEngine.removeOfflineDownload(id)}
            onClearDownloads={() => void koraDownloadEngine.clearAllOfflineDownloads()}
          />
        )}

        {/* MOI / PROFILE & LIBRARY HUB */}
        {!selectedMedia && view === 'library' && (
          <ProfileHubView
            user={user}
            guestMode={guestMode}
            favorites={favorites}
            history={history}
            downloads={downloads}
            onRequireAuth={() => setAuthModal({ open: true, defaultTab: 'login' })}
            onContinueAsGuest={activateGuestMode}
            onLogout={() => void handleLogout()}
            onNavigate={(target) => navigateTo(target)}
            onSelectMedia={(m) => openMediaWatch(m, false)}
            onResumeMedia={handleResumeHistory}
            onRemoveHistory={async (mediaId) => {
              if (user) {
                await koraApi.removeHistoryItem(mediaId).catch(() => {});
              }
              setHistory((prev) => {
                const next = prev.filter((h) => h.mediaId !== mediaId);
                if (!user) {
                  try {
                    localStorage.setItem('kora_guest_history', JSON.stringify(next));
                  } catch {
                    // Ignore storage errors
                  }
                }
                return next;
              });
            }}
            onRemoveFavorite={async (mediaId) => {
              if (user) {
                await koraApi.removeFavorite(mediaId).catch(() => {});
              }
              setFavorites((prev) => {
                const next = prev.filter((f) => f.mediaId !== mediaId);
                if (!user) {
                  try {
                    localStorage.setItem('kora_guest_favorites', JSON.stringify(next));
                  } catch {
                    // Ignore storage errors
                  }
                }
                return next;
              });
            }}
          />
        )}

        {!selectedMedia && view === 'browser' && (
          <BrowserDetectorView
            user={user}
            onOpenDownloadsHub={() => navigateTo('downloads')}
          />
        )}

        {!selectedMedia && view === 'admin' && (
          <AdminConsole
            user={user}
            onRequireAdminAuth={() => setAuthModal({ open: true, defaultTab: 'claim_admin' })}
          />
        )}
      </main>

      {/* Quiet Architectural Footer */}
      <footer className="mt-14 border-t border-white/10 bg-[#09090B] py-8">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 text-xs text-zinc-500 sm:px-8">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#FF5533]" aria-hidden="true" />
            <span>KORA · Streaming &amp; téléchargement direct vérifiés</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <button type="button" onClick={() => navigateTo('tv')} className="hover:text-[#F4EFE6]">
              Chaîne TV
            </button>
            <button type="button" onClick={() => navigateTo('shorts')} className="hover:text-[#F4EFE6]">
              TV courte
            </button>
            <button type="button" onClick={() => navigateTo('browser')} className="hover:text-[#F4EFE6]">
              Navigateur &amp; Détecteur
            </button>
            <button type="button" onClick={() => navigateTo('adult')} className="hover:text-[#F4EFE6]">
              Espace 18+
            </button>
            <button type="button" onClick={() => navigateTo('downloads')} className="hover:text-[#F4EFE6]">
              Téléchargements
            </button>
            <button type="button" onClick={() => navigateTo('admin')} className="hover:text-[#F4EFE6]">
              Administration
            </button>
          </div>
        </div>
      </footer>

      {/* Mobile Bottom Navigation (compact 52px h-[52px]) */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 grid h-[52px] grid-cols-4 items-center border-t border-white/10 bg-[#09090B]/95 backdrop-blur-md md:hidden"
        aria-label="Navigation mobile"
      >
        {[
          { id: 'home', label: 'Accueil', icon: Home },
          { id: 'shorts', label: 'TV courte', icon: Film },
          { id: 'downloads', label: 'Téléchargements', icon: Download },
          { id: 'library', label: 'Moi', icon: User },
        ].map((item) => {
          const Icon = item.icon;
          const active = !selectedMedia && view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateTo(item.id as ViewTab)}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-medium ${
                active ? 'font-bold text-[#FF5533]' : 'text-zinc-400'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span className="max-w-full truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Modals & Overlays */}
      {playerState && (
        <VideoPlayerModal
          media={playerState.media}
          sources={playerState.sources}
          subtitles={playerState.subtitles}
          initialPositionSeconds={playerState.resumeSeconds}
          isAuthenticated={Boolean(user)}
          onClose={() => setPlayerState(null)}
          onProgressSaved={(progress) => {
            if (user) {
              void loadUserLibrary(user);
            } else if (guestMode) {
              setHistory((prev) => {
                const entry: WatchHistoryEntry = {
                  id: `guest-${progress.media.id}`,
                  userId: 'guest',
                  mediaId: progress.media.id,
                  mediaType: progress.media.category,
                  title: progress.media.title,
                  poster: progress.media.poster,
                  backdrop: progress.media.backdrop,
                  episodeLabel: progress.episodeLabel,
                  positionSeconds: progress.positionSeconds,
                  durationSeconds: progress.durationSeconds,
                  completed:
                    progress.durationSeconds > 0 && progress.positionSeconds >= progress.durationSeconds * 0.92,
                  updatedAt: new Date().toISOString(),
                };
                const next = [entry, ...prev.filter((h) => h.mediaId !== progress.media.id)].slice(0, 24);
                try {
                  localStorage.setItem('kora_guest_history', JSON.stringify(next));
                } catch {
                  // Ignore storage errors
                }
                return next;
              });
            }
          }}
        />
      )}

      {searchOpen && (
        <SearchOverlay
          favoriteIds={favoriteIds}
          onClose={() => setSearchOpen(false)}
          onSelectMedia={(m) => openMediaWatch(m, false)}
          onSelectManga={(manga) => {
            setSelectedMedia(null);
            setSelectedManga(manga);
            setView('manga');
          }}
          onToggleFavorite={handleToggleFavorite}
        />
      )}

      {authModal.open && (
        <AuthModal
          defaultTab={authModal.defaultTab}
          onClose={() => {
            setPendingFavorite(null);
            setAuthModal({ open: false, defaultTab: 'login' });
          }}
          onContinueWithoutAccount={() => {
            activateGuestMode();
            if (pendingFavorite) {
              toggleGuestFavorite(pendingFavorite);
              setPendingFavorite(null);
            }
          }}
          onAuthenticated={(loggedUser) => {
            setGuestMode(false);
            setPendingFavorite(null);
            setUser(loggedUser);
            void loadUserLibrary(loggedUser);
          }}
        />
      )}
    </div>
  );
}
