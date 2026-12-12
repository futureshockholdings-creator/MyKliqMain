// Device detection utilities
import { generateVipTicketFile } from "./vipTicketGenerator";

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
 * attaching the personalized glowing VIP Ticket PNG image + tappable invite link
 * so the ticket drops straight into iMessage, WhatsApp, or SMS with zero pasting.
 * Falls back cleanly to link-only share or clipboard copy where file sharing isn't supported.
 */
export const shareInvite = async (
  firstName: string,
  inviteCode: string
): Promise<"shared" | "copied" | "cancelled"> => {
  const inviteUrl = getInviteUrl(inviteCode);
  const shareTitle = `${firstName} invited you to join MyKliq`;
  const shareText = `${firstName} wants you to join their Kliq on MyKliq! Use Invite Code ${inviteCode} — "MyKliq, MyPeople, MySpace"`;
  const fullMessage = getInviteMessage(firstName, inviteCode);

  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    // 1. Try sharing the actual personalized VIP Ticket PNG image + tappable link
    try {
      const ticketFile = await generateVipTicketFile(firstName, inviteCode);
      if (
        ticketFile &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [ticketFile] })
      ) {
        // Put the invite URL inside `text` (not separate `url`) because iOS Safari
        // can drop `text` or fail when both `files` and `url` are passed together.
        await navigator.share({
          title: shareTitle,
          text: fullMessage,
          files: [ticketFile],
        });
        return "shared";
      }
    } catch (err: any) {
      if (err?.name === "AbortError") {
        return "cancelled";
      }
      // Fall through to link-only native share if file share is unsupported by target
    }

    // 2. Fallback: native share with title + text + URL
    try {
      await navigator.share({
        title: shareTitle,
        text: shareText,
        url: inviteUrl,
      });
      return "shared";
    } catch (err: any) {
      if (err?.name === "AbortError") {
        return "cancelled";
      }
      // Fall through to clipboard copy
    }
  }

  // 3. Desktop / unsupported browser fallback: copy full message + link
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