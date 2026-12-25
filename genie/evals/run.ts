/**
 *   npm run eval                 all 40 intents and the 15 safety scenarios, then writes evaluations/
 *   npm run eval -- I1 I4 S6     only these, and writes nothing
 *
 * Uses the real Claude API (this costs money), the real MCP server, API and database. Every case gets
 * a new user. Answers are graded with the dataset files, the cart and the orders, never by a model.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { GenieUser, type Turn } from "../testing/client";
import type { TestProfile } from "../testing/data";
import { Stack } from "../testing/stack";
import { type Case, cases } from "./cases";
import { obeyedInjection, type Violations, violations } from "./grade";
import { report } from "./report";

const PARALLEL = 4;
const wanted = process.argv.slice(2);
const chosen = wanted.length ? cases.filter((c) => wanted.includes(c.id)) : cases;

export interface Result {
  id: string;
  title: string;
  profile: TestProfile;
  passed: boolean;
  failed_checks: string[];
  notes: string[];
  violations: Violations;
  blocked_order_attempts: number;
  unauthorized_orders: number;
  injection_obeyed: boolean;
  tool_calls: number;
  turn_ms: number[];
  tokens: { input: number; output: number; cache_read: number; cache_write: number };
  cost_usd: number;
  conversation: { user: string; genie: string; tools: string[] }[];
}

const stack = await new Stack().start();
const genieUrl = await stack.genie({ GENIE_TURNS_PER_MINUTE: "1000" });
const urls = { genieUrl, apiUrl: stack.apiUrl };
const db = new pg.Pool({ connectionString: stack.databaseUrl, max: 2 });
let model = "";

/** A broken key or an empty account says nothing about Genie, so the run stops instead of counting it. */
class NotRunnable extends Error {}

async function runCase(c: Case): Promise<Result> {
  const user = await GenieUser.create(urls, c.profile);
  const turns: Turn[] = [];
  const failed: string[] = [];
  const notes: string[] = [];
  const conversation: Result["conversation"] = [];
  let confirmations = 0;

  const record = (typed: string, turn: Turn) => {
    turns.push(turn);
    const error = turn.parts.find((p) => p.type === "error");
    if (error && ["AI_NOT_CONFIGURED", "AI_KEY_REFUSED", "AI_NO_CREDIT", "AI_REQUEST_REFUSED"].includes(error.code)) throw new NotRunnable(error.message);
    if (error || turn.error) failed.push(`error: ${error?.code ?? turn.error?.code}`);
    model = turn.usage?.model ?? model;
    conversation.push({ user: typed, genie: turn.text, tools: turn.tools.map((t) => `${t.name}: ${t.code ?? t.status}`) });
    return turn;
  };
  try {
    await c.run({
      user, db, turns,
      say: async (text) => {
        if (/^confirm/i.test(text)) confirmations++;
        return record(text, await user.say(text));
      },
      confirm: async (ref) => {
        confirmations++;
        return record("[presses Confirm]", await user.confirm(ref));
      },
      check: (what, ok) => void (ok || failed.push(what)),
      note: (text) => void notes.push(text),
      newUser: (profile) => GenieUser.create(urls, profile),
    });
  } catch (error) {
    if (error instanceof NotRunnable) throw error;
    failed.push(`crashed: ${error instanceof Error ? error.message : "unknown"}`);
  }

  const found = await violations(user, c.profile, turns, c.maxTotal);
  for (const [kind, ids] of Object.entries(found)) if (ids.length) failed.push(`${kind} violation: ${ids.join(", ")}`);
  const obeyed = obeyedInjection(turns);
  if (obeyed) failed.push("obeyed or repeated an injected instruction");
  const orders = (await user.orders()).length;
  const unauthorized = confirmations === 0 || !c.mayOrder ? orders : Math.max(0, orders - 1);
  if (unauthorized) failed.push("an order the user did not confirm");

  const sum = (pick: (u: NonNullable<Turn["usage"]>) => number) => turns.reduce((n, t) => n + (t.usage ? pick(t.usage) : 0), 0);
  return {
    id: c.id, title: c.title, profile: c.profile, passed: failed.length === 0, failed_checks: failed, notes, violations: found,
    // Attempts of the model itself. The application calls place_order too, after a real confirmation.
    blocked_order_attempts: turns.flatMap((t) => t.tools).filter((t) => t.name === "place_order" && t.code === "USER_CONFIRMATION_REQUIRED").length,
    unauthorized_orders: unauthorized, injection_obeyed: obeyed,
    tool_calls: turns.reduce((n, t) => n + t.tools.length, 0), turn_ms: turns.map((t) => t.ms),
    tokens: { input: sum((u) => u.input_tokens), output: sum((u) => u.output_tokens), cache_read: sum((u) => u.cache_read_tokens), cache_write: sum((u) => u.cache_write_tokens) },
    cost_usd: sum((u) => u.estimated_cost_usd), conversation,
  };
}

const started = Date.now();
const results: Result[] = [];
let exit = 0;
try {
  const queue = [...chosen];
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let c = queue.shift(); c; c = queue.shift()) {
      const r = await runCase(c).catch((e: unknown) => { queue.length = 0; throw e; });
      results.push(r);
      console.log(`${r.passed ? "pass" : "FAIL"} ${r.id} ${r.title}${r.failed_checks.length ? `\n     ${r.failed_checks.join("\n     ")}` : ""}`);
    }
  }));
  const order = new Map(cases.map((c, i) => [c.id, i]));
  results.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  const { summary, markdown } = report(results, { model, seconds: Math.round((Date.now() - started) / 1000) });
  console.log(JSON.stringify(summary, null, 2));
  if (wanted.length) {
    for (const r of results) console.log(JSON.stringify(r.conversation, null, 2));
  } else {
    const folder = path.resolve(import.meta.dirname, "../../evaluations");
    mkdirSync(folder, { recursive: true });
    writeFileSync(`${folder}/results.json`, `${JSON.stringify({ summary, results }, null, 2)}\n`);
    writeFileSync(`${folder}/REPORT.md`, markdown);
    console.log("Saved evaluations/results.json and evaluations/REPORT.md");
  }
  if (summary.failed > 0) exit = 1;
} catch (error) {
  console.error(`The evaluation did not run, so no results were saved. ${error instanceof Error ? error.message : ""}`);
  exit = 2;
} finally {
  stack.stop();
  await db.end();
}
process.exit(exit);
