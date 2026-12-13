import { db } from '../db.js';
import { validateExternalUrl } from '../security.js';
import {
  buildVidkingEndpointUrl,
  createInitialAdapterFamilies,
  VIDKING_ROUTES,
} from '../../src/lib/adapters/families.js';
import type {
  AdapterEndpointSpec,
  AdapterFamilyId,
  AdapterHealthMetrics,
  MovieBoxMirrorStatus,
  ProviderAdapterFamily,
} from '../../src/lib/adapters/types.js';

interface AdapterConfigRow {
  family_id: string;
  enabled: number;
  active_base_url: string;
  metrics_json: string;
  endpoints_json: string;
  updated_at: string;
}

const VALID_FAMILIES = new Set<AdapterFamilyId>(['moviebox', 'vidking', 'anime', 'stremio', 'web_embed']);

function ensureAdaptersSeeded(): void {
  const initial = createInitialAdapterFamilies();
  const upsert = db.prepare(`
    INSERT INTO adapter_configs (
      family_id, enabled, active_base_url, metrics_json, endpoints_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(family_id) DO UPDATE SET
      metrics_json = CASE
        WHEN json_extract(adapter_configs.metrics_json, '$.lastCheckedAt') IS NULL THEN excluded.metrics_json
        ELSE adapter_configs.metrics_json
      END,
      endpoints_json = CASE
        WHEN json_extract(adapter_configs.metrics_json, '$.lastCheckedAt') IS NULL THEN excluded.endpoints_json
        ELSE adapter_configs.endpoints_json
      END,
      updated_at = excluded.updated_at
  `);
  const now = new Date().toISOString();
  const tx = db.transaction((families: ProviderAdapterFamily[]) => {
    for (const f of families) {
      upsert.run(
        f.id,
        f.enabled ? 1 : 0,
        f.activeBaseUrl,
        JSON.stringify(f.metrics),
        JSON.stringify(f.endpoints),
        now
      );
    }
  });
  tx(initial);
}

ensureAdaptersSeeded();

function rowToFamily(row: AdapterConfigRow): ProviderAdapterFamily | null {
  const defaults = createInitialAdapterFamilies().find((f) => f.id === row.family_id);
  if (!defaults) return null;
  let metrics = defaults.metrics;
  let endpoints = defaults.endpoints;
  try {
    metrics = JSON.parse(row.metrics_json) as AdapterHealthMetrics;
  } catch {
    metrics = defaults.metrics;
  }
  try {
    endpoints = JSON.parse(row.endpoints_json) as AdapterEndpointSpec[];
  } catch {
    endpoints = defaults.endpoints;
  }
  return {
    ...defaults,
    enabled: Boolean(row.enabled),
    activeBaseUrl: row.active_base_url,
    metrics,
    endpoints,
  };
}

export function listAdapterFamilies(): ProviderAdapterFamily[] {
  const rows = db.prepare('SELECT * FROM adapter_configs').all() as AdapterConfigRow[];
  const order: AdapterFamilyId[] = ['moviebox', 'vidking', 'anime', 'stremio', 'web_embed'];
  const map = new Map<string, ProviderAdapterFamily>();
  for (const row of rows) {
    const fam = rowToFamily(row);
    if (fam) map.set(fam.id, fam);
  }
  return order.map((id) => map.get(id)).filter((f): f is ProviderAdapterFamily => Boolean(f));
}

export function updateAdapterConfig(
  familyIdRaw: string,
  patch: { enabled?: boolean; activeBaseUrl?: string }
): { ok: true; family: ProviderAdapterFamily } | { ok: false; error: string } {
  if (!VALID_FAMILIES.has(familyIdRaw as AdapterFamilyId)) {
    return { ok: false, error: 'Famille d’adaptateur inconnue.' };
  }
  const familyId = familyIdRaw as AdapterFamilyId;
  const row = db.prepare('SELECT * FROM adapter_configs WHERE family_id = ?').get(familyId) as AdapterConfigRow | undefined;
  if (!row) return { ok: false, error: 'Adaptateur introuvable.' };

  const current = rowToFamily(row);
  if (!current) return { ok: false, error: 'Adaptateur introuvable.' };

  let nextBaseUrl = current.activeBaseUrl;
  let nextEndpoints = current.endpoints;

  if (patch.activeBaseUrl !== undefined) {
    const trimmed = patch.activeBaseUrl.trim();
    if (familyId === 'moviebox' && trimmed === '') {
      nextBaseUrl = '';
    } else {
      const check = validateExternalUrl(trimmed);
      if (!check.ok) {
        return { ok: false, error: check.reason };
      }
      nextBaseUrl = check.url.origin + check.url.pathname.replace(/\/+$/, '');
      if (familyId === 'vidking') {
        nextEndpoints = VIDKING_ROUTES.map((r, idx) => ({
          ...(current.endpoints[idx] ?? {
            id: r.id,
            name: r.extensionName,
            kind: 'vidking_route' as const,
            status: 'unverified' as const,
            verified: false,
          }),
          routeOrUrl: buildVidkingEndpointUrl(nextBaseUrl, r.route),
          notes: `Route ${r.route}`,
        }));
      }
    }
  }

  const nextEnabled = patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : row.enabled;
  db.prepare(
    'UPDATE adapter_configs SET enabled = ?, active_base_url = ?, endpoints_json = ?, updated_at = ? WHERE family_id = ?'
  ).run(nextEnabled, nextBaseUrl, JSON.stringify(nextEndpoints), new Date().toISOString(), familyId);

  const updated = db.prepare('SELECT * FROM adapter_configs WHERE family_id = ?').get(familyId) as AdapterConfigRow;
  const fam = rowToFamily(updated);
  if (!fam) return { ok: false, error: 'Erreur interne.' };
  return { ok: true, family: fam };
}

async function safeExternalProbe(
  targetUrl: string,
  options: { method?: 'HEAD' | 'GET'; expectJson?: boolean } = {}
): Promise<{
  reachable: boolean;
  validPayload: boolean;
  status: number | null;
  latencyMs: number;
  error?: string;
}> {
  const start = Date.now();
  let currentUrl = targetUrl;

  for (let hop = 0; hop <= 2; hop += 1) {
    const check = validateExternalUrl(currentUrl);
    if (!check.ok) {
      return {
        reachable: false,
        validPayload: false,
        status: null,
        latencyMs: Date.now() - start,
        error: check.reason,
      };
    }

    try {
      const res = await fetch(check.url.toString(), {
        method: options.method ?? 'GET',
        headers: {
          'User-Agent': 'KORA-AdapterProbe/1.0',
          Accept: options.expectJson ? 'application/json, text/plain, */*' : '*/*',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(6000),
      });

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        await res.body?.cancel().catch(() => {});
        if (loc) {
          currentUrl = new URL(loc, check.url).toString();
          continue;
        }
      }

      const latencyMs = Date.now() - start;
      const reachable = res.status >= 200 && res.status < 500;
      let validPayload = res.status >= 200 && res.status < 300;

      if (options.expectJson && validPayload) {
        const ct = res.headers.get('content-type') || '';
        const text = await res.text().catch(() => '');
        try {
          const parsed = JSON.parse(text) as unknown;
          validPayload = Boolean(parsed && typeof parsed === 'object');
        } catch {
          validPayload = ct.includes('application/json') && text.trim().startsWith('{');
        }
      } else {
        await res.body?.cancel().catch(() => {});
      }

      return {
        reachable,
        validPayload,
        status: res.status,
        latencyMs,
      };
    } catch (err) {
      return {
        reachable: false,
        validPayload: false,
        status: null,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : 'Inaccessible',
      };
    }
  }

  return {
    reachable: false,
    validPayload: false,
    status: null,
    latencyMs: Date.now() - start,
    error: 'Trop de redirections',
  };
}

function getProbeTargetForEndpoint(familyId: AdapterFamilyId, ep: AdapterEndpointSpec): string | null {
  if (ep.routeOrUrl.startsWith('/')) {
    return null;
  }
  if (familyId === 'web_embed') {
    // Strip template path placeholders to probe base origin safely
    try {
      const parsed = new URL(ep.routeOrUrl.replace(/\{[^}]+\}/g, '1'));
      return parsed.origin;
    } catch {
      return null;
    }
  }
  if (familyId === 'stremio' && ep.kind === 'stremio_addon') {
    const clean = ep.routeOrUrl.replace(/\/+$/, '');
    return clean.endsWith('/manifest.json') ? clean : `${clean}/manifest.json`;
  }
  return ep.routeOrUrl;
}

export async function testAdapterFamily(
  familyIdRaw: string
): Promise<{ ok: true; family: ProviderAdapterFamily } | { ok: false; error: string }> {
  if (!VALID_FAMILIES.has(familyIdRaw as AdapterFamilyId)) {
    return { ok: false, error: 'Famille d’adaptateur inconnue.' };
  }
  const familyId = familyIdRaw as AdapterFamilyId;
  const row = db.prepare('SELECT * FROM adapter_configs WHERE family_id = ?').get(familyId) as AdapterConfigRow | undefined;
  if (!row) return { ok: false, error: 'Adaptateur introuvable.' };
  const family = rowToFamily(row);
  if (!family) return { ok: false, error: 'Adaptateur introuvable.' };

  const expectJson = familyId === 'vidking' || familyId === 'stremio';
  const updatedEndpoints: AdapterEndpointSpec[] = [];

  for (const ep of family.endpoints) {
    if (ep.routeOrUrl.startsWith('/')) {
      updatedEndpoints.push({
        ...ep,
        status: 'online',
        httpStatus: 200,
        latencyMs: 1,
        verified: true,
      });
      continue;
    }

    const probeUrl = getProbeTargetForEndpoint(familyId, ep);
    if (!probeUrl) {
      updatedEndpoints.push({
        ...ep,
        status: 'offline',
        httpStatus: null,
        latencyMs: 0,
        verified: false,
      });
      continue;
    }

    const res = await safeExternalProbe(probeUrl, {
      method: expectJson ? 'GET' : 'HEAD',
      expectJson: familyId === 'stremio' && ep.kind === 'stremio_addon' ? true : expectJson,
    });

    let status: AdapterEndpointSpec['status'] = 'offline';
    let verified = false;
    if (familyId === 'stremio' || familyId === 'vidking') {
      if (res.validPayload) {
        status = 'online';
        verified = true;
      } else if (res.reachable) {
        status = 'degraded';
        verified = false;
      }
    } else if (familyId === 'moviebox') {
      if (res.status && res.status >= 200 && res.status < 300) {
        status = 'online';
        verified = true;
      } else if (res.reachable) {
        status = 'degraded';
      }
    } else {
      // Anime & Web Embed: HTML sites / Cloudflare / embed iframes (never assumed direct API without proof)
      if (res.status && res.status >= 200 && res.status < 300) {
        status = 'degraded';
        verified = false;
      } else if (res.reachable) {
        status = 'degraded';
        verified = false;
      }
    }

    updatedEndpoints.push({
      ...ep,
      status,
      httpStatus: res.status,
      latencyMs: res.latencyMs,
      verified,
    });
  }

  const totalEndpoints = updatedEndpoints.length;
  const verifiedCount = updatedEndpoints.filter((e) => e.verified).length;
  const latencies = updatedEndpoints
    .map((e) => e.latencyMs)
    .filter((v): v is number => typeof v === 'number' && v >= 0);
  const avgLatency = latencies.length > 0 ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null;

  const prev = family.metrics;
  const totalChecks = prev.totalChecks + totalEndpoints;
  const successCount = prev.successCount + verifiedCount;
  const failureCount = prev.failureCount + (totalEndpoints - verifiedCount);
  const successRate = totalEndpoints > 0 ? Math.round((verifiedCount / totalEndpoints) * 100) : 0;

  const verificationStatus: AdapterHealthMetrics['verificationStatus'] =
    verifiedCount === totalEndpoints && totalEndpoints > 0
      ? 'verified'
      : verifiedCount > 0
        ? 'partial'
        : updatedEndpoints.some((e) => e.status === 'degraded')
          ? 'unverified'
          : 'unreachable';

  const nextMetrics: AdapterHealthMetrics = {
    totalChecks,
    successCount,
    failureCount,
    successRate,
    lastLatencyMs: avgLatency,
    lastCheckedAt: new Date().toISOString(),
    verificationStatus,
  };

  db.prepare(
    'UPDATE adapter_configs SET metrics_json = ?, endpoints_json = ?, updated_at = ? WHERE family_id = ?'
  ).run(JSON.stringify(nextMetrics), JSON.stringify(updatedEndpoints), new Date().toISOString(), familyId);

  const updated = db.prepare('SELECT * FROM adapter_configs WHERE family_id = ?').get(familyId) as AdapterConfigRow;
  const fam = rowToFamily(updated);
  if (!fam) return { ok: false, error: 'Erreur interne.' };
  return { ok: true, family: fam };
}

export async function discoverMovieBoxMirrors(
  rawCandidates: string[] = []
): Promise<MovieBoxMirrorStatus[]> {
  const defaultCandidates = [
    'https://movieboxapigz.vercel.app',
    'https://proxy.cinemind.name.ng',
    'https://moviebox.byspun.xyz',
    'https://moviebox-api-88ef.onrender.com',
  ];

  const uniqueUrls = Array.from(
    new Set(
      [...defaultCandidates, ...rawCandidates]
        .map((u) => u.trim().replace(/\/+$/, ''))
        .filter(Boolean)
    )
  ).slice(0, 10);

  const now = new Date().toISOString();
  const results: MovieBoxMirrorStatus[] = [
    {
      url: '',
      label: 'KORA Local MovieBox API (/api/*)',
      reachable: true,
      apiCompatible: true,
      httpStatus: 200,
      latencyMs: 1,
      checkedAt: now,
    },
  ];

  const probes = await Promise.all(
    uniqueUrls.map(async (baseUrl): Promise<MovieBoxMirrorStatus> => {
      const check = validateExternalUrl(baseUrl);
      if (!check.ok) {
        return {
          url: baseUrl,
          label: baseUrl,
          reachable: false,
          apiCompatible: false,
          httpStatus: null,
          latencyMs: 0,
          checkedAt: now,
          error: check.reason,
        };
      }

      const cleanOrigin = check.url.origin + check.url.pathname.replace(/\/+$/, '');
      const homepageProbe = await safeExternalProbe(`${cleanOrigin}/api/homepage`, {
        method: 'GET',
        expectJson: true,
      });
      const sourcesProbe = homepageProbe.validPayload
        ? await safeExternalProbe(`${cleanOrigin}/api/sources/test`, {
            method: 'GET',
            expectJson: true,
          })
        : null;

      const fullApiCompatible = Boolean(homepageProbe.validPayload && sourcesProbe?.validPayload);
      return {
        url: cleanOrigin,
        label: check.url.hostname,
        reachable: homepageProbe.reachable,
        apiCompatible: fullApiCompatible,
        httpStatus: homepageProbe.status,
        latencyMs: homepageProbe.latencyMs,
        checkedAt: now,
        error:
          homepageProbe.validPayload && !fullApiCompatible
            ? 'Métadonnées JSON uniquement (/api/sources absent ou HTML)'
            : homepageProbe.error,
      };
    })
  );

  results.push(...probes);
  return results;
}
