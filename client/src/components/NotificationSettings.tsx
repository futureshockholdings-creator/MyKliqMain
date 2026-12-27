import { useState, useEffect } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Bell, BellOff, Check, Smartphone, AlertCircle, Loader2 } from "lucide-react";
import { webPushService } from "@/services/webPushService";
import { disableIosAppPush, enableIosAppPush, getIosAppPermission, isIosApp, isIosAppPushOn } from "@/lib/iosAppPush";
import { useToast } from "@/hooks/use-toast";
import { getMessaging, vapidKey, isMessagingSupported } from "@/lib/firebase";
import { buildApiUrl } from "@/lib/apiConfig";
import { getAuthToken } from "@/lib/tokenStorage";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";

export function NotificationSettings() {
  // The iPhone app uses Apple notifications instead of browser ones.
  return isIosApp() ? <IosAppNotificationSettings /> : <BrowserNotificationSettings />;
}

function IosAppNotificationSettings() {
  useUiLanguage();
  const [isEnabled, setIsEnabled] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [isBusy, setIsBusy] = useState(true);
  const { toast } = useToast();

  useEffect(() => {
    getIosAppPermission()
      .then((state) => {
        setIsBlocked(state === "denied");
        setIsEnabled(state === "authorized" && isIosAppPushOn());
      })
      .finally(() => setIsBusy(false));
  }, []);

  const handleToggle = async (checked: boolean) => {
    setIsBusy(true);
    try {
      if (!checked) {
        await disableIosAppPush();
        setIsEnabled(false);
        return;
      }
      const result = await enableIosAppPush();
      setIsBlocked(result === "denied");
      setIsEnabled(result === "enabled");
      if (result === "failed") {
        toast({ title: uiText("Registration Failed"), description: uiText("An error occurred while enabling notifications."), variant: "destructive" });
      }
    } catch (error) {
      console.error("[NotificationSettings] iPhone app notifications:", error);
      toast({ title: uiText("Error"), description: uiText(checked ? "An error occurred while enabling notifications." : "An error occurred while disabling notifications."), variant: "destructive" });
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <Card className="bg-transparent border-0 shadow-none">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-white">
          <Bell className="w-5 h-5" />
          {uiText("Push Notifications")}
        </CardTitle>
        <CardDescription className="text-purple-200">
          {uiText("Get notified about new posts, comments, likes, and more")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between">
          <Label htmlFor="push-notifications" className="flex flex-col space-y-1">
            <span className="font-medium text-white">{uiText("Enable Push Notifications")}</span>
            <span className="text-sm text-purple-300">
              {isEnabled ? uiText("You're receiving push notifications") : uiText("Turn on to receive notifications")}
            </span>
          </Label>
          {isBusy ? (
            <Loader2 className="w-5 h-5 text-purple-300 animate-spin" />
          ) : (
            <Switch
              id="push-notifications"
              checked={isEnabled}
              onCheckedChange={handleToggle}
              className={isEnabled ? "data-[state=checked]:bg-green-500" : "data-[state=unchecked]:bg-gray-600"}
              data-testid="switch-push-notifications"
            />
          )}
        </div>
        {isBlocked && (
          <div className="p-3 bg-red-500/20 border border-red-500/30 rounded-lg">
            <p className="text-sm text-red-200">
              {uiText("Notifications are off for MyKliq. Turn them on in iPhone Settings, then try again.")}
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function BrowserNotificationSettings() {
  useUiLanguage();
  const [permissionStatus, setPermissionStatus] = useState<NotificationPermission>('default');
  const [isEnabled, setIsEnabled] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isToggling, setIsToggling] = useState(false);
  const [needsPWA, setNeedsPWA] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const { toast } = useToast();
  
  const firebaseConfigStatus = {
    hasMessaging: !!getMessaging(),
    hasVapidKey: !!vapidKey,
    vapidKeyPreview: vapidKey ? vapidKey.slice(0, 10) + '...' : 'MISSING',
    isMessagingSupported: isMessagingSupported(),
  };

  useEffect(() => {
    const checkStatus = async () => {
      setIsLoading(true);
      try {
        setNeedsPWA(webPushService.needsPWAInstall());
        
        const status = webPushService.getPermissionStatus();
        setPermissionStatus(status);
        
        // iOS PWAs often report 'default' even after permission was granted
        // Always check backend for existing tokens unless explicitly denied
        if (status === 'denied') {
          setIsEnabled(false);
        } else {
          // Check backend status for both 'granted' AND 'default' permission states
          try {
            const token = getAuthToken();
            const apiUrl = buildApiUrl('/api/push/status');
            
            const headers: Record<string, string> = {
              'Accept': 'application/json',
              'Cache-Control': 'no-cache'
            };
            if (token) {
              headers['Authorization'] = `Bearer ${token}`;
            }
            
            const res = await fetch(apiUrl, {
              method: 'GET',
              headers,
              credentials: 'include'
            });
            
            if (!res.ok) {
              console.log('[NotificationSettings] Status check failed:', res.status);
              setIsEnabled(false);
            } else {
              const response = await res.json();
              console.log('[NotificationSettings] Push status:', response?.registered, 'tokens:', response?.tokenCount);
              setIsEnabled(response?.registered === true);
            }
          } catch (err: any) {
            console.log('[NotificationSettings] Could not check backend status:', err?.message);
            setIsEnabled(false);
          }
        }
      } catch (error) {
        console.error('[NotificationSettings] Error checking status:', error);
        setIsEnabled(false);
      } finally {
        setIsLoading(false);
      }
    };
    
    checkStatus();
  }, []);

  const handleEnableNotifications = async () => {
    setIsToggling(true);
    setLastError(null);
    
    try {
      // iOS uses native Web Push API, not Firebase - skip Firebase check for iOS
      const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || 
                    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      
      // Skip Firebase messaging check for iOS - it uses native Web Push API with Firebase VAPID key
      if (!isIOS) {
        const messaging = getMessaging();
        if (!messaging) {
          const errorMsg = `Firebase not initialized. Supported: ${isMessagingSupported()}, VAPID: ${!!vapidKey}`;
          setLastError(errorMsg);
          toast({
            title: uiText("Configuration Error"),
            description: uiText("Firebase messaging is not available. Please try again or use a different browser."),
            variant: "destructive"
          });
          setIsToggling(false);
          return;
        }
      }
      
      const granted = await webPushService.requestPermission();
      
      if (!granted) {
        setLastError("Permission denied by user");
        toast({
          title: uiText("Permission Denied"),
          description: uiText("You need to allow notifications in your browser settings."),
          variant: "destructive"
        });
        setIsToggling(false);
        return;
      }

      const registered = await webPushService.registerDevice();
      
      if (registered) {
        setPermissionStatus('granted');
        setIsEnabled(true);
        setLastError(null);
        
        webPushService.setupForegroundListener((payload) => {
          console.log('[NotificationSettings] Notification received in foreground:', payload);
        });
        
        toast({
          title: uiText("Notifications Enabled"),
          description: uiText("You'll now receive push notifications from MyKliq!"),
        });
      } else {
        const serviceError = webPushService.getLastError();
        const errorDetail = serviceError || "Device registration failed - check browser console for details";
        setLastError(errorDetail);
        toast({
          title: uiText("Registration Failed"),
          description: errorDetail,
          variant: "destructive",
          duration: 10000
        });
      }
    } catch (error: any) {
      const errorMsg = error?.message || error?.code || String(error);
      console.error('[NotificationSettings] Error enabling notifications:', error);
      console.error('[NotificationSettings] Error stack:', error?.stack);
      setLastError(`Enable Error: ${errorMsg}`);
      toast({
        title: uiText("Error"),
        description: errorMsg || uiText("An error occurred while enabling notifications."),
        variant: "destructive",
        duration: 10000
      });
    } finally {
      setIsToggling(false);
    }
  };

  const handleDisableNotifications = async () => {
    setIsToggling(true);
    
    try {
      await webPushService.unregisterDevice();
      setIsEnabled(false);
      
      toast({
        title: uiText("Notifications Disabled"),
        description: uiText("You won't receive push notifications anymore."),
      });
    } catch (error) {
      console.error('[NotificationSettings] Error disabling notifications:', error);
      toast({
        title: uiText("Error"),
        description: uiText("An error occurred while disabling notifications."),
        variant: "destructive"
      });
    } finally {
      setIsToggling(false);
    }
  };

  const handleToggle = async (checked: boolean) => {
    if (checked) {
      await handleEnableNotifications();
    } else {
      await handleDisableNotifications();
    }
  };

  if (needsPWA) {
    return (
      <Card className="bg-transparent border-0 shadow-none">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-white">
            <Smartphone className="w-5 h-5" />
            {uiText("Install MyKliq to Enable Notifications")}
          </CardTitle>
          <CardDescription className="text-purple-200">
            {uiText("Safari requires MyKliq to be installed as an app on your home screen to receive push notifications.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="bg-white/10 border border-white/20 rounded-lg p-4">
            <p className="font-semibold text-white mb-2">{uiText("How to Install:")}</p>
            <ol className="space-y-2 text-sm text-purple-200">
              <li className="flex items-start gap-2">
                <span className="font-bold">{uiText("1.")}</span>
                <span>{uiText("Tap the Share button (square with arrow) in Safari")}</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-bold">{uiText("2.")}</span>
                <span>{uiText('Scroll down and tap "Add to Home Screen"')}</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-bold">{uiText("3.")}</span>
                <span>{uiText('Tap "Add" to confirm')}</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-bold">{uiText("4.")}</span>
                <span>{uiText("Open MyKliq from your home screen")}</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-bold">{uiText("5.")}</span>
                <span>{uiText("Return to Settings to enable push notifications")}</span>
              </li>
            </ol>
          </div>
          <p className="text-sm text-purple-300">
            {uiText("Once installed, you'll be able to receive notifications for posts, comments, messages, and more!")}
          </p>
        </CardContent>
      </Card>
    );
  }

  if (!webPushService.isSupported()) {
    return (
      <Card className="bg-transparent border-0 shadow-none">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-white">
            <BellOff className="w-5 h-5" />
            {uiText("Push Notifications Not Supported")}
          </CardTitle>
          <CardDescription className="text-purple-200">
            {uiText("Your browser doesn't support push notifications.")}
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card className="bg-transparent border-0 shadow-none">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-white">
          <Bell className="w-5 h-5" />
          {uiText("Push Notifications")}
        </CardTitle>
        <CardDescription className="text-purple-200">
          {uiText("Get notified about new posts, comments, likes, and more")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between">
          <Label htmlFor="push-notifications" className="flex flex-col space-y-1">
            <span className="font-medium text-white">{uiText("Enable Push Notifications")}</span>
            <span className="text-sm text-purple-300">
              {isLoading 
                ? uiText("Checking status...")
                : isEnabled 
                  ? uiText("You're receiving push notifications")
                  : uiText("Turn on to receive notifications")}
            </span>
          </Label>
          {isLoading ? (
            <Loader2 className="w-5 h-5 text-purple-300 animate-spin" />
          ) : (
            <Switch
              id="push-notifications"
              checked={isEnabled}
              onCheckedChange={handleToggle}
              disabled={isToggling}
              className={isEnabled ? "data-[state=checked]:bg-green-500" : "data-[state=unchecked]:bg-gray-600"}
              data-testid="switch-push-notifications"
            />
          )}
        </div>

        {isToggling && (
          <div className="flex items-center gap-2 p-3 bg-blue-500/20 border border-blue-500/30 rounded-lg">
            <Loader2 className="w-4 h-4 text-blue-400 animate-spin" />
            <span className="text-sm text-blue-200">
              {isEnabled ? uiText("Disabling notifications...") : uiText("Enabling notifications...")}
            </span>
          </div>
        )}

        {isEnabled && !isToggling && (
          <div className="flex items-center gap-2 p-3 bg-green-500/20 border border-green-500/30 rounded-lg">
            <Check className="w-4 h-4 text-green-400" />
            <span className="text-sm text-green-200">{uiText("Push notifications are active")}</span>
          </div>
        )}

        {permissionStatus === 'denied' && (
          <div className="p-3 bg-red-500/20 border border-red-500/30 rounded-lg">
            <p className="text-sm text-red-200">
              {uiText("You've blocked notifications. To enable them, please allow notifications in your browser settings.")}
            </p>
          </div>
        )}

        {lastError && (
          <div className="p-3 bg-orange-500/20 border border-orange-500/30 rounded-lg">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-orange-400 mt-0.5" />
              <div>
                <p className="text-sm font-medium text-orange-200">{uiText("Debug Info")}</p>
                <p className="text-xs text-orange-300 mt-1">{lastError}</p>
                <p className="text-xs text-orange-300 mt-1">
                  {uiText("Firebase:")} {firebaseConfigStatus.hasMessaging ? uiText("OK") : uiText("Not initialized")} |
                  {uiText("VAPID:")} {firebaseConfigStatus.hasVapidKey ? firebaseConfigStatus.vapidKeyPreview : uiText("MISSING")} |
                  {uiText("Supported:")} {firebaseConfigStatus.isMessagingSupported ? uiText("Yes") : uiText("No")}
                </p>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
