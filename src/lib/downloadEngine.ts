import type { DownloadRecord, MediaCategory } from '../types/kora';
import { koraApi } from './api';

const DB_NAME = 'kora_offline_engine';
const DB_VERSION = 1;
const ITEMS_STORE = 'items';
const CHUNKS_STORE = 'chunks';
const WIFI_PREF_KEY = 'kora_download_wifi_only';
const LEGACY_HISTORY_KEY = 'kora_downloads_history';

export const CHUNK_SIZE_BYTES = 4 * 1024 * 1024; // 4 MB chunks to avoid proxy timeouts & mobile RAM spikes
export const MAX_CONCURRENT_DOWNLOADS = 2; // Concurrency cap for lightweight mobile devices (TECNO BG6m)

interface ChunkEntry {
  itemId: string;
  index: number;
  data: ArrayBuffer;
}

export interface OfflineMediaInput {
  id: string;
  title: string;
  poster: string;
  backdrop: string;
  category: MediaCategory;
}

export interface StartOfflineDownloadParams {
  existingId?: string;
  media: OfflineMediaInput;
  episodeLabel: string;
  quality: string;
  audioVersion: string;
  fileName: string;
  sourceUrl: string;
}

export interface OfflinePlaybackHandle {
  url: string;
  record: DownloadRecord;
  cleanup: () => void;
}

type DownloadListener = (records: DownloadRecord[]) => void;

interface NetworkInformationLike {
  type?: string;
  saveData?: boolean;
}

function getNetworkInfo(): NetworkInformationLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & {
    connection?: NetworkInformationLike;
    mozConnection?: NetworkInformationLike;
    webkitConnection?: NetworkInformationLike;
  };
  return nav.connection ?? nav.mozConnection ?? nav.webkitConnection ?? null;
}

export function isCellularConnection(): boolean {
  const info = getNetworkInfo();
  if (!info || !info.type) return false;
  return info.type === 'cellular';
}

export function getWifiOnlyMode(): boolean {
  try {
    return localStorage.getItem(WIFI_PREF_KEY) === '1';
  } catch {
    return false;
  }
}

export function setWifiOnlyMode(enabled: boolean): void {
  try {
    localStorage.setItem(WIFI_PREF_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage restriction
  }
}

function openEngineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponible dans ce navigateur.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(ITEMS_STORE)) {
        db.createObjectStore(ITEMS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(CHUNKS_STORE)) {
        const chunkStore = db.createObjectStore(CHUNKS_STORE, { keyPath: ['itemId', 'index'] });
        chunkStore.createIndex('by_item', 'itemId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Erreur ouverture IndexedDB.'));
  });
}

function reqToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Erreur IndexedDB.'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Transaction IndexedDB échouée.'));
    tx.onabort = () => reject(tx.error ?? new Error('Transaction IndexedDB annulée.'));
  });
}

class KoraOfflineDownloadEngine {
  private items: DownloadRecord[] = [];
  private listeners = new Set<DownloadListener>();
  private controllers = new Map<string, AbortController>();
  private pausedIds = new Set<string>();
  private initialized = false;
  private initPromise: Promise<DownloadRecord[]> | null = null;

  public subscribe(listener: DownloadListener): () => void {
    this.listeners.add(listener);
    listener([...this.items]);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getItems(): DownloadRecord[] {
    return [...this.items];
  }

  private emit() {
    const sorted = [...this.items].sort(
      (a, b) => Date.parse(b.downloadedAt) - Date.parse(a.downloadedAt)
    );
    this.items = sorted;
    try {
      // Keep lightweight metadata mirror (no binary blobs) for fast initial hydration
      localStorage.setItem(LEGACY_HISTORY_KEY, JSON.stringify(sorted.slice(0, 50)));
    } catch {
      // Ignore quota errors
    }
    for (const listener of this.listeners) {
      listener([...sorted]);
    }
  }

  public async init(): Promise<DownloadRecord[]> {
    if (this.initialized) return this.getItems();
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        const db = await openEngineDb();
        const tx = db.transaction(ITEMS_STORE, 'readonly');
        const store = tx.objectStore(ITEMS_STORE);
        const rows = (await reqToPromise(store.getAll())) as DownloadRecord[];
        db.close();

        // Any download that was interrupted mid-flight when tab closed becomes paused & resumable
        const normalized: DownloadRecord[] = rows.map((r) =>
          r.status === 'downloading'
            ? { ...r, status: 'paused', errorMessage: 'Interrompu — prêt à reprendre.' }
            : r
        );

        // Migrate metadata-only legacy records if IndexedDB is empty
        if (normalized.length === 0) {
          try {
            const raw = localStorage.getItem(LEGACY_HISTORY_KEY);
            if (raw) {
              const parsed = JSON.parse(raw) as DownloadRecord[];
              if (Array.isArray(parsed)) {
                for (const legacy of parsed) {
                  if (legacy?.id && legacy?.title) {
                    normalized.push({
                      ...legacy,
                      status: legacy.status ?? 'completed',
                    });
                  }
                }
              }
            }
          } catch {
            // Ignore corrupt legacy history
          }
        }

        this.items = normalized;
        this.initialized = true;
        await this.purgeExpiredOfflineDownloads();
        this.emit();
        return this.getItems();
      } catch {
        this.initialized = true;
        return [];
      } finally {
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  private async upsertRecord(record: DownloadRecord): Promise<void> {
    const idx = this.items.findIndex((i) => i.id === record.id);
    if (idx >= 0) {
      this.items[idx] = record;
    } else {
      this.items = [record, ...this.items];
    }
    this.emit();

    try {
      const db = await openEngineDb();
      const tx = db.transaction(ITEMS_STORE, 'readwrite');
      tx.objectStore(ITEMS_STORE).put(record);
      await txDone(tx);
      db.close();
    } catch {
      // Keep UI responsive even if IndexedDB write fails
    }
  }

  private async putChunk(itemId: string, index: number, data: ArrayBuffer): Promise<void> {
    const db = await openEngineDb();
    const tx = db.transaction(CHUNKS_STORE, 'readwrite');
    tx.objectStore(CHUNKS_STORE).put({ itemId, index, data } satisfies ChunkEntry);
    await txDone(tx);
    db.close();
  }

  private async deleteChunksForItem(itemId: string): Promise<void> {
    try {
      const db = await openEngineDb();
      const tx = db.transaction(CHUNKS_STORE, 'readwrite');
      const idx = tx.objectStore(CHUNKS_STORE).index('by_item');
      const keys = await reqToPromise(idx.getAllKeys(IDBKeyRange.only(itemId)));
      for (const k of keys) {
        tx.objectStore(CHUNKS_STORE).delete(k);
      }
      await txDone(tx);
      db.close();
    } catch {
      // Ignore cleanup error
    }
  }

  public isExpired(record: DownloadRecord): boolean {
    if (!record.licenseExpiresAt) return false;
    const exp = Date.parse(record.licenseExpiresAt);
    return Number.isFinite(exp) && exp <= Date.now();
  }

  public async purgeExpiredOfflineDownloads(): Promise<number> {
    const expired = this.items.filter((r) => this.isExpired(r));
    if (expired.length === 0) return 0;
    for (const rec of expired) {
      await this.removeOfflineDownload(rec.id);
    }
    return expired.length;
  }

  public async removeOfflineDownload(id: string): Promise<void> {
    this.pausedIds.add(id);
    this.controllers.get(id)?.abort();
    this.controllers.delete(id);

    this.items = this.items.filter((i) => i.id !== id);
    this.emit();

    try {
      const db = await openEngineDb();
      const tx = db.transaction([ITEMS_STORE, CHUNKS_STORE], 'readwrite');
      tx.objectStore(ITEMS_STORE).delete(id);
      const idx = tx.objectStore(CHUNKS_STORE).index('by_item');
      const keys = await reqToPromise(idx.getAllKeys(IDBKeyRange.only(id)));
      for (const k of keys) {
        tx.objectStore(CHUNKS_STORE).delete(k);
      }
      await txDone(tx);
      db.close();
    } catch {
      // Ignore IndexedDB error
    }
  }

  public async clearAllOfflineDownloads(): Promise<void> {
    for (const [id, ctrl] of this.controllers.entries()) {
      this.pausedIds.add(id);
      ctrl.abort();
    }
    this.controllers.clear();
    this.items = [];
    this.emit();
    try {
      localStorage.removeItem(LEGACY_HISTORY_KEY);
    } catch {
      // Ignore
    }
    try {
      const db = await openEngineDb();
      const tx = db.transaction([ITEMS_STORE, CHUNKS_STORE], 'readwrite');
      tx.objectStore(ITEMS_STORE).clear();
      tx.objectStore(CHUNKS_STORE).clear();
      await txDone(tx);
      db.close();
    } catch {
      // Ignore
    }
  }

  public async pauseOfflineDownload(id: string): Promise<void> {
    this.pausedIds.add(id);
    this.controllers.get(id)?.abort();
    this.controllers.delete(id);
    const existing = this.items.find((i) => i.id === id);
    if (existing && existing.status === 'downloading') {
      await this.upsertRecord({
        ...existing,
        status: 'paused',
        errorMessage: undefined,
      });
    }
  }

  public async resumeOfflineDownload(id: string): Promise<DownloadRecord | null> {
    await this.init();
    const existing = this.items.find((i) => i.id === id);
    if (!existing) return null;
    if (!existing.sourceUrl) {
      throw new Error('URL source absente pour reprendre ce téléchargement.');
    }

    const media = {
      id: existing.mediaId,
      title: existing.title,
      poster: existing.poster,
      backdrop: existing.backdrop,
      category: existing.category,
    };

    if (existing.id.startsWith('hls-')) {
      return this.startHlsOfflineDownload({
        existingId: existing.id,
        media,
        episodeLabel: existing.episodeLabel,
        quality: existing.quality,
        fileName: existing.fileName,
        playlistUrl: existing.sourceUrl,
      });
    }

    if (existing.id.startsWith('det-')) {
      const detected = await koraApi.detectMedia(existing.sourceUrl);
      const matched =
        detected.resources.find((r) => r.url === existing.sourceUrl && r.downloadTicketUrl) ??
        detected.resources.find((r) => r.downloadable && Boolean(r.downloadTicketUrl));
      if (!matched?.downloadTicketUrl) {
        throw new Error('Impossible de régénérer un jeton valide pour reprendre ce flux détecté.');
      }
      return this.startDetectedHttpDownload({
        existingId: existing.id,
        media,
        episodeLabel: existing.episodeLabel,
        quality: existing.quality,
        fileName: existing.fileName,
        mimeType: existing.mimeType || matched.mimeType,
        ticketUrl: matched.downloadTicketUrl,
        sourceUrl: matched.url,
        sizeBytes: existing.totalBytes ?? matched.sizeBytes,
      });
    }

    return this.startOrResumeOfflineDownload({
      existingId: existing.id,
      media,
      episodeLabel: existing.episodeLabel,
      quality: existing.quality,
      audioVersion: existing.audioVersion,
      fileName: existing.fileName,
      sourceUrl: existing.sourceUrl,
    });
  }

  public async startOrResumeOfflineDownload(
    params: StartOfflineDownloadParams
  ): Promise<DownloadRecord> {
    await this.init();

    const existing = params.existingId
      ? this.items.find((i) => i.id === params.existingId)
      : this.items.find(
          (i) =>
            i.mediaId === params.media.id &&
            i.episodeLabel === params.episodeLabel &&
            i.quality.toLowerCase() === params.quality.toLowerCase() &&
            i.status !== 'completed'
        );

    const id = existing?.id ?? `offline-${params.media.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    this.pausedIds.delete(id);

    const baseRecord: DownloadRecord = existing
      ? {
          ...existing,
          status: 'downloading',
          errorMessage: undefined,
          sourceUrl: params.sourceUrl,
          fileName: params.fileName,
          downloadedAt: new Date().toISOString(),
        }
      : {
          id,
          mediaId: params.media.id,
          title: params.media.title,
          poster: params.media.poster,
          backdrop: params.media.backdrop,
          category: params.media.category,
          episodeLabel: params.episodeLabel,
          quality: params.quality,
          audioVersion: params.audioVersion,
          sizeMb: null,
          fileName: params.fileName,
          downloadedAt: new Date().toISOString(),
          status: 'downloading',
          receivedBytes: 0,
          totalBytes: null,
          nextChunkIndex: 0,
          chunkSize: CHUNK_SIZE_BYTES,
          mimeType: 'video/mp4',
          sourceUrl: params.sourceUrl,
        };

    if (getWifiOnlyMode() && isCellularConnection()) {
      const blocked: DownloadRecord = {
        ...baseRecord,
        status: 'paused',
        errorMessage: 'En attente du Wi-Fi (mode Wi-Fi uniquement activé).',
      };
      await this.upsertRecord(blocked);
      throw new Error(blocked.errorMessage);
    }

    if (this.controllers.size >= MAX_CONCURRENT_DOWNLOADS) {
      throw new Error(
        `Maximum ${MAX_CONCURRENT_DOWNLOADS} téléchargements simultanés actifs pour préserver la mémoire.`
      );
    }

    const controller = new AbortController();
    this.controllers.set(id, controller);

    try {
      let probe = await koraApi.probeDownload(params.sourceUrl, params.fileName);
      if (!probe.authorized) {
        throw new Error('Source non autorisée pour le téléchargement hors connexion.');
      }

      let record: DownloadRecord = {
        ...baseRecord,
        totalBytes: probe.totalBytes ?? baseRecord.totalBytes ?? null,
        mimeType: probe.contentType || baseRecord.mimeType || 'video/mp4',
        licenseExpiresAt: probe.licenseExpiresAt,
        chunkSize: CHUNK_SIZE_BYTES,
      };
      await this.upsertRecord(record);

      let chunkIndex = record.nextChunkIndex ?? 0;
      let receivedBytes = record.receivedBytes ?? 0;
      const totalBytes = record.totalBytes ?? null;

      if (probe.acceptRanges && totalBytes && totalBytes > 0) {
        // If resuming beyond totalBytes, verify completion
        let offset = chunkIndex * CHUNK_SIZE_BYTES;
        if (offset > receivedBytes && receivedBytes > 0 && receivedBytes < totalBytes) {
          offset = receivedBytes;
        }

        while (offset < totalBytes) {
          if (this.pausedIds.has(id) || controller.signal.aborted) {
            await this.upsertRecord({ ...record, status: 'paused' });
            return record;
          }
          if (getWifiOnlyMode() && isCellularConnection()) {
            const pausedWifi: DownloadRecord = {
              ...record,
              status: 'paused',
              errorMessage: 'Mis en pause : réseau mobile détecté (mode Wi-Fi activé).',
            };
            await this.upsertRecord(pausedWifi);
            throw new Error(pausedWifi.errorMessage);
          }

          const end = Math.min(offset + CHUNK_SIZE_BYTES - 1, totalBytes - 1);
          let res: Response | null = null;
          let lastErr: Error | null = null;

          for (let attempt = 0; attempt < 3; attempt += 1) {
            try {
              const candidate = await fetch(probe.downloadUrl, {
                headers: { Range: `bytes=${offset}-${end}` },
                signal: controller.signal,
              });
              if (candidate.status === 403 && attempt === 0) {
                // Ticket expired during long pause -> refresh ticket automatically
                probe = await koraApi.probeDownload(params.sourceUrl, params.fileName);
                continue;
              }
              if (candidate.ok) {
                res = candidate;
                break;
              }
              lastErr = new Error(`Erreur HTTP ${candidate.status} sur le segment ${chunkIndex + 1}.`);
            } catch (err) {
              if (err instanceof Error && err.name === 'AbortError') throw err;
              lastErr = err instanceof Error ? err : new Error('Erreur réseau temporaire.');
            }
            await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
          }

          if (!res) {
            throw lastErr ?? new Error('Échec du téléchargement du segment vidéo.');
          }

          const buf = await res.arrayBuffer();
          await this.putChunk(id, chunkIndex, buf);

          if (res.status === 200 && chunkIndex === 0) {
            // Upstream returned full file instead of 206 Range
            receivedBytes = buf.byteLength;
            record = {
              ...record,
              receivedBytes,
              totalBytes: buf.byteLength,
              nextChunkIndex: 1,
              sizeMb: Number((receivedBytes / (1024 * 1024)).toFixed(1)),
              status: 'completed',
              downloadedAt: new Date().toISOString(),
              errorMessage: undefined,
            };
            await this.upsertRecord(record);
            return record;
          }

          receivedBytes += buf.byteLength;
          offset += buf.byteLength;
          chunkIndex += 1;

          record = {
            ...record,
            receivedBytes,
            nextChunkIndex: chunkIndex,
            sizeMb: Number((receivedBytes / (1024 * 1024)).toFixed(1)),
          };
          await this.upsertRecord(record);

          if (buf.byteLength === 0) break;
        }
      } else {
        // Fallback streaming directly into 4 MB IndexedDB chunks (never accumulating entire file in RAM)
        await this.deleteChunksForItem(id);
        chunkIndex = 0;
        receivedBytes = 0;

        const res = await fetch(probe.downloadUrl, { signal: controller.signal });
        if (!res.ok || !res.body) {
          throw new Error(`Erreur HTTP ${res.status} lors du téléchargement sur KORA.`);
        }

        const reader = res.body.getReader();
        let pendingChunks: Uint8Array[] = [];
        let pendingSize = 0;

        const flushPending = async () => {
          if (pendingSize === 0) return;
          const merged = new Uint8Array(pendingSize);
          let pos = 0;
          for (const part of pendingChunks) {
            merged.set(part, pos);
            pos += part.byteLength;
          }
          await this.putChunk(id, chunkIndex, merged.buffer);
          chunkIndex += 1;
          pendingChunks = [];
          pendingSize = 0;
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            pendingChunks.push(value);
            pendingSize += value.byteLength;
            receivedBytes += value.byteLength;
            if (pendingSize >= CHUNK_SIZE_BYTES) {
              await flushPending();
              record = {
                ...record,
                receivedBytes,
                nextChunkIndex: chunkIndex,
                sizeMb: Number((receivedBytes / (1024 * 1024)).toFixed(1)),
              };
              await this.upsertRecord(record);
            }
          }
        }
        await flushPending();
      }

      record = {
        ...record,
        receivedBytes,
        totalBytes: record.totalBytes ?? receivedBytes,
        nextChunkIndex: chunkIndex,
        sizeMb: Number((receivedBytes / (1024 * 1024)).toFixed(1)),
        status: 'completed',
        downloadedAt: new Date().toISOString(),
        errorMessage: undefined,
      };
      await this.upsertRecord(record);
      return record;
    } catch (err) {
      if (this.pausedIds.has(id) || (err instanceof Error && err.name === 'AbortError')) {
        const latest = this.items.find((i) => i.id === id) ?? baseRecord;
        const pausedRec: DownloadRecord = { ...latest, status: 'paused' };
        await this.upsertRecord(pausedRec);
        return pausedRec;
      }
      const message = err instanceof Error ? err.message : 'Erreur lors du téléchargement hors connexion.';
      const latest = this.items.find((i) => i.id === id) ?? baseRecord;
      const errored: DownloadRecord = {
        ...latest,
        status: 'error',
        errorMessage: message,
      };
      await this.upsertRecord(errored);
      throw err;
    } finally {
      this.controllers.delete(id);
    }
  }

  public async hasStoredChunks(id: string): Promise<boolean> {
    try {
      const db = await openEngineDb();
      const tx = db.transaction(CHUNKS_STORE, 'readonly');
      const idx = tx.objectStore(CHUNKS_STORE).index('by_item');
      const count = await reqToPromise(idx.count(IDBKeyRange.only(id)));
      db.close();
      return count > 0;
    } catch {
      return false;
    }
  }

  public findCompletedOfflineDownload(mediaId: string, episodeLabel?: string): DownloadRecord | null {
    const candidates = this.items.filter(
      (r) => r.mediaId === mediaId && r.status === 'completed' && !this.isExpired(r)
    );
    if (candidates.length === 0) return null;
    if (episodeLabel) {
      const exact = candidates.find((c) => c.episodeLabel === episodeLabel);
      if (exact) return exact;
    }
    return candidates[0];
  }

  public async getOfflinePlaybackUrl(id: string): Promise<OfflinePlaybackHandle | null> {
    await this.init();
    const record = this.items.find((i) => i.id === id);
    if (!record) return null;
    if (this.isExpired(record)) {
      await this.removeOfflineDownload(id);
      throw new Error('La licence de ce téléchargement hors connexion a expiré.');
    }

    const db = await openEngineDb();
    const tx = db.transaction(CHUNKS_STORE, 'readonly');
    const idx = tx.objectStore(CHUNKS_STORE).index('by_item');
    const chunks = (await reqToPromise(idx.getAll(IDBKeyRange.only(id)))) as ChunkEntry[];
    db.close();

    if (chunks.length === 0) return null;
    chunks.sort((a, b) => a.index - b.index);
    const blob = new Blob(
      chunks.map((c) => c.data),
      { type: record.mimeType || 'video/mp4' }
    );
    const url = URL.createObjectURL(blob);
    return {
      url,
      record,
      cleanup: () => URL.revokeObjectURL(url),
    };
  }

  public async exportOfflineDownloadToDevice(id: string): Promise<boolean> {
    const handle = await this.getOfflinePlaybackUrl(id);
    if (!handle) return false;
    const link = document.createElement('a');
    link.href = handle.url;
    link.download = handle.record.fileName || `${handle.record.title}.mp4`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => handle.cleanup(), 15000);
    return true;
  }

  /**
   * Direct MP4 download onto Android / Desktop via native browser download manager
   * using a signed same-origin ticket URL (zero JS RAM buffering, zero HTTP 500).
   */
  public async triggerDirectDeviceDownload(params: {
    media: OfflineMediaInput;
    episodeLabel: string;
    quality: string;
    audioVersion: string;
    fileName: string;
    sourceUrl: string;
  }): Promise<DownloadRecord> {
    if (getWifiOnlyMode() && isCellularConnection()) {
      throw new Error('Mode Wi-Fi uniquement activé — connectez-vous au Wi-Fi pour télécharger.');
    }

    const probe = await koraApi.probeDownload(params.sourceUrl, params.fileName);
    if (!probe.authorized) {
      throw new Error('Source non autorisée pour le téléchargement direct.');
    }

    const link = document.createElement('a');
    link.href = probe.downloadUrl;
    link.download = probe.filename || params.fileName;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();

    const sizeMb =
      probe.totalBytes && probe.totalBytes > 0
        ? Number((probe.totalBytes / (1024 * 1024)).toFixed(1))
        : null;

    const record: DownloadRecord = {
      id: `direct-${params.media.id}-${Date.now()}`,
      mediaId: params.media.id,
      title: params.media.title,
      poster: params.media.poster,
      backdrop: params.media.backdrop,
      category: params.media.category,
      episodeLabel: params.episodeLabel,
      quality: params.quality,
      audioVersion: params.audioVersion,
      sizeMb,
      fileName: probe.filename || params.fileName,
      downloadedAt: new Date().toISOString(),
      status: 'completed',
      receivedBytes: probe.totalBytes ?? undefined,
      totalBytes: probe.totalBytes,
      mimeType: probe.contentType || 'video/mp4',
      sourceUrl: params.sourceUrl,
      licenseExpiresAt: probe.licenseExpiresAt,
    };
    await this.upsertRecord(record);
    return record;
  }

  /**
   * HlsDownloader: downloads non-DRM M3U8 segments into IndexedDB with pause/resume & independent progress.
   */
  public async startHlsOfflineDownload(params: {
    existingId?: string;
    media: OfflineMediaInput;
    episodeLabel: string;
    quality: string;
    fileName: string;
    ticketUrl?: string;
    playlistUrl: string;
  }): Promise<DownloadRecord> {
    await this.init();
    if (getWifiOnlyMode() && isCellularConnection()) {
      throw new Error('Mode Wi-Fi uniquement activé — connectez-vous au Wi-Fi pour télécharger.');
    }
    if (this.controllers.size >= MAX_CONCURRENT_DOWNLOADS) {
      throw new Error(
        `Maximum ${MAX_CONCURRENT_DOWNLOADS} téléchargements simultanés actifs pour préserver la mémoire.`
      );
    }

    const existing = params.existingId ? this.items.find((i) => i.id === params.existingId) : undefined;
    const id = existing?.id ?? `hls-${params.media.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    this.pausedIds.delete(id);
    const controller = new AbortController();
    this.controllers.set(id, controller);

    let record: DownloadRecord = existing
      ? {
          ...existing,
          status: 'downloading',
          errorMessage: undefined,
          downloadedAt: new Date().toISOString(),
        }
      : {
          id,
          mediaId: params.media.id,
          title: params.media.title,
          poster: params.media.poster,
          backdrop: params.media.backdrop,
          category: params.media.category,
          episodeLabel: params.episodeLabel,
          quality: params.quality,
          audioVersion: 'HLS Stream',
          sizeMb: 0,
          fileName: params.fileName.endsWith('.ts') ? params.fileName : `${params.fileName}.ts`,
          downloadedAt: new Date().toISOString(),
          status: 'downloading',
          receivedBytes: 0,
          totalBytes: null,
          nextChunkIndex: 0,
          chunkSize: CHUNK_SIZE_BYTES,
          mimeType: 'video/mp2t',
          sourceUrl: params.playlistUrl,
        };

    try {
      await this.upsertRecord(record);

      let ticketUrl = params.ticketUrl;
      if (!ticketUrl) {
        const detected = await koraApi.detectMedia(params.playlistUrl);
        const matched =
          detected.resources.find((r) => r.url === params.playlistUrl && r.downloadTicketUrl) ??
          detected.resources.find((r) => r.format === 'm3u8' && r.downloadTicketUrl);
        ticketUrl = matched?.downloadTicketUrl;
      }

      const inspected = await koraApi.inspectHlsSegments({
        ticketUrl,
        url: params.playlistUrl,
      });

      const totalSegments = inspected.totalSegments;
      let receivedBytes = record.receivedBytes ?? 0;
      let chunkIndex = record.nextChunkIndex ?? 0;

      for (const seg of inspected.segments) {
        if (seg.index < chunkIndex) continue;
        if (this.pausedIds.has(id) || controller.signal.aborted) {
          const pausedRec: DownloadRecord = { ...record, status: 'paused' };
          await this.upsertRecord(pausedRec);
          return pausedRec;
        }
        const res = await fetch(seg.ticketUrl, { signal: controller.signal });
        if (!res.ok) {
          throw new Error(`Erreur HTTP ${res.status} sur le segment HLS ${seg.index + 1}/${totalSegments}.`);
        }
        const buf = await res.arrayBuffer();
        await this.putChunk(id, chunkIndex, buf);
        chunkIndex += 1;
        receivedBytes += buf.byteLength;
        const avgBytes = receivedBytes / chunkIndex;
        record = {
          ...record,
          receivedBytes,
          totalBytes: Math.round(avgBytes * totalSegments),
          nextChunkIndex: chunkIndex,
          sizeMb: Number((receivedBytes / (1024 * 1024)).toFixed(1)),
        };
        await this.upsertRecord(record);
      }

      record = {
        ...record,
        receivedBytes,
        totalBytes: receivedBytes,
        nextChunkIndex: chunkIndex,
        sizeMb: Number((receivedBytes / (1024 * 1024)).toFixed(1)),
        status: 'completed',
        downloadedAt: new Date().toISOString(),
        errorMessage: undefined,
      };
      await this.upsertRecord(record);
      return record;
    } catch (err) {
      if (this.pausedIds.has(id) || (err instanceof Error && err.name === 'AbortError')) {
        const pausedRec: DownloadRecord = { ...record, status: 'paused' };
        await this.upsertRecord(pausedRec);
        return pausedRec;
      }
      const message = err instanceof Error ? err.message : 'Erreur lors du téléchargement HLS.';
      await this.upsertRecord({ ...record, status: 'error', errorMessage: message });
      throw err;
    } finally {
      this.controllers.delete(id);
    }
  }

  /**
   * HttpDownloader for verified open resources detected by KORA Media Detector (MP4, WebM, MP3, VTT, SRT).
   */
  public async startDetectedHttpDownload(params: {
    existingId?: string;
    media: OfflineMediaInput;
    episodeLabel: string;
    quality: string;
    fileName: string;
    mimeType: string;
    ticketUrl: string;
    sourceUrl: string;
    sizeBytes: number | null;
  }): Promise<DownloadRecord> {
    await this.init();
    if (getWifiOnlyMode() && isCellularConnection()) {
      throw new Error('Mode Wi-Fi uniquement activé — connectez-vous au Wi-Fi pour télécharger.');
    }
    if (this.controllers.size >= MAX_CONCURRENT_DOWNLOADS) {
      throw new Error(
        `Maximum ${MAX_CONCURRENT_DOWNLOADS} téléchargements simultanés actifs pour préserver la mémoire.`
      );
    }

    const existing = params.existingId ? this.items.find((i) => i.id === params.existingId) : undefined;
    const id = existing?.id ?? `det-${params.media.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    this.pausedIds.delete(id);
    const controller = new AbortController();
    this.controllers.set(id, controller);

    let record: DownloadRecord = existing
      ? {
          ...existing,
          status: 'downloading',
          errorMessage: undefined,
          downloadedAt: new Date().toISOString(),
        }
      : {
          id,
          mediaId: params.media.id,
          title: params.media.title,
          poster: params.media.poster,
          backdrop: params.media.backdrop,
          category: params.media.category,
          episodeLabel: params.episodeLabel,
          quality: params.quality,
          audioVersion: 'Flux détecté',
          sizeMb: 0,
          fileName: params.fileName,
          downloadedAt: new Date().toISOString(),
          status: 'downloading',
          receivedBytes: 0,
          totalBytes: params.sizeBytes,
          nextChunkIndex: 0,
          chunkSize: CHUNK_SIZE_BYTES,
          mimeType: params.mimeType || 'video/mp4',
          sourceUrl: params.sourceUrl,
        };

    try {
      await this.upsertRecord(record);
      let receivedBytes = record.receivedBytes ?? 0;
      let chunkIndex = record.nextChunkIndex ?? 0;

      const reqHeaders: Record<string, string> = {};
      if (receivedBytes > 0 && chunkIndex > 0) {
        reqHeaders.Range = `bytes=${receivedBytes}-`;
      }

      const res = await fetch(params.ticketUrl, {
        headers: reqHeaders,
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        throw new Error(`Erreur HTTP ${res.status} lors de la récupération du média.`);
      }

      if (res.status === 200 && receivedBytes > 0) {
        // Upstream ignored Range resume -> start cleanly from chunk 0
        await this.deleteChunksForItem(id);
        receivedBytes = 0;
        chunkIndex = 0;
      }

      const headerLen = Number(res.headers.get('content-length') || 0);
      if (Number.isFinite(headerLen) && headerLen > 0 && !record.totalBytes) {
        record = { ...record, totalBytes: receivedBytes + headerLen };
      }

      const reader = res.body.getReader();
      let pending: Uint8Array[] = [];
      let pendingSize = 0;

      const flush = async () => {
        if (pendingSize === 0) return;
        const merged = new Uint8Array(pendingSize);
        let pos = 0;
        for (const p of pending) {
          merged.set(p, pos);
          pos += p.byteLength;
        }
        await this.putChunk(id, chunkIndex, merged.buffer);
        chunkIndex += 1;
        pending = [];
        pendingSize = 0;
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          pending.push(value);
          pendingSize += value.byteLength;
          receivedBytes += value.byteLength;
          if (pendingSize >= CHUNK_SIZE_BYTES) {
            await flush();
            record = {
              ...record,
              receivedBytes,
              nextChunkIndex: chunkIndex,
              sizeMb: Number((receivedBytes / (1024 * 1024)).toFixed(1)),
            };
            await this.upsertRecord(record);
          }
        }
      }
      await flush();

      record = {
        ...record,
        receivedBytes,
        totalBytes: record.totalBytes ?? receivedBytes,
        nextChunkIndex: chunkIndex,
        sizeMb: Number((receivedBytes / (1024 * 1024)).toFixed(1)),
        status: 'completed',
        downloadedAt: new Date().toISOString(),
        errorMessage: undefined,
      };
      await this.upsertRecord(record);
      return record;
    } catch (err) {
      if (this.pausedIds.has(id) || (err instanceof Error && err.name === 'AbortError')) {
        const pausedRec: DownloadRecord = { ...record, status: 'paused' };
        await this.upsertRecord(pausedRec);
        return pausedRec;
      }
      const message = err instanceof Error ? err.message : 'Erreur lors du téléchargement du média détecté.';
      await this.upsertRecord({ ...record, status: 'error', errorMessage: message });
      throw err;
    } finally {
      this.controllers.delete(id);
    }
  }

  public getOfflineStorageStats(): {
    totalItems: number;
    completedItems: number;
    activeItems: number;
    runningTasks: number;
    totalMb: number;
  } {
    const totalItems = this.items.length;
    const completedItems = this.items.filter((i) => i.status === 'completed').length;
    const activeItems = this.items.filter(
      (i) => i.status === 'downloading' || i.status === 'paused'
    ).length;
    const totalBytes = this.items.reduce(
      (acc, item) => acc + (item.receivedBytes ?? (item.sizeMb ? item.sizeMb * 1024 * 1024 : 0)),
      0
    );
    return {
      totalItems,
      completedItems,
      activeItems,
      runningTasks: this.controllers.size,
      totalMb: Number((totalBytes / (1024 * 1024)).toFixed(1)),
    };
  }
}

export const koraDownloadEngine = new KoraOfflineDownloadEngine();
