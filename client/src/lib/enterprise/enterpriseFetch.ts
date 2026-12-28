/**
 * Enterprise Fetch Pipeline
 * Composition: cacheKeyBuilder → enhancedCache → requestScheduler → circuitBreaker → performanceMonitor → fetch
 */

import { buildCacheKey } from './cacheKeyBuilder';
import { enhancedCache } from './enhancedCache';
import { requestScheduler } from './requestScheduler';
import { circuitBreaker } from './circuitBreaker';
import { performanceMonitor } from './performanceMonitor';
import { buildApiUrl } from '../apiConfig';
import { getAuthToken, removeAuthToken, isTokenExpired, getUserIdFromToken } from '../tokenStorage';
import { offlineStore, markSavedCopy } from '../offlineStore';
import { isPostDataUrl } from '../postDataCache';
import { isLiveMemberDataUrl } from '../liveMemberData';

interface EnterpriseFetchOptions extends Omit<RequestInit, 'priority'> {
  skipCache?: boolean;
  skipDisk?: boolean;
  cacheTTL?: number;
  priority?: 'critical' | 'normal' | 'low';
}

/**
 * Enterprise-optimized fetch wrapper
 * Integrates all optimization layers
 */
export async function enterpriseFetch<T = any>(
  url: string,
  options: EnterpriseFetchOptions = {}
): Promise<T> {
  const {
    skipCache = false,
    skipDisk = false,
    cacheTTL,
    priority = 'normal',
    ...fetchOptions
  } = options;

  // Build the full URL with API base for cross-origin requests (AWS Amplify → Replit backend)
  const fullUrl = url.startsWith('/api') ? buildApiUrl(url) : url;

  // Only cache GET requests
  const isGET = !fetchOptions.method || fetchOptions.method === 'GET';
  const isLiveMemberData = isLiveMemberDataUrl(url);
  const shouldCache = isGET && !skipCache && !isLiveMemberData;

  // Get userId from token for user-specific cache keys (prevents cross-user cache leakage)
  const userId = getUserIdFromToken();

  // Build cache key (ensure method is included to prevent POST/DELETE/GET collisions)
  // Include userId for user-specific endpoints to prevent cross-user data leakage
  const cacheKey = buildCacheKey(url, {
    ...fetchOptions,
    method: fetchOptions.method || 'GET'
  }, userId);
  
  // Debug logging for cache key (only for auth/user endpoint)
  if (url.includes('/api/auth/user')) {
    console.log('[EnterpriseFetch] Cache key for', url, ':', cacheKey);
    console.log('[EnterpriseFetch] Fetch options:', fetchOptions);
  }

  // Define the core fetch logic (without deduplication wrapper)
  const coreFetch = async (): Promise<T> => {
    // Use circuit breaker for resilience
    return circuitBreaker.execute(
      url,
      async () => {
        // Use performance monitor for tracking
        return performanceMonitor.trackApiCall(
          url,
          async () => {
            // Include Authorization header if we have a valid token (for cross-domain auth)
            const token = getAuthToken();
            const headers = new Headers(fetchOptions.headers as HeadersInit || {});
            
            // Debug logging for reflect endpoint
            if (url.includes('/api/posts/reflect')) {
              console.log('[EnterpriseFetch] Reflect request - token:', token ? `${token.substring(0, 30)}...` : 'NONE');
              console.log('[EnterpriseFetch] Reflect request - isExpired:', token ? isTokenExpired(token) : 'N/A');
            }
            
            // Only attach token if it's not expired
            if (token && !isTokenExpired(token) && !headers.has('Authorization')) {
              headers.set('Authorization', `Bearer ${token}`);
            } else if (token && isTokenExpired(token)) {
              // Token is expired, clear it
              console.log('[EnterpriseFetch] Clearing expired token');
              removeAuthToken();
            }
            
            // Disable browser HTTP cache for feed and user endpoints to ensure fresh data
            const shouldBypassBrowserCache = isLiveMemberData || url.includes('/api/kliq-feed') ||
                                              url.includes('/api/posts') ||
                                              url.includes('/api/notifications') ||
                                              url.includes('/api/auth/user') ||
                                              url.includes('/api/friend-ranking');
            
            const res = await fetch(fullUrl, {
              ...fetchOptions,
              headers,
              credentials: fetchOptions.credentials || 'include',
              cache: shouldBypassBrowserCache ? 'no-store' : (fetchOptions.cache || 'default'),
            });

            if (!res.ok) {
              // Handle 401 by clearing invalid token
              if (res.status === 401) {
                const currentToken = getAuthToken();
                if (currentToken) {
                  console.log('[EnterpriseFetch] Received 401, clearing invalid token');
                  removeAuthToken();
                }
              }
              const text = (await res.text()) || res.statusText;
              throw new Error(`${res.status}: ${text}`);
            }

            // Check for X-Auth-Token header and store it (for session-to-JWT token sync)
            // This ensures users authenticated via session/cookies also have a JWT for future requests
            const authToken = res.headers.get('X-Auth-Token');
            if (authToken && url.includes('/api/auth/user')) {
              const { setAuthToken } = await import('../tokenStorage');
              setAuthToken(authToken);
              console.log('[EnterpriseFetch] Stored auth token from X-Auth-Token header');
            }

            const jsonData = await res.json();

            if (res.headers.has('X-MyKliq-Saved')) {
              // A saved copy is not live data: don't re-save it or go "online".
              markSavedCopy(jsonData);
            } else if (offlineStore.shouldCache(url)) {
              offlineStore.saveForOffline(url, jsonData).catch(() => {});
              // Restore online status if it was marked offline due to a previous flaky request
              if (!offlineStore.getOnlineStatus()) {
                offlineStore.markOnline();
              }
            }

            return jsonData;
          },
          { expectedDuration: 1000 }
        );
      },
      shouldCache
        ? async () => {
            const cached = await enhancedCache.get<T>(cacheKey);
            if (cached !== undefined && cached !== null) {
              console.log(`[EnterpriseFetch] Using cache fallback for ${url}`);
              performanceMonitor.trackCacheHit(true);
              return cached;
            }

            if (offlineStore.shouldCache(url)) {
              const offlineData = await offlineStore.getOfflineData<T>(url);
              if (offlineData !== null) {
                console.log(`[EnterpriseFetch] Using offline store fallback for ${url}`);
                // Always mark offline when we fall back to cached data due to a network failure
                // This ensures the red banner appears for flaky connections too, not just full offline
                offlineStore.markOffline();
                return offlineData;
              }
            }

            throw new Error('No cache fallback available');
          }
        : undefined
    );
  };

  // Define the actual fetch function with optional deduplication
  const fetchFn = async (): Promise<T> => {
    // Only deduplicate GET requests - POST/PUT/DELETE should never be deduplicated
    // as they create new resources (e.g., upload URLs must be unique per file)
    if (isGET && !isLiveMemberData) {
      return requestScheduler.deduplicatedRequest(cacheKey, coreFetch, priority);
    }
    // For mutations, skip deduplication entirely
    return coreFetch();
  };

  // Use enhanced cache with SWR pattern for GET requests
  if (shouldCache) {
    // Notifications need real-time updates - skip ALL client-side caching
    const isNotificationEndpoint = url.includes('/api/notifications');
    // Ranking suggestions must always be fetched fresh — stale IDs cause 404 on accept/dismiss
    const isRankingEndpoint = url.includes('/api/friend-ranking');
    // High-churn user-specific endpoints: disk caching these causes the SWR circuit-breaker
    // feedback loop that locks in stale data indefinitely. Memory-only (5 min TTL) is correct.
    const isHighChurnEndpoint =
      url.includes('/api/kliq-feed') ||
      url.includes('/api/user/theme') ||
      url.includes('/api/auth/user') ||
      url.includes('/api/stories') ||
      url.includes('/api/posts');

    // A warm SWR entry returns old post text to React Query while refreshing
    // only its private cache. React Query otherwise waits another 15s poll.
    const skipAllCache = isNotificationEndpoint || isRankingEndpoint || isPostDataUrl(url);
    const skipDiskForEndpoint = isHighChurnEndpoint;

    return enhancedCache.swr(
      cacheKey,
      fetchFn,
      {
        diskTTL: cacheTTL,
        skipDisk: skipDisk || skipAllCache || skipDiskForEndpoint,
        skipMemory: skipAllCache,
      }
    );
  }

  // For non-GET requests, just execute
  return fetchFn();
}

/**
 * API request wrapper with enterprise optimizations
 * Compatible with existing apiRequest signature
 */
export async function enterpriseApiRequest(
  method: string,
  url: string,
  data?: unknown | undefined,
): Promise<any> {
  return enterpriseFetch(url, {
    method,
    headers: data ? { "Content-Type": "application/json" } : {},
    body: data ? JSON.stringify(data) : undefined,
    skipCache: method !== 'GET', // Only cache GET requests
    priority: method === 'GET' ? 'normal' : 'critical', // Mutations are critical
  });
}
