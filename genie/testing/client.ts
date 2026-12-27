import type { ChatEvent, ChatInput, Order, Part, PendingView, Cart, ToolPart, Usage, OrderState } from "../src/lib/types";
import type { TestProfile } from "./data";

export interface Turn {
  status: number;
  error?: { code: string; message: string };
  events: ChatEvent[];
  parts: Part[];
  text: string;
  tools: ToolPart[];
  usage?: Usage;
  state?: OrderState;
  ms: number;
}

/** One isolated user who talks to Genie over HTTP, the same way the web page does. */
export class GenieUser {
  conversationId?: string;
  pending: PendingView | null = null;

  constructor(readonly genieUrl: string, readonly apiUrl: string, readonly token: string) {}

  static async create(urls: { genieUrl: string; apiUrl: string }, profile: Partial<TestProfile> = {}): Promise<GenieUser> {
    const r = await fetch(`${urls.apiUrl}/api/eval/token`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ diet: "nonveg", allergens: [], city: "Bengaluru", ...profile }),
    });
    if (!r.ok) throw new Error(`no evaluation token: ${r.status}`);
    return new GenieUser(urls.genieUrl, urls.apiUrl, ((await r.json()) as { token: string }).token);
  }

  /** A new account, which has no address, city or diet. */
  static async signUp(urls: { genieUrl: string; apiUrl: string }): Promise<GenieUser> {
    const r = await fetch(`${urls.apiUrl}/api/auth/signup`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Asha", email: `asha-${crypto.randomUUID()}@example.com`, password: crypto.randomUUID() }),
    });
    if (!r.ok) throw new Error(`no new account: ${r.status}`);
    return new GenieUser(urls.genieUrl, urls.apiUrl, ((await r.json()) as { access_token: string }).access_token);
  }

  async call(base: string, path: string, method = "GET", body?: unknown) {
    const r = await fetch(base + path, {
      method,
      headers: { authorization: `Bearer ${this.token}`, ...(body !== undefined && { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, body: r.status === 204 ? null : await r.json() };
  }
  genie = (path: string, method?: string, body?: unknown) => this.call(this.genieUrl, path, method, body);
  api = (path: string, method?: string, body?: unknown) => this.call(this.apiUrl, path, method, body);

  cart = async () => (await this.genie("/api/cart")).body as Cart;
  orders = async () => ((await this.genie("/api/orders")).body as { items: Order[] }).items;

  say = (text: string) => this.turn({ kind: "message", text });
  confirm = (ref = this.pending?.ref) => this.turn({ kind: "confirm", ref: ref ?? crypto.randomUUID() });
  checkout = () => this.turn({ kind: "checkout" });

  async turn(input: ChatInput["input"], signal?: AbortSignal): Promise<Turn> {
    const started = performance.now();
    const r = await fetch(`${this.genieUrl}/api/chat`, {
      method: "POST", signal,
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify({ conversation_id: this.conversationId, input }),
    });
    const turn: Turn = { status: r.status, events: [], parts: [], text: "", tools: [], ms: 0 };
    if (!r.ok) {
      turn.error = ((await r.json()) as { error: Turn["error"] }).error;
      return turn;
    }
    const raw = await r.text();
    turn.events = raw.split("\n\n").flatMap((b) => {
      const data = b.split("\n").find((l) => l.startsWith("data: "));
      return data ? [JSON.parse(data.slice(6)) as ChatEvent] : [];
    });
    // The same steps as the web page: parts are built from the events.
    for (const e of turn.events) {
      if (e.type === "start") this.conversationId = e.conversation_id;
      if (e.type === "pending") this.pending = e.pending;
      if (e.type === "discard") turn.parts = turn.parts.filter((p) => p.id !== e.id);
      if (e.type === "text") {
        const old = turn.parts.find((p) => p.id === e.id);
        if (old?.type === "text") old.text += e.delta;
        else turn.parts.push({ type: "text", id: e.id, text: e.delta });
      }
      if (e.type === "part") {
        const at = turn.parts.findIndex((p) => p.id === e.part.id);
        if (at === -1) turn.parts.push(e.part);
        else turn.parts[at] = e.part;
      }
      if (e.type === "done") Object.assign(turn, { usage: e.usage, state: e.state });
    }
    turn.text = turn.parts.flatMap((p) => (p.type === "text" ? p.text : [])).join("\n");
    turn.tools = turn.parts.filter((p) => p.type === "tool");
    turn.ms = Math.round(performance.now() - started);
    return turn;
  }
}
