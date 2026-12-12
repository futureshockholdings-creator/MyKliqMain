import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Download, X } from "lucide-react";
import { detectDevice } from "@/lib/deviceDetection";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function IOSBanner({ onInstall, onDismiss, showSteps }: { onInstall: () => void; onDismiss: () => void; showSteps: boolean }) {
  useUiLanguage();
  if (showSteps) {
    return (
      <div data-pwa-install-banner className="fixed top-0 left-0 right-0 z-[9999] bg-gray-100 border-b border-gray-300 shadow-md">
        <div className="px-4 py-4">
          <div className="flex items-center justify-between mb-4">
            <span className="text-lg font-bold text-gray-900">{uiText("Install MyKliq")}</span>
            <button onClick={onDismiss} className="text-xs font-medium px-2.5 py-1 rounded-md border border-gray-300 bg-white text-gray-700 hover:bg-gray-50">
              {uiText("Cancel")}
            </button>
          </div>
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <span className="flex-shrink-0 w-8 h-8 rounded-full bg-green-500 text-black flex items-center justify-center font-bold text-base">{uiText("1")}</span>
              <p className="text-base text-gray-700">
                {uiText("Tap the")}{" "}
                <span className="inline-flex items-center align-middle">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-blue-500">
                    <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
                    <polyline points="16 6 12 2 8 6" />
                    <line x1="12" y1="2" x2="12" y2="15" />
                  </svg>
                </span>
                {" "}{uiText("Share button in Safari")}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="flex-shrink-0 w-8 h-8 rounded-full bg-green-500 text-black flex items-center justify-center font-bold text-base">{uiText("2")}</span>
              <p className="text-base text-gray-700">{uiText("Tap \"Add to Home Screen\"")}</p>
            </div>
            <div className="flex items-center gap-3">
              <span className="flex-shrink-0 w-8 h-8 rounded-full bg-green-500 text-black flex items-center justify-center font-bold text-base">{uiText("3")}</span>
              <p className="text-base text-gray-700">{uiText("Tap \"Add\" to install")}</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div data-pwa-install-banner className="fixed top-0 left-0 right-0 z-[9999] bg-gray-100 border-b border-gray-300 shadow-md">
      <div className="flex items-center px-4 py-3 gap-3">
        <button onClick={onDismiss} className="flex-shrink-0 text-xs font-medium px-2 py-1 rounded-md border border-gray-300 bg-white text-gray-600 hover:bg-gray-50">
          {uiText("Cancel")}
        </button>

        <div className="flex-shrink-0 w-14 h-14 rounded-xl overflow-hidden shadow-sm">
          <img 
            src="/icons/icon-192x192.png" 
            alt={uiText("MyKliq")} 
            className="w-full h-full object-cover"
          />
        </div>

        <div className="flex-1 min-w-0">
          <p className="text-base font-semibold text-gray-900 leading-tight">{uiText("MyKliq")}</p>
          <p className="text-sm text-gray-500 leading-tight mt-0.5">{uiText("Your Private Social Circle")}</p>
        </div>

        <button
          onClick={onInstall}
          className="flex-shrink-0 bg-green-500 hover:bg-green-600 text-black font-bold text-base px-5 py-2 rounded-full transition-colors"
        >
          {uiText("Install")}
        </button>
      </div>
    </div>
  );
}

export function InstallPWA() {
  useUiLanguage();
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showDialog, setShowDialog] = useState(false);
  const [showIOSSteps, setShowIOSSteps] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);

  const device = detectDevice();
  const isIOS = device.isIOS;
  const isAndroid = device.isAndroid;

  useEffect(() => {
    if (isAndroid) {
      // Android users install the native app from Google Play, not this PWA.
      const suppressPWAPrompt = (event: Event) => event.preventDefault();
      window.addEventListener('beforeinstallprompt', suppressPWAPrompt);
      return () => {
        window.removeEventListener('beforeinstallprompt', suppressPWAPrompt);
      };
    }

    if (window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as any).standalone === true) {
      setIsInstalled(true);
      return;
    }

    const dismissed = localStorage.getItem('pwa-install-dismissed');
    if (dismissed) {
      const dismissedDate = new Date(dismissed);
      const now = new Date();
      const daysSinceDismissed = (now.getTime() - dismissedDate.getTime()) / (1000 * 60 * 60 * 24);
      if (daysSinceDismissed < 7) {
        return;
      }
    }

    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener('beforeinstallprompt', handler);

    const installedHandler = () => {
      setIsInstalled(true);
      setShowDialog(false);
      localStorage.removeItem('pwa-install-dismissed');
    };

    window.addEventListener('appinstalled', installedHandler);

    const timer = setTimeout(() => {
      setShowDialog(true);
    }, 3000);

    return () => {
      window.removeEventListener('beforeinstallprompt', handler);
      window.removeEventListener('appinstalled', installedHandler);
      clearTimeout(timer);
    };
  }, [isAndroid]);

  const handleInstallClick = async () => {
    if (isIOS) {
      setShowIOSSteps(true);
      return;
    }

    if (deferredPrompt) {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      console.log(`[PWA] User ${outcome} the install prompt`);
      setDeferredPrompt(null);
      setShowDialog(false);
      if (outcome === 'dismissed') {
        localStorage.setItem('pwa-install-dismissed', new Date().toISOString());
      }
    }
  };

  const handleDismiss = () => {
    setShowDialog(false);
    setShowIOSSteps(false);
    localStorage.setItem('pwa-install-dismissed', new Date().toISOString());
  };

  const shouldShow = !isAndroid && !isInstalled && showDialog && (isIOS || deferredPrompt);

  if (!shouldShow) {
    return null;
  }

  if (isIOS) {
    return (
      <IOSBanner
        onInstall={handleInstallClick}
        onDismiss={handleDismiss}
        showSteps={showIOSSteps}
      />
    );
  }

  return (
    <Dialog open={showDialog} onOpenChange={(open) => {
      if (!open) handleDismiss();
    }}>
      <DialogContent className="bg-card border-border text-foreground max-w-sm mx-auto p-0 gap-0 rounded-2xl overflow-hidden [&>button]:hidden">
        <div className="flex flex-col items-center text-center p-6">
          <div className="w-20 h-20 rounded-2xl overflow-hidden mb-4 shadow-lg">
            <img 
              src="/icons/icon-192x192.png" 
              alt={uiText("MyKliq")} 
              className="w-full h-full object-cover"
            />
          </div>

          <h2 className="text-xl font-bold text-foreground mb-1">{uiText("Install MyKliq")}</h2>
          <p className="text-sm text-muted-foreground mb-6">
            {uiText("Add MyKliq to your home screen for quick access and a better experience")}
          </p>

          <div className="w-full space-y-3">
            <Button
              onClick={handleInstallClick}
              className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold py-3 rounded-xl"
              size="lg"
            >
              <Download className="w-5 h-5 mr-2" />
              {uiText("Install App")}
            </Button>
            <Button
              onClick={handleDismiss}
              variant="ghost"
              className="w-full text-muted-foreground hover:text-foreground"
              size="lg"
            >
              {uiText("Not Now")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
