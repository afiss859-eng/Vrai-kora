import type { FailoverDomainChain, FailoverProviderState, FailoverStatusSnapshot } from '../../src/types/kora.js';

export type FailoverDomain = 'movies' | 'series' | 'anime' | 'manga' | 'football';

interface InternalProviderState extends FailoverProviderState {
  domain: FailoverDomain;
  basePriority: number;
}

const DOMAIN_LABELS: Record<FailoverDomain, string> = {
  movies: 'Films & Vidéo Ouverte',
  series: 'Séries & Épisodes',
  anime: 'Anime (Catalogue & Flux)',
  manga: 'Manga (VF Prioritaire)',
  football: 'Football & Scores Live',
};

const SEED_CHAINS: Record<FailoverDomain, Array<{ id: string; name: string; priority: number }>> = {
  movies: [
    { id: 'svc-open-cinema', name: 'Internet Archive (VF / HD)', priority: 1 },
    { id: 'svc-mediaccc', name: 'Media.ccc.de', priority: 2 },
    { id: 'svc-wikimedia-open', name: 'Wikimedia Commons', priority: 3 },
    { id: 'svc-stremio', name: 'Stremio Cinemeta', priority: 4 },
    { id: 'svc-tmdb', name: 'TMDB Catalog', priority: 5 },
    { id: 'svc-pixabay', name: 'Pixabay / Pexels HD', priority: 6 },
  ],
  series: [
    { id: 'svc-open-cinema', name: 'Internet Archive (Séries)', priority: 1 },
    { id: 'svc-stremio', name: 'Stremio Cinemeta Séries', priority: 2 },
    { id: 'svc-tmdb', name: 'TMDB Séries', priority: 3 },
  ],
  anime: [
    { id: 'svc-anilist', name: 'AniList GraphQL', priority: 1 },
    { id: 'svc-kitsu', name: 'Kitsu JSON:API', priority: 2 },
    { id: 'svc-jikan', name: 'Jikan (MyAnimeList)', priority: 3 },
    { id: 'svc-open-cinema', name: 'Internet Archive Animation VF', priority: 4 },
    { id: 'svc-wikimedia-open', name: 'Wikimedia Animation', priority: 5 },
  ],
  manga: [
    { id: 'svc-mangadex', name: 'MangaDex API (VF Prioritaire)', priority: 1 },
  ],
  football: [
    { id: 'svc-thesportsdb', name: 'ESPN / TheSportsDB Live', priority: 1 },
    { id: 'svc-sportslivenow', name: 'SportsLiveNow / SportsNow BFF', priority: 2 },
  ],
};

const COOLDOWN_MS = 120_000;
const stateMap = new Map<string, InternalProviderState>();
let lastSwitchEvent: FailoverStatusSnapshot['lastSwitch'] = null;

function ensureInitialized(): void {
  if (stateMap.size > 0) return;
  for (const domain of Object.keys(SEED_CHAINS) as FailoverDomain[]) {
    for (const p of SEED_CHAINS[domain]) {
      const key = `${domain}:${p.id}`;
      stateMap.set(key, {
        domain,
        id: p.id,
        name: p.name,
        priority: p.priority,
        basePriority: p.priority,
        status: 'online',
        consecutiveFailures: 0,
        latencyMs: null,
        lastCheckedAt: null,
        cooldownUntil: null,
        lastError: null,
      });
    }
  }
}

function getDomainProviders(domain: FailoverDomain): InternalProviderState[] {
  ensureInitialized();
  const now = Date.now();
  const list: InternalProviderState[] = [];
  for (const item of stateMap.values()) {
    if (item.domain !== domain) continue;
    if (item.cooldownUntil && new Date(item.cooldownUntil).getTime() <= now) {
      item.cooldownUntil = null;
      item.status = 'degraded';
      item.consecutiveFailures = 1;
    }
    list.push(item);
  }
  return list.sort((a, b) => {
    const aCd = a.cooldownUntil ? 1 : 0;
    const bCd = b.cooldownUntil ? 1 : 0;
    if (aCd !== bCd) return aCd - bCd;
    return a.priority - b.priority;
  });
}

export function recordProviderOutcome(
  domain: FailoverDomain,
  providerId: string,
  outcome: { ok: boolean; latencyMs?: number; error?: string }
): void {
  ensureInitialized();
  const key = `${domain}:${providerId}`;
  const entry = stateMap.get(key);
  if (!entry) return;

  const now = new Date();
  entry.lastCheckedAt = now.toISOString();
  if (typeof outcome.latencyMs === 'number') {
    entry.latencyMs = Math.round(outcome.latencyMs);
  }

  if (outcome.ok) {
    entry.status = 'online';
    entry.consecutiveFailures = 0;
    entry.cooldownUntil = null;
    entry.lastError = null;
    return;
  }

  entry.consecutiveFailures += 1;
  entry.lastError = outcome.error || 'Délai ou réponse invalide';
  if (entry.consecutiveFailures >= 2) {
    entry.status = 'cooldown';
    entry.cooldownUntil = new Date(now.getTime() + COOLDOWN_MS).toISOString();
    const candidates = getDomainProviders(domain).filter((p) => p.id !== providerId && p.status !== 'cooldown');
    if (candidates[0]) {
      lastSwitchEvent = {
        domain,
        fromProvider: entry.name,
        toProvider: candidates[0].name,
        reason: entry.lastError,
        at: now.toISOString(),
      };
    }
  } else {
    entry.status = 'degraded';
  }
}

export async function executeWithFailover<T>(
  domain: FailoverDomain,
  candidates: Array<{
    providerId: string;
    label: string;
    run: () => Promise<T>;
    isEmpty?: (val: T) => boolean;
  }>
): Promise<{ result: T | null; usedProviderId: string | null; usedProviderName: string | null; switchedFrom?: string }> {
  const orderedIds = getDomainProviders(domain).map((p) => p.id);
  const sorted = [...candidates].sort((a, b) => {
    const ai = orderedIds.indexOf(a.providerId);
    const bi = orderedIds.indexOf(b.providerId);
    return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
  });

  let switchedFrom: string | undefined;

  for (let i = 0; i < sorted.length; i += 1) {
    const candidate = sorted[i];
    const start = Date.now();
    try {
      const value = await candidate.run();
      const empty = candidate.isEmpty ? candidate.isEmpty(value) : value === null || value === undefined;
      if (empty) {
        recordProviderOutcome(domain, candidate.providerId, {
          ok: false,
          latencyMs: Date.now() - start,
          error: 'Aucun résultat exploitable',
        });
        if (!switchedFrom && i < sorted.length - 1) switchedFrom = candidate.label;
        continue;
      }
      recordProviderOutcome(domain, candidate.providerId, {
        ok: true,
        latencyMs: Date.now() - start,
      });
      return {
        result: value,
        usedProviderId: candidate.providerId,
        usedProviderName: candidate.label,
        switchedFrom,
      };
    } catch (err) {
      recordProviderOutcome(domain, candidate.providerId, {
        ok: false,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : 'Erreur réseau',
      });
      if (!switchedFrom && i < sorted.length - 1) switchedFrom = candidate.label;
    }
  }

  return { result: null, usedProviderId: null, usedProviderName: null, switchedFrom };
}

export function setPreferredProvider(
  domain: FailoverDomain,
  providerId: string
): { ok: boolean; error?: string; snapshot: FailoverStatusSnapshot } {
  ensureInitialized();
  const targetKey = `${domain}:${providerId}`;
  const target = stateMap.get(targetKey);
  if (!target) {
    return { ok: false, error: 'Fournisseur introuvable dans cette chaîne de bascule.', snapshot: getFailoverStatusSnapshot() };
  }

  const domainProviders = getDomainProviders(domain);
  const previousActive = domainProviders[0];
  let rank = 2;
  for (const p of domainProviders) {
    if (p.id === providerId) {
      p.priority = 1;
      p.status = 'online';
      p.cooldownUntil = null;
      p.consecutiveFailures = 0;
    } else {
      p.priority = rank;
      rank += 1;
    }
  }

  if (previousActive && previousActive.id !== providerId) {
    lastSwitchEvent = {
      domain,
      fromProvider: previousActive.name,
      toProvider: target.name,
      reason: 'Bascule manuelle administrateur',
      at: new Date().toISOString(),
    };
  }

  return { ok: true, snapshot: getFailoverStatusSnapshot() };
}

export function getFailoverStatusSnapshot(): FailoverStatusSnapshot {
  ensureInitialized();
  const domains: FailoverDomainChain[] = (Object.keys(SEED_CHAINS) as FailoverDomain[]).map((domain) => {
    const providers = getDomainProviders(domain).map(({ domain: _d, basePriority: _bp, ...rest }) => rest);
    const active = providers.find((p) => p.status !== 'cooldown') ?? providers[0];
    return {
      domain,
      label: DOMAIN_LABELS[domain],
      activeProviderId: active?.id ?? '',
      activeProviderName: active?.name ?? 'Aucun',
      providers,
    };
  });

  return {
    updatedAt: new Date().toISOString(),
    autoFailoverEnabled: true,
    domains,
    lastSwitch: lastSwitchEvent,
  };
}
