import "server-only";
import {
  ApiError, type Content, FinishReason, type FunctionDeclaration, FunctionCallingConfigMode, GoogleGenAI,
  type GenerateContentResponse, type GenerateContentResponseUsageMetadata, type Part, ThinkingLevel,
} from "@google/genai";
import type { Usage } from "@/lib/types";
import { getConfig, MODELS } from "./config";
import { GenieError } from "./errors";
import { log } from "./log";

/** The only file that talks to the Gemini API. */
export type Message = Content;
export type Tool = FunctionDeclaration;
export interface ToolCall { id?: string; name: string; input: unknown }
export interface Reply {
  content: Message;
  calls: ToolCall[];
  /** cut_off: the answer was too long, so its last part may be incomplete. */
  stop: "done" | "cut_off" | "refused";
  usage: GenerateContentResponseUsageMetadata;
}

export interface GeminiRequest {
  system: string;
  messages: Message[];
  tools?: Tool[];
  signal?: AbortSignal;
  onText?: (delta: string) => void;
  /** The connection broke after text was sent. The reply starts again from the beginning. */
  onRestart?: () => void;
}

const MAX_TOKENS = 16_000; // thinking counts too
const LONGEST_WAIT_MS = 35_000;
const REFUSED = new Set<string>([
  FinishReason.SAFETY, FinishReason.RECITATION, FinishReason.LANGUAGE, FinishReason.BLOCKLIST,
  FinishReason.PROHIBITED_CONTENT, FinishReason.SPII,
]);

/** The model stopped without a usable answer, or the stream ended too early. Asking again can help. */
class BrokenAnswer extends Error {}

let client: GoogleGenAI | undefined;

function getClient(): GoogleGenAI {
  const config = getConfig();
  if (!config.GEMINI_API_KEY) {
    throw new GenieError("AI_NOT_CONFIGURED", "Genie's AI is not set up yet: GEMINI_API_KEY is missing on the server.", 503);
  }
  return (client ??= new GoogleGenAI({
    apiKey: config.GEMINI_API_KEY,
    vertexai: false, // whatever else is set on this computer
    httpOptions: { baseUrl: config.GEMINI_BASE_URL },
  }));
}

/** One streamed model reply. Throws only GenieError. */
export async function askGemini(request: GeminiRequest): Promise<Reply> {
  const { GENIE_AI_TIMEOUT_MS, GENIE_AI_MAX_RETRIES, GENIE_MODEL, GENIE_THINKING } = getConfig();
  const gemini = getClient();
  const deadline = AbortSignal.timeout(GENIE_AI_TIMEOUT_MS);
  const signal = request.signal ? AbortSignal.any([request.signal, deadline]) : deadline;

  for (let attempt = 0; ; attempt++) {
    let started = false;
    try {
      const stream = await gemini.models.generateContentStream({
        model: GENIE_MODEL,
        contents: request.messages,
        config: {
          systemInstruction: request.system,
          maxOutputTokens: MAX_TOKENS,
          thinkingConfig: { thinkingLevel: ThinkingLevel[GENIE_THINKING] },
          ...(request.tools && {
            tools: [{ functionDeclarations: request.tools }],
            // The model may answer or call a tool, and the API checks a call against its schema.
            toolConfig: { functionCallingConfig: { mode: FunctionCallingConfigMode.VALIDATED } },
          }),
          abortSignal: signal,
        },
      });
      return await collect(stream, (delta) => {
        started = true;
        request.onText?.(delta);
      });
    } catch (error) {
      const wait = signal.aborted ? null : retryDelay(error, attempt);
      if (wait === null || attempt >= GENIE_AI_MAX_RETRIES) {
        throw explain(error, deadline.aborted, request.signal?.aborted ?? false);
      }
      log("warn", "ai_retry", { attempt: attempt + 1, status: statusOf(error), wait_ms: wait, started });
      if (started) request.onRestart?.();
      await sleep(wait, signal);
    }
  }
}

async function collect(stream: AsyncGenerator<GenerateContentResponse>, onText: (delta: string) => void): Promise<Reply> {
  const parts: Part[] = [];
  let usage: GenerateContentResponseUsageMetadata = {};
  let finish: string | undefined;
  for await (const chunk of stream) {
    if (chunk.usageMetadata) usage = chunk.usageMetadata;
    if (chunk.promptFeedback?.blockReason) finish = FinishReason.PROHIBITED_CONTENT;
    const candidate = chunk.candidates?.[0];
    finish = candidate?.finishReason ?? finish;
    for (const part of candidate?.content?.parts ?? []) {
      if (part.text && !part.thought) onText(part.text);
      append(parts, part);
    }
  }
  const content: Message = { role: "model", parts };
  const calls = parts.flatMap((p) => (p.functionCall?.name ? [{ id: p.functionCall.id, name: p.functionCall.name, input: p.functionCall.args }] : []));
  if (finish && REFUSED.has(finish)) return { content, calls: [], stop: "refused", usage };
  if (finish === FinishReason.MAX_TOKENS) return { content, calls, stop: "cut_off", usage };
  if (finish !== FinishReason.STOP) throw new BrokenAnswer(finish ?? "no finish reason");
  return { content, calls, stop: "done", usage };
}

/**
 * Gemini needs its thought signatures back exactly where they were, so a part that carries one is
 * never changed. Only plain pieces of text are joined.
 */
function append(parts: Part[], part: Part): void {
  const plain = (p: Part | undefined) => p?.text !== undefined && Object.keys(p).length === 1;
  const last = parts.at(-1);
  if (plain(part) && !part.text) return;
  if (last && plain(last) && plain(part)) parts[parts.length - 1] = { text: last.text! + part.text! };
  else parts.push(part);
}

// ---------- errors ----------
const statusOf = (error: unknown) => (error instanceof ApiError ? error.status : undefined);

/** Milliseconds to wait before the next attempt, or null when another attempt cannot help. */
function retryDelay(error: unknown, attempt: number): number | null {
  const status = statusOf(error);
  if (status !== undefined && status !== 408 && status !== 429 && status < 500) return null;
  const text = error instanceof Error ? error.message : "";
  if (status === 429 && /PerDay/i.test(text)) return null;
  // Google says how long to wait when a limit per minute was reached.
  const asked = /"retryDelay":\s*"([\d.]+)s"/.exec(text)?.[1];
  const wait = asked ? Number(asked) * 1000 + 250 : 500 * 2 ** attempt * (1 + Math.random());
  return wait <= LONGEST_WAIT_MS ? Math.round(wait) : null;
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve(); // when it was aborted, the next request fails at once and is explained there
    }
    signal.addEventListener("abort", done);
    if (signal.aborted) done();
  });

function explain(error: unknown, timedOut: boolean, cancelled: boolean): GenieError {
  if (cancelled) return new GenieError("CANCELLED", "Stopped.", 499);
  const status = statusOf(error);
  const text = error instanceof Error ? error.message : "";
  const reason = /"status":\s*"([A-Z_]+)"/.exec(text)?.[1] ?? (error instanceof BrokenAnswer ? text : undefined);
  log("error", "ai_failed", { kind: error instanceof Error ? error.constructor.name : "unknown", status, reason, timedOut });
  if (timedOut) return new GenieError("AI_TIMEOUT", "Genie took too long to answer. Please try again.", 504);
  if (status === 401 || status === 403 || /API_KEY_INVALID|API key not valid/i.test(text)) {
    return new GenieError("AI_KEY_REFUSED", "The Gemini API refused the server's API key.", 503);
  }
  if (status === 402 || (status === 429 && /PerDay|credit|billing account/i.test(text) && !/PerMinute/i.test(text))) {
    return new GenieError("AI_QUOTA_USED_UP", "The server's Gemini quota is used up for now. Please try again later.", 503);
  }
  if (status === 429) return new GenieError("AI_BUSY", "Genie is getting too many requests. Please try again in a minute.", 503);
  if (status !== undefined && status < 500) {
    return new GenieError("AI_REQUEST_REFUSED", "The Gemini API could not take this request. The server log has the details.", 502);
  }
  return new GenieError("AI_UNAVAILABLE", "Genie can't think right now. Your cart is safe. Please try again.", 503);
}

// ---------- usage ----------
export function emptyUsage(): Usage {
  return { model: getConfig().GENIE_MODEL, calls: 0, input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, estimated_cost_usd: 0 };
}

/** Token counts come from the API. The cost is an estimate: those counts times the list prices. */
export function addUsage(total: Usage, { usage }: Reply): void {
  const price = MODELS[getConfig().GENIE_MODEL];
  const cached = usage.cachedContentTokenCount ?? 0;
  const input = (usage.promptTokenCount ?? 0) - cached;
  const output = (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0);
  total.calls += 1;
  total.input_tokens += input;
  total.output_tokens += output;
  total.cache_read_tokens += cached;
  total.estimated_cost_usd += (input * price.input + output * price.output + cached * price.cacheRead) / 1e6;
}
