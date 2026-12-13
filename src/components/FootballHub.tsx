import Hls from 'hls.js';
import {
  Bell,
  Calendar,
  ExternalLink,
  Flame,
  Globe,
  Link2,
  Play,
  Plus,
  ShieldCheck,
  Trash2,
  Trophy,
  Tv,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CustomFootballEntry, CustomFootballFeed, FootballMatch, FootballNewsItem } from '../types/kora';
import { ResilientImage } from './ResilientImage';

interface FootballHubProps {
  matches: FootballMatch[];
  news: FootballNewsItem[];
  feeds: CustomFootballFeed[];
  customEntries: CustomFootballEntry[];
  loading: boolean;
  onAddFeed: (name: string, feedUrl: string) => Promise<void>;
  onDeleteFeed: (id: string) => Promise<void>;
}

export function FootballHub({
  matches,
  news,
  feeds,
  customEntries,
  loading,
  onAddFeed,
  onDeleteFeed,
}: FootballHubProps) {
  const [leagueFilter, setLeagueFilter] = useState<string>('Toutes');
  const [statusFilter, setStatusFilter] = useState<'all' | 'upcoming' | 'finished'>('all');
  const [remindedIds, setRemindedIds] = useState<Set<string>>(new Set());

  const [showLinkForm, setShowLinkForm] = useState(false);
  const [feedName, setFeedName] = useState('');
  const [feedUrl, setFeedUrl] = useState('');
  const [submittingFeed, setSubmittingFeed] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);

  const [activeStream, setActiveStream] = useState<CustomFootballEntry | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playerWrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeStream) return;
    setStreamError(null);
    let hls: Hls | null = null;
    const isHls = activeStream.url.toLowerCase().includes('.m3u8');
    if (isHls && Hls.isSupported()) {
      hls = new Hls({ enableWorker: true });
      hls.loadSource(activeStream.url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        video.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data.fatal) {
          setStreamError('Ce flux vidéo n’est plus accessible ou a expiré.');
        }
      });
    } else if (isHls && !video.canPlayType('application/vnd.apple.mpegurl')) {
      setStreamError('Ce navigateur ne prend pas en charge ce flux HLS directement.');
    } else {
      video.src = activeStream.url;
      video.play().catch(() => {});
    }
    return () => {
      hls?.destroy();
      video.pause();
      video.removeAttribute('src');
    };
  }, [activeStream]);

  const openInlineStream = (entry: CustomFootballEntry) => {
    setActiveStream(entry);
    setTimeout(() => {
      playerWrapperRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
  };

  const leagues = useMemo(() => {
    const set = new Set<string>(['Toutes']);
    for (const m of matches) set.add(m.league);
    return Array.from(set);
  }, [matches]);

  const filteredMatches = useMemo(() => {
    return matches.filter((m) => {
      if (leagueFilter !== 'Toutes' && m.league !== leagueFilter) return false;
      if (statusFilter === 'upcoming' && m.status !== 'upcoming' && m.status !== 'live') return false;
      if (statusFilter === 'finished' && m.status !== 'finished') return false;
      return true;
    });
  }, [matches, leagueFilter, statusFilter]);

  const handleSubmitFeed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feedUrl.trim()) return;
    setSubmittingFeed(true);
    setFeedError(null);
    try {
      await onAddFeed(feedName.trim(), feedUrl.trim());
      setFeedName('');
      setFeedUrl('');
      setShowLinkForm(false);
    } catch (err) {
      setFeedError(err instanceof Error ? err.message : 'Impossible d’intégrer ce lien football.');
    } finally {
      setSubmittingFeed(false);
    }
  };

  const quickShortcuts = [
    {
      id: 'all',
      label: 'Tous matchs',
      icon: Trophy,
      active: leagueFilter === 'Toutes' && !showLinkForm,
      onClick: () => {
        setLeagueFilter('Toutes');
        setStatusFilter('all');
      },
    },
    {
      id: 'live',
      label: 'À venir / Live',
      icon: Flame,
      active: statusFilter === 'upcoming',
      onClick: () => setStatusFilter(statusFilter === 'upcoming' ? 'all' : 'upcoming'),
    },
    {
      id: 'l1',
      label: 'Ligue 1',
      icon: Globe,
      active: leagueFilter.toLowerCase().includes('ligue 1'),
      onClick: () => {
        const match = leagues.find((l) => l.toLowerCase().includes('ligue 1'));
        setLeagueFilter(match || 'Toutes');
      },
    },
    {
      id: 'ucl',
      label: 'Champions',
      icon: Tv,
      active: leagueFilter.toLowerCase().includes('champions'),
      onClick: () => {
        const match = leagues.find((l) => l.toLowerCase().includes('champions'));
        setLeagueFilter(match || 'Toutes');
      },
    },
    {
      id: 'custom',
      label: 'Lien flux',
      icon: Plus,
      active: showLinkForm,
      onClick: () => setShowLinkForm((prev) => !prev),
    },
  ];

  return (
    <section className="mx-auto max-w-7xl space-y-7 px-4 py-6 sm:px-8">
      {/* Quick-Access Shortcut Strip matching frames 00:34 - 00:35 */}
      <div className="no-scrollbar flex items-start justify-between gap-3 overflow-x-auto pb-1 sm:justify-start sm:gap-6">
        {quickShortcuts.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              className="flex min-w-[68px] shrink-0 flex-col items-center gap-2 text-center focus-visible:outline-none"
            >
              <span
                className={`flex h-12 w-12 items-center justify-center rounded-full border transition-colors ${
                  item.active
                    ? 'border-[#14E3A2] bg-[#14E3A2]/15 text-[#14E3A2]'
                    : 'border-white/10 bg-[#1C1E26] text-zinc-200 hover:border-white/25'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className={`text-[11px] font-medium whitespace-nowrap ${item.active ? 'text-[#14E3A2]' : 'text-zinc-300'}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Inline Football Video Player (Direct KORA playback) */}
      {activeStream && (
        <div ref={playerWrapperRef} className="overflow-hidden rounded-2xl border border-[#14E3A2]/50 bg-black">
          <div className="flex items-center justify-between border-b border-white/10 bg-[#1C1E26] px-4 py-2.5">
            <div className="min-w-0 pr-3">
              <span className="block truncate text-xs font-semibold text-white">{activeStream.title}</span>
              <span className="block truncate text-[11px] text-[#14E3A2]">{activeStream.summary}</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveStream(null)}
              aria-label="Fermer le lecteur football"
              className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {streamError ? (
            <div className="flex aspect-video items-center justify-center bg-[#0D0E12] p-6 text-center text-xs text-red-400">
              {streamError}
            </div>
          ) : (
            <video
              ref={videoRef}
              controls
              playsInline
              onError={() => {
                if (videoRef.current?.getAttribute('src')) {
                  setStreamError('Impossible de lire ce flux directement dans le navigateur.');
                }
              }}
              className="aspect-video w-full bg-black"
            />
          )}
        </div>
      )}

      {/* Custom Football Link Integration Panel (SportsNow, RSS, JSON or M3U/HLS) */}
      {(showLinkForm || feeds.length > 0 || customEntries.length > 0) && (
        <div className="rounded-2xl border border-white/10 bg-[#16181F] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-[#14E3A2]" aria-hidden="true" />
              <h2 className="text-sm font-bold text-white">Vos liens Football intégrés (SportsNow, RSS, JSON ou M3U/HLS)</h2>
            </div>
            <button
              type="button"
              onClick={() => setShowLinkForm((prev) => !prev)}
              className="min-h-[38px] rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-[#14E3A2]"
            >
              {showLinkForm ? 'Masquer' : 'Ajouter un lien'}
            </button>
          </div>

          {showLinkForm && (
            <form onSubmit={handleSubmitFeed} className="mt-4 grid gap-3 sm:grid-cols-12">
              <input
                type="text"
                value={feedName}
                onChange={(e) => setFeedName(e.target.value)}
                placeholder="Nom du flux (ex: Premier League / SportsNow)"
                className="min-h-[42px] rounded-lg border border-white/15 bg-[#0D0E12] px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-[#14E3A2] focus:outline-none sm:col-span-4"
              />
              <input
                type="url"
                required
                value={feedUrl}
                onChange={(e) => setFeedUrl(e.target.value)}
                placeholder="https://sportsnow.top/live/detail?id=... ou flux RSS, JSON, .m3u8"
                className="min-h-[42px] rounded-lg border border-white/15 bg-[#0D0E12] px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-[#14E3A2] focus:outline-none sm:col-span-6"
              />
              <button
                type="submit"
                disabled={submittingFeed}
                className="min-h-[42px] rounded-lg bg-[#14E3A2] px-4 py-2 text-xs font-bold text-[#090A0D] disabled:opacity-50 sm:col-span-2"
              >
                {submittingFeed ? 'Analyse...' : 'Connecter'}
              </button>
              {feedError && <p className="text-xs text-red-400 sm:col-span-12">{feedError}</p>}
            </form>
          )}

          {feeds.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2">
              {feeds.map((f) => (
                <div
                  key={f.id}
                  className="flex items-center gap-2 rounded-lg border border-[#14E3A2]/35 bg-[#14E3A2]/10 px-3 py-1.5 text-xs text-[#A5F6DA]"
                >
                  <span className="font-medium">{f.name}</span>
                  <button
                    type="button"
                    onClick={() => void onDeleteFeed(f.id)}
                    aria-label={`Supprimer ${f.name}`}
                    className="text-zinc-300 hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {customEntries.length > 0 && (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {customEntries.map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-col justify-between rounded-xl border border-white/10 bg-[#0D0E12] p-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#14E3A2]">
                      <span className="truncate font-semibold">{entry.feedName}</span>
                      <span className="font-mono-nums text-zinc-500">{entry.publishedAt}</span>
                    </div>
                    <h3 className="mt-1.5 line-clamp-2 text-xs font-semibold text-white">{entry.title}</h3>
                    <p className="mt-1 line-clamp-2 text-[11px] text-zinc-400">{entry.summary}</p>
                  </div>

                  <div className="mt-3 border-t border-white/10 pt-2.5">
                    {entry.kind === 'stream' ? (
                      <button
                        type="button"
                        onClick={() => openInlineStream(entry)}
                        className="flex items-center gap-1.5 rounded-lg bg-[#14E3A2] px-3 py-1.5 text-xs font-bold text-[#090A0D]"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        <span>Lire dans KORA</span>
                      </button>
                    ) : (
                      <a
                        href={entry.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#14E3A2] hover:underline"
                      >
                        <span>Consulter la source</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* League & Status Filter Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
          {leagues.map((lg) => (
            <button
              key={lg}
              type="button"
              onClick={() => setLeagueFilter(lg)}
              className={`min-h-[38px] shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                leagueFilter === lg
                  ? 'bg-[#14E3A2] text-[#090A0D]'
                  : 'border border-white/10 bg-[#16181F] text-zinc-300 hover:text-white'
              }`}
            >
              {lg}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#16181F] p-1">
          {[
            { key: 'all', label: 'Tous' },
            { key: 'upcoming', label: 'À venir' },
            { key: 'finished', label: 'Terminés' },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key as typeof statusFilter)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === tab.key ? 'bg-white/15 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Horizontal-on-mobile / Grid-on-desktop Match Cards matching frames 00:34 - 00:35 */}
      {loading ? (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-40 animate-pulse rounded-xl border border-white/10 bg-[#16181F]" />
          ))}
        </div>
      ) : filteredMatches.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#16181F] p-10 text-center">
          <p className="text-sm font-medium text-zinc-200">Aucune rencontre trouvée pour ces filtres.</p>
        </div>
      ) : (
        <div className="kora-scroll flex gap-3.5 overflow-x-auto pb-2 md:grid md:grid-cols-2 md:overflow-visible lg:grid-cols-3">
          {filteredMatches.map((match) => {
            const isReminded = remindedIds.has(match.id);
            return (
              <article
                key={match.id}
                className="flex w-[300px] shrink-0 flex-col justify-between rounded-xl border border-white/10 bg-[#16181F] p-4 md:w-auto"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                    <span className="truncate font-semibold text-zinc-200">{match.league}</span>
                    <span className="flex shrink-0 items-center gap-1.5 font-mono-nums">
                      {match.status === 'live' && (
                        <span className="h-2 w-2 rounded-full bg-[#14E3A2] animate-pulse" aria-hidden="true" />
                      )}
                      <span className={match.status === 'live' ? 'font-bold text-[#14E3A2]' : 'text-zinc-400'}>
                        {match.status === 'live'
                          ? 'EN DIRECT'
                          : match.status === 'finished'
                            ? 'TERMINÉ'
                            : match.date}
                      </span>
                    </span>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-3">
                    <div className="flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center">
                      {match.homeBadge ? (
                        <img
                          src={match.homeBadge}
                          alt={match.homeTeam}
                          referrerPolicy="no-referrer"
                          className="h-9 w-9 object-contain"
                        />
                      ) : (
                        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#242731] text-xs font-bold text-white">
                          {match.homeTeam.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                      <span className="line-clamp-1 text-xs font-semibold text-zinc-100">{match.homeTeam}</span>
                    </div>

                    <div className="shrink-0 text-center">
                      <div className="font-mono-nums text-base font-bold text-white">
                        {match.homeScore !== null && match.awayScore !== null
                          ? `${match.homeScore} – ${match.awayScore}`
                          : match.time}
                      </div>
                      <div className="mt-0.5 flex items-center justify-center gap-1 text-[10px] text-zinc-400">
                        <Calendar className="h-3 w-3" aria-hidden="true" />
                        <span className="max-w-[90px] truncate">{match.venue}</span>
                      </div>
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center">
                      {match.awayBadge ? (
                        <img
                          src={match.awayBadge}
                          alt={match.awayTeam}
                          referrerPolicy="no-referrer"
                          className="h-9 w-9 object-contain"
                        />
                      ) : (
                        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#242731] text-xs font-bold text-white">
                          {match.awayTeam.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                      <span className="line-clamp-1 text-xs font-semibold text-zinc-100">{match.awayTeam}</span>
                    </div>
                  </div>
                </div>

                {/* Action strip: Notifier / Lire dans KORA / Official Broadcasters */}
                <div className="mt-4 flex items-center gap-2 border-t border-white/10 pt-3">
                  <button
                    type="button"
                    onClick={() =>
                      setRemindedIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(match.id)) next.delete(match.id);
                        else next.add(match.id);
                        return next;
                      })
                    }
                    className={`flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      isReminded
                        ? 'border border-[#14E3A2]/50 bg-[#14E3A2]/15 text-[#14E3A2]'
                        : 'bg-[#252833] text-zinc-100 hover:bg-[#2E3240]'
                    }`}
                  >
                    <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isReminded ? 'Rappel activé' : 'Notifier'}</span>
                  </button>

                  {match.streamUrl ? (
                    <button
                      type="button"
                      onClick={() =>
                        openInlineStream({
                          id: `${match.id}-play`,
                          feedId: match.id,
                          feedName: match.league,
                          title: match.streamTitle || `${match.homeTeam} vs ${match.awayTeam}`,
                          summary: `${match.league}${match.venue ? ` · ${match.venue}` : ''} · Lecture directe KORA`,
                          url: match.streamUrl!,
                          kind: 'stream',
                          publishedAt: match.date,
                        })
                      }
                      className="flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#14E3A2] px-3 text-xs font-bold text-[#090A0D] whitespace-nowrap"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      <span>Lire dans KORA</span>
                    </button>
                  ) : (
                    match.broadcasters.slice(0, 1).map((b) => (
                      <a
                        key={b.name}
                        href={b.officialUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex min-h-[38px] items-center gap-1 rounded-lg border border-white/10 bg-[#1E2028] px-3 text-xs font-medium text-zinc-200 hover:border-[#14E3A2] hover:text-[#14E3A2] whitespace-nowrap"
                      >
                        <ShieldCheck className="h-3.5 w-3.5 text-[#14E3A2]" aria-hidden="true" />
                        <span>{b.name}</span>
                        <ExternalLink className="h-3 w-3 opacity-60" aria-hidden="true" />
                      </a>
                    ))
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Sports Shorts Hub / Portrait Editorial News Cards matching frame 00:35 */}
      {news.length > 0 && (
        <div className="pt-2">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-lg font-bold text-white sm:text-xl">Sports Shorts Hub</h2>
            <span className="text-xs text-zinc-400">Actualités & résumés officiels</span>
          </div>

          <div className="kora-scroll mt-4 flex gap-3 overflow-x-auto pb-2 sm:grid sm:grid-cols-2 sm:overflow-visible md:grid-cols-3 lg:grid-cols-4">
            {news.map((item) => (
              <article
                key={item.id}
                className="group relative aspect-[3/4] w-[210px] shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#16181F] sm:w-auto"
              >
                <ResilientImage
                  src={item.image || '/src/assets/images/kora_football_matchday_1796315062559.jpg'}
                  alt={item.title}
                  fallbackTitle={item.title}
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/35 to-transparent" />

                <div className="absolute inset-x-0 bottom-0 p-3.5">
                  <h3 className="line-clamp-3 text-sm font-bold leading-snug text-white">{item.title}</h3>
                  <div className="mt-2.5 flex items-center gap-2 text-[11px] text-zinc-300">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white text-[10px] font-extrabold text-[#090A0D]">
                      FL
                    </span>
                    <span className="truncate font-medium">
                      {item.league} · {item.publishedAt}
                    </span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
