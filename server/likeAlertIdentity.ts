import { createHash } from "crypto";

// Keep this namespace stable across releases. Clearing an alert must not reset
// the member/target identity and allow another alert on the next like.
export const FIRST_LIKE_ALERT_PREFIX = "like-once:";

export function firstLikeAlertId(
  recipientId: string, likerId: string, targetType: string, targetId: string,
): string {
  const key = JSON.stringify([recipientId, likerId, targetType, targetId]);
  return FIRST_LIKE_ALERT_PREFIX + createHash("sha256").update(key).digest("hex");
}
