import localforage from 'localforage';
import { getUserIdFromToken } from './tokenStorage';

const OFFLINE_DB_NAME = 'MyKliq_Offline';
const OFFLINE_TTL = 7 * 24 * 60 * 60 * 1000; // 7 days

interface OfflineEntry<T> {
  data: T;
  timestamp: number;
  endpoint: string;
  userId: string | null;
}

// Only truly static / slow-changing data belongs in the offline store.
// High-churn endpoints (feed, theme, user, stories, notifications) are
// intentionally excluded — they caused a circuit-breaker feedback loop
// that kept refreshing stale timestamps, serving data that was weeks old.
const CACHEABLE_ENDPOINTS = [
  '/api/filters',
  '/api/memes',
  '/api/moviecons',
  '/api/sports/updates',
  '/api/ads/targeted',
];

export const OFFLINE_OWNER_KEY = 'mykliq_offline_owner';
export const savedViewStore = localforage.createInstance({
  name: OFFLINE_DB_NAME,
  storeName: 'offline_data',
  description: 'Offline data cache for MyKliq PWA',
});

/** Parsed saved copies, so no other cache stores them again as fresh data. */
const savedCopies = new WeakSet<object>();
export const markSavedCopy = (data: unknown) => {
  if (data && typeof data === 'object') savedCopies.add(data);
};
export const isSavedCopy = (data: unknown) =>
  !!data && typeof data === 'object' && savedCopies.has(data);

class OfflineStore {
  /** Changes on every wipe, so requests started earlier cannot save afterwards. */
  generation = 0;
  private store = savedViewStore;
  private savedAt: number | null = null;

  private isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private listeners: Set<(online: boolean) => void> = new Set();

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => this.setOnline(true));
      window.addEventListener('offline', () => this.setOnline(false));
    }
  }

  private setOnline(online: boolean) {
    this.isOnline = online;
    this.listeners.forEach((cb) => cb(online));
  }

  markOffline() {
    this.setOnline(false);
  }

  markOnline() {
    this.savedAt = null;
    this.setOnline(true);
  }

  /** A saved copy is on screen; remember how old it is for the banner. */
  showingSaved(savedAt: number) {
    this.savedAt = Math.max(savedAt, this.savedAt ?? 0);
    this.setOnline(false);
  }

  getSavedAt(): number | null {
    return this.savedAt;
  }

  getOnlineStatus(): boolean {
    return this.isOnline;
  }

  subscribe(callback: (online: boolean) => void): () => void {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  shouldCache(url: string): boolean {
    return CACHEABLE_ENDPOINTS.some((ep) => url.includes(ep));
  }

  async saveForOffline<T>(url: string, data: T): Promise<void> {
    if (!this.shouldCache(url)) return;

    try {
      const userId = getUserIdFromToken();
      const key = this.buildKey(url, userId);
      const entry: OfflineEntry<T> = {
        data,
        timestamp: Date.now(),
        endpoint: url,
        userId,
      };
      await this.store.setItem(key, entry);
    } catch (e) {
      // silently fail - offline cache is best-effort
    }
  }

  async getOfflineData<T>(url: string): Promise<T | null> {
    try {
      const userId = getUserIdFromToken();
      const key = this.buildKey(url, userId);
      const entry = await this.store.getItem<OfflineEntry<T>>(key);
      if (!entry) return null;

      if (entry.userId !== userId) return null;

      if (Date.now() - entry.timestamp > OFFLINE_TTL) {
        await this.store.removeItem(key);
        return null;
      }

      return entry.data;
    } catch (e) {
      return null;
    }
  }

  async getLastUpdated(url: string): Promise<number | null> {
    try {
      const userId = getUserIdFromToken();
      const key = this.buildKey(url, userId);
      const entry = await this.store.getItem<OfflineEntry<any>>(key);
      return entry ? entry.timestamp : null;
    } catch {
      return null;
    }
  }

  async clearAll(): Promise<void> {
    // Invalidate in-flight saves and forget the owner before deleting.
    this.generation++;
    try { localStorage.removeItem(OFFLINE_OWNER_KEY); } catch { /* ignore */ }
    try { await caches.delete('mykliq-offline-images'); } catch { /* ignore */ }
    try {
      await this.store.clear();
    } catch (e) {
      // silently fail
    }
  }

  private buildKey(url: string, userId: string | null): string {
    const cleanUrl = url.replace(/https?:\/\/[^/]+/, '');
    return `offline:${userId || 'anon'}:${cleanUrl}`;
  }
}

export const offlineStore = new OfflineStore();
