import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Globe,
  Inbox,
  KeyRound,
  Layers,
  MonitorPlay,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { movieBoxAdapter } from '../lib/adapters/moviebox';
import type { MovieBoxMirrorStatus, ProviderAdapterFamily } from '../lib/adapters/types';
import { koraApi } from '../lib/api';
import type {
  ApiKeyStatus,
  FailoverStatusSnapshot,
  MediaSuggestionRequest,
  PlayerAdapter,
  ProviderCategory,
  ProviderConnector,
  ResearchRegistryPayload,
  ResearchSectionId,
  UserProfile,
} from '../types/kora';

interface AdminConsoleProps {
  user: UserProfile | null;
  onRequireAdminAuth: () => void;
}

const ALL_CATEGORIES: Array<'Toutes' | ProviderCategory> = [
  'Toutes',
  'Films',
  'Séries',
  'Anime',
  'Manga',
  'Football',
  'Sous-titres',
  'Métadonnées',
  'Lecteurs vidéo',
  'Téléchargements autorisés',
];

export function AdminConsole({ user, onRequireAdminAuth }: AdminConsoleProps) {
  const [activeTab, setActiveTab] = useState<'providers' | 'adapters' | 'registry' | 'players' | 'secrets' | 'streams' | 'requests'>('providers');
  const [providers, setProviders] = useState<ProviderConnector[]>([]);
  const [requests, setRequests] = useState<MediaSuggestionRequest[]>([]);
  const [pendingRequestId, setPendingRequestId] = useState<string | null>(null);
  const [adapters, setAdapters] = useState<ProviderAdapterFamily[]>([]);
  const [researchRegistry, setResearchRegistry] = useState<ResearchRegistryPayload | null>(null);
  const [registrySection, setRegistrySection] = useState<'all' | ResearchSectionId>('all');
  const [registrySearch, setRegistrySearch] = useState('');
  const [probingRegistry, setProbingRegistry] = useState(false);
  const [wiringAll, setWiringAll] = useState(false);
  const [wiringId, setWiringId] = useState<string | null>(null);
  const [expandedAdapterId, setExpandedAdapterId] = useState<string | null>('moviebox');
  const [testingAdapterId, setTestingAdapterId] = useState<string | null>(null);
  const [discoveringMirrors, setDiscoveringMirrors] = useState(false);
  const [mirrorStatuses, setMirrorStatuses] = useState<MovieBoxMirrorStatus[]>([]);
  const [customMirrorInput, setCustomMirrorInput] = useState('');
  const [movieBoxBaseUrl, setMovieBoxBaseUrl] = useState<string>(() => movieBoxAdapter.getBaseUrl());
  const [players, setPlayers] = useState<PlayerAdapter[]>([]);
  const [mirrors, setMirrors] = useState<string[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyStatus[]>([]);
  const [streams, setStreams] = useState<
    Array<{
      id: string;
      media_id: string;
      title: string;
      category: string;
      quality: string;
      player_type: string;
      stream_url: string;
      language: string;
      license_label: string;
      authorized_download: number;
      broadcaster_name: string;
      expires_at?: string | null;
    }>
  >([]);

  const [categoryFilter, setCategoryFilter] = useState<'Toutes' | ProviderCategory>('Toutes');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [verifyingAll, setVerifyingAll] = useState(false);
  const [activatingAll, setActivatingAll] = useState(false);
  const [failoverStatus, setFailoverStatus] = useState<FailoverStatusSnapshot | null>(null);
  const [verifyReport, setVerifyReport] = useState<{
    checkedAt: string;
    summary: {
      providersTotal: number;
      providersOnline: number;
      providersDegraded: number;
      providersOffline: number;
      playersReachable: number;
      playersTotal: number;
      mirrorsReachable: number;
      mirrorsTotal: number;
      streamsOnline: number;
      streamsTotal: number;
    };
    playersCheck: Array<{ id: string; codename: string; baseUrl: string; status: number | null; reachable: boolean; latencyMs: number }>;
    mirrorsCheck: Array<{ url: string; status: number | null; reachable: boolean; latencyMs: number }>;
    streamsCheck: Array<{ id: string; title: string; quality: string; url: string; status: number | null; playable: boolean; latencyMs: number }>;
  } | null>(null);

  // Add Provider Form
  const [newProvName, setNewProvName] = useState('');
  const [newProvUrl, setNewProvUrl] = useState('');
  const [newProvCat, setNewProvCat] = useState<ProviderCategory>('Films');
  const [newProvLicense, setNewProvLicense] = useState('');
  const [newProvAuthorized, setNewProvAuthorized] = useState(true);

  // Add Authorized Stream Form
  const [streamMediaId, setStreamMediaId] = useState('open:tears-of-steel');
  const [streamTitle, setStreamTitle] = useState('');
  const [streamCategory, setStreamCategory] = useState<'movies' | 'series' | 'anime'>('movies');
  const [streamUrl, setStreamUrl] = useState('');
  const [streamType, setStreamType] = useState<'hls' | 'mp4'>('hls');
  const [streamQuality, setStreamQuality] = useState('1080p');
  const [streamLicense, setStreamLicense] = useState('');
  const [streamBroadcaster, setStreamBroadcaster] = useState('');
  const [streamExpiresAt, setStreamExpiresAt] = useState('');

  // API Keys Input
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({});

  const loadOverview = useCallback(async () => {
    if (!user || user.role !== 'admin') {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [data, adapterRes, registryRes, requestsRes, failoverRes] = await Promise.all([
        koraApi.getAdminOverview(),
        koraApi.getAdapters().catch(() => ({ adapters: [] })),
        koraApi.getResearchRegistry().catch(() => null),
        koraApi.getAdminRequests().catch(() => ({ requests: [] })),
        koraApi.getFailoverStatus().catch(() => null),
      ]);
      setProviders(data.providers);
      setPlayers(data.players);
      setMirrors(data.movieBoxMirrors);
      setApiKeys(data.apiKeys);
      setStreams(data.authorizedStreams);
      setAdapters(adapterRes.adapters);
      setResearchRegistry(registryRes);
      setRequests(requestsRes.requests ?? []);
      setFailoverStatus(failoverRes);
      const mbFamily = adapterRes.adapters.find((a) => a.id === 'moviebox');
      if (mbFamily) {
        try {
          movieBoxAdapter.setBaseUrl(mbFamily.activeBaseUrl);
          setMovieBoxBaseUrl(movieBoxAdapter.getBaseUrl());
        } catch {
          // Keep current baseUrl if invalid
        }
      }
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erreur de chargement.' });
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const filteredProviders = useMemo(() => {
    if (categoryFilter === 'Toutes') return providers;
    return providers.filter((p) => p.categories.includes(categoryFilter));
  }, [providers, categoryFilter]);

  const filteredRegistryEntries = useMemo(() => {
    const entries = researchRegistry?.entries ?? [];
    const q = registrySearch.trim().toLowerCase();
    return entries.filter((entry) => {
      if (registrySection !== 'all' && entry.section !== registrySection) return false;
      if (!q) return true;
      return (
        entry.name.toLowerCase().includes(q) ||
        entry.url.toLowerCase().includes(q) ||
        entry.role.toLowerCase().includes(q) ||
        entry.sectionLabel.toLowerCase().includes(q)
      );
    });
  }, [researchRegistry, registrySection, registrySearch]);

  if (!user || user.role !== 'admin') {
    return (
      <section className="mx-auto max-w-3xl px-4 py-16 text-center sm:px-8">
        <div className="rounded-2xl border border-white/10 bg-[#131214] p-8 sm:p-12">
          <ShieldCheck className="mx-auto h-10 w-10 text-[#FF6F52]" aria-hidden="true" />
          <h1 className="mt-4 font-display text-2xl font-bold text-[#F4EFE6]">
            Console d’Administration KORA
          </h1>
          <p className="mt-2 text-sm text-zinc-400">
            Connectez-vous avec un compte administrateur pour gérer les fournisseurs modulaires, les lecteurs vidéo, la conformité des licences et les clés API TMDB / OpenSubtitles.
          </p>
          <button
            type="button"
            onClick={onRequireAdminAuth}
            className="mt-6 rounded-lg bg-[#FF5533] px-6 py-2.5 text-sm font-bold text-[#09090B] hover:bg-[#FF6B4D]"
          >
            Accès Administrateur
          </button>
        </div>
      </section>
    );
  }

  const handleToggleProvider = async (p: ProviderConnector) => {
    setFeedback(null);
    try {
      const res = await koraApi.updateProvider(p.id, { enabled: !p.enabled });
      setProviders((prev) => prev.map((item) => (item.id === p.id ? res.provider : item)));
      setFeedback({
        type: 'ok',
        text: `${p.name} ${res.provider.enabled ? 'activé' : 'désactivé'}.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Action refusée.' });
    }
  };

  const handleAuthorizeProvider = async (p: ProviderConnector) => {
    setFeedback(null);
    try {
      const nextStatus = p.authorizationStatus === 'requires_authorization' ? 'custom_licensed' : 'requires_authorization';
      const res = await koraApi.updateProvider(p.id, {
        authorizationStatus: nextStatus,
        enabled: nextStatus === 'custom_licensed',
        licenseNote:
          nextStatus === 'custom_licensed'
            ? 'Autorisation de diffusion vérifiée par l’administrateur.'
            : 'Autorisation révoquée par l’administrateur.',
      });
      setProviders((prev) => prev.map((item) => (item.id === p.id ? res.provider : item)));
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Mise à jour impossible.' });
    }
  };

  const handleRefreshProvider = async (id: string) => {
    setRefreshingId(id);
    setFeedback(null);
    try {
      const res = await koraApi.refreshProvider(id);
      setProviders((prev) => prev.map((item) => (item.id === id ? res.provider : item)));
      setFeedback({
        type: 'ok',
        text: `${res.provider.name} actualisé (${res.provider.latencyMs ?? 0} ms).`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Échec de vérification.' });
    } finally {
      setRefreshingId(null);
    }
  };

  const handleVerifyAllSources = async () => {
    setVerifyingAll(true);
    setFeedback(null);
    try {
      const report = await koraApi.verifyAllSources();
      setProviders(report.providers);
      setVerifyReport({
        checkedAt: report.checkedAt,
        summary: report.summary,
        playersCheck: report.playersCheck,
        mirrorsCheck: report.mirrorsCheck,
        streamsCheck: report.streamsCheck,
      });
      setFeedback({
        type: 'ok',
        text: `Vérification terminée : ${report.summary.providersOnline}/${report.summary.providersTotal} fournisseurs en ligne, ${report.summary.streamsOnline}/${report.summary.streamsTotal} flux vidéo opérationnels.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Échec de vérification globale.' });
    } finally {
      setVerifyingAll(false);
    }
  };

  const handleAddProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await koraApi.addProvider({
        name: newProvName,
        baseUrl: newProvUrl,
        categories: [newProvCat],
        licenseNote: newProvLicense,
        authorized: newProvAuthorized,
      });
      setProviders((prev) => [res.provider, ...prev]);
      setNewProvName('');
      setNewProvUrl('');
      setNewProvLicense('');
      setFeedback({ type: 'ok', text: `Connecteur ${res.provider.name} ajouté.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Ajout impossible.' });
    }
  };

  const handleDeleteProvider = async (id: string) => {
    try {
      await koraApi.deleteProvider(id);
      setProviders((prev) => prev.filter((p) => p.id !== id));
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Suppression refusée.' });
    }
  };

  const handleSaveApiKey = async (keyName: ApiKeyStatus['keyName']) => {
    setFeedback(null);
    try {
      const res = await koraApi.saveApiKey(keyName, keyInputs[keyName] ?? '');
      setApiKeys(res.apiKeys);
      setKeyInputs((prev) => ({ ...prev, [keyName]: '' }));
      setFeedback({ type: 'ok', text: `${keyName} enregistrée dans le coffre serveur.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erreur d’enregistrement.' });
    }
  };

  const handleAddStream = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await koraApi.addAuthorizedStream({
        mediaId: streamMediaId,
        title: streamTitle,
        category: streamCategory,
        quality: streamQuality,
        playerType: streamType,
        streamUrl,
        language: 'FR / VOSTFR',
        licenseLabel: streamLicense,
        authorizedDownload: true,
        broadcasterName: streamBroadcaster || 'Diffuseur Autorisé',
        expiresAt: streamExpiresAt ? new Date(streamExpiresAt).toISOString() : undefined,
      });
      setStreams(res.authorizedStreams as typeof streams);
      if (pendingRequestId) {
        try {
          const updated = await koraApi.updateAdminRequest(pendingRequestId, 'fulfilled');
          setRequests((prev) => prev.map((r) => (r.id === pendingRequestId ? updated.request : r)));
        } catch {
          // Ignore secondary status update failure
        }
        setPendingRequestId(null);
      }
      setStreamTitle('');
      setStreamUrl('');
      setStreamLicense('');
      setStreamExpiresAt('');
      setFeedback({ type: 'ok', text: 'Flux autorisé ajouté au catalogue.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Ajout impossible.' });
    }
  };

  const handleUpdateRequestStatus = async (id: string, status: 'pending' | 'fulfilled' | 'rejected') => {
    setFeedback(null);
    try {
      const res = await koraApi.updateAdminRequest(id, status);
      setRequests((prev) => prev.map((r) => (r.id === id ? res.request : r)));
      setFeedback({
        type: 'ok',
        text:
          status === 'fulfilled'
            ? 'Suggestion marquée comme traitée.'
            : status === 'rejected'
              ? 'Suggestion refusée.'
              : 'Suggestion remise en attente.',
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Mise à jour impossible.' });
    }
  };

  const handlePrefillStreamFromRequest = (req: MediaSuggestionRequest) => {
    const slug = req.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
    setStreamMediaId(req.externalId || `custom:${slug || 'titre'}`);
    setStreamTitle(req.title);
    setStreamCategory(
      req.category === 'series' || req.category === 'anime' ? req.category : 'movies'
    );
    setStreamLicense('Diffuseur / Licence autorisée KORA');
    setPendingRequestId(req.id);
    setActiveTab('streams');
    setFeedback({
      type: 'ok',
      text: `Formulaire prérempli pour « ${req.title} ». Collez l’URL MP4/HLS autorisée pour publier le flux.`,
    });
  };

  const handleToggleAdapter = async (family: ProviderAdapterFamily) => {
    setFeedback(null);
    try {
      const res = await koraApi.updateAdapter(family.id, { enabled: !family.enabled });
      setAdapters((prev) => prev.map((a) => (a.id === family.id ? res.adapter : a)));
      setFeedback({
        type: 'ok',
        text: `${res.adapter.name} ${res.adapter.enabled ? 'activé' : 'désactivé'}.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Impossible de modifier cet adaptateur.' });
    }
  };

  const handleTestAdapter = async (familyId: string) => {
    setTestingAdapterId(familyId);
    setFeedback(null);
    try {
      const res = await koraApi.testAdapter(familyId);
      setAdapters((prev) => prev.map((a) => (a.id === familyId ? res.adapter : a)));
      setFeedback({
        type: 'ok',
        text: `${res.adapter.name} : taux de réussite ${res.adapter.metrics.successRate}% (${res.adapter.endpoints.filter((e) => e.verified).length}/${res.adapter.endpoints.length} vérifiés).`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Échec de vérification.' });
    } finally {
      setTestingAdapterId(null);
    }
  };

  const handleDiscoverMovieBoxMirrors = async (autoSwitch = false) => {
    setDiscoveringMirrors(true);
    setFeedback(null);
    try {
      const candidates = customMirrorInput.trim() ? [customMirrorInput.trim()] : undefined;
      const result = await movieBoxAdapter.discoverMirrors({ candidates, autoSwitch });
      setMirrorStatuses(result.mirrors);
      setMovieBoxBaseUrl(result.activeBaseUrl);
      if (autoSwitch) {
        const res = await koraApi.updateAdapter('moviebox', { activeBaseUrl: result.activeBaseUrl });
        setAdapters((prev) => prev.map((a) => (a.id === 'moviebox' ? res.adapter : a)));
      }
      const compatibleCount = result.mirrors.filter((m) => m.reachable && m.apiCompatible).length;
      setFeedback({
        type: 'ok',
        text: `Découverte MovieBox terminée : ${compatibleCount}/${result.mirrors.length} miroir(s) compatible(s). Base active : ${result.activeBaseUrl || 'API locale KORA'}.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erreur de découverte MovieBox.' });
    } finally {
      setDiscoveringMirrors(false);
    }
  };

  const handleSwitchMovieBoxBaseUrl = async (targetUrl: string) => {
    setFeedback(null);
    try {
      movieBoxAdapter.setBaseUrl(targetUrl);
      const res = await koraApi.updateAdapter('moviebox', { activeBaseUrl: targetUrl });
      setAdapters((prev) => prev.map((a) => (a.id === 'moviebox' ? res.adapter : a)));
      setMovieBoxBaseUrl(movieBoxAdapter.getBaseUrl());
      setFeedback({
        type: 'ok',
        text: `URL de base MovieBox basculée sur : ${targetUrl || 'API locale KORA (/api/*)'}.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Changement de base URL impossible.' });
    }
  };

  return (
    <section className="mx-auto max-w-7xl px-4 py-8 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#F4EFE6] sm:text-3xl">
            Administration Modulaire KORA
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Gestion des fournisseurs, extensions, lecteurs vidéo, conformité des licences et clés API serveur.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              setActivatingAll(true);
              setFeedback(null);
              try {
                const res = await koraApi.activateAllProviders();
                setProviders(res.providers);
                setPlayers(res.players);
                setFailoverStatus(res.failover);
                setFeedback({
                  type: 'ok',
                  text: `Tous les fournisseurs compatibles activés (${res.providers.filter((p) => p.enabled).length} actifs, ${res.wiredResearchCount} connecteurs vérifiés synchronisés).`,
                });
              } catch (err) {
                setFeedback({
                  type: 'err',
                  text: err instanceof Error ? err.message : 'Activation globale impossible.',
                });
              } finally {
                setActivatingAll(false);
              }
            }}
            disabled={activatingAll || loading}
            className="flex items-center gap-1.5 rounded-lg bg-[#FF5533] px-3.5 py-2 text-xs font-bold text-[#09090B] transition-colors hover:bg-[#FF6B4D] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>{activatingAll ? 'Activation...' : 'Activer tous les fournisseurs'}</span>
          </button>

          <button
            type="button"
            onClick={handleVerifyAllSources}
            disabled={verifyingAll || loading}
            className="flex items-center gap-1.5 rounded-lg border border-[#FF5533]/45 bg-[#FF5533]/10 px-3.5 py-2 text-xs font-semibold text-[#FF6F52] transition-colors hover:bg-[#FF5533]/20 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${verifyingAll ? 'animate-spin' : ''}`} />
            <span>{verifyingAll ? 'Vérification...' : 'Vérifier toutes les sources'}</span>
          </button>

          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-white/10 bg-[#131214] p-1">
            {[
              { id: 'providers', label: `Fournisseurs (${providers.length})`, icon: Layers },
              {
                id: 'requests',
                label: `Suggestions (${requests.filter((r) => r.status === 'pending').length})`,
                icon: Inbox,
              },
              { id: 'adapters', label: `Adaptateurs (${adapters.length || 5})`, icon: Cpu },
              { id: 'registry', label: `Registre (${researchRegistry?.entries.length ?? 62})`, icon: BookOpen },
              { id: 'players', label: `Lecteurs (${players.length})`, icon: MonitorPlay },
              { id: 'secrets', label: 'Clés API', icon: KeyRound },
              { id: 'streams', label: 'Flux autorisés', icon: ShieldCheck },
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id as typeof activeTab)}
                  className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === tab.id
                      ? 'bg-[#FF5533] text-[#09090B]'
                      : 'text-zinc-300 hover:text-[#F4EFE6]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {verifyReport && (
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-white/10 bg-[#131214] p-3.5">
            <div className="text-[11px] text-zinc-400">Fournisseurs en ligne</div>
            <div className="mt-1 font-mono-nums text-lg font-bold text-emerald-400">
              {verifyReport.summary.providersOnline} / {verifyReport.summary.providersTotal}
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#131214] p-3.5">
            <div className="text-[11px] text-zinc-400">Lecteurs joignables</div>
            <div className="mt-1 font-mono-nums text-lg font-bold text-[#F5A623]">
              {verifyReport.summary.playersReachable} / {verifyReport.summary.playersTotal}
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#131214] p-3.5">
            <div className="text-[11px] text-zinc-400">Sous-titres &amp; Sources actives</div>
            <div className="mt-1 font-mono-nums text-lg font-bold text-[#F4EFE6]">
              {providers.filter((p) => p.enabled).length} actives
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#131214] p-3.5">
            <div className="text-[11px] text-zinc-400">Flux HLS/MP4 jouables</div>
            <div className="mt-1 font-mono-nums text-lg font-bold text-emerald-400">
              {verifyReport.summary.streamsOnline} / {verifyReport.summary.streamsTotal}
            </div>
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`mt-5 flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
            feedback.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              : 'border-red-500/40 bg-red-500/10 text-red-300'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {loading ? (
        <div className="mt-8 grid gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-16 animate-pulse rounded-xl bg-[#131214]" />
          ))}
        </div>
      ) : activeTab === 'providers' ? (
        <div className="mt-6 space-y-6">
          {/* Automatic Provider Failover Chains */}
          {failoverStatus && (
            <div className="rounded-xl border border-[#FF5533]/25 bg-[#131214] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div>
                  <h2 className="font-display text-sm font-bold text-[#F4EFE6]">
                    Basculeur Automatique entre Fournisseurs
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    Bascule instantanément sur le fournisseur de secours en cas de latence, quota ou erreur HTTP, tout en donnant la priorité à la VF.
                  </p>
                </div>
                {failoverStatus.lastSwitch && (
                  <span className="text-[11px] text-[#F5A623] font-mono-nums">
                    Dernière bascule : {failoverStatus.lastSwitch.fromProvider} → {failoverStatus.lastSwitch.toProvider}
                  </span>
                )}
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {failoverStatus.domains.map((chain) => (
                  <div key={chain.domain} className="rounded-xl border border-white/10 bg-[#09090B] p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#F4EFE6]">{chain.label}</span>
                      <span className="text-[11px] font-semibold text-[#FF6F52]">
                        Actif : {chain.activeProviderName}
                      </span>
                    </div>
                    <div className="mt-2.5 space-y-1.5">
                      {chain.providers.map((prov, idx) => (
                        <div
                          key={prov.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-white/5 bg-[#131214] px-2.5 py-1.5 text-[11px]"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="font-mono-nums text-zinc-500 mr-1.5">#{idx + 1}</span>
                            <span className="truncate font-medium text-zinc-200">{prov.name}</span>
                            {prov.latencyMs !== null && (
                              <span className="ml-1.5 font-mono-nums text-zinc-400">({prov.latencyMs} ms)</span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span
                              className={
                                prov.status === 'online'
                                  ? 'text-emerald-400'
                                  : prov.status === 'cooldown'
                                    ? 'text-red-400'
                                    : 'text-[#F5A623]'
                              }
                            >
                              {prov.status === 'online' ? 'OK' : prov.status === 'cooldown' ? 'Secours' : 'Dégradé'}
                            </span>
                            {idx > 0 && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    const res = await koraApi.setFailoverPreference(chain.domain, prov.id);
                                    setFailoverStatus(res.failover);
                                    setFeedback({
                                      type: 'ok',
                                      text: `${prov.name} défini comme fournisseur principal pour « ${chain.label} ».`,
                                    });
                                  } catch (err) {
                                    setFeedback({
                                      type: 'err',
                                      text: err instanceof Error ? err.message : 'Erreur de priorité.',
                                    });
                                  }
                                }}
                                className="rounded border border-white/15 bg-[#1C1A1E] px-1.5 py-0.5 text-[10px] font-semibold text-zinc-200 hover:border-[#FF5533] hover:text-[#FF6F52]"
                              >
                                Prioriser
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Add Modular Provider Form */}
          <form
            onSubmit={handleAddProvider}
            className="grid gap-3 rounded-xl border border-white/10 bg-[#131214] p-5 md:grid-cols-6"
          >
            <input
              type="text"
              required
              value={newProvName}
              onChange={(e) => setNewProvName(e.target.value)}
              placeholder="Nom du connecteur"
              className="rounded-lg border border-white/15 bg-[#09090B] px-3 py-2 text-xs text-[#F4EFE6] placeholder-zinc-500 focus:border-[#FF5533] focus:outline-none"
            />
            <input
              type="url"
              required
              value={newProvUrl}
              onChange={(e) => setNewProvUrl(e.target.value)}
              placeholder="https://adresse-fournisseur..."
              className="rounded-lg border border-white/15 bg-[#09090B] px-3 py-2 text-xs text-[#F4EFE6] placeholder-zinc-500 focus:border-[#FF5533] focus:outline-none md:col-span-2"
            />
            <select
              value={newProvCat}
              onChange={(e) => setNewProvCat(e.target.value as ProviderCategory)}
              className="rounded-lg border border-white/15 bg-[#09090B] px-3 py-2 text-xs text-[#F4EFE6] focus:border-[#FF5533] focus:outline-none"
            >
              {ALL_CATEGORIES.filter((c) => c !== 'Toutes').map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={newProvLicense}
              onChange={(e) => setNewProvLicense(e.target.value)}
              placeholder="Référence de licence"
              className="rounded-lg border border-white/15 bg-[#09090B] px-3 py-2 text-xs text-[#F4EFE6] placeholder-zinc-500 focus:border-[#FF5533] focus:outline-none"
            />
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  checked={newProvAuthorized}
                  onChange={(e) => setNewProvAuthorized(e.target.checked)}
                  className="accent-[#FF5533]"
                />
                <span>Autorisé</span>
              </label>
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-lg bg-[#FF5533] px-3.5 py-2 text-xs font-bold text-[#09090B] hover:bg-[#FF6B4D] whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Ajouter</span>
              </button>
            </div>
          </form>

          {/* Category Filter */}
          <div className="flex flex-wrap gap-1.5">
            {ALL_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  categoryFilter === cat
                    ? 'border border-[#FF5533]/50 bg-[#FF5533]/15 text-[#FF6F52]'
                    : 'border border-white/10 bg-[#131214] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Providers Table */}
          <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#131214]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-zinc-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Fournisseur / Extension</th>
                  <th className="px-4 py-3 font-medium">Catégories</th>
                  <th className="px-4 py-3 font-medium">Adresse</th>
                  <th className="px-4 py-3 font-medium">Conformité</th>
                  <th className="px-4 py-3 font-medium text-right">Latence</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {filteredProviders.map((p) => (
                  <tr key={p.id} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#F4EFE6]">{p.name}</div>
                      <div className="mt-0.5 max-w-xs truncate text-zinc-400">{p.licenseNote}</div>
                    </td>
                    <td className="px-4 py-3 text-zinc-300">{p.categories.join(' · ')}</td>
                    <td className="px-4 py-3 font-mono-nums text-zinc-400">{p.baseUrl}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-0.5">
                        <span
                          className={
                            p.authorizationStatus === 'requires_authorization'
                              ? 'text-[#F5A623]'
                              : 'text-emerald-400'
                          }
                        >
                          {p.authorizationStatus === 'requires_authorization'
                            ? 'Licence requise'
                            : 'Autorisé'}
                        </span>
                        <span
                          className={`text-[11px] ${
                            p.healthStatus === 'online'
                              ? 'text-emerald-400'
                              : p.healthStatus === 'degraded'
                                ? 'text-[#F5A623]'
                                : p.healthStatus === 'offline'
                                  ? 'text-red-400'
                                  : 'text-zinc-500'
                          }`}
                        >
                          {p.healthStatus === 'online'
                            ? 'En ligne'
                            : p.healthStatus === 'degraded'
                              ? 'Accès API requis'
                              : p.healthStatus === 'offline'
                                ? 'Hors ligne'
                                : 'Non vérifié'}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono-nums text-zinc-300">
                      {p.latencyMs !== null ? `${p.latencyMs} ms` : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => handleRefreshProvider(p.id)}
                          disabled={refreshingId === p.id}
                          title="Actualiser l’état"
                          className="rounded-lg border border-white/15 bg-[#1C1A1E] p-1.5 text-zinc-300 hover:text-[#FF6F52]"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${refreshingId === p.id ? 'animate-spin' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAuthorizeProvider(p)}
                          className="rounded-lg border border-white/15 bg-[#1C1A1E] px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-[#FF5533] whitespace-nowrap"
                        >
                          {p.authorizationStatus === 'requires_authorization' ? 'Autoriser' : 'Révoquer'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleProvider(p)}
                          className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                            p.enabled
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-[#1C1A1E] text-zinc-400 border border-white/15'
                          }`}
                        >
                          {p.enabled ? 'Actif' : 'Inactif'}
                        </button>
                        {p.kind === 'custom' && (
                          <button
                            type="button"
                            onClick={() => handleDeleteProvider(p.id)}
                            aria-label={`Supprimer ${p.name}`}
                            className="rounded-lg p-1.5 text-zinc-400 hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : activeTab === 'adapters' ? (
        <div className="mt-6 space-y-5">
          <div className="rounded-xl border border-[#FF5533]/25 bg-[#131214] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-[#F4EFE6]">
                  Architecture par Adaptateurs Modulaires
                </h2>
                <p className="mt-1 text-xs text-zinc-400">
                  Regroupe les extensions par adaptateur (MovieBox, Vidking, Anime, Stremio, Web Embed). Aucun domaine externe n’est considéré comme vérifié sans preuve HTTP/API réelle, et une panne externe reste isolée du catalogue principal.
                </p>
              </div>
              <span className="rounded-lg border border-white/10 bg-[#09090B] px-3 py-1.5 font-mono-nums text-xs text-[#FF6F52]">
                Base MovieBox : {movieBoxBaseUrl || 'API locale KORA (/api/*)'}
              </span>
            </div>
          </div>

          <div className="space-y-4">
            {adapters.map((fam) => {
              const isExpanded = expandedAdapterId === fam.id;
              const verifiedCount = fam.endpoints.filter((e) => e.verified).length;
              const statusBadge =
                fam.metrics.verificationStatus === 'verified'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : fam.metrics.verificationStatus === 'partial'
                    ? 'border-[#F5A623]/40 bg-[#F5A623]/10 text-[#F5A623]'
                    : 'border-white/15 bg-[#1C1A1E] text-zinc-400';

              return (
                <div key={fam.id} className="rounded-xl border border-white/10 bg-[#131214] p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h3 className="font-display text-base font-bold text-[#F4EFE6]">{fam.name}</h3>
                        <span className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${statusBadge}`}>
                          {fam.metrics.verificationStatus === 'verified'
                            ? 'Vérifié'
                            : fam.metrics.verificationStatus === 'partial'
                              ? 'Partiellement vérifié'
                              : fam.metrics.verificationStatus === 'unreachable'
                                ? 'Inaccessible'
                                : 'Non vérifié'}
                        </span>
                        {fam.fallbackMode && (
                          <span className="rounded-md border border-white/10 bg-[#09090B] px-2 py-0.5 text-[11px] text-zinc-400">
                            Secours uniquement
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">{fam.description}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-zinc-400 font-mono-nums">
                        <span>Dépôt : {fam.repositoryRef}</span>
                        <span>
                          Taux de réussite :{' '}
                          <strong className={fam.metrics.successRate >= 50 ? 'text-emerald-400' : 'text-[#F5A623]'}>
                            {fam.metrics.successRate}%
                          </strong>
                        </span>
                        <span>
                          Vérifiés : {verifiedCount}/{fam.endpoints.length}
                        </span>
                        {fam.metrics.lastLatencyMs !== null && <span>Latence moy. : {fam.metrics.lastLatencyMs} ms</span>}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleTestAdapter(fam.id)}
                        disabled={testingAdapterId === fam.id}
                        className="flex items-center gap-1.5 rounded-lg border border-[#FF5533]/40 bg-[#FF5533]/10 px-3 py-1.5 text-xs font-medium text-[#FF6F52] hover:bg-[#FF5533]/20 disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${testingAdapterId === fam.id ? 'animate-spin' : ''}`} />
                        <span>{testingAdapterId === fam.id ? 'Vérification...' : 'Vérifier les liens'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleAdapter(fam)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                          fam.enabled
                            ? 'border border-emerald-500/40 bg-emerald-500/20 text-emerald-300'
                            : 'border border-white/15 bg-[#1C1A1E] text-zinc-400'
                        }`}
                      >
                        {fam.enabled ? 'Actif' : 'Inactif'}
                      </button>

                      <button
                        type="button"
                        onClick={() => setExpandedAdapterId(isExpanded ? null : fam.id)}
                        className="flex items-center gap-1 rounded-lg border border-white/15 bg-[#1C1A1E] px-2.5 py-1.5 text-xs text-zinc-300 hover:text-[#F4EFE6]"
                      >
                        <span>Routes ({fam.endpoints.length})</span>
                        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                      </button>
                    </div>
                  </div>

                  {/* Dynamic Mirror Discovery & Base-URL Switching for MovieBox */}
                  {fam.id === 'moviebox' && isExpanded && (
                    <div className="mt-4 rounded-xl border border-white/10 bg-[#09090B] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-xs font-semibold text-[#FF6F52]">
                          <Globe className="h-4 w-4" />
                          <span>Découverte de miroirs &amp; changement dynamique d’URL de base</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleDiscoverMovieBoxMirrors(false)}
                            disabled={discoveringMirrors}
                            className="rounded-lg border border-white/15 bg-[#1C1A1E] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-[#FF5533] disabled:opacity-50"
                          >
                            {discoveringMirrors ? 'Analyse...' : 'Découvrir miroirs'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDiscoverMovieBoxMirrors(true)}
                            disabled={discoveringMirrors}
                            className="rounded-lg bg-[#FF5533] px-3 py-1.5 text-xs font-bold text-[#09090B] hover:bg-[#FF6B4D] disabled:opacity-50"
                          >
                            Auto-sélectionner le meilleur
                          </button>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-2">
                        <input
                          type="url"
                          value={customMirrorInput}
                          onChange={(e) => setCustomMirrorInput(e.target.value)}
                          placeholder="Ajouter une URL miroir MovieBox (https://...)"
                          className="min-w-[240px] flex-1 rounded-lg border border-white/15 bg-[#131214] px-3 py-1.5 text-xs text-[#F4EFE6] placeholder-zinc-500 focus:border-[#FF5533] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (customMirrorInput.trim()) {
                              void handleSwitchMovieBoxBaseUrl(customMirrorInput.trim());
                            }
                          }}
                          className="rounded-lg border border-white/15 bg-[#1C1A1E] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-[#FF5533]"
                        >
                          Utiliser cette base
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSwitchMovieBoxBaseUrl('')}
                          className="rounded-lg border border-white/15 bg-[#1C1A1E] px-3 py-1.5 text-xs font-medium text-zinc-300 hover:text-[#F4EFE6]"
                        >
                          API locale KORA
                        </button>
                      </div>

                      {mirrorStatuses.length > 0 && (
                        <div className="mt-3 space-y-1.5">
                          {mirrorStatuses.map((m) => {
                            const isCurrent = (movieBoxBaseUrl || '') === m.url;
                            return (
                              <div
                                key={m.url || 'local'}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#131214] px-3 py-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <span className="font-mono-nums font-semibold text-[#F4EFE6]">
                                    {m.url || 'API locale KORA (/api/*)'}
                                  </span>
                                  <span className="ml-2 text-zinc-400">
                                    {m.apiCompatible
                                      ? `Compatible API · HTTP ${m.httpStatus} · ${m.latencyMs} ms`
                                      : m.reachable
                                        ? `Joignable (HTTP ${m.httpStatus}) mais non compatible JSON API`
                                        : m.error || 'Hors ligne'}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  disabled={isCurrent}
                                  onClick={() => void handleSwitchMovieBoxBaseUrl(m.url)}
                                  className={`rounded px-2.5 py-1 text-[11px] font-semibold ${
                                    isCurrent
                                      ? 'bg-emerald-500/20 text-emerald-300'
                                      : 'border border-white/15 bg-[#1C1A1E] text-zinc-200 hover:border-[#FF5533]'
                                  }`}
                                >
                                  {isCurrent ? 'Base active' : 'Basculer'}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {isExpanded && (
                    <div className="mt-4 overflow-x-auto rounded-lg border border-white/10 bg-[#09090B]">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-white/10 text-zinc-400">
                          <tr>
                            <th className="px-3.5 py-2 font-medium">Extension / Route</th>
                            <th className="px-3.5 py-2 font-medium">URL / Modèle</th>
                            <th className="px-3.5 py-2 font-medium">Statut vérifié</th>
                            <th className="px-3.5 py-2 font-medium text-right">Latence</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/10">
                          {fam.endpoints.map((ep) => (
                            <tr key={ep.id}>
                              <td className="px-3.5 py-2 font-medium text-zinc-200">{ep.name}</td>
                              <td className="px-3.5 py-2 font-mono-nums text-[11px] text-zinc-400">
                                <div className="max-w-md truncate">{ep.routeOrUrl}</div>
                                {ep.secondaryUrl && (
                                  <div className="max-w-md truncate text-zinc-500">{ep.secondaryUrl}</div>
                                )}
                              </td>
                              <td className="px-3.5 py-2">
                                <span
                                  className={
                                    ep.verified
                                      ? 'text-emerald-400'
                                      : ep.status === 'degraded'
                                        ? 'text-[#F5A623]'
                                        : 'text-zinc-500'
                                  }
                                >
                                  {ep.verified
                                    ? `Vérifié (HTTP ${ep.httpStatus ?? 200})`
                                    : ep.status === 'degraded'
                                      ? `Sans preuve API (HTTP ${ep.httpStatus ?? '—'})`
                                      : ep.status === 'offline'
                                        ? 'Inaccessible'
                                        : 'Non vérifié'}
                                </span>
                              </td>
                              <td className="px-3.5 py-2 text-right font-mono-nums text-zinc-400">
                                {ep.latencyMs !== undefined && ep.latencyMs !== null ? `${ep.latencyMs} ms` : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : activeTab === 'registry' ? (
        <div className="mt-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#FF5533]/25 bg-[#131214] p-5">
            <div className="max-w-2xl">
              <h2 className="font-display text-base font-bold text-[#F4EFE6]">
                Registre Unifié &amp; Connecteurs KORA
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                {researchRegistry?.policyNotice ||
                  'Connecteurs actifs : Internet Archive, MangaDex, AniList, Kitsu, Jikan, TMDB et adaptateurs modulaires MovieBox/Stremio.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={wiringAll || probingRegistry}
                onClick={async () => {
                  setWiringAll(true);
                  setFeedback(null);
                  try {
                    const res = await koraApi.wireAllResearchRegistry();
                    setResearchRegistry(res.payload);
                    await loadOverview();
                    setFeedback({
                      type: 'ok',
                      text: `${res.wiredCount} sources et tous les adaptateurs modulaires ont été branchés dans KORA.`,
                    });
                  } catch (err) {
                    setFeedback({
                      type: 'err',
                      text: err instanceof Error ? err.message : 'Erreur lors du branchement global.',
                    });
                  } finally {
                    setWiringAll(false);
                  }
                }}
                className="flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg bg-[#FF5533] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-[#FF6B4D] disabled:opacity-50 whitespace-nowrap"
              >
                <Layers className="h-3.5 w-3.5" />
                <span>{wiringAll ? 'Branchement...' : 'Tout brancher'}</span>
              </button>

              <button
                type="button"
                disabled={probingRegistry || wiringAll}
                onClick={async () => {
                  setProbingRegistry(true);
                  setFeedback(null);
                  try {
                    const updated = await koraApi.probeResearchRegistry();
                    setResearchRegistry(updated);
                    const okCount = updated.entries.filter((e) => e.probeResult?.reachable).length;
                    const testedCount = updated.entries.filter((e) => e.probeResult).length;
                    setFeedback({
                      type: 'ok',
                      text: `Vérification des API de catalogue terminée : ${okCount}/${testedCount} points joignables.`,
                    });
                  } catch (err) {
                    setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erreur de vérification du registre.' });
                  } finally {
                    setProbingRegistry(false);
                  }
                }}
                className="flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg border border-white/15 bg-[#1C1A1E] px-4 py-2 text-xs font-semibold text-[#F4EFE6] hover:border-[#FF5533] disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${probingRegistry ? 'animate-spin' : ''}`} />
                <span>{probingRegistry ? 'Vérification...' : 'Vérifier les API'}</span>
              </button>
            </div>
          </div>

          {/* Integration Ranking */}
          <div className="rounded-xl border border-white/10 bg-[#131214] p-5">
            <h3 className="font-display text-sm font-bold text-[#F4EFE6]">
              Classement recommandé pour intégration dans KORA
            </h3>
            <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {(researchRegistry?.ranking ?? []).map((rank) => (
                <div key={rank.source} className="rounded-lg border border-white/10 bg-[#09090B] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[#F4EFE6]">{rank.source}</span>
                    <span className="text-[11px] font-medium text-[#FF6F52]">{rank.statusLabel}</span>
                  </div>
                  <p className="mt-1 text-xs text-zinc-400">{rank.intendedUse}</p>
                  <p className="mt-1 text-[11px] text-zinc-500">{rank.category}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Search & Section Filter */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={registrySearch}
                onChange={(e) => setRegistrySearch(e.target.value)}
                placeholder="Filtrer une source, API ou dépôt..."
                className="h-9 w-full rounded-lg border border-white/15 bg-[#09090B] pr-3 pl-9 text-xs text-[#F4EFE6] placeholder-zinc-500 focus:border-[#FF5533] focus:outline-none"
              />
            </div>

            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
              {[
                { id: 'all', label: 'Toutes' },
                { id: 'complementary_video', label: 'Vidéo ouverte (41-45)' },
                { id: 'apk_video_providers', label: 'Fournisseurs APK' },
                { id: 'apk_infra_hosts', label: 'AOneRoom / CDN / Lookr' },
                { id: 'shalltry_infra', label: 'SHALLTRY' },
                { id: 'platform_apis', label: 'AUTRES API' },
                { id: 'metadata_apis', label: 'API Catalogue' },
                { id: 'anime_providers', label: 'Anime' },
                { id: 'manga_providers', label: 'Manga' },
                { id: 'legacy_anime_api', label: 'ANIME-API' },
                { id: 'aniworld_sources', label: 'AniWorld' },
                { id: 'video_hosts', label: 'Hébergeurs' },
                { id: 'github_repos', label: 'GitHub' },
                { id: 'docs_endpoints', label: 'Docs' },
              ].map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setRegistrySection(sec.id as typeof registrySection)}
                  className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    registrySection === sec.id
                      ? 'bg-[#FF5533] font-bold text-[#09090B]'
                      : 'border border-white/10 bg-[#131214] text-zinc-300 hover:text-[#F4EFE6]'
                  }`}
                >
                  {sec.label}
                </button>
              ))}
            </div>
          </div>

          {/* Registry Entries Table */}
          <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#131214]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-zinc-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Source / Dépôt</th>
                  <th className="px-4 py-3 font-medium">Section</th>
                  <th className="px-4 py-3 font-medium">URL / Identifiant</th>
                  <th className="px-4 py-3 font-medium">Rôle</th>
                  <th className="px-4 py-3 font-medium">Statut KORA</th>
                  <th className="px-4 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {filteredRegistryEntries.map((entry) => {
                  const isWired = Boolean(entry.wiredInKora);
                  const statusText =
                    entry.status === 'active_in_kora' || isWired
                      ? 'Branché dans KORA'
                      : entry.status === 'catalog_api_ready'
                        ? 'API catalogue vérifiable'
                        : entry.status === 'github_reference'
                          ? 'Dépôt GitHub'
                          : entry.status === 'technical_doc'
                            ? 'Documentation technique'
                            : entry.status === 'service_identifier_only'
                              ? 'Identifiant de service'
                              : 'Prêt à brancher';
                  const statusColor =
                    entry.status === 'active_in_kora' || isWired
                      ? 'text-emerald-400'
                      : entry.status === 'catalog_api_ready'
                        ? 'text-[#FF6F52]'
                        : entry.status === 'github_reference' || entry.status === 'technical_doc'
                          ? 'text-zinc-300'
                          : 'text-[#F5A623]';

                  return (
                    <tr key={entry.id} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#F4EFE6]">{entry.name}</div>
                        <div className="mt-0.5 max-w-xs truncate text-zinc-500">{entry.notes}</div>
                      </td>
                      <td className="px-4 py-3 text-zinc-300 whitespace-nowrap">{entry.sectionLabel}</td>
                      <td className="px-4 py-3 font-mono-nums text-zinc-400">
                        {entry.url || 'Identifiant de service uniquement'}
                      </td>
                      <td className="px-4 py-3 text-zinc-300">{entry.role}</td>
                      <td className="px-4 py-3">
                        <div className={`font-medium ${statusColor}`}>{statusText}</div>
                        {entry.probeResult && (
                          <div className="mt-0.5 font-mono-nums text-[11px] text-zinc-400">
                            {entry.probeResult.reachable
                              ? `HTTP ${entry.probeResult.httpStatus ?? 200} · ${entry.probeResult.latencyMs} ms`
                              : `Inaccessible${entry.probeResult.httpStatus ? ` (HTTP ${entry.probeResult.httpStatus})` : ''} · ${entry.probeResult.latencyMs} ms`}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {entry.status === 'service_identifier_only' ? (
                          <span className="text-[11px] font-medium text-[#F5A623] whitespace-nowrap">À résoudre</span>
                        ) : entry.status === 'unverified_research' ? (
                          <span className="text-[11px] text-zinc-500 whitespace-nowrap">Audit uniquement</span>
                        ) : entry.url ? (
                          <button
                            type="button"
                            disabled={isWired || wiringId === entry.id}
                            onClick={async () => {
                              setWiringId(entry.id);
                              setFeedback(null);
                              try {
                                const updated = await koraApi.wireResearchEntry(entry.id);
                                setResearchRegistry(updated);
                                await loadOverview();
                                setFeedback({ type: 'ok', text: `${entry.name} branché dans KORA.` });
                              } catch (err) {
                                setFeedback({
                                  type: 'err',
                                  text: err instanceof Error ? err.message : 'Branchement impossible.',
                                });
                              } finally {
                                setWiringId(null);
                              }
                            }}
                            className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
                              isWired
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'border border-[#FF5533]/40 bg-[#FF5533]/10 text-[#FF6F52] hover:bg-[#FF5533]/20'
                            }`}
                          >
                            {isWired ? 'Branché' : wiringId === entry.id ? '...' : 'Brancher'}
                          </button>
                        ) : (
                          <span className="text-[11px] text-zinc-500">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : activeTab === 'players' ? (
        <div className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {players.map((pl) => {
            const pCheck = verifyReport?.playersCheck.find((c) => c.id === pl.id);
            return (
              <div key={pl.id} className="flex flex-col justify-between rounded-xl border border-white/10 bg-[#131214] p-5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-base font-bold text-[#F4EFE6]">
                      {pl.codename} <span className="text-xs font-normal text-zinc-400">({pl.engine})</span>
                    </h3>
                    <span
                      className={`text-xs font-medium ${
                        pl.enabled ? 'text-emerald-400' : 'text-zinc-400'
                      }`}
                    >
                      {pl.enabled ? 'Actif' : 'Inactif'}
                    </span>
                  </div>
                  <p className="mt-1 font-mono-nums text-xs text-zinc-400">{pl.baseUrl}</p>
                  {pCheck && (
                    <p className={`mt-1 text-[11px] font-mono-nums ${pCheck.reachable ? 'text-emerald-400' : 'text-red-400'}`}>
                      {pCheck.reachable ? `Joignable · HTTP ${pCheck.status} (${pCheck.latencyMs} ms)` : `Inaccessible (${pCheck.latencyMs} ms)`}
                    </p>
                  )}
                  <p className="mt-2.5 text-xs leading-relaxed text-zinc-300">{pl.notes}</p>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3">
                  <span className="text-xs text-zinc-400">
                    {pl.authorizationStatus === 'authorized' ? 'Lecteur certifié' : 'Source autorisée requise'}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      setFeedback(null);
                      try {
                        const res = await koraApi.updatePlayer(pl.id, { enabled: !pl.enabled });
                        setPlayers((prev) => prev.map((x) => (x.id === pl.id ? res.player : x)));
                      } catch (err) {
                        setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Action impossible.' });
                      }
                    }}
                    className="rounded-lg border border-white/15 bg-[#1C1A1E] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-[#FF5533]"
                  >
                    {pl.enabled ? 'Désactiver' : 'Activer'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : activeTab === 'secrets' ? (
        <div className="mt-6 space-y-4">
          {apiKeys.map((k) => (
            <div
              key={k.keyName}
              className="flex flex-col justify-between gap-4 rounded-xl border border-white/10 bg-[#131214] p-5 sm:flex-row sm:items-center"
            >
              <div>
                <h3 className="font-display text-sm font-semibold text-[#F4EFE6]">{k.label}</h3>
                <p className="mt-1 text-xs text-zinc-400 font-mono-nums">
                  {k.configured
                    ? `Configurée (${k.source === 'env' ? 'Variable serveur' : 'Coffre chiffré'}) · ${k.masked}`
                    : 'Non configurée — les connecteurs publics gratuits restent actifs.'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="password"
                  value={keyInputs[k.keyName] ?? ''}
                  onChange={(e) => setKeyInputs((prev) => ({ ...prev, [k.keyName]: e.target.value }))}
                  placeholder="Nouvelle clé API..."
                  className="w-56 rounded-lg border border-white/15 bg-[#09090B] px-3 py-2 text-xs text-[#F4EFE6] placeholder-zinc-500 focus:border-[#FF5533] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleSaveApiKey(k.keyName)}
                  className="rounded-lg bg-[#FF5533] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-[#FF6B4D] whitespace-nowrap"
                >
                  Enregistrer
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : activeTab === 'requests' ? (
        <div className="mt-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FF5533]/25 bg-[#131214] p-5">
            <div>
              <h2 className="font-display text-base font-bold text-[#F4EFE6]">
                Suggestions des utilisateurs ({requests.length})
              </h2>
              <p className="mt-1 text-xs text-zinc-400">
                Demandes d’ajout de films, séries ou animes VF/VOSTFR soumises depuis la recherche et les fiches média.
              </p>
            </div>
            <span className="font-mono-nums text-xs text-[#FF6F52]">
              {requests.filter((r) => r.status === 'pending').length} en attente
            </span>
          </div>

          {requests.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-[#131214] p-10 text-center text-xs text-zinc-400">
              Aucune suggestion soumise pour le moment.
            </div>
          ) : (
            <div className="space-y-2.5">
              {requests.map((req) => (
                <div
                  key={req.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#131214] p-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-sm font-bold text-[#F4EFE6]">{req.title}</span>
                      <span className="rounded bg-[#1C1A1E] px-2 py-0.5 text-[10px] font-semibold uppercase text-zinc-300">
                        {req.category}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                          req.status === 'pending'
                            ? 'bg-[#F5A623]/20 text-[#F5A623]'
                            : req.status === 'fulfilled'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-red-500/20 text-red-300'
                        }`}
                      >
                        {req.status === 'pending'
                          ? 'En attente'
                          : req.status === 'fulfilled'
                            ? 'Ajouté'
                            : 'Refusé'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-zinc-400">
                      Demandé par <strong className="text-zinc-200">{req.requestedBy}</strong> ·{' '}
                      <span className="font-mono-nums">
                        {new Date(req.createdAt).toLocaleDateString('fr-FR')}
                      </span>
                      {req.externalId ? ` · ID: ${req.externalId}` : ''}
                    </p>
                    {req.note && <p className="mt-1 text-xs text-zinc-300">{req.note}</p>}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handlePrefillStreamFromRequest(req)}
                      className="rounded-lg bg-[#FF5533] px-3 py-1.5 text-xs font-bold text-[#09090B] hover:bg-[#FF6B4D] whitespace-nowrap"
                    >
                      Ajouter flux
                    </button>
                    {req.status !== 'fulfilled' && (
                      <button
                        type="button"
                        onClick={() => void handleUpdateRequestStatus(req.id, 'fulfilled')}
                        className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 whitespace-nowrap"
                      >
                        Traité
                      </button>
                    )}
                    {req.status !== 'rejected' && (
                      <button
                        type="button"
                        onClick={() => void handleUpdateRequestStatus(req.id, 'rejected')}
                        className="rounded-lg border border-white/15 bg-[#1C1A1E] px-3 py-1.5 text-xs font-medium text-zinc-300 hover:border-red-500/50 hover:text-red-300 whitespace-nowrap"
                      >
                        Rejeter
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="mt-6 space-y-6">
          <form
            onSubmit={handleAddStream}
            className="grid gap-3 rounded-xl border border-white/10 bg-[#131214] p-5 md:grid-cols-6"
          >
            <input
              type="text"
              required
              value={streamMediaId}
              onChange={(e) => setStreamMediaId(e.target.value)}
              placeholder="ID média (ex: open:sintel)"
              className="rounded-lg border border-white/15 bg-[#09090B] px-3 py-2 text-xs text-[#F4EFE6] placeholder-zinc-500 focus:border-[#FF5533] focus:outline-none"
            />
            <input
              type="text"
              required
              value={streamTitle}
              onChange={(e) => setStreamTitle(e.target.value)}
              placeholder="Titre"
              className="rounded-lg border border-white/15 bg-[#09090B] px-3 py-2 text-xs text-[#F4EFE6] placeholder-zinc-500 focus:border-[#FF5533] focus:outline-none"
            />
            <input
              type="url"
              required
              value={streamUrl}
              onChange={(e) => setStreamUrl(e.target.value)}
              placeholder="URL HLS (.m3u8) ou MP4 autorisée"
              className="rounded-lg border border-white/15 bg-[#09090B] px-3 py-2 text-xs text-[#F4EFE6] placeholder-zinc-500 focus:border-[#FF5533] focus:outline-none md:col-span-2"
            />
            <input
              type="text"
              required
              value={streamLicense}
              onChange={(e) => setStreamLicense(e.target.value)}
              placeholder="Licence / Diffuseur"
              className="rounded-lg border border-white/15 bg-[#09090B] px-3 py-2 text-xs text-[#F4EFE6] placeholder-zinc-500 focus:border-[#FF5533] focus:outline-none"
            />
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={streamCategory}
                onChange={(e) => setStreamCategory(e.target.value as 'movies' | 'series' | 'anime')}
                aria-label="Catégorie"
                className="rounded-lg border border-white/15 bg-[#09090B] px-2 py-2 text-xs text-[#F4EFE6]"
              >
                <option value="movies">Films</option>
                <option value="series">Séries</option>
                <option value="anime">Anime</option>
              </select>
              <select
                value={streamType}
                onChange={(e) => setStreamType(e.target.value as 'hls' | 'mp4')}
                className="rounded-lg border border-white/15 bg-[#09090B] px-2 py-2 text-xs text-[#F4EFE6]"
              >
                <option value="hls">HLS</option>
                <option value="mp4">MP4</option>
              </select>
              <input
                type="date"
                value={streamExpiresAt}
                onChange={(e) => setStreamExpiresAt(e.target.value)}
                title="Expiration licence (optionnel)"
                className="w-28 rounded-lg border border-white/15 bg-[#09090B] px-2 py-2 text-xs text-zinc-200 focus:border-[#FF5533] focus:outline-none"
              />
              <button
                type="submit"
                className="flex-1 rounded-lg bg-[#FF5533] px-3 py-2 text-xs font-bold text-[#09090B] hover:bg-[#FF6B4D] whitespace-nowrap"
              >
                Ajouter flux
              </button>
            </div>
          </form>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-white/10 bg-[#131214] p-5">
              <h3 className="font-display text-sm font-semibold text-[#F4EFE6]">
                Flux vidéo autorisés ({streams.length})
              </h3>
              <div className="mt-3 space-y-2.5">
                {streams.map((s) => {
                  const check = verifyReport?.streamsCheck.find((c) => c.id === s.id);
                  return (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#09090B] px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[#F4EFE6]">
                          {s.title} · {s.quality} ({s.player_type.toUpperCase()})
                        </p>
                        <p className="truncate text-zinc-400">
                          {s.license_label}
                          {s.expires_at ? ` · Exp. ${new Date(s.expires_at).toLocaleDateString('fr-FR')}` : ''}
                          {check ? ` · HTTP ${check.status ?? 'ERR'} (${check.latencyMs} ms)` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await koraApi.deleteAuthorizedStream(s.id);
                          setStreams(res.authorizedStreams as typeof streams);
                        }}
                        aria-label="Supprimer le flux"
                        className="text-zinc-400 hover:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#131214] p-5">
              <h3 className="font-display text-sm font-semibold text-[#F4EFE6]">
                Architecture &amp; Points d’API KORA
              </h3>
              <p className="mt-1 text-xs text-zinc-400">
                Endpoints actifs sur ce serveur KORA : /api/homepage, /api/trending, /api/search/:query, /api/info/:movieId, /api/sources/:movieId, /api/download/:encodedVideoUrl, /api/recommendations/:userId, /api/history/:userId.
              </p>
              {mirrors.length === 0 ? (
                <div className="mt-3 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3.5 py-2.5 text-xs text-emerald-300">
                  Mode propre activé : seuls les flux directement jouables et téléchargeables en VF / VOSTFR sont affichés aux utilisateurs.
                </div>
              ) : (
                <ul className="mt-3 space-y-1.5 text-xs font-mono-nums text-zinc-300">
                  {mirrors.map((m) => {
                    const check = verifyReport?.mirrorsCheck.find((c) => c.url === m);
                    return (
                      <li key={m} className="flex items-center justify-between rounded-lg bg-[#09090B] px-3 py-2">
                        <span>{m}</span>
                        <span className={check?.reachable ? 'text-emerald-400' : 'text-[#F5A623]'}>
                          {check ? (check.reachable ? `HTTP ${check.status} (${check.latencyMs}ms)` : 'Hors ligne') : 'Vérification requise'}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
