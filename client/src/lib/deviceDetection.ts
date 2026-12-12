// Device detection utilities

export interface DeviceInfo {
  isApple: boolean;
  isIOS: boolean;
  isMac: boolean;
  isAndroid: boolean;
  deviceType: 'iPhone' | 'iPad' | 'iPod' | 'Mac' | 'Android' | 'Windows' | 'Other';
  appStoreUrl: string;
  downloadText: string;
}

/**
 * Detect the user's device type and return relevant information
 */
export const detectDevice = (): DeviceInfo => {
  const userAgent = navigator.userAgent;
  
  const isIPhone = /iPhone/.test(userAgent);
  const isIPad = /iPad/.test(userAgent);
  const isIPod = /iPod/.test(userAgent);
  const isMac = /Mac/.test(userAgent);
  const isAndroid = /Android/.test(userAgent);
  const isWindows = /Windows/.test(userAgent);
  
  const isApple = isIPhone || isIPad || isIPod || isMac;
  const isIOS = isIPhone || isIPad || isIPod;
  
  let deviceType: DeviceInfo['deviceType'] = 'Other';
  if (isIPhone) deviceType = 'iPhone';
  else if (isIPad) deviceType = 'iPad';
  else if (isIPod) deviceType = 'iPod';
  else if (isMac) deviceType = 'Mac';
  else if (isAndroid) deviceType = 'Android';
  else if (isWindows) deviceType = 'Windows';
  
  // Determine app store URL and download text based on device
  let appStoreUrl: string;
  let downloadText: string;
  
  // Android → Google Play Store; everything else (iOS, Mac, desktop) → website
  if (isAndroid) {
    appStoreUrl = 'https://play.google.com/store/apps/details?id=com.mykliq';
    downloadText = 'Join MyKliq';
  } else {
    appStoreUrl = 'https://mykliq.app';
    downloadText = 'Join MyKliq';
  }
  
  return {
    isApple,
    isIOS,
    isMac,
    isAndroid,
    deviceType,
    appStoreUrl,
    downloadText
  };
};

/**
 * Build a personal smart VIP invite URL for a member's invite code
 */
export const getInviteUrl = (inviteCode: string): string => {
  const cleanCode = inviteCode.trim();
  return `https://mykliq.app/invite/${encodeURIComponent(cleanCode)}`;
};

/**
 * Get a formatted invite message including the smart VIP invite link
 * so iMessage, WhatsApp, and SMS render a rich tappable VIP ticket preview card
 */
export const getInviteMessage = (firstName: string, inviteCode: string): string => {
  const inviteUrl = getInviteUrl(inviteCode);
  return `${firstName} wants you to join their Kliq on MyKliq! Use Invite Code ${inviteCode} — "MyKliq, MyPeople, MySpace"\n${inviteUrl}`;
};

/**
 * Share an invite using the native mobile share sheet when available,
 * falling back to clipboard copy on desktop/unsupported browsers.
 */
export const shareInvite = async (
  firstName: string,
  inviteCode: string
): Promise<"shared" | "copied" | "cancelled"> => {
  const inviteUrl = getInviteUrl(inviteCode);
  const shareText = `${firstName} wants you to join their Kliq on MyKliq! Use Invite Code ${inviteCode} — "MyKliq, MyPeople, MySpace"`;
  const fullMessage = getInviteMessage(firstName, inviteCode);

  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({
        title: `${firstName} invited you to join MyKliq`,
        text: shareText,
        url: inviteUrl,
      });
      return "shared";
    } catch (err: any) {
      if (err?.name === "AbortError") {
        return "cancelled";
      }
      // Fall through to clipboard copy if share fails for another reason
    }
  }

  await navigator.clipboard.writeText(fullMessage);
  return "copied";
};

/**
 * Get the app store URL for the current device
 */
export const getAppStoreUrl = (): string => {
  const device = detectDevice();
  return device.appStoreUrl;
};

/**
 * Get device-specific download text
 */
export const getDownloadText = (): string => {
  const device = detectDevice();
  return device.downloadText;
};