/**
 * Bridge to native Apple push notifications in the iPhone app (the PWABuilder
 * wrapper). Browsers, the Home Screen PWA and Android never use this.
 */
import { apiRequest } from "@/lib/queryClient";

const TOKEN_KEY = "mykliq-ios-app-push-token";
const OFF_KEY = "mykliq-ios-app-push-off";

type Handlers = Record<string, { postMessage(message: unknown): void } | undefined>;

function handlers(): Handlers | undefined {
  return typeof window === "undefined" ? undefined : (window as any).webkit?.messageHandlers;
}

/** "app-badge" only exists in app builds that have push set up. */
export function isIosApp(): boolean {
  return !!handlers()?.["app-badge"] && !!handlers()?.["push-token"];
}

export function setIosAppBadge(count: number): void {
  handlers()?.["app-badge"]?.postMessage(count);
}

/** The app answers each request with a window event of the same name. */
function ask(name: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve) => {
    const finish = (value: string) => {
      window.clearTimeout(timer);
      window.removeEventListener(name, onReply);
      resolve(value);
    };
    const onReply = (event: Event) => finish(String((event as CustomEvent).detail ?? ""));
    const timer = window.setTimeout(() => finish(""), timeoutMs);
    window.addEventListener(name, onReply);
    handlers()?.[name]?.postMessage("");
  });
}

export async function getIosAppPermission(): Promise<"authorized" | "denied" | "notDetermined"> {
  const state = await ask("push-permission-state", 4000);
  if (["authorized", "provisional", "ephemeral"].includes(state)) return "authorized";
  return state === "denied" ? "denied" : "notDetermined";
}

async function getToken(): Promise<string | null> {
  // Apple can take a few seconds to hand out a token right after permission.
  for (let attempt = 0; attempt < 5; attempt++) {
    const token = await ask("push-token", 4000);
    if (token.length > 20 && !/\s/.test(token)) return token;
    await new Promise((resolve) => window.setTimeout(resolve, 1500));
  }
  return null;
}

async function register(): Promise<boolean> {
  const token = await getToken();
  if (!token) return false;
  await apiRequest("POST", "/api/push/register-device", {
    token,
    platform: "ios-app",
    deviceId: "iphone-app",
  });
  localStorage.setItem(TOKEN_KEY, token);
  return true;
}

export function isIosAppPushOn(): boolean {
  return !!localStorage.getItem(TOKEN_KEY) && !localStorage.getItem(OFF_KEY);
}

export async function enableIosAppPush(): Promise<"enabled" | "denied" | "failed"> {
  if ((await ask("push-permission-request", 120000)) !== "granted") return "denied";
  localStorage.removeItem(OFF_KEY);
  return (await register()) ? "enabled" : "failed";
}

/** Keeps the signed-in member's token current. Never shows a permission prompt. */
export async function refreshIosAppPush(): Promise<void> {
  if (!isIosApp() || localStorage.getItem(OFF_KEY)) return;
  if ((await getIosAppPermission()) === "authorized") await register();
}

async function unregister(): Promise<void> {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) return;
  await apiRequest("DELETE", "/api/push/unregister-device", { token });
  localStorage.removeItem(TOKEN_KEY);
}

export async function disableIosAppPush(): Promise<void> {
  await unregister();
  localStorage.setItem(OFF_KEY, "true");
}

/** On logout, stop this phone receiving the member's alerts. Never blocks logout. */
export async function disconnectIosAppPushForLogout(): Promise<void> {
  if (!isIosApp()) return;
  await Promise.race([
    unregister().catch((error) => console.warn("[iPhone push] Unregister failed:", error)),
    new Promise<void>((resolve) => window.setTimeout(resolve, 3000)),
  ]);
}
