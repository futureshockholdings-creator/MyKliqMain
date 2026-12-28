import type { Request } from "express";
import { analytics } from "@heycatch/sdk/server";

analytics.init({ projectKey: "hck_pk_cOMTQ2liyK1Tdf8mWCU5iqta-TH7efxr" });

/** Reports a completed web sign-up. Never fails or noticeably delays it. */
export async function trackSignupCompleted(userId: string, request: Request): Promise<void> {
  try {
    await Promise.race([
      analytics.trackEvent("signup_completed", {}, { userId, request }),
      new Promise<void>(resolve => setTimeout(resolve, 1500).unref()),
    ]);
  } catch {
    // Analytics must never affect sign-up.
  }
}
