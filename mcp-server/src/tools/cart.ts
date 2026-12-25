import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { ApiCart } from "../commerceClient.js";
import { CartOutput } from "../schemas.js";
import { defineTool, type ToolContext } from "./define.js";

const toCart = (cart: ApiCart): z.input<typeof CartOutput> => ({
  restaurant:
    cart.restaurant_id === null
      ? null
      : {
          restaurant_id: cart.restaurant_id,
          name: cart.restaurant_name ?? "",
          is_open: cart.restaurant_is_open ?? false,
        },
  items: cart.items,
  subtotal: cart.subtotal,
  taxes: cart.taxes,
  delivery_fee: cart.delivery_fee,
  final_total: cart.total,
  estimated_delivery_minutes: cart.eta_minutes,
  budget: cart.budget,
  warnings: cart.warnings,
});

export function registerCartTools(server: McpServer, context: ToolContext): void {
  defineTool(server, context, {
    name: "add_to_cart",
    title: "Add to cart",
    description:
      "Put a dish in the user's cart and return the whole cart. Refuses dishes that break the user's diet or contain their allergens, closed restaurants, unavailable dishes and totals above the budget. This does not place an order.",
    input: z.strictObject({
      restaurant_id: z.string().min(1).max(40).optional()
        .describe("The restaurant the dish belongs to, such as R001. The dish must be on its menu"),
      dish_id: z.string().min(1).max(40).describe("From get_menu or search_restaurants, such as D0001"),
      quantity: z.number().int().min(0).max(20).default(1).describe('0 is only allowed with mode "set"'),
      mode: z.enum(["add", "set", "replace_cart"]).default("add")
        .describe(
          "add = on top of what is there. set = make it exactly this many, 0 removes the dish. replace_cart = empty the cart first, only when the user agreed",
        ),
      budget: z.number().positive().max(100_000).optional()
        .describe("Only when the user named a budget for this order. Replaces their default budget for this cart"),
    }),
    output: CartOutput,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    run: async (args, api) => toCart(await api.changeCart(args)),
  });

  defineTool(server, context, {
    name: "view_cart",
    title: "View cart",
    description: "Show the user's cart: restaurant, dishes, quantities, prices, taxes, delivery fee and total.",
    input: z.strictObject({}),
    output: CartOutput,
    annotations: { readOnlyHint: true },
    run: async (_args, api) => toCart(await api.cart()),
  });
}
