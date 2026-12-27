import { useEffect } from "react";
import { useLocation } from "wouter";
import { queryClient } from "@/lib/queryClient";
import { isIosApp, refreshIosAppPush } from "@/lib/iosAppPush";

/** Connects the signed-in member to notifications inside the iPhone app. */
export function useIosAppPush(userId: string | undefined) {
  const [, navigate] = useLocation();

  useEffect(() => {
    if (!userId || !isIosApp()) return;
    refreshIosAppPush().catch((error) => console.warn("[iPhone push] Refresh failed:", error));
  }, [userId]);

  useEffect(() => {
    if (!userId || !isIosApp()) return;
    // The app calls this when a notification is tapped.
    (window as any).mykliqOpenPush = (path: string) => navigate(path);
    const refreshAlerts = () => {
      queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
    };
    window.addEventListener("push-notification", refreshAlerts);
    return () => {
      delete (window as any).mykliqOpenPush;
      window.removeEventListener("push-notification", refreshAlerts);
    };
  }, [userId, navigate]);
}
