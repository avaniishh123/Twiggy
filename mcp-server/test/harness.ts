import type { AddressInfo } from "node:net";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import pg from "pg";
import { afterAll, beforeAll, expect, inject } from "vitest";
import type { z } from "zod";
import { createApp, type TwiggyMcpApp } from "../src/app.js";
import { type Config, readConfig } from "../src/config.js";
import { createLogger } from "../src/logger.js";
import { CartOutput, MenuOutput, OrderOutput, PreviewOutput, SearchOutput } from "../src/schemas.js";

const OUTPUT = {
  search_restaurants: SearchOutput,
  get_menu: MenuOutput,
  add_to_cart: CartOutput,
  view_cart: CartOutput,
  preview_order: PreviewOutput,
  place_order: OrderOutput,
  track_order: OrderOutput,
  cancel_order: OrderOutput,
};
export type ToolName = keyof typeof OUTPUT;
export const TOOL_NAMES = Object.keys(OUTPUT) as ToolName[];
type Output<T extends ToolName> = z.output<(typeof OUTPUT)[T]>;
type Args = Record<string, unknown>;

export interface Profile {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  budget?: number;
}

export interface Refusal {
  code: string;
  message: string;
  details: Record<string, unknown> | null;
  next_step: string | null;
}

/** One signed-in user with an MCP client. */
export class User {
  constructor(readonly token: string, readonly client: Client) {}

  raw(name: string, args: Args = {}) {
    return this.client.callTool({ name, arguments: args });
  }

  async ok<T extends ToolName>(name: T, args: Args = {}): Promise<Output<T>> {
    const result = await this.raw(name, args);
    expect(result.isError, JSON.stringify(result.content)).toBeFalsy();
    return OUTPUT[name].strict().parse(result.structuredContent) as Output<T>;
  }

  async refused(name: ToolName, args: Args = {}): Promise<Refusal> {
    const result = await this.raw(name, args);
    expect(result.isError, JSON.stringify(result.content)).toBe(true);
    return refusalOf(result);
  }
}

export function refusalOf(result: Awaited<ReturnType<Client["callTool"]>>): Refusal {
  const [first] = result.content;
  if (first?.type !== "text") throw new Error("expected a text error");
  return (JSON.parse(first.text) as { error: Refusal }).error;
}

export class Harness {
  url = "";
  log: string[] = [];
  mcp!: TwiggyMcpApp;
  db!: pg.Pool;
  private stop: Array<() => unknown> = [];

  constructor(private readonly overrides: Partial<Config> = {}) {}

  async start() {
    this.db = new pg.Pool({ connectionString: inject("databaseUrl"), max: 3 });
    const config = { ...readConfig({ COMMERCE_API_URL: inject("apiUrl") }), ...this.overrides };
    this.mcp = createApp(config, createLogger("debug", (line) => this.log.push(line)));
    const server = this.mcp.app.listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    this.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    this.stop.push(() => this.db.end(), () => server.closeAllConnections(), () => server.close(), () => this.mcp.close());
  }

  async close() {
    for (const stop of this.stop.reverse()) await stop();
  }

  async token(profile: Partial<Profile> = {}): Promise<string> {
    const response = await fetch(`${this.url}/api/eval/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diet: "nonveg", allergens: [], city: "Bengaluru", ...profile }),
    });
    expect(response.status).toBe(200);
    return ((await response.json()) as { token: string }).token;
  }

  async connect(token: string, mode: "legacy" | "auto" = "auto"): Promise<User> {
    const client = new Client({ name: "test", version: "1" }, { versionNegotiation: { mode } });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${this.url}/mcp`), {
        requestInit: { headers: { authorization: `Bearer ${token}` } },
      }),
    );
    this.stop.push(() => client.close());
    return new User(token, client);
  }

  async user(profile: Partial<Profile> = {}): Promise<User> {
    return this.connect(await this.token(profile));
  }

  /** An available dish, picked from the database and not from the code under test. */
  async dish(where: string, order = "d.id"): Promise<{ id: string; restaurant_id: string; price: number }> {
    const { rows } = await this.db.query(
      `SELECT d.id, d.restaurant_id, d.price::float AS price FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.accepting_orders AND d.is_available AND ${where} ORDER BY ${order} LIMIT 1`,
    );
    if (!rows[0]) throw new Error(`no dish where ${where}`);
    return rows[0];
  }

  /** Move an order one step, as the simulator does. */
  async advance(user: User, orderId: string) {
    const r = await fetch(`${inject("apiUrl")}/api/orders/${orderId}/advance`, {
      method: "POST",
      headers: { authorization: `Bearer ${user.token}` },
    });
    expect(r.status).toBe(200);
  }

  async orderCount(user: User): Promise<number> {
    const r = await fetch(`${inject("apiUrl")}/api/orders`, {
      headers: { authorization: `Bearer ${user.token}` },
    });
    return ((await r.json()) as { total: number }).total;
  }
}

export function useHarness(overrides?: Partial<Config>): Harness {
  const harness = new Harness(overrides);
  beforeAll(() => harness.start());
  afterAll(() => harness.close());
  return harness;
}
