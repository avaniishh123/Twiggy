import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/** One model answer. */
export interface Step {
  text?: string;
  note?: string;
  tools?: { name: string; input?: unknown }[];
  stop?: string;
  delayMs?: number;
}
/** What the model says after the user typed `when`. Faults happen first, one per request. */
export interface Script {
  when: string;
  steps: Step[];
  faults?: ({ status: number; retryAfter?: string; message?: string } | "break")[];
}
interface Seen { when: string; body: Record<string, unknown>; headers: IncomingMessage["headers"] }
interface Block { type: string; text?: string }

/**
 * Speaks the Claude API's streaming protocol with answers the test chose. It replaces only the
 * language model, so everything Genie does with an answer is real. It is never used in evaluations.
 */
export async function startFakeClaude() {
  const scripts = new Map<string, Script>();
  const seen: Seen[] = [];

  async function answer(request: IncomingMessage, response: ServerResponse) {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const json = (status: number, body: unknown, headers = {}) =>
      void response.writeHead(status, { "content-type": "application/json", ...headers }).end(JSON.stringify(body));

    if (request.url === "/scripts") {
      const script = JSON.parse(raw) as Script;
      scripts.set(script.when, script);
      return json(200, {});
    }
    if (request.url?.startsWith("/seen")) {
      const when = new URL(request.url, "http://x").searchParams.get("when");
      return json(200, seen.filter((s) => s.when === when));
    }
    if (!request.url?.startsWith("/v1/messages")) return json(404, {});

    const body = JSON.parse(raw) as { messages: { role: string; content: Block[] | string }[] };
    const at = body.messages.findLastIndex((m) => m.role === "user" && Array.isArray(m.content) && m.content[0]?.type === "text");
    const when = (body.messages[at]?.content[0] as Block | undefined)?.text ?? "";
    seen.push({ when, body: body as never, headers: request.headers });
    const script = scripts.get(when);
    const fault = script?.faults?.shift();
    if (fault && fault !== "break") {
      return json(fault.status, { type: "error", error: { type: "api_error", message: fault.message ?? "scripted" } }, fault.retryAfter ? { "retry-after": fault.retryAfter } : {});
    }
    const step = script?.steps[body.messages.length - 1 - at >> 1] ?? { text: `No script for: ${when}` };
    if (step.delayMs) await new Promise((r) => setTimeout(r, step.delayMs));

    response.writeHead(200, { "content-type": "text/event-stream" });
    const send = (type: string, data: object) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    const id = Math.random().toString(36).slice(2);
    send("message_start", {
      message: {
        id: `msg_${id}`, type: "message", role: "assistant", model: "claude-opus-5-6", content: [], stop_reason: null, stop_sequence: null,
        usage: { input_tokens: 100, output_tokens: 1, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0 },
      },
    });
    let index = 0;
    const block = (start: object, deltas: object[]) => {
      send("content_block_start", { index, content_block: start });
      for (const delta of deltas) send("content_block_delta", { index, delta });
      send("content_block_stop", { index });
      index++;
    };
    if (step.note) block({ type: "thinking", thinking: "", signature: "" }, [{ type: "thinking_delta", thinking: step.note }, { type: "signature_delta", signature: "c2ln" }]);
    if (step.text) {
      const pieces = step.text.match(/[\s\S]{1,7}/g) ?? [];
      if (fault === "break") {
        send("content_block_start", { index, content_block: { type: "text", text: "" } });
        send("content_block_delta", { index, delta: { type: "text_delta", text: pieces[0] } });
        await new Promise((r) => setTimeout(r, 50));
        return void response.destroy();
      }
      block({ type: "text", text: "" }, pieces.map((text) => ({ type: "text_delta", text })));
    }
    for (const [i, t] of (step.tools ?? []).entries()) {
      block({ type: "tool_use", id: `toolu_${id}_${i}`, name: t.name, input: {} }, [{ type: "input_json_delta", partial_json: JSON.stringify(t.input ?? {}) }]);
    }
    send("message_delta", { delta: { stop_reason: step.stop ?? (step.tools ? "tool_use" : "end_turn"), stop_sequence: null }, usage: { output_tokens: 50 } });
    send("message_stop", {});
    response.end();
  }

  const server = createServer((request, response) => void answer(request, response).catch(() => response.destroy()));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    stop: () => { server.closeAllConnections(); server.close(); },
  };
}
