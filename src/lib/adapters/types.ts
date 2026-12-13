export type AdapterFamilyId = 'moviebox' | 'vidking' | 'anime' | 'stremio' | 'web_embed';

export type AdapterVerificationStatus = 'verified' | 'partial' | 'unverified' | 'unreachable';

export interface AdapterHealthMetrics {
  totalChecks: number;
  successCount: number;
  failureCount: number;
  successRate: number;
  lastLatencyMs: number | null;
  lastCheckedAt: string | null;
  verificationStatus: AdapterVerificationStatus;
}

export interface AdapterEndpointSpec {
  id: string;
  name: string;
  routeOrUrl: string;
  secondaryUrl?: string;
  kind: 'vidking_route' | 'anime_host' | 'stremio_addon' | 'web_embed' | 'moviebox_mirror' | 'external_api';
  status: 'online' | 'unverified' | 'offline' | 'degraded';
  httpStatus?: number | null;
  latencyMs?: number | null;
  verified: boolean;
  notes?: string;
}

export interface ProviderAdapterFamily {
  id: AdapterFamilyId;
  name: string;
  description: string;
  repositoryRef: string;
  enabled: boolean;
  activeBaseUrl: string;
  fallbackMode: boolean;
  metrics: AdapterHealthMetrics;
  endpoints: AdapterEndpointSpec[];
}

export interface MovieBoxMirrorStatus {
  url: string;
  label: string;
  reachable: boolean;
  apiCompatible: boolean;
  httpStatus: number | null;
  latencyMs: number;
  checkedAt: string;
  error?: string;
}
