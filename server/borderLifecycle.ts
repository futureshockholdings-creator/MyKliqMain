import { sql } from "drizzle-orm";
import { db } from "./db";
import { cacheService } from "./cacheService";
import { invalidateCache } from "./cache";
import { newYorkDate, newYorkMidnight } from "@shared/newYorkDate";

let checkedPeriod = "";
let pending: Promise<void> | undefined;

export async function invalidateBorderDisplay(userId?: string): Promise<void> {
  await Promise.all([
    cacheService.invalidatePattern("kliq-feed"),
    cacheService.invalidatePattern(userId ? `user:profile:${userId}` : "user:profile:"),
    cacheService.invalidatePattern(userId ? `user:${userId}` : "user:"),
    cacheService.invalidatePattern("borders"),
  ]);
  invalidateCache("kliq-feed");
  invalidateCache("posts");
}

// Only free, month-specific shop borders expire. Acquisition dates also prevent
// last year's claim from becoming valid again after a server's long downtime.
export async function ensureMonthlyBordersCurrent(): Promise<void> {
  const now = new Date();
  const today = newYorkDate(now);
  const period = `${today.year}-${today.month}`;
  if (checkedPeriod === period) return;
  if (pending) {
    await pending;
    return ensureMonthlyBordersCurrent();
  }
  const month = today.month;
  const start = newYorkMidnight(today.year, today.month, 1).toISOString();
  pending = (async () => {
    await db.transaction(async (tx) => {
      // Clear both representations of equipped state before removing ownership.
      await tx.execute(sql`
        UPDATE users SET equipped_border_id = NULL
        WHERE equipped_border_id IN (
          SELECT b.id FROM profile_borders b
          WHERE b.type = 'purchasable' AND b.cost = 0
            AND b.available_month IS NOT NULL
        ) AND NOT EXISTS (
          SELECT 1 FROM user_borders ub
          JOIN profile_borders b ON b.id = ub.border_id
          WHERE ub.user_id = users.id AND ub.border_id = users.equipped_border_id
            AND b.available_month = ${month}
            AND ub.purchased_at >= ${start}::timestamp
        )
      `);
      await tx.execute(sql`
        DELETE FROM user_borders ub USING profile_borders b
        WHERE ub.border_id = b.id AND b.type = 'purchasable'
          AND b.cost = 0 AND b.available_month IS NOT NULL
          AND (b.available_month <> ${month}
            OR ub.purchased_at IS NULL OR ub.purchased_at < ${start}::timestamp)
      `);
    });
    await invalidateBorderDisplay();
    checkedPeriod = period;
  })();
  try {
    await pending;
  } finally {
    pending = undefined;
  }
}

export function startMonthlyBorderLifecycle(): void {
  const run = async () => {
    let delay: number;
    try {
      await ensureMonthlyBordersCurrent();
      const now = new Date();
      const { year, month } = newYorkDate(now);
      delay = newYorkMidnight(year, month + 1, 1).getTime() - now.getTime();
    } catch (error) {
      console.error("Monthly border expiration failed; will retry:", error);
      delay = 60_000;
    }
    // Node timers cannot exceed 2^31-1 ms; recheck without DB work if necessary.
    setTimeout(run, Math.min(Math.max(delay, 1000), 2_147_483_647)).unref();
  };
  void run();
}
