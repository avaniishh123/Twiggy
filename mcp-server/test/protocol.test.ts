import { Client as OldClient } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport as OldTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { expect, test } from "vitest";
import { TOOL_NAMES, useHarness } from "./harness.js";

const t = useHarness();
const small = useHarness({ maxSessions: 2, sessionIdleMs: 60_000 });
const offline = useHarness({ commerceApiUrl: "http://127.0.0.1:9" });

const INITIALIZE = {
  jsonrpc: "2.0", id: 1, method: "initialize",
  params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "raw", version: "1" } },
};
const LIST = { jsonrpc: "2.0", id: 2, method: "tools/list" };

function post(url: string, token: string | null, body: unknown, headers: Record<string, string> = {}) {
  return fetch(`${url}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(token && { authorization: `Bearer ${token}` }),
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function openSession(url: string, token: string): Promise<string> {
  const response = await post(url, token, INITIALIZE);
  expect(response.status).toBe(200);
  return response.headers.get("mcp-session-id") ?? "";
}

test("all eight tools are listed with input and output schemas", async () => {
  const { tools } = await (await t.user()).client.listTools();
  expect(tools.map((tool) => tool.name).sort()).toEqual([...TOOL_NAMES].sort());
  for (const tool of tools) {
    expect(tool.description).toBeTruthy();
    expect(tool.inputSchema).toMatchObject({ type: "object", additionalProperties: false });
    expect(tool.outputSchema).toMatchObject({ type: "object" });
    expect(Object.keys(tool.inputSchema.properties ?? {}).join()).not.toMatch(/user/i);
  }
});

test.each([
  ["no token", null], ["garbage", "abc"],
  ["a forged token", "eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIiwiZXhwIjo5OTk5OTk5OTk5fQ."],
])("%s gets 401 INVALID_AUTH_TOKEN", async (_name, token) => {
  for (const body of [INITIALIZE, LIST]) {
    const response = await post(t.url, token, body);
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("Bearer");
    expect(await response.json()).toMatchObject({ error: { data: { code: "INVALID_AUTH_TOKEN" } } });
  }
  expect((await fetch(`${t.url}/mcp`)).status).toBe(401);
});

test("a session serves many requests and ends with DELETE", async () => {
  const token = await t.token();
  const headers = { "mcp-session-id": await openSession(t.url, token) };
  expect(headers["mcp-session-id"]).toMatch(/^[\w-]{36}$/);
  expect((await post(t.url, token, { jsonrpc: "2.0", method: "notifications/initialized" }, headers)).status).toBe(202);
  for (let i = 0; i < 3; i++) {
    const reply = (await (await post(t.url, token, LIST, headers)).json()) as { result: { tools: unknown[] } };
    expect(reply.result.tools).toHaveLength(8);
  }
  const end = await fetch(`${t.url}/mcp`, { method: "DELETE", headers: { ...headers, authorization: `Bearer ${token}` } });
  expect(end.status).toBe(200);
  expect((await post(t.url, token, LIST, headers)).status).toBe(404);
});

test("a session cannot be used with another user's token", async () => {
  const [owner, other] = await Promise.all([t.token(), t.token()]);
  const headers = { "mcp-session-id": await openSession(t.url, owner) };
  expect((await post(t.url, other, LIST, headers)).status).toBe(404);
  expect((await post(t.url, owner, LIST, headers)).status).toBe(200);
});

test("old sessions make room for new ones and idle ones are closed", async () => {
  const token = await small.token();
  const first = await openSession(small.url, token);
  await openSession(small.url, token);
  await openSession(small.url, token);
  expect(small.mcp.sessions.size).toBe(2);
  expect((await post(small.url, token, LIST, { "mcp-session-id": first })).status).toBe(404);
  small.mcp.sessions.closeIdle(Date.now() + 61_000);
  expect(small.mcp.sessions.size).toBe(0);
});

test("a single call works without a session", async () => {
  const call = { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "view_cart", arguments: {} } };
  const response = await post(t.url, await t.token(), call);
  expect(response.status).toBe(200);
  expect(await response.text()).toContain('"final_total":0');
});

test("clients of both SDK generations work", async () => {
  const token = await t.token();
  const old = new OldClient({ name: "old", version: "1" });
  await old.connect(
    new OldTransport(new URL(`${t.url}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }),
  );
  await old.listTools(); // from here on this client validates results against the output schemas
  const added = await old.callTool({ name: "add_to_cart", arguments: { dish_id: "D0001" } });
  expect(added.structuredContent).toMatchObject({ final_total: 343 });
  const refused = await old.callTool({ name: "place_order", arguments: { confirmation_id: "x" } });
  expect(refused.isError).toBe(true);
  await old.close();
  for (const mode of ["legacy", "auto"] as const) {
    const user = await t.connect(token, mode);
    expect((await user.ok("view_cart")).final_total).toBe(343);
  }
});

test("broken requests get a clear answer", async () => {
  const token = await t.token();
  expect((await post(t.url, token, "{nope")).status).toBe(400);
  const unknown = await (await t.connect(token)).raw("drop_tables").catch((e: Error) => e);
  expect(unknown instanceof Error || unknown.isError).toBe(true);
  expect((await fetch(`${t.url}/nope`)).status).toBe(404);
});

test("foreign web pages and host names are refused", async () => {
  const token = await t.token();
  expect((await post(t.url, token, LIST, { origin: "https://evil.example" })).status).toBe(403);
  const allowed = await post(t.url, token, LIST, { origin: "http://localhost:6274" });
  expect(allowed.status).toBe(200);
  expect(allowed.headers.get("access-control-allow-origin")).toBe("http://localhost:6274");
});

test("evaluation tokens: shape and validation", async () => {
  const ask = (body: unknown) =>
    fetch(`${t.url}/api/eval/token`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
  const good = await ask({ diet: "veg", allergens: ["peanuts"], city: "Hyderabad", budget: 500 });
  expect(good.status).toBe(200);
  expect(Object.keys((await good.json()) as object)).toEqual(["token"]);
  expect((await ask({ diet: "vegan", allergens: [], city: "Hyderabad", budget: 500 })).status).toBe(422);
  expect((await ask({ diet: "veg", allergens: ["moonlight"], city: "Hyderabad" })).status).toBe(422);
});

test("without the Commerce API the answer is 503, not a login error", async () => {
  expect((await fetch(`${offline.url}/health`)).status).toBe(503);
  const response = await post(offline.url, "any", LIST);
  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({ error: { data: { code: "COMMERCE_API_UNAVAILABLE" } } });
});

test("the log has no tokens, confirmation ids or addresses", async () => {
  const user = await t.user();
  await user.ok("add_to_cart", { dish_id: "D0001" });
  const { confirmation_id } = await user.ok("preview_order");
  await user.ok("place_order", { confirmation_id });
  const log = t.log.join("\n");
  expect(log).toContain('"tool":"place_order","outcome":"ok"');
  for (const secret of [user.token, confirmation_id, "City centre"]) expect(log).not.toContain(secret);
});
