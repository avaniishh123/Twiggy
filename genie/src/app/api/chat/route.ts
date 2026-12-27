import { ChatInput, type ChatEvent } from "@/lib/types";
import { tryLock, unlock, withinRate } from "@/server/agent/pending";
import { runTurn } from "@/server/agent/run";
import { createConversation, getConversation, getProfile } from "@/server/commerce";
import { getConfig } from "@/server/config";
import { GenieError } from "@/server/errors";
import { log } from "@/server/log";
import { keptWeather } from "@/server/weather";
import { readBody, requireToken, route } from "@/server/session";

export const maxDuration = 300;

/** Answers with Server-Sent Events. Everything that can be refused is refused before the stream. */
export const POST = route(async (request) => {
  const token = await requireToken();
  const { conversation_id, input } = await readBody(request, ChatInput);
  const { id: userId } = await getProfile(token);
  if (!withinRate(userId, getConfig().GENIE_TURNS_PER_MINUTE)) {
    throw new GenieError("TOO_MANY_MESSAGES", "That's a lot of messages. Please wait a minute.", 429);
  }
  if (!tryLock(userId)) throw new GenieError("GENIE_BUSY", "Genie is still answering your last message.");

  let conversation;
  try {
    conversation = conversation_id
      ? await getConversation(token, conversation_id)
      : await createConversation(token, "New conversation");
  } catch (error) {
    unlock(userId);
    throw error;
  }

  const kept = await keptWeather();
  const encoder = new TextEncoder();
  const stopped = new AbortController();
  let open = true;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (text: string) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          open = false; // the browser is gone, but the turn still has to be finished and saved
        }
      };
      const heartbeat = setInterval(() => send(": still here\n\n"), 15_000);
      try {
        await runTurn({
          token, userId, conversation, input, kept, signal: stopped.signal,
          emit: (event: ChatEvent) => send(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`),
        });
      } catch (error) {
        // Only saving can fail here.
        const known = error instanceof GenieError;
        log("error", "turn_not_saved", { code: known ? error.code : "INTERNAL_ERROR" });
        const body = { code: known ? error.code : "INTERNAL_ERROR", message: "This message could not be saved. Reload the page before you go on." };
        send(`event: failed\ndata: ${JSON.stringify({ type: "failed", ...body })}\n\n`);
      } finally {
        clearInterval(heartbeat);
        unlock(userId);
        if (open) controller.close();
        open = false;
      }
    },
    cancel() {
      open = false;
      stopped.abort();
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    },
  });
});
