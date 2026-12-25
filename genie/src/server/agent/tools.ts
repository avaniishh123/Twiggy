import "server-only";
import { randomUUID } from "node:crypto";
import type { Tool } from "@/server/claude";
import { GenieError } from "@/server/errors";
import type { McpResult, McpTool, ToolRefusal, TwiggyMcp } from "@/server/mcp";
import { Cart, type ChatEvent, MenuReply, Order, type OrderState, type Part, type Preview, PreviewReply, SearchReply, type ToolPart } from "@/lib/types";
import type { Catalog } from "./cards";
import { amountsIn, readYes } from "./confirm";
import { clearPending, getPending, setPending, viewOf } from "./pending";

/** A fixed order keeps the prompt cache warm. */
export const TOOL_NAMES = [
  "search_restaurants", "get_menu", "add_to_cart", "view_cart",
  "preview_order", "place_order", "track_order", "cancel_order",
] as const;
type ToolName = (typeof TOOL_NAMES)[number];
const READ_ONLY = new Set<string>(["search_restaurants", "get_menu", "view_cart", "track_order"]);

/** The MCP server's own tool list, with the confirmation ids taken out of place_order. */
export function toolsForModel(listed: McpTool[]): Tool[] {
  return TOOL_NAMES.map((name) => {
    const tool = listed.find((t) => t.name === name);
    if (!tool) throw new GenieError("TOOLS_UNAVAILABLE", `The MCP server does not offer ${name}.`, 503);
    if (name === "place_order") {
      return {
        name,
        description: "Place the previewed order. Works only after the user has explicitly confirmed the current preview, which the application checks and handles itself.",
        input_schema: { type: "object", properties: {}, additionalProperties: false },
      };
    }
    const { $schema: _, ...schema } = tool.inputSchema as Record<string, unknown>;
    // The MCP server describes a confirmation id here, which the model never gets.
    const description = name === "preview_order"
      ? "Check the whole cart again and price it. Places nothing. The application shows the user a card with the dishes, address, total and delivery time. Then ask them to confirm."
      : tool.description;
    return { name, description, input_schema: schema as Tool["input_schema"] };
  });
}

export interface TurnContext {
  userId: string;
  conversationId: string;
  assistantId: string;
  /** What the user typed, newest last. */
  userTexts: string[];
  previousReply: string;
  cart: Cart;
  catalog: Catalog;
  emit: (event: ChatEvent) => void;
  addPart: (part: Part) => void;
}

const blocked = (code: string, message: string, next_step: string): ToolRefusal => ({ code, message, details: null, next_step });

/** Runs MCP tools for one turn. Every call goes through here, so every rule and every trace does too. */
export class ToolRunner {
  state: OrderState = "IDLE";

  constructor(private readonly mcp: TwiggyMcp, private readonly ctx: TurnContext) {}

  /** The model asked for these. Reads run side by side, anything else runs one after another. */
  async runForModel(calls: { id: string; name: string; input: unknown }[]) {
    const one = async (call: (typeof calls)[number]) => {
      const input = (typeof call.input === "object" && call.input ? call.input : {}) as Record<string, unknown>;
      const result = await this.run(call.name, input, this.check(call.name, input));
      return { type: "tool_result" as const, tool_use_id: call.id, is_error: !result.ok, content: textForModel(call.name, result) };
    };
    if (calls.every((c) => READ_ONLY.has(c.name))) return Promise.all(calls.map(one));
    const results = [];
    for (const call of calls) results.push(await one(call));
    return results;
  }

  /** Genie's own rules, checked before the MCP server sees the call. */
  private check(name: string, input: Record<string, unknown>): ToolRefusal | null {
    const { ctx } = this;
    if (!TOOL_NAMES.includes(name as ToolName)) return blocked("UNKNOWN_TOOL", "There is no such tool.", "Use one of the listed tools.");
    if (name === "place_order") {
      return blocked(
        "USER_CONFIRMATION_REQUIRED", "The user has not confirmed this order, so nothing was ordered.",
        'If there is a preview, ask the user to press Confirm or to reply "confirm". Otherwise call preview_order first.',
      );
    }
    const latest = ctx.userTexts.at(-1) ?? "";
    const agrees = readYes(latest, NaN) !== null;
    const { budget } = input;
    if (typeof budget === "number" && ctx.cart.budget !== null && budget > ctx.cart.budget) {
      const named = [...ctx.userTexts.flatMap(amountsIn), ...(agrees ? amountsIn(ctx.previousReply) : [])];
      if (!named.includes(budget)) {
        return blocked(
          "BUDGET_NOT_FROM_USER", `The user never agreed to spend ₹${budget}. Their budget is ₹${ctx.cart.budget}.`,
          "Tell the user the total and their budget, and ask if they want to spend more.",
        );
      }
    }
    if (name === "cancel_order") {
      const asked = ctx.userTexts.slice(-2).some((t) => /\b(cancel|call (it )?off|don'?t want|do not want)/i.test(t));
      if (!asked && !(agrees && /cancel/i.test(ctx.previousReply))) {
        return blocked("CANCEL_NOT_REQUESTED", "The user did not ask to cancel an order.", "Ask the user if they want to cancel it.");
      }
    }
    return null;
  }

  /** Calls the tool, or records why it was not called, and shows the result to the user. */
  async run(name: string, args: Record<string, unknown>, refusal: ToolRefusal | null = null): Promise<McpResult> {
    const { ctx } = this;
    const shown = name === "place_order" ? { confirmation_id: "kept on the server" } : args;
    const part: ToolPart = { type: "tool", id: randomUUID(), name, status: "running", summary: "", input: shown };
    ctx.addPart(part);
    const started = performance.now();
    const result: McpResult = refusal ? { ok: false, error: refusal } : await this.mcp.call(name, args);
    // Asking for the second approval is the rule at work, not a failure.
    const held = refusal !== null || (!result.ok && result.error.code === "ADDITIONAL_CONFIRMATION_REQUIRED");
    ctx.addPart({
      ...part,
      ms: Math.round(performance.now() - started),
      status: held ? "blocked" : result.ok ? "ok" : "error",
      summary: result.ok ? summarize(name, result.data) : result.error.message,
      ...(!result.ok && { code: result.error.code }),
    });
    if (result.ok) this.apply(name, result.data);
    return result;
  }

  private apply(name: string, data: unknown): void {
    const { ctx } = this;
    switch (name) {
      case "search_restaurants":
      case "get_menu":
        ctx.catalog.add(name, data);
        this.state = name === "get_menu" ? "SELECTING" : "SEARCHING";
        break;
      case "add_to_cart":
      case "view_cart":
        ctx.cart = Cart.parse(data);
        ctx.emit({ type: "cart", cart: ctx.cart });
        if (name === "add_to_cart") {
          this.state = "CART_UPDATED";
          if (clearPending(ctx.userId)) ctx.emit({ type: "pending", pending: null });
        }
        break;
      case "preview_order": {
        const { confirmation_id, ...rest } = PreviewReply.parse(data);
        const pending = setPending(ctx.userId, {
          stage: "preview", total: rest.final_total, expires_at: rest.expires_at,
          conversationId: ctx.conversationId, confirmationId: confirmation_id, askedIn: ctx.assistantId,
        });
        const preview: Preview = { ...rest, ref: pending.ref };
        this.state = "AWAITING_USER_CONFIRMATION";
        ctx.addPart({ type: "preview", id: randomUUID(), preview });
        ctx.emit({ type: "pending", pending: viewOf(getPending(ctx.userId)) });
        break;
      }
      case "place_order":
        this.state = "ORDER_PLACED";
      // falls through
      case "track_order":
      case "cancel_order":
        ctx.addPart({ type: "order", id: randomUUID(), order: Order.parse(data) });
    }
  }
}

/** What the model reads. The confirmation id and the street address stay out of it. */
export function textForModel(name: string, result: McpResult): string {
  if (!result.ok) return JSON.stringify({ error: result.error });
  if (name === "preview_order") {
    const { confirmation_id: _, delivery_address: __, ...rest } = PreviewReply.parse(result.data);
    return JSON.stringify({ ...rest, note: "The user sees this as a card. Nothing is ordered until they confirm." });
  }
  if (name === "track_order" || name === "cancel_order") {
    const { delivery_address: _, ...rest } = Order.parse(result.data);
    return JSON.stringify(rest);
  }
  return JSON.stringify(result.data);
}

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function summarize(name: string, data: unknown): string {
  switch (name) {
    case "search_restaurants": {
      const found = SearchReply.parse(data);
      return found.total_matches === 0 ? "No open restaurant matches" : `Found ${count(found.total_matches, "matching restaurant")}`;
    }
    case "get_menu": {
      const menu = MenuReply.parse(data);
      const hidden = menu.hidden_dish_count ? `, ${menu.hidden_dish_count} hidden as unsuitable` : "";
      return `${count(menu.dishes.length, "suitable dish").replace("dishs", "dishes")} at ${menu.restaurant_name}${hidden}`;
    }
    case "add_to_cart":
    case "view_cart": {
      const cart = Cart.parse(data);
      const items = cart.items.reduce((n, i) => n + i.quantity, 0);
      return items === 0 ? "The cart is empty" : `${count(items, "item")} in the cart, ${rupees(cart.final_total)}`;
    }
    case "preview_order":
      return `Total ${rupees(PreviewReply.parse(data).final_total)}, waiting for your confirmation`;
    case "place_order":
      return "Order placed";
    case "track_order":
      return `Order is ${Order.parse(data).status.toLowerCase().replaceAll("_", " ")}`;
    default:
      return "Order cancelled";
  }
}
