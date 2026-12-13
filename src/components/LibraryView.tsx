import { Bookmark, Clock, Play, Trash2 } from 'lucide-react';
import type { FavoriteEntry, MediaItem, UserProfile, WatchHistoryEntry } from '../types/kora';
import { MediaPosterCard } from './MediaPosterCard';

interface LibraryViewProps {
  user: UserProfile | null;
  guestMode: boolean;
  favorites: FavoriteEntry[];
  history: WatchHistoryEntry[];
  onRequireAuth: () => void;
  onContinueAsGuest: () => void;
  onSelectMedia: (item: MediaItem) => void;
  onResumeMedia: (entry: WatchHistoryEntry) => void;
  onRemoveHistory: (mediaId: string) => void;
  onRemoveFavorite: (mediaId: string) => void;
}

export function LibraryView({
  user,
  guestMode,
  favorites,
  history,
  onRequireAuth,
  onContinueAsGuest,
  onSelectMedia,
  onResumeMedia,
  onRemoveHistory,
  onRemoveFavorite,
}: LibraryViewProps) {
  if (!user && !guestMode) {
    return (
      <section className="mx-auto max-w-3xl px-4 py-16 text-center sm:px-8">
        <div className="rounded-2xl border border-white/10 bg-[#131214] p-8 sm:p-12">
          <Bookmark className="mx-auto h-10 w-10 text-[#FF6F52]" aria-hidden="true" />
          <h1 className="mt-4 font-display text-2xl font-bold text-[#F4EFE6]">
            Votre bibliothèque personnelle KORA
          </h1>
          <p className="mt-2 text-sm text-zinc-400">
            Connectez-vous pour synchroniser vos favoris et votre historique sur le serveur, ou continuez sans compte pour enregistrer votre bibliothèque localement.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onRequireAuth}
              className="rounded-lg bg-[#FF5533] px-6 py-2.5 text-sm font-bold text-[#09090B] hover:bg-[#FF6B4D] whitespace-nowrap"
            >
              Se connecter ou créer un compte
            </button>
            <button
              type="button"
              onClick={onContinueAsGuest}
              className="rounded-lg border border-white/15 bg-[#1C1A1E] px-6 py-2.5 text-sm font-medium text-zinc-200 transition-colors hover:border-[#FF5533]/50 hover:text-[#F4EFE6] whitespace-nowrap"
            >
              Continuer sans compte
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-7xl space-y-12 px-4 py-8 sm:px-8">
      {!user && guestMode && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#131214] px-5 py-3.5 text-xs">
          <p className="text-zinc-300">
            Mode sans compte actif · Vos favoris et votre reprise de lecture sont conservés localement sur cet appareil.
          </p>
          <button
            type="button"
            onClick={onRequireAuth}
            className="rounded-lg border border-[#FF5533]/40 bg-[#FF5533]/10 px-4 py-1.5 font-semibold text-[#FF6F52] hover:bg-[#FF5533]/20 whitespace-nowrap"
          >
            Se connecter
          </button>
        </div>
      )}

      {/* Watch History & Resume Playback */}
      <div>
        <div className="flex items-center gap-2.5">
          <Clock className="h-5 w-5 text-[#FF6F52]" aria-hidden="true" />
          <h1 className="font-display text-2xl font-bold text-[#F4EFE6]">Historique &amp; Reprise de lecture</h1>
        </div>

        {history.length === 0 ? (
          <div className="mt-4 rounded-xl border border-white/10 bg-[#131214] p-8 text-center text-sm text-zinc-400">
            Aucun visionnage enregistré pour le moment. Lancez un film ou une bande-annonce pour activer la reprise automatique.
          </div>
        ) : (
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {history.map((entry) => {
              const pct =
                entry.durationSeconds > 0
                  ? Math.round((entry.positionSeconds / entry.durationSeconds) * 100)
                  : 15;
              return (
                <div
                  key={entry.id}
                  className="group relative overflow-hidden rounded-xl border border-white/10 bg-[#131214]"
                >
                  <button
                    type="button"
                    onClick={() => onResumeMedia(entry)}
                    className="block w-full text-left focus-visible:outline-none"
                  >
                    <div className="relative aspect-video w-full overflow-hidden bg-black">
                      <img
                        src={entry.backdrop || entry.poster}
                        alt={entry.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                      />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100">
                        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#FF5533] text-[#09090B]">
                          <Play className="ml-0.5 h-5 w-5 fill-current" />
                        </span>
                      </div>
                      <div className="absolute inset-x-0 bottom-0 h-1 bg-white/15">
                        <div
                          className="h-full bg-[#FF5533]"
                          style={{ width: `${Math.min(100, Math.max(5, pct))}%` }}
                        />
                      </div>
                    </div>
                  </button>
                  <div className="flex items-center justify-between gap-2 p-3.5">
                    <div className="min-w-0">
                      <p className="truncate font-display text-sm font-semibold text-[#F4EFE6]">{entry.title}</p>
                      <p className="mt-0.5 text-xs text-zinc-400 font-mono-nums">
                        {Math.floor(entry.positionSeconds / 60)}m {entry.positionSeconds % 60}s · {pct}%
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveHistory(entry.mediaId)}
                      aria-label={`Supprimer ${entry.title} de l’historique`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Favorites */}
      <div className="border-t border-white/10 pt-10">
        <div className="flex items-center gap-2.5">
          <Bookmark className="h-5 w-5 text-[#FF6F52]" aria-hidden="true" />
          <h2 className="font-display text-2xl font-bold text-[#F4EFE6]">Favoris ({favorites.length})</h2>
        </div>

        {favorites.length === 0 ? (
          <div className="mt-4 rounded-xl border border-white/10 bg-[#131214] p-8 text-center text-sm text-zinc-400">
            Ajoutez des films, séries ou animés à vos favoris pour les retrouver instantanément ici.
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {favorites.map((fav) => {
              const asMedia: MediaItem = {
                id: fav.mediaId,
                externalId: fav.mediaId,
                sourceService: 'open_cinema',
                category: fav.mediaType,
                title: fav.title,
                overview: fav.overview,
                poster: fav.poster,
                backdrop: fav.backdrop,
                year: fav.year,
                rating: fav.rating,
                genres: fav.genres,
                authorizedPlayback: true,
                authorizedDownload: false,
              };
              return (
                <MediaPosterCard
                  key={fav.mediaId}
                  item={asMedia}
                  isFavorite
                  onSelect={onSelectMedia}
                  onToggleFavorite={() => onRemoveFavorite(fav.mediaId)}
                />
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
