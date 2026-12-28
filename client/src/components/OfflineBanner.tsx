import { useOfflineStatus } from '@/hooks/useOfflineStatus';
import { WifiOff } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { offlineStore } from '@/lib/offlineStore';
import { uiText, useUiLanguage } from "@/i18n/interfaceText";

export function OfflineBanner() {
  useUiLanguage();
  const { isOffline } = useOfflineStatus();
  const savedAt = useSyncExternalStore(
    callback => offlineStore.subscribe(callback),
    () => offlineStore.getSavedAt(),
    () => null,
  );

  if (!isOffline) return null;

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 9999,
        background: '#ef4444',
        color: '#ffffff',
        paddingTop: 'max(8px, env(safe-area-inset-top))',
        paddingBottom: '8px',
        paddingLeft: '16px',
        paddingRight: '16px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '8px',
        fontSize: '14px',
        fontWeight: 500,
        boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
      }}
    >
      <WifiOff size={16} />
      <span>
        {uiText("You're offline — showing last saved data")}
        {savedAt ? ` · ${new Date(savedAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""}
      </span>
    </div>
  );
}
