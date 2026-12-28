import { analytics } from "@heycatch/sdk";

/** Set while the signed-in member has analytics switched off in Settings. */
const OPT_OUT_KEY = "mykliq_analytics_off";

export function isHeyCatchOptedOut(): boolean {
  try {
    return localStorage.getItem(OPT_OUT_KEY) === "1";
  } catch {
    return false;
  }
}

export function syncHeyCatchMember(member: {
  id: string;
  createdAt?: string;
  analyticsConsent?: boolean;
}): void {
  const wasOptedOut = isHeyCatchOptedOut();
  const optedOut = member.analyticsConsent === false;
  try {
    if (optedOut) localStorage.setItem(OPT_OUT_KEY, "1");
    else localStorage.removeItem(OPT_OUT_KEY);
  } catch {
    // Storage restrictions must not break the app.
  }
  if (optedOut) {
    analytics.optOutCapturing();
    return;
  }
  if (wasOptedOut) analytics.optInCapturing();
  // Owner's choice: internal ID only. Never send names or emails.
  analytics.setIdentity(
    member.id,
    {},
    member.createdAt ? { signup_date: member.createdAt } : undefined,
  );
}
