import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { ApiDish } from "../commerceClient.js";
import { Diet, MenuOutput, SearchOutput } from "../schemas.js";
import { defineTool, type ToolContext } from "./define.js";

const toDish = ({ id, food_type, ...dish }: ApiDish) => ({
  ...dish,
  dish_id: id,
  dietary_classification: food_type,
});

export function registerDiscoveryTools(server: McpServer, context: ToolContext): void {
  defineTool(server, context, {
    name: "search_restaurants",
    title: "Search restaurants",
    description:
      "Find restaurants that are open now and have at least one dish matching every filter. The user's saved diet and allergens always apply and cannot be switched off. Leave a filter out when the user did not mention it.",
    input: z.strictObject({
      query: z.string().min(1).max(100).optional()
        .describe('Words in a dish, cuisine or restaurant name, such as "paneer biryani" or "Spice House 7"'),
      cuisine: z.string().min(1).max(60).optional()
        .describe("North Indian, South Indian, Chinese, Biryani, Street Food, Seafood, Healthy or Desserts"),
      dietary_preference: Diet.optional()
        .describe("Narrows this search further. It cannot allow more than the user's saved diet"),
      max_budget: z.number().positive().max(100_000).optional()
        .describe("Rupees for one dish, fees included. Default: the budget in the user's profile"),
      min_rating: z.number().min(0).max(5).optional().describe("Restaurant rating"),
      max_delivery_time: z.number().int().min(1).max(1440).optional()
        .describe("Minutes from order to door"),
      spice_preference: z.enum(["mild", "medium", "spicy"]).optional()
        .describe("mild = level 0 to 2, medium = 2 to 3, spicy = 3 to 5"),
      location: z.string().min(1).max(100).optional()
        .describe("Bengaluru, Chennai, Delhi, Hyderabad, Mumbai or Pune. Default: the user's city"),
      limit: z.number().int().min(1).max(25).default(10).describe("Most restaurants to return"),
    }),
    output: SearchOutput,
    annotations: { readOnlyHint: true },
    async run(args, api) {
      const found = await api.search({
        q: args.query,
        cuisine: args.cuisine,
        diet: args.dietary_preference,
        max_budget: args.max_budget,
        min_rating: args.min_rating,
        max_eta: args.max_delivery_time,
        spice: args.spice_preference,
        location: args.location,
        page_size: args.limit,
      });
      return {
        applied_filters: found.applied,
        total_matches: found.total,
        restaurants: found.items.map(({ id, eta_minutes, matching_dishes, dishes, ...restaurant }) => ({
          ...restaurant,
          restaurant_id: id,
          delivery_eta_minutes: eta_minutes,
          matching_dish_count: matching_dishes,
          matching_dishes: dishes.map(({ eta_minutes: eta, ...dish }) => ({
            ...toDish(dish),
            delivery_eta_minutes: eta,
          })),
        })),
      };
    },
  });

  defineTool(server, context, {
    name: "get_menu",
    title: "Get a menu",
    description:
      "List the dishes of one restaurant that are available and safe for the user's saved diet and allergens. Dishes that are not safe are left out and only counted.",
    input: z.strictObject({
      restaurant_id: z.string().min(1).max(40).describe("From search_restaurants, such as R001"),
    }),
    output: MenuOutput,
    annotations: { readOnlyHint: true },
    async run({ restaurant_id }, api) {
      const { items, hidden_dishes, ...menu } = await api.menu(restaurant_id);
      return { ...menu, dishes: items.map(toDish), hidden_dish_count: hidden_dishes };
    },
  });
}
