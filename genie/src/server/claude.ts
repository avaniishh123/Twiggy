import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { Usage } from "@/lib/types";
import { getConfig, MODELS } from "./config";
import { GenieError } from "./errors";
import { log } from "./log";

/** The only file that talks to the Claude API. */
export type Message = Anthropic.Beta.Messages.BetaMessageParam;
export type Tool = Anthropic.Beta.Messages.BetaTool;
export type Reply = Anthropic.Beta.Messages.BetaMessage;

export interface ClaudeRequest {
  system: string;
  messages: Message[];
  tools?: Tool[];
  signal?: AbortSignal;
  onText?: (delta: string) => void;
  /** A short progress update the model wrote between tool calls. */
  onNote?: (text: string) => void;
  /** The connection broke after text was sent. The reply starts again from the beginning. */
  onRestart?: () => void;
}

const MAX_TOKENS = 16_000; // thinking counts too
const STREAM_RETRIES = 2;

let client: Anthropic | undefined;

function getClient(): Anthropic {
  const config = getConfig();
  if (!config.ANTHROPIC_API_KEY) {
    throw new GenieError(
      "AI_NOT_CONFIGURED",
      "Genie's AI is not set up yet: ANTHROPIC_API_KEY is missing on the server.",
      503,
    );
  }
  return (client ??= new Anthropic({
    apiKey: config.ANTHROPIC_API_KEY,
    authToken: null, // only the key from .env counts, whatever else is set on this computer
    baseURL: config.ANTHROPIC_BASE_URL,
    // The SDK retries 408, 409, 429 and 5xx with backoff and honours the retry-after header.
    maxRetries: config.GENIE_AI_MAX_RETRIES,
    timeout: config.GENIE_AI_TIMEOUT_MS,
  }));
}

/** One streamed model reply. Throws only GenieError. */
export async function askClaude(request: ClaudeRequest): Promise<Reply> {
  const { GENIE_AI_TIMEOUT_MS, GENIE_MODEL, GENIE_EFFORT } = getConfig();
  const anthropic = getClient();
  const deadline = AbortSignal.timeout(GENIE_AI_TIMEOUT_MS);
  const signal = request.signal ? AbortSignal.any([request.signal, deadline]) : deadline;

  for (let attempt = 0; ; attempt++) {
    let started = false;
    try {
      const stream = anthropic.beta.messages.stream(
        {
          model: GENIE_MODEL,
          max_tokens: MAX_TOKENS,
          // The system prompt and the tools never change, so they are cached for every user. The
          // second, automatic breakpoint caches the conversation so far.
          system: [{ type: "text", text: request.system, cache_control: { type: "ephemeral" } }],
          cache_control: { type: "ephemeral" },
          tools: request.tools,
          messages: request.messages,
          output_config: { effort: GENIE_EFFORT },
          thinking: {
            type: "adaptive",
            display: "updates",
            // After an upgrade of the prompt or tools, old conversations go on without old reasoning.
            block_binding: { prefix_mismatch_behavior: "drop_block" },
          },
          // If a safety classifier declines wrongly, the API tries the permitted fallback model.
          fallbacks: "default",
          betas: [
            "server-side-fallback-2026-07-01",
            "thinking-display-updates-2026-08-18",
            "thinking-binding-controls-2026-08-01",
          ],
        },
        { signal },
      );
      stream.on("streamEvent", (event) => {
        started = true;
        if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
          request.onText?.(event.delta.text);
        }
      });
      stream.on("contentBlock", (block) => {
        if (block.type === "thinking" && block.thinking.trim()) request.onNote?.(block.thinking.trim());
      });
      return await stream.finalMessage();
    } catch (error) {
      // The SDK cannot retry once the stream has begun, so a broken stream is repeated here.
      const broken = started && !signal.aborted && !isRequestError(error);
      if (broken && attempt < STREAM_RETRIES) {
        log("warn", "ai_stream_restarted", { attempt: attempt + 1 });
        request.onRestart?.();
        await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
        continue;
      }
      throw explain(error, deadline.aborted, request.signal?.aborted ?? false);
    }
  }
}

const isRequestError = (error: unknown) =>
  error instanceof Anthropic.APIError && typeof error.status === "number" && error.status < 500 && error.status !== 429;

function explain(error: unknown, timedOut: boolean, cancelled: boolean): GenieError {
  if (cancelled) return new GenieError("CANCELLED", "Stopped.", 499);
  const status = error instanceof Anthropic.APIError ? error.status : undefined;
  const requestId = error instanceof Anthropic.APIError ? (error.requestID ?? undefined) : undefined;
  log("error", "ai_failed", { kind: error instanceof Error ? error.constructor.name : "unknown", status, requestId, timedOut });
  if (timedOut || error instanceof Anthropic.APIConnectionTimeoutError) {
    return new GenieError("AI_TIMEOUT", "Genie took too long to answer. Please try again.", 504);
  }
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new GenieError("AI_KEY_REFUSED", "The Claude API refused the server's API key.", 503);
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new GenieError("AI_BUSY", "Genie is getting too many requests. Please try again in a minute.", 503);
  }
  if (status === 402 || (status === 400 && error instanceof Error && /credit balance/i.test(error.message))) {
    return new GenieError("AI_NO_CREDIT", "The server's Claude API account has no credit left.", 503);
  }
  if (error instanceof Anthropic.BadRequestError) {
    return new GenieError("AI_REQUEST_REFUSED", "The Claude API could not take this request. The server log has the details.", 502);
  }
  return new GenieError("AI_UNAVAILABLE", "Genie can't think right now. Your cart is safe. Please try again.", 503);
}

export function emptyUsage(): Usage {
  return {
    model: getConfig().GENIE_MODEL, calls: 0, input_tokens: 0, output_tokens: 0,
    cache_read_tokens: 0, cache_write_tokens: 0, estimated_cost_usd: 0,
  };
}

/** Token counts come from the API. The cost is an estimate: those counts times the list prices. */
export function addUsage(total: Usage, reply: Reply): void {
  const u = reply.usage;
  const price = MODELS[getConfig().GENIE_MODEL];
  const read = u.cache_read_input_tokens ?? 0;
  const write = u.cache_creation_input_tokens ?? 0;
  total.calls += 1;
  total.input_tokens += u.input_tokens;
  total.output_tokens += u.output_tokens;
  total.cache_read_tokens += read;
  total.cache_write_tokens += write;
  total.estimated_cost_usd +=
    (u.input_tokens * price.input + u.output_tokens * price.output + read * price.cacheRead + write * price.cacheWrite) / 1e6;
}
