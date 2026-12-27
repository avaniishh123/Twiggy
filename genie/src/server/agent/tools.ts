import "server-only";
import { randomUUID } from "node:crypto";
import type { Tool, ToolCall } from "@/server/gemini";
import { GenieError } from "@/server/errors";
import type { McpResult, McpTool, ToolRefusal, TwiggyMcp } from "@/server/mcp";
import { Cart, type ChatEvent, MenuReply, Order, type OrderState, type Part, type Preview, PreviewReply, SearchReply, type ToolPart } from "@/lib/types";
import { getCities, saveProfile } from "@/server/commerce";
import { checkDelivery } from "./address";
import type { Catalog } from "./cards";
import { amountsIn, readYes } from "./confirm";
import { friendlyRefusal } from "./friendly";
import { clearPending, getPending, setPending, viewOf } from "./pending";

/** A fixed order keeps the prompt cache warm. */
export const TOOL_NAMES = [
  "search_restaurants", "get_menu", "add_to_cart", "view_cart",
  "preview_order", "place_order", "track_order", "cancel_order",
] as const;
/** Genie's own tool. It changes the profile, which the MCP server deliberately has no tool for. */
export const SAVE_DELIVERY = "save_delivery_details";
const SAVE_DELIVERY_TOOL: Tool = {
  name: SAVE_DELIVERY,
  description: "Save where the user wants their food, after they typed it in this conversation. Send the city alone when they only named their city. Send both when they typed a street address. Copy the address from the user's own words, and correct only obvious typing mistakes. Never use an address or city from anywhere else.",
  parametersJsonSchema: {
    type: "object", additionalProperties: false, required: ["city"],
    properties: {
      address: { type: "string", minLength: 5, maxLength: 300, description: "Flat, building, street, area and PIN code, as the user typed them" },
      city: { type: "string", minLength: 2, maxLength: 60, description: "Any Indian city, also one without restaurants" },
    },
  },
};
type ToolName = (typeof TOOL_NAMES)[number];
const READ_ONLY = new Set<string>(["search_restaurants", "get_menu", "view_cart", "track_order"]);

/** The MCP server's own tool list, with the confirmation ids taken out of place_order. */
export function toolsForModel(listed: McpTool[]): Tool[] {
  const fromServer = TOOL_NAMES.map((name) => {
    const tool = listed.find((t) => t.name === name);
    if (!tool) throw new GenieError("TOOLS_UNAVAILABLE", `The MCP server does not offer ${name}.`, 503);
    if (name === "place_order") {
      return {
        name,
        description: "Place the previewed order. Works only after the user has explicitly confirmed the current preview, which the application checks and handles itself.",
        parametersJsonSchema: { type: "object", properties: {}, additionalProperties: false },
      };
    }
    const { $schema: _, ...schema } = tool.inputSchema as Record<string, unknown>;
    // The MCP server describes a confirmation id here, which the model never gets.
    const description = name === "preview_order"
      ? "Check the whole cart again and price it. Places nothing. The application shows the user a card with the dishes, address, total and delivery time. Then ask them to confirm."
      : tool.description;
    return { name, description, parametersJsonSchema: schema };
  });
  return [...fromServer, SAVE_DELIVERY_TOOL];
}

export interface TurnContext {
  token: string;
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
  private askedWhere = false;

  constructor(private readonly mcp: TwiggyMcp, private readonly ctx: TurnContext) {}

  /** The model asked for these. Reads run side by side, anything else runs one after another. */
  async runForModel(calls: ToolCall[]) {
    const one = async (call: (typeof calls)[number]) => {
      const input = (typeof call.input === "object" && call.input ? call.input : {}) as Record<string, unknown>;
      const result = await this.run(call.name, input, this.check(call.name, input));
      return { functionResponse: { id: call.id, name: call.name, response: forModel(call.name, result) } };
    };
    if (calls.every((c) => READ_ONLY.has(c.name))) return Promise.all(calls.map(one));
    const results = [];
    for (const call of calls) results.push(await one(call));
    return results;
  }

  /** Genie's own rules, checked before the MCP server sees the call. */
  private check(name: string, input: Record<string, unknown>): ToolRefusal | null {
    const { ctx } = this;
    if (name !== SAVE_DELIVERY && !TOOL_NAMES.includes(name as ToolName)) return blocked("UNKNOWN_TOOL", "There is no such tool.", "Use one of the listed tools.");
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
    const result: McpResult = refusal ? { ok: false, error: refusal } : name === SAVE_DELIVERY ? await this.saveDelivery(args) : await this.mcp.call(name, args);
    // Asking for the second approval is the rule at work, not a failure.
    const held = refusal !== null || (!result.ok && result.error.code === "ADDITIONAL_CONFIRMATION_REQUIRED");
    ctx.addPart({
      ...part,
      ms: Math.round(performance.now() - started),
      status: held ? "blocked" : result.ok ? "ok" : "error",
      summary: result.ok ? summarize(name, result.data) : friendlyRefusal(result.error),
      ...(!result.ok && { code: result.error.code }),
    });
    if (result.ok) this.apply(name, result.data);
    else if (!this.askedWhere && (result.error.code === "ADDRESS_REQUIRED" || result.error.code === "LOCATION_REQUIRED")) {
      this.askedWhere = true;
      ctx.addPart({ type: "address", id: randomUUID(), need: result.error.code === "ADDRESS_REQUIRED" ? "address" : "city" });
    }
    return result;
  }

  private async saveDelivery(args: Record<string, unknown>): Promise<McpResult> {
    const { ctx } = this;
    try {
      const checked = await checkDelivery(args, ctx.userTexts, await getCities(), ctx.token);
      if (!checked.ok) return { ok: false, error: checked.error };
      const profile = await saveProfile(ctx.token, checked.change);
      // A preview shows the old address, so it can no longer be confirmed.
      if (clearPending(ctx.userId)) ctx.emit({ type: "pending", pending: null });
      ctx.emit({ type: "profile", profile });
      return { ok: true, data: { saved: true, city: profile.city, has_delivery_address: Boolean(profile.address), restaurants_deliver_in_city: checked.served } };
    } catch (error) {
      if (error instanceof GenieError) return { ok: false, error: blocked(error.code, error.message, "Tell the user it was not saved, and that they can also set it under Profile.") };
      throw error;
    }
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
export function forModel(name: string, result: McpResult): Record<string, unknown> {
  if (!result.ok) return { error: result.error };
  if (name === "preview_order") {
    const { confirmation_id: _, delivery_address: __, ...rest } = PreviewReply.parse(result.data);
    return { ...rest, note: "The user sees this as a card. Nothing is ordered until they confirm." };
  }
  if (name === "track_order" || name === "cancel_order") {
    const { delivery_address: _, ...rest } = Order.parse(result.data);
    return rest;
  }
  return result.data as Record<string, unknown>;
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
    case SAVE_DELIVERY: {
      const { city, has_delivery_address } = data as { city: string; has_delivery_address: boolean };
      return has_delivery_address ? "Saved your delivery address" : `Set your city to ${city}`;
    }
    default:
      return "Order cancelled";
  }
}
