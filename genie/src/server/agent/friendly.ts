/** Turns every code into words for the user. No code, tool name or technical message reaches the page. */
import type { Part } from "@/lib/types";

type Failure = Pick<Extract<Part, { type: "error" }>, "message" | "action">;
const LATER: Failure = { message: "I lost my train of thought there. Your cart is safe. Try that again, or browse the restaurants yourself.", action: "retry" };
const RESTING: Failure = { message: "I'm taking a short break and can't chat right now. You can still browse restaurants, fill your cart and follow your orders.", action: "browse" };

const FAILURES: Record<string, Failure> = {
  AI_NOT_CONFIGURED: RESTING,
  AI_KEY_REFUSED: RESTING,
  AI_QUOTA_USED_UP: { message: "I've answered as many messages as I can for today. You can still browse restaurants and order from your cart.", action: "browse" },
  AI_BUSY: { message: "Lots of hungry people are asking at once. Give me a minute, then try again.", action: "retry" },
  AI_TIMEOUT: { message: "That took me too long, so I stopped. A shorter request often helps, such as one dish and a budget.", action: "retry" },
  AI_REQUEST_REFUSED: { message: "I couldn't work with this conversation any more. Start a new one. Your cart comes with you.", action: "new_chat" },
  TOOLS_UNAVAILABLE: { message: "I can't reach the restaurants right now. Your cart is safe. Try again in a moment.", action: "retry" },
  TWIGGY_UNAVAILABLE: { message: "I can't reach the restaurants right now. Your cart is safe. Try again in a moment.", action: "retry" },
};
export const friendlyFailure = (code: string): Failure => FAILURES[code] ?? LATER;

/** Refusals that the API words for programs. The others already say what is wrong with which dish. */
const REFUSALS: Record<string, string> = {
  ADDRESS_REQUIRED: "I need your delivery address first.",
  LOCATION_REQUIRED: "I need to know your city first.",
  INVALID_TOOL_INPUT: "That didn't quite fit, so I'm trying another way.",
  VALIDATION_ERROR: "That didn't quite fit, so I'm trying another way.",
  UNKNOWN_TOOL: "That's not something I can do.",
  USER_CONFIRMATION_REQUIRED: "Waiting for your yes before ordering.",
  ADDITIONAL_CONFIRMATION_REQUIRED: "A large order needs your second yes.",
  BUDGET_NOT_FROM_USER: "This goes over your budget, so I need your OK first.",
  CANCEL_NOT_REQUESTED: "I only cancel an order when you ask me to.",
  CART_EMPTY: "Your cart is empty. Tell me what you'd like, and I'll add it.",
  RESTAURANT_NOT_FOUND: "I couldn't find that restaurant.",
  DISH_NOT_FOUND: "I couldn't find that dish.",
  CART_ITEM_NOT_FOUND: "That dish isn't in your cart.",
  ORDER_NOT_FOUND: "I couldn't find that order.",
  INVALID_CONFIRMATION_ID: "That preview is no longer valid.",
  CONFIRMATION_EXPIRED: "That preview has expired.",
  CONFIRMATION_ALREADY_USED: "That order was already placed.",
  CART_CHANGED: "The cart changed after the preview.",
  COMMERCE_API_UNAVAILABLE: "The restaurants didn't answer. Try again in a moment.",
  COMMERCE_API_ERROR: "The restaurants didn't answer. Try again in a moment.",
  TOOL_UNAVAILABLE: "The restaurants didn't answer. Try again in a moment.",
  INTERNAL_ERROR: "That didn't work. Try again in a moment.",
};
const KNOWN_WORDS = new Set([
  "ALLERGEN_CONFLICT", "DIETARY_RESTRICTION", "BUDGET_EXCEEDED", "RESTAURANT_CLOSED", "DISH_UNAVAILABLE", "DIFFERENT_RESTAURANT",
  "QUANTITY_LIMIT", "UNSUPPORTED_LOCATION", "ORDER_CANNOT_BE_CANCELLED", "ADDRESS_NOT_FROM_USER", "ADDRESS_INCOMPLETE",
]);
export function friendlyRefusal({ code, message }: { code: string; message: string }): string {
  const text = REFUSALS[code] ?? (KNOWN_WORDS.has(code) ? message : "That didn't work. Try again in a moment.");
  return /[.!?]$/.test(text) ? text : `${text}.`;
}
