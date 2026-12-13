import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  HardDrive,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  Wifi,
} from 'lucide-react';
import { useState } from 'react';
import {
  getWifiOnlyMode,
  koraDownloadEngine,
  MAX_CONCURRENT_DOWNLOADS,
  setWifiOnlyMode,
} from '../lib/downloadEngine';
import type { DownloadRecord, MediaItem } from '../types/kora';
import { MediaPosterCard } from './MediaPosterCard';
import { ResilientImage } from './ResilientImage';

interface DownloadsHubViewProps {
  downloads: DownloadRecord[];
  availableCatalog: MediaItem[];
  onOpenMedia: (item: MediaItem, openDownload?: boolean) => void;
  onPlayOffline: (record: DownloadRecord) => void;
  onPauseDownload: (id: string) => void;
  onResumeDownload: (id: string) => void;
  onExportDownload: (id: string) => void;
  onPurgeExpired: () => void;
  onRemoveDownload: (id: string) => void;
  onClearDownloads: () => void;
}

function formatExpiryCountdown(expiresAt?: string): string | null {
  if (!expiresAt) return null;
  const diffMs = Date.parse(expiresAt) - Date.now();
  if (!Number.isFinite(diffMs)) return null;
  if (diffMs <= 0) return 'Licence expirée';
  const days = Math.floor(diffMs / (24 * 60 * 60 * 1000));
  if (days >= 1) return `Expire dans ${days} j`;
  const hours = Math.max(1, Math.floor(diffMs / (60 * 60 * 1000)));
  return `Expire dans ${hours} h`;
}

export function DownloadsHubView({
  downloads,
  availableCatalog,
  onOpenMedia,
  onPlayOffline,
  onPauseDownload,
  onResumeDownload,
  onExportDownload,
  onPurgeExpired,
  onRemoveDownload,
  onClearDownloads,
}: DownloadsHubViewProps) {
  const [wifiOnly, setWifiOnly] = useState<boolean>(() => getWifiOnlyMode());
  const stats = koraDownloadEngine.getOfflineStorageStats();

  return (
    <section className="mx-auto max-w-7xl space-y-8 px-4 py-6 sm:px-8 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h1 className="font-display text-xl font-bold text-[#F4EFE6] sm:text-2xl">Téléchargements KORA</h1>
          <p className="mt-1 text-xs text-zinc-400">
            Moteurs HTTP, HLS &amp; DASH (blocs 4 Mo, max {MAX_CONCURRENT_DOWNLOADS} tâches simultanées), reprise après coupure et export direct.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const next = !wifiOnly;
              setWifiOnly(next);
              setWifiOnlyMode(next);
            }}
            className={`flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              wifiOnly
                ? 'border-[#FF5533]/50 bg-[#FF5533]/15 text-[#FF6F52]'
                : 'border-white/10 bg-[#131214] text-zinc-300'
            }`}
          >
            <Wifi className="h-3.5 w-3.5" />
            <span>Wi-Fi uniquement {wifiOnly ? 'ON' : 'OFF'}</span>
          </button>

          {downloads.some((d) => d.licenseExpiresAt) && (
            <button
              type="button"
              onClick={onPurgeExpired}
              className="min-h-[38px] shrink-0 rounded-lg border border-white/10 bg-[#131214] px-3.5 py-1.5 text-xs font-medium text-zinc-300 hover:border-[#FF5533] hover:text-[#F4EFE6] whitespace-nowrap"
            >
              Purger expirés
            </button>
          )}

          {downloads.length > 0 && (
            <button
              type="button"
              onClick={onClearDownloads}
              className="min-h-[38px] shrink-0 rounded-lg border border-white/10 bg-[#131214] px-4 py-1.5 text-xs font-medium text-zinc-300 hover:border-red-400/50 hover:text-red-300 whitespace-nowrap"
            >
              Vider la liste
            </button>
          )}
        </div>
      </div>

      {/* Offline Engine Storage Summary */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-xl border border-white/10 bg-[#131214] p-3.5">
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
            <HardDrive className="h-3.5 w-3.5 text-[#FF6F52]" />
            <span>Stockage KORA</span>
          </div>
          <p className="mt-1 font-mono-nums text-base font-bold text-[#F4EFE6] sm:text-lg">
            {stats.totalMb} Mo
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#131214] p-3.5">
          <div className="text-[11px] text-zinc-400">Hors connexion prêts</div>
          <p className="mt-1 font-mono-nums text-base font-bold text-emerald-400 sm:text-lg">
            {stats.completedItems}
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#131214] p-3.5">
          <div className="text-[11px] text-zinc-400">En cours / pause</div>
          <p className="mt-1 font-mono-nums text-base font-bold text-[#F5A623] sm:text-lg">
            {stats.activeItems}{' '}
            <span className="text-xs font-normal text-zinc-400">
              ({stats.runningTasks}/{MAX_CONCURRENT_DOWNLOADS} actifs)
            </span>
          </p>
        </div>
      </div>

      {downloads.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#131214] p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#FF5533]/15 text-[#FF6F52]">
            <Download className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mt-3 font-display text-base font-bold text-[#F4EFE6]">Aucun téléchargement enregistré</h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-zinc-400">
            Choisissez un film, une série ou un anime ci-dessous pour le sauvegarder hors connexion ou l’exporter en MP4 sur votre appareil.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {downloads.map((rec) => {
            const status = rec.status ?? 'completed';
            const percent =
              rec.totalBytes && rec.totalBytes > 0 && rec.receivedBytes !== undefined
                ? Math.min(100, Math.round((rec.receivedBytes / rec.totalBytes) * 100))
                : status === 'completed'
                  ? 100
                  : 0;
            const expiryText = formatExpiryCountdown(rec.licenseExpiresAt);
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

            return (
              <div
                key={rec.id}
                className="flex flex-col gap-3 rounded-xl border border-white/10 bg-[#131214] p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <button
                  type="button"
                  onClick={() => (status === 'completed' ? onPlayOffline(rec) : onOpenMedia(asMedia, false))}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <div className="h-16 w-12 shrink-0 overflow-hidden rounded-lg bg-[#09090B]">
                    <ResilientImage
                      src={rec.poster || rec.backdrop}
                      alt={rec.title}
                      fallbackTitle={rec.title}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {status === 'completed' ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
                      ) : status === 'error' ? (
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden="true" />
                      ) : (
                        <Clock className="h-3.5 w-3.5 shrink-0 text-[#F5A623]" aria-hidden="true" />
                      )}
                      <p className="truncate font-display text-sm font-semibold text-[#F4EFE6]">{rec.title}</p>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-zinc-400 font-mono-nums">
                      {rec.episodeLabel} · {rec.quality.toUpperCase()} · {rec.audioVersion}
                      {rec.sizeMb ? ` · ${rec.sizeMb} Mo` : ''}
                      {rec.totalBytes ? ` / ${(rec.totalBytes / (1024 * 1024)).toFixed(1)} Mo` : ''}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] font-mono-nums">
                      <span
                        className={
                          status === 'completed'
                            ? 'text-emerald-400'
                            : status === 'error'
                              ? 'text-red-400'
                              : 'text-[#F5A623]'
                        }
                      >
                        {status === 'completed'
                          ? 'Hors connexion prêt'
                          : status === 'downloading'
                            ? `Téléchargement ${percent}%`
                            : status === 'paused'
                              ? `En pause · ${percent}%`
                              : rec.errorMessage || 'Interrompu'}
                      </span>
                      {expiryText && <span className="text-zinc-500">· {expiryText}</span>}
                    </div>
                    {(status === 'downloading' || status === 'paused') && (
                      <div className="mt-1.5 h-1 w-full max-w-xs overflow-hidden rounded-full bg-black/40">
                        <div className="h-full bg-[#FF5533] transition-all" style={{ width: `${percent}%` }} />
                      </div>
                    )}
                  </div>
                </button>

                <div className="flex shrink-0 items-center justify-end gap-1.5">
                  {status === 'downloading' && (
                    <button
                      type="button"
                      onClick={() => onPauseDownload(rec.id)}
                      aria-label={`Mettre en pause ${rec.title}`}
                      className="flex h-9 items-center gap-1 rounded-lg border border-[#F5A623]/40 bg-[#F5A623]/15 px-3 text-xs font-semibold text-[#F5A623]"
                    >
                      <Pause className="h-3.5 w-3.5" />
                      <span>Pause</span>
                    </button>
                  )}

                  {(status === 'paused' || status === 'error') && (
                    <button
                      type="button"
                      onClick={() => onResumeDownload(rec.id)}
                      aria-label={`Reprendre ${rec.title}`}
                      className="flex h-9 items-center gap-1 rounded-lg bg-[#FF5533] px-3 text-xs font-bold text-[#09090B] hover:bg-[#FF6B4D]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Reprendre</span>
                    </button>
                  )}

                  {status === 'completed' && (
                    <>
                      <button
                        type="button"
                        onClick={() => onPlayOffline(rec)}
                        aria-label={`Lire hors connexion ${rec.title}`}
                        className="flex h-9 items-center gap-1 rounded-lg bg-[#FF5533] px-3 text-xs font-bold text-[#09090B] hover:bg-[#FF6B4D]"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        <span>Lire</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onExportDownload(rec.id)}
                        aria-label={`Exporter MP4 ${rec.title}`}
                        title="Exporter MP4 vers l’appareil"
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-[#09090B] text-zinc-200 hover:border-[#FF5533] hover:text-[#FF6F52]"
                      >
                        <Download className="h-4 w-4" />
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => onRemoveDownload(rec.id)}
                    aria-label={`Retirer ${rec.title}`}
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Ready-to-download direct catalog */}
      <div>
        <h2 className="font-display text-base font-bold text-[#F4EFE6] sm:text-lg">
          Disponibles en téléchargement direct
        </h2>
        <div className="mt-3.5 grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 md:gap-4">
          {availableCatalog.slice(0, 12).map((item) => (
            <MediaPosterCard
              key={`dl-ready-${item.id}`}
              item={item}
              onSelect={(m) => onOpenMedia(m, true)}
              onQuickPlay={(m) => onOpenMedia(m, false)}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
