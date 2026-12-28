import { QueryClient, QueryFunction } from "@tanstack/react-query";
import { enterpriseFetch, enterpriseApiRequest } from "./enterprise/enterpriseFetch";
import { performanceMonitor } from "./enterprise/performanceMonitor";
import { offlineStore } from "./offlineStore";
import { circuitBreaker } from "./enterprise/circuitBreaker";
import { enhancedCache } from "./enterprise/enhancedCache";
import { changesWallet, refreshWalletData, WALLET_URL } from "./walletData";
import { applyScrapbookChange } from "./scrapbookData";

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    const text = (await res.text()) || res.statusText;
    throw new Error(`${res.status}: ${text}`);
  }
}

// Enterprise-optimized API request (uses request scheduler, circuit breaker, cache, performance monitor)
export async function apiRequest(
  method: string,
  url: string,
  data?: unknown | undefined,
): Promise<any> {
  const response = await enterpriseApiRequest(method, url, data);
  await applyScrapbookChange(queryClient, method, url, response)
    .catch(() => console.warn("[Scrapbook] Change saved; display refresh unavailable"));
  if (changesWallet(method, url)) {
    // The action has already committed. A wallet refresh must not delay it or
    // report the action as failed if a later balance read loses connectivity.
    void refreshWalletData(queryClient)
      .catch(() => console.warn("[Wallet] Action saved; balance refresh unavailable"));
  }
  return response;
}

type UnauthorizedBehavior = "returnNull" | "throw";
// Endpoints that should skip disk cache to ensure fresh data on page load
const SKIP_DISK_CACHE_ENDPOINTS = [
  '/api/auth/user',          // User profile data must always be fresh after mutations
  '/api/friend-ranking',     // Ranking suggestions must always be fetched fresh; SWR cache causes stale cards
];

export function getQueryFn<T>(options: {
  on401: UnauthorizedBehavior;
}): QueryFunction<T> {
  const { on401: unauthorizedBehavior } = options;
  return async ({ queryKey }) => {
    // url must be declared outside try/catch so the catch block can reference it
    const url = queryKey.join("/") as string;
    try {
      // Skip disk cache for critical endpoints that need fresh data on page load
      const skipDisk = SKIP_DISK_CACHE_ENDPOINTS.some(ep => url.includes(ep));
      
      // Use enterprise fetch for optimized caching, deduplication, and resilience
      const data = await enterpriseFetch<T>(url, {
        credentials: "include",
        skipDisk,  // Skip IndexedDB cache for critical user data
      });
      
      return data;
    } catch (error: any) {
      if (unauthorizedBehavior === "returnNull" && error?.message?.includes('401')) {
        return null as T;
      }

      if (offlineStore.shouldCache(url)) {
        const isNetworkError = error?.message?.includes('Failed to fetch') ||
          error?.message?.includes('NetworkError') ||
          error?.message?.includes('Load failed') ||
          !offlineStore.getOnlineStatus();

        if (isNetworkError) {
          const offlineData = await offlineStore.getOfflineData<T>(url);
          if (offlineData !== null) {
            console.log(`[QueryFn] Serving offline data for ${url}`);
            offlineStore.markOffline();
            return offlineData;
          }
        }
      }

      throw error;
    }
  };
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      refetchInterval: false,
      refetchOnWindowFocus: true,     // Refetch stale data when app comes back to foreground
      staleTime: 5 * 60 * 1000,      // 5 minutes — data older than this refetches on focus
      gcTime: 10 * 60 * 1000,        // Garbage collect after 10 minutes to prevent memory leaks
      // Run while offline too, so saved views can be read.
      networkMode: 'offlineFirst',
      retry: (failureCount, error: any) => {
        if (error?.message?.includes('401') || error?.message?.includes('403')) return false;
        if (error?.message?.includes('400')) return false;
        if (!offlineStore.getOnlineStatus()) return false;
        return failureCount < 2;
      },
    },
    mutations: {
      retry: (failureCount, error: any) => {
        // Don't retry client errors
        if (error?.message?.includes('400') || error?.message?.includes('401') || error?.message?.includes('403')) return false;
        return failureCount < 1; // Only retry once for mutations
      },
    },
  },
});

// Back online: replace anything saved or failed with current data.
if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    circuitBreaker.resetAll();
    offlineStore.markOnline();
    void enhancedCache.clearAll()
      .catch(() => {})
      .then(() => queryClient.invalidateQueries());
  });
}

// A saved copy was shown on a slow connection and live data has now arrived.
if (typeof window !== "undefined") {
  let pending: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener("mykliq:live-data", () => {
    clearTimeout(pending);
    pending = setTimeout(() => void queryClient.invalidateQueries(), 1000);
  });
}

// The balance can change while Settings is closed or during an OAuth redirect.
// Read it again when shown, without introducing a background polling timer.
queryClient.setQueryDefaults([WALLET_URL], {
  staleTime: 0,
  refetchOnMount: "always",
  refetchOnWindowFocus: "always",
});
