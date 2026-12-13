import {
  Bookmark,
  Captions,
  ChevronRight,
  Clock,
  Cloud,
  Compass,
  Download,
  Film,
  LogOut,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Tv,
  User,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { koraApi } from '../lib/api';
import type {
  BrowserBookmarkEntry,
  CloudSyncState,
  DownloadRecord,
  FavoriteEntry,
  MediaItem,
  UserProfile,
  WatchHistoryEntry,
} from '../types/kora';
import { LibraryView } from './LibraryView';

interface ProfileHubViewProps {
  user: UserProfile | null;
  guestMode: boolean;
  favorites: FavoriteEntry[];
  history: WatchHistoryEntry[];
  downloads: DownloadRecord[];
  onRequireAuth: () => void;
  onContinueAsGuest: () => void;
  onLogout: () => void;
  onNavigate: (target: 'downloads' | 'adult' | 'admin' | 'tv' | 'browser') => void;
  onSelectMedia: (item: MediaItem) => void;
  onResumeMedia: (entry: WatchHistoryEntry) => void;
  onRemoveHistory: (mediaId: string) => void;
  onRemoveFavorite: (mediaId: string) => void;
}

export function ProfileHubView({
  user,
  guestMode,
  favorites,
  history,
  downloads,
  onRequireAuth,
  onContinueAsGuest,
  onLogout,
  onNavigate,
  onSelectMedia,
  onResumeMedia,
  onRemoveHistory,
  onRemoveFavorite,
}: ProfileHubViewProps) {
  const [cloudState, setCloudState] = useState<CloudSyncState | null>(null);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [cloudNotice, setCloudNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      setCloudState(null);
      return;
    }
    void koraApi
      .getCloudLibrary()
      .then((res) => setCloudState(res))
      .catch(() => {});
  }, [user]);

  const handleSyncCloud = async () => {
    if (!user) {
      onRequireAuth();
      return;
    }
    setSyncingCloud(true);
    setCloudNotice(null);
    try {
      let localBookmarks: BrowserBookmarkEntry[] = [];
      try {
        const raw = localStorage.getItem('kora_browser_bookmarks');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) localBookmarks = parsed as BrowserBookmarkEntry[];
        }
      } catch {
        localBookmarks = [];
      }

      const synced = await koraApi.syncCloudLibrary({
        bookmarks: localBookmarks.map((b) => ({ title: b.title, url: b.url })),
        downloads: downloads.map((d) => ({
          mediaId: d.mediaId,
          title: d.title,
          category: d.category,
          episodeLabel: d.episodeLabel,
          quality: d.quality,
          sizeMb: d.sizeMb,
        })),
      });
      setCloudState(synced);
      setCloudNotice('Bibliothèque, signets et téléchargements synchronisés sur KORA Cloud.');
    } catch (err) {
      setCloudNotice(err instanceof Error ? err.message : 'Échec de synchronisation Cloud.');
    } finally {
      setSyncingCloud(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-8 sm:py-8">
      {/* User Card matching frame 00:52 */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-[#16181F] p-5">
        <div className="flex min-w-0 items-center gap-3.5">
          {user ? (
            <div
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-xl font-extrabold text-[#090A0D]"
              style={{ backgroundColor: user.avatarColor || '#14E3A2' }}
            >
              {user.name.slice(0, 1).toUpperCase()}
            </div>
          ) : (
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-white/15 bg-[#1E2028] text-zinc-300">
              <User className="h-6 w-6" aria-hidden="true" />
            </div>
          )}

          <div className="min-w-0">
            <h1 className="truncate text-lg font-bold text-white">
              {user ? user.name : guestMode ? 'Mode Invité KORA' : 'Bienvenue sur KORA'}
            </h1>
            <p className="mt-0.5 truncate text-xs text-zinc-400 font-mono-nums">
              {user
                ? `${user.email} · ${user.role === 'admin' ? 'Administrateur' : 'Membre'}`
                : 'Lecture directe & téléchargements locaux sans redirection'}
            </p>
          </div>
        </div>

        {user ? (
          <button
            type="button"
            onClick={onLogout}
            className="flex min-h-[40px] items-center gap-1.5 rounded-full border border-white/15 bg-[#1E2028] px-4 py-2 text-xs font-semibold text-zinc-200 hover:border-red-400/50 hover:text-red-300"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Déconnexion</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onRequireAuth}
            className="min-h-[42px] rounded-full bg-[#14E3A2] px-5 py-2 text-xs font-bold text-[#090A0D] hover:opacity-95"
          >
            Se connecter / S’inscrire
          </button>
        )}
      </div>

      {/* 5-Icon KORA Capability Strip (warm gold framing, zero fake paywalls) */}
      <div className="rounded-2xl border border-[#E8C67B]/25 bg-gradient-to-r from-[#261E0E] via-[#342914] to-[#1A160D] p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 pb-3">
          <span className="text-xs font-bold text-[#FAF0D7] sm:text-sm">
            Expérience KORA Directe &amp; Ouverte
          </span>
          <span className="text-[11px] font-medium text-[#E8C67B]">100% inclus</span>
        </div>

        <div className="grid grid-cols-5 gap-2 text-center">
          {[
            { icon: ShieldCheck, label: 'Sans pub' },
            { icon: Film, label: 'HD / 1080p' },
            { icon: Download, label: 'Direct DL' },
            { icon: Tv, label: 'TV & Sports' },
            { icon: Captions, label: 'VF / VOSTFR' },
          ].map((feat) => {
            const Icon = feat.icon;
            return (
              <div key={feat.label} className="flex flex-col items-center gap-1.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#E8C67B]/35 bg-[#E8C67B]/10 text-[#F4D99A]">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </div>
                <span className="text-[10px] font-medium text-[#FAF0D7] sm:text-xs">{feat.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* KORA Cloud Synchronization (Module G) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#16181F] p-4 sm:p-5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#14E3A2]/30 bg-[#14E3A2]/10 text-[#14E3A2]">
            <Cloud className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-white">KORA Cloud · Sauvegarde &amp; Synchronisation</h2>
            <p className="mt-0.5 text-xs text-zinc-400 font-mono-nums">
              {user && cloudState
                ? `${cloudState.cloudItems.length} médias · ${cloudState.bookmarks.length} signets · ${cloudState.favoritesCount} favoris synchronisés`
                : 'Connectez votre compte pour synchroniser votre bibliothèque, signets et historique entre appareils.'}
            </p>
            {cloudNotice && <p className="mt-1 text-xs text-[#14E3A2]">{cloudNotice}</p>}
          </div>
        </div>

        <button
          type="button"
          disabled={syncingCloud}
          onClick={() => void handleSyncCloud()}
          className="flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-[#14E3A2] px-4 py-2 text-xs font-bold text-[#090A0D] disabled:opacity-50 whitespace-nowrap"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncingCloud ? 'animate-spin' : ''}`} />
          <span>{user ? (syncingCloud ? 'Synchronisation...' : 'Synchroniser') : 'Connecter pour synchroniser'}</span>
        </button>
      </div>

      {/* Clean Tappable Navigation Rows matching frame 00:52 */}
      <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#16181F] divide-y divide-white/10">
        <button
          type="button"
          onClick={() => onNavigate('browser')}
          className="flex min-h-[58px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-white/[0.03]"
        >
          <div className="flex items-center gap-3">
            <Compass className="h-5 w-5 text-[#14E3A2]" aria-hidden="true" />
            <span className="text-sm font-medium text-white">Navigateur &amp; Détecteur média</span>
          </div>
          <ChevronRight className="h-4 w-4 text-zinc-400" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('downloads')}
          className="flex min-h-[58px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-white/[0.03]"
        >
          <div className="flex items-center gap-3">
            <Download className="h-5 w-5 text-[#14E3A2]" aria-hidden="true" />
            <span className="text-sm font-medium text-white">Téléchargements directs</span>
          </div>
          <div className="flex items-center gap-2 text-xs text-zinc-400 font-mono-nums">
            <span>{downloads.length}</span>
            <ChevronRight className="h-4 w-4" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('tv')}
          className="flex min-h-[58px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-white/[0.03]"
        >
          <div className="flex items-center gap-3">
            <Tv className="h-5 w-5 text-[#14E3A2]" aria-hidden="true" />
            <span className="text-sm font-medium text-white">Chaînes TV francophones</span>
          </div>
          <ChevronRight className="h-4 w-4 text-zinc-400" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('adult')}
          className="flex min-h-[58px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-white/[0.03]"
        >
          <div className="flex items-center gap-3">
            <ShieldAlert className="h-5 w-5 text-[#E8C67B]" aria-hidden="true" />
            <span className="text-sm font-medium text-white">Espace 18+ (Cinéma mature)</span>
          </div>
          <ChevronRight className="h-4 w-4 text-zinc-400" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('admin')}
          className="flex min-h-[58px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-white/[0.03]"
        >
          <div className="flex items-center gap-3">
            <Settings className="h-5 w-5 text-[#14E3A2]" aria-hidden="true" />
            <span className="text-sm font-medium text-white">Sources &amp; Console Admin</span>
          </div>
          <ChevronRight className="h-4 w-4 text-zinc-400" />
        </button>
      </div>

      {/* Quick Counters Summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-white/10 bg-[#16181F] p-4">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <Clock className="h-4 w-4 text-[#14E3A2]" aria-hidden="true" />
            <span>Historique</span>
          </div>
          <p className="mt-1.5 text-xl font-bold text-white font-mono-nums">{history.length}</p>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#16181F] p-4">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <Bookmark className="h-4 w-4 text-[#14E3A2]" aria-hidden="true" />
            <span>Ma liste</span>
          </div>
          <p className="mt-1.5 text-xl font-bold text-white font-mono-nums">{favorites.length}</p>
        </div>
        <div className="col-span-2 rounded-xl border border-white/10 bg-[#16181F] p-4 sm:col-span-1">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <Download className="h-4 w-4 text-[#14E3A2]" aria-hidden="true" />
            <span>Téléchargements</span>
          </div>
          <p className="mt-1.5 text-xl font-bold text-white font-mono-nums">{downloads.length}</p>
        </div>
      </div>

      {/* Embedded Library (History + Favorites) */}
      <LibraryView
        user={user}
        guestMode={guestMode}
        favorites={favorites}
        history={history}
        onRequireAuth={onRequireAuth}
        onContinueAsGuest={onContinueAsGuest}
        onSelectMedia={onSelectMedia}
        onResumeMedia={onResumeMedia}
        onRemoveHistory={onRemoveHistory}
        onRemoveFavorite={onRemoveFavorite}
      />
    </div>
  );
}
