/**
 * Play-once rules for the first-visit intro video. "New" is remembered on the
 * device, never guessed from an IP address.
 */
const WEB_KEY = "mykliq-intro-seen";
const PLAY_APP_KEY = "mykliq-intro-seen-play-app";
const PLAY_APP_SESSION_KEY = "mykliq-play-app";
const PLAY_APP_REFERRER = "android-app://com.mykliq";

// The Google Play app shares Chrome's storage, so it needs its own seen flag.
// Its referrer is lost on reload, so remember it for this app session.
function detectPlayApp(): boolean {
  if (typeof document === "undefined") return false;
  const fromApp = document.referrer === PLAY_APP_REFERRER ||
    document.referrer.startsWith(`${PLAY_APP_REFERRER}/`);
  try {
    if (fromApp) sessionStorage.setItem(PLAY_APP_SESSION_KEY, "true");
    return fromApp || sessionStorage.getItem(PLAY_APP_SESSION_KEY) === "true";
  } catch {
    return fromApp;
  }
}

const isPlayApp = detectPlayApp();

export function shouldPlayIntro(): boolean {
  // Android gets the video in the Google Play app only, not in a browser.
  if (/Android/i.test(navigator.userAgent) && !isPlayApp) return false;
  try {
    return !localStorage.getItem(isPlayApp ? PLAY_APP_KEY : WEB_KEY);
  } catch {
    // Without storage it would replay on every visit, so skip it.
    return false;
  }
}

export function markIntroSeen(): void {
  try {
    localStorage.setItem(isPlayApp ? PLAY_APP_KEY : WEB_KEY, "true");
  } catch {
    // Storage restrictions must never affect startup.
  }
}

/** Signed-in members never see the intro, in the browser or the Play app. */
export function markIntroSeenForMember(): void {
  try {
    localStorage.setItem(WEB_KEY, "true");
    localStorage.setItem(PLAY_APP_KEY, "true");
  } catch {
    // Storage restrictions must never affect startup.
  }
}
