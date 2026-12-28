/**
 * Works out which invited members never answered a call. A call is missed when
 * the caller hangs up first, or nobody responds before the timeout. Accepting or
 * declining counts as answering. Also covers members whose app was closed.
 */
export interface MissedCall {
  callId: string;
  callerId: string;
  userId: string;
  /** Set for group calls only. */
  groupId?: string;
}

const RING_TIMEOUT_MS = 60_000;
const MAX_INVITEES = 30;

export function createMissedCallTracker(
  onMissed: (call: MissedCall) => Promise<unknown>,
  timeoutMs = RING_TIMEOUT_MS,
) {
  const ringing = new Map<string, {
    callerId: string;
    groupId?: string;
    waiting: Set<string>;
    timer: ReturnType<typeof setTimeout>;
  }>();

  const finish = (callId: string) => {
    const call = ringing.get(callId);
    if (!call) return;
    clearTimeout(call.timer);
    ringing.delete(callId);
    for (const userId of Array.from(call.waiting)) {
      onMissed({ callId, callerId: call.callerId, userId, groupId: call.groupId })
        .catch((error) => console.error("Missed call alert failed:", error instanceof Error ? error.message : "unknown error"));
    }
  };

  return {
    invited(callId: unknown, callerId: unknown, invitees: unknown, groupId?: unknown) {
      if (typeof callId !== "string" || !callId || callId.length > 100 || ringing.has(callId)) return;
      if (typeof callerId !== "string" || !callerId || !Array.isArray(invitees)) return;
      const waiting = new Set(invitees.slice(0, MAX_INVITEES).map(String).filter(id => id !== callerId));
      if (!waiting.size) return;
      const timer = setTimeout(() => finish(callId), timeoutMs);
      timer.unref?.();
      ringing.set(callId, {
        callerId,
        groupId: typeof groupId === "string" ? groupId : undefined,
        waiting,
        timer,
      });
    },
    answered(callId: string, userId: unknown) {
      ringing.get(callId)?.waiting.delete(String(userId));
    },
    /** Someone hung up. Only the caller doing so ends the ringing for others. */
    hungUp(callId: string, userId: unknown) {
      const call = ringing.get(callId);
      if (!call) return;
      if (String(userId) === call.callerId) finish(callId);
      else call.waiting.delete(String(userId));
    },
  };
}
