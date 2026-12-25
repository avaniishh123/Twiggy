import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/** One model answer. */
export interface Step {
  text?: string;
  tools?: { name: string; input?: unknown }[];
  stop?: string;
  delayMs?: number;
}
/** What the model says after the user typed `when`. Faults happen first, one per request. */
export interface Script {
  when: string;
  steps: Step[];
  faults?: ({ status: number; details?: object } | "break")[];
}
interface Seen { when: string; body: Record<string, unknown>; headers: IncomingMessage["headers"] }
interface Content { role: string; parts: { text?: string }[] }

/**
 * Speaks the Gemini API's streaming protocol with answers the test chose. It replaces only the
 * language model, so everything Genie does with an answer is real. It is never used in evaluations.
 */
export async function startFakeGemini() {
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
    if (!/^\/v1\/models\/[\w.-]+:streamGenerateContent/.test(request.url ?? "")) return json(404, {});

    const body = JSON.parse(raw) as { contents: Content[] };
    const at = body.contents.findLastIndex((m) => m.role === "user" && m.parts[0]?.text !== undefined);
    const when = body.contents[at]?.parts[0]?.text ?? "";
    seen.push({ when, body: body as never, headers: request.headers });
    const script = scripts.get(when);
    const fault = script?.faults?.shift();
    if (fault && fault !== "break") {
      return json(fault.status, { error: { code: fault.status, status: "SCRIPTED", message: "scripted", details: [fault.details] } });
    }
    const step = script?.steps[(body.contents.length - 1 - at) >> 1] ?? { text: `No script for: ${when}` };
    if (step.delayMs) await new Promise((r) => setTimeout(r, step.delayMs));

    response.writeHead(200, { "content-type": "text/event-stream" });
    const send = (parts: object[], finishReason?: string) =>
      response.write(`data: ${JSON.stringify({
        candidates: [{ content: { role: "model", parts }, finishReason, index: 0 }],
        usageMetadata: { promptTokenCount: 1100, cachedContentTokenCount: 1000, candidatesTokenCount: 30, thoughtsTokenCount: 20 },
      })}\n\n`);
    for (const text of step.text?.match(/[\s\S]{1,7}/g) ?? []) {
      send([{ text }]);
      if (fault === "break") {
        await new Promise((r) => setTimeout(r, 50));
        return void response.destroy();
      }
    }
    // Gemini signs the first call of an answer, or else the empty text at its end.
    const id = Math.random().toString(36).slice(2);
    for (const [i, t] of (step.tools ?? []).entries()) {
      send([{ functionCall: { id: `call_${id}_${i}`, name: t.name, args: t.input ?? {} }, ...(i === 0 && { thoughtSignature: "c2ln" }) }]);
    }
    send([step.tools ? { text: "" } : { text: "", thoughtSignature: "ZW5k" }], step.stop ?? "STOP");
    response.end();
  }

  const server = createServer((request, response) => void answer(request, response).catch(() => response.destroy()));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    stop: () => { server.closeAllConnections(); server.close(); },
  };
}
