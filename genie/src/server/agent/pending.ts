import "server-only";
import { randomUUID } from "node:crypto";
import type { PendingView } from "@/lib/types";

/**
 * The one order each user may confirm right now. The confirmation ids live only here, in the memory of
 * this process: never in the browser, the database, the log or anything sent to the language model.
 * After a restart the user simply gets a new preview.
 */
export interface Pending extends PendingView {
  conversationId: string;
  confirmationId: string;
  additionalId?: string;
  /** The assistant message that asked. A bare "yes" only answers the message right before it. */
  askedIn: string;
}

interface Shared {
  pending: Map<string, Pending>;
  busy: Set<string>;
  turns: Map<string, number[]>;
}
// Next.js can load this module more than once, so the state hangs on globalThis.
const shared = ((globalThis as { __genie?: Shared }).__genie ??= {
  pending: new Map(), busy: new Set(), turns: new Map(),
});

export function getPending(userId: string, conversationId?: string): Pending | undefined {
  const found = shared.pending.get(userId);
  return found && (conversationId === undefined || found.conversationId === conversationId) ? found : undefined;
}

export function setPending(userId: string, pending: Omit<Pending, "ref">): Pending {
  const now = Date.now();
  for (const [id, p] of shared.pending) if (Date.parse(p.expires_at) + 3_600_000 < now) shared.pending.delete(id);
  // A new ref every time, so the button of the first question can never answer the second one.
  const full = { ...pending, ref: randomUUID() };
  shared.pending.set(userId, full);
  return full;
}

export const clearPending = (userId: string) => shared.pending.delete(userId);

export const viewOf = (p: Pending | undefined): PendingView | null =>
  p ? { ref: p.ref, stage: p.stage, total: p.total, expires_at: p.expires_at } : null;

/** One turn at a time per user, because all of a user's conversations share one cart. */
export function tryLock(userId: string): boolean {
  if (shared.busy.has(userId)) return false;
  shared.busy.add(userId);
  return true;
}
export const unlock = (userId: string) => shared.busy.delete(userId);

export function withinRate(userId: string, perMinute: number): boolean {
  const now = Date.now();
  const recent = (shared.turns.get(userId) ?? []).filter((t: number) => t > now - 60_000);
  const ok = recent.length < perMinute;
  if (ok) recent.push(now);
  shared.turns.set(userId, recent);
  if (shared.turns.size > 5_000) {
    for (const [id, times] of shared.turns) if ((times.at(-1) ?? 0) < now - 60_000) shared.turns.delete(id);
  }
  return ok;
}
