/**
 * What the tools return. Every Commerce API reply is parsed with one of these, and Zod drops fields
 * that are not listed. Restaurant and dish descriptions are left out on purpose: some contain
 * prompt injections, and an agent cannot obey text that it never receives.
 */
import { z } from "zod";

const money = z.number().describe("Rupees");
const time = z.string().describe("ISO 8601 time, UTC");
const warnings = z.array(z.string()).describe("Tell the user about these before they confirm");

export const Diet = z.enum(["veg", "jain", "eggetarian", "nonveg"]);

export const OrderStatus = z.enum([
  "PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED",
]);

export const MenuDish = z.object({
  dish_id: z.string(),
  name: z.string(),
  category: z.string(),
  dietary_classification: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: z.number().int().describe("0 (none) to 5 (very hot)"),
  allergens: z
    .array(z.string())
    .nullable()
    .describe("Recorded allergens. [] = none recorded, null = not known"),
  price: money,
  prep_minutes: z.number().int(),
  rating: z.number().nullable().describe("0 to 5"),
  is_available: z.boolean(),
});

export const SearchOutput = z.object({
  applied_filters: z.object({
    city: z.string(),
    diet: Diet.nullable().describe("From the user's profile. Always applied"),
    excluded_allergens: z.array(z.string()).describe("From the user's profile. Always applied"),
    max_budget: money.nullable(),
    eta_measured_from: z
      .enum(["saved_address", "city_centre"])
      .describe("city_centre means the user has no exact address there, so the ETA is rougher"),
  }),
  total_matches: z.number().int(),
  restaurants: z.array(
    z.object({
      restaurant_id: z.string(),
      name: z.string(),
      cuisine: z.string(),
      city: z.string(),
      rating: z.number(),
      price_band: z.number().int().describe("1 (cheap) to 4 (expensive)"),
      is_open: z.boolean(),
      distance_km: z.number().nullable().describe("Straight line"),
      delivery_eta_minutes: z
        .number()
        .int()
        .nullable()
        .describe("Fastest matching dish: preparation time plus travel time"),
      matching_dish_count: z.number().int(),
      matching_dishes: z
        .array(MenuDish.extend({ delivery_eta_minutes: z.number().int() }))
        .describe("Up to 5, best rated first. get_menu has the rest"),
    }),
  ),
});

export const MenuOutput = z.object({
  restaurant_id: z.string(),
  restaurant_name: z.string(),
  cuisine: z.string(),
  city: z.string(),
  is_open: z.boolean().describe("false = this restaurant cannot take orders now"),
  dishes: z.array(MenuDish),
  hidden_dish_count: z
    .number()
    .int()
    .describe("Available dishes left out because of the user's diet or allergens"),
});

const Line = z.object({
  dish_id: z.string(),
  name: z.string(),
  quantity: z.number().int(),
  unit_price: money,
  line_total: money,
});

const Bill = z.object({
  subtotal: money,
  taxes: money,
  delivery_fee: money,
  final_total: money,
});

export const CartOutput = Bill.extend({
  restaurant: z
    .object({ restaurant_id: z.string(), name: z.string(), is_open: z.boolean() })
    .nullable()
    .describe("null when the cart is empty"),
  items: z.array(Line.extend({ is_available: z.boolean() })),
  estimated_delivery_minutes: z.number().int().nullable().describe("If it were ordered now"),
  budget: money.nullable().describe("The budget that applies to this cart"),
  warnings,
});

export const PreviewOutput = Bill.extend({
  confirmation_id: z.string().describe("Pass to place_order, only after the user says yes"),
  expires_at: time,
  confirmation_required: z.literal(true),
  additional_confirmation_required: z
    .boolean()
    .describe("true = the total is so high that place_order will ask for a second yes"),
  order_summary: z.string(),
  restaurant: z.object({ restaurant_id: z.string(), name: z.string() }),
  items: z.array(Line),
  delivery_address: z.string(),
  estimated_delivery_minutes: z.number().int().nullable(),
  estimated_delivery_time: time.nullable(),
  warnings,
});

export const OrderOutput = Bill.extend({
  order_id: z.string(),
  status: OrderStatus,
  restaurant: z.object({ restaurant_id: z.string(), name: z.string() }),
  items: z.array(Line),
  delivery_address: z.string(),
  placed_at: time,
  status_updated_at: time,
  estimated_delivery_minutes: z.number().int().nullable(),
  estimated_delivery_time: time.nullable().describe("null when unknown or cancelled"),
  can_cancel: z.boolean(),
  status_history: z.array(z.object({ status: OrderStatus, at: time })),
});
