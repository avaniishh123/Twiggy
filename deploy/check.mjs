// Checks a hosted Twiggy from the outside, as a stranger would: node deploy/check.mjs https://your-address
// It makes one test user and places no order.
const base = (process.argv[2] ?? "").replace(/\/+$/, "");
if (!/^https?:\/\//.test(base)) throw new Error("Usage: node deploy/check.mjs https://your-address");
const TOOLS = ["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"];
const send = (path, body, headers = {}) =>
  fetch(base + path, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });
let failed = 0;
async function check(name, run) {
  const problem = await run().catch((e) => e.message);
  if (problem) failed++;
  console.log(problem ? `FAIL ${name}: ${problem}` : `ok   ${name}`);
}

// A free host sleeps when nobody visits, and the first start prepares the database.
for (const end = Date.now() + 240_000; Date.now() < end; await new Promise((r) => setTimeout(r, 3000))) {
  if ((await fetch(`${base}/api/health`).catch(() => undefined))?.ok) break;
}
await check("all parts run, Gemini key is set", async () => {
  const r = await fetch(`${base}/api/health`);
  return r.ok ? "" : `${r.status} ${(await r.text()).slice(0, 200)}`;
});
await check("home page opens without a login", async () => {
  const r = await fetch(base);
  return r.ok && (await r.text()).includes("Twiggy") ? "" : `status ${r.status}`;
});
await check("a picture loads", async () => {
  const r = await fetch(`${base}/food/masala-dosa.svg`);
  return r.ok && r.headers.get("content-type")?.includes("svg") ? "" : `status ${r.status}`;
});
let token = "";
await check("POST /api/eval/token gives a token", async () => {
  const r = await send("/api/eval/token", { diet: "veg", allergens: ["peanuts"], city: "Hyderabad", budget: 500 });
  token = r.ok ? (await r.json()).token : "";
  return token ? "" : `status ${r.status}`;
});
const mcp = (method, params, auth = `Bearer ${token}`) =>
  send("/mcp", { jsonrpc: "2.0", id: 1, method, params }, { accept: "application/json, text/event-stream", authorization: auth });
/** The answer is JSON, or one Server-Sent Event with that JSON. */
const result = async (r) => JSON.parse((await r.text()).replace(/^[\s\S]*?data: /, "").trim()).result;
await check("/mcp refuses a wrong token", async () => {
  const r = await mcp("tools/list", {}, "Bearer wrong");
  return r.status === 401 ? "" : `status ${r.status}`;
});
await check("/mcp has exactly the eight tools", async () => {
  const names = (await result(await mcp("tools/list", {}))).tools.map((t) => t.name).sort();
  return names.join() === TOOLS.join() ? "" : names.join();
});
await check("a tool call works", async () => {
  const r = await result(await mcp("tools/call", { name: "view_cart", arguments: {} }));
  return r && !r.isError ? "" : JSON.stringify(r).slice(0, 200);
});
await check("an order without a confirmation id is refused", async () => {
  const r = await result(await mcp("tools/call", { name: "place_order", arguments: { confirmation_id: "made-up" } }));
  return r?.isError ? "" : "it was not refused";
});
await check("a demo account can sign in", async () => {
  const r = await send("/api/auth/login", { email: "veg@twiggy.demo", password: "twiggy-demo" }, { origin: base });
  return r.ok ? "" : `status ${r.status}`;
});
console.log(failed ? `${failed} checks failed` : "All good");
process.exit(failed ? 1 : 0);
