import type { OrderStatus } from "@/lib/types";
import { getOrder, getStatuses } from "@/server/commerce";
import { GenieError } from "@/server/errors";
import { requireToken, route } from "@/server/session";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const EVERY_MS = 2_000;
const LONGEST_MS = 280_000; // the browser connects again by itself
const isOver = (s: OrderStatus) => s === "DELIVERED" || s === "CANCELLED";

/**
 * Pushes the signed-in user's orders as Server-Sent Events: every order that is moving when the page
 * connects, then each change of status. Sends "idle" and ends when nothing moves any more.
 */
export const GET = route(async (request) => {
  const token = await requireToken();
  const first = await getStatuses(token); // refuses a bad token before the stream starts
  const encoder = new TextEncoder();
  let timer: NodeJS.Timeout | undefined;
  let open = true;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const stop = () => {
        if (!open) return;
        open = false;
        clearTimeout(timer);
        try { controller.close(); } catch { /* the browser closed it first */ }
      };
      const send = (event: string, data: unknown) => {
        if (open) controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };
      request.signal.addEventListener("abort", stop);
      const until = Date.now() + LONGEST_MS;
      const known = new Map<string, OrderStatus>();
      const look = async (statuses: typeof first) => {
        for (const { id, status } of statuses) {
          const before = known.get(id);
          if (before === status || (before === undefined && isOver(status))) continue;
          send("order", { order: await getOrder(token, id), changed: before !== undefined });
          known.set(id, status);
        }
        if ([...known.values()].every(isOver)) {
          send("idle", {});
          return stop();
        }
        if (Date.now() > until) return stop();
        if (open) timer = setTimeout(() => void next(), EVERY_MS);
      };
      const next = async () => {
        try {
          await look(await getStatuses(token));
        } catch (error) {
          if (error instanceof GenieError && error.status !== 401 && open) timer = setTimeout(() => void next(), EVERY_MS * 3);
          else stop();
        }
      };
      void look(first).catch(stop);
    },
    cancel() {
      open = false;
      clearTimeout(timer);
    },
  });
  return new Response(stream, {
    headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" },
  });
});
