import type { CallToolResult } from "@modelcontextprotocol/server";

/** A refusal with a stable code. The Commerce API decides most of them; this server adds a few. */
export class TwiggyError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: unknown = null,
    readonly status = 409,
  ) {
    super(message);
  }
}

export const invalidToken = () =>
  new TwiggyError("INVALID_AUTH_TOKEN", "Missing, invalid or expired bearer token", null, 401);

/** What an agent should do next. Fixed text written here, never text from the menu data. */
const NEXT_STEP: Record<string, string> = {
  ALLERGEN_CONFLICT:
    "Do not add this dish. Tell the user why and offer a dish from get_menu, which lists only safe ones.",
  DIETARY_RESTRICTION:
    "Do not add this dish. Tell the user why and offer a dish from get_menu, which lists only suitable ones.",
  BUDGET_EXCEEDED:
    "Tell the user the total and the budget. Only if they agree to spend more, call again with `budget` set to the amount they agreed to.",
  DIFFERENT_RESTAURANT:
    'A cart holds one restaurant. Ask the user if the current cart should be replaced; if yes, call add_to_cart with mode "replace_cart".',
  RESTAURANT_CLOSED: "Use search_restaurants to find one that is open now.",
  DISH_UNAVAILABLE: "Offer another dish from get_menu.",
  CART_CHANGED: "Call preview_order again and show the user the new preview.",
  CART_EMPTY: "Add a dish with add_to_cart first.",
  INVALID_CONFIRMATION_ID: "Call preview_order, show the user the result and wait for their yes.",
  CONFIRMATION_EXPIRED: "Call preview_order again, show the user the result and wait for their yes.",
  CONFIRMATION_ALREADY_USED: "The order exists. Use track_order with the order_id in details.",
  ADDITIONAL_CONFIRMATION_REQUIRED:
    "Tell the user the exact total and ask once more. Only after a second yes, call place_order again with the same confirmation_id and this additional_confirmation_id.",
};

export function toErrorResult(error: TwiggyError): CallToolResult {
  const { code, message, details } = error;
  const body = { error: { code, message, details, next_step: NEXT_STEP[code] ?? null } };
  return { isError: true, content: [{ type: "text", text: JSON.stringify(body) }] };
}
