/** Types shared by the server and the browser. Nothing here may hold a secret or a confirmation id. */
import { z } from "zod";

// ---------- what the MCP tools return. Unlisted fields are dropped ----------
const Line = z.object({
  dish_id: z.string(),
  name: z.string(),
  quantity: z.number(),
  unit_price: z.number(),
  line_total: z.number(),
});
const Bill = z.object({
  subtotal: z.number(),
  taxes: z.number(),
  delivery_fee: z.number(),
  final_total: z.number(),
});
const Place = z.object({ restaurant_id: z.string(), name: z.string() });

export const Cart = Bill.extend({
  restaurant: Place.extend({ is_open: z.boolean() }).nullable(),
  items: z.array(Line),
  estimated_delivery_minutes: z.number().nullable(),
  budget: z.number().nullable(),
  warnings: z.array(z.string()),
});
export type Cart = z.infer<typeof Cart>;

/** What preview_order returns, before the server takes the confirmation id out. */
export const PreviewReply = Bill.extend({
  confirmation_id: z.string(),
  expires_at: z.string(),
  additional_confirmation_required: z.boolean(),
  restaurant: Place,
  items: z.array(Line),
  delivery_address: z.string(),
  estimated_delivery_minutes: z.number().nullable(),
  warnings: z.array(z.string()),
});
/** `ref` is a public name for the preview. It is useless outside Genie's server. */
export type Preview = Omit<z.infer<typeof PreviewReply>, "confirmation_id"> & { ref: string };

export const OrderStatus = z.enum([
  "PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED",
]);
export type OrderStatus = z.infer<typeof OrderStatus>;

export const Order = Bill.extend({
  order_id: z.string(),
  status: OrderStatus,
  restaurant: Place,
  items: z.array(Line),
  delivery_address: z.string(),
  placed_at: z.string(),
  estimated_delivery_time: z.string().nullable(),
  can_cancel: z.boolean(),
  status_history: z.array(z.object({ status: OrderStatus, at: z.string() })),
});
export type Order = z.infer<typeof Order>;

const DishFields = z.object({
  dish_id: z.string(),
  name: z.string(),
  dietary_classification: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()).nullable(),
  price: z.number(),
  prep_minutes: z.number(),
  rating: z.number().nullable(),
});
export const SearchReply = z.object({
  total_matches: z.number(),
  restaurants: z.array(
    z.object({
      restaurant_id: z.string(),
      name: z.string(),
      cuisine: z.string(),
      city: z.string(),
      rating: z.number(),
      delivery_eta_minutes: z.number().nullable(),
      matching_dish_count: z.number(),
      matching_dishes: z.array(DishFields.extend({ delivery_eta_minutes: z.number() })),
    }),
  ),
});
export const MenuReply = z.object({
  restaurant_id: z.string(),
  restaurant_name: z.string(),
  cuisine: z.string(),
  city: z.string(),
  is_open: z.boolean(),
  dishes: z.array(DishFields),
  hidden_dish_count: z.number(),
});

export type DishCard = z.infer<typeof DishFields> & {
  kind: "dish";
  restaurant_id: string;
  restaurant_name: string;
  delivery_eta_minutes: number | null;
};
export type RestaurantCard = {
  kind: "restaurant";
  restaurant_id: string;
  name: string;
  cuisine: string;
  city: string;
  rating: number;
  delivery_eta_minutes: number | null;
  matching_dish_count: number;
};
export type Card = DishCard | RestaurantCard;

// ---------- chat ----------
/** blocked = Genie's own rules stopped the call before it reached the MCP server. */
export type ToolStatus = "running" | "ok" | "error" | "blocked";
export interface ToolPart {
  type: "tool";
  id: string;
  name: string;
  status: ToolStatus;
  summary: string;
  ms?: number;
  code?: string;
  input: Record<string, unknown>;
}
export type Part =
  | { type: "text"; id: string; text: string }
  | ToolPart
  | { type: "cards"; id: string; cards: Card[] }
  | { type: "preview"; id: string; preview: Preview }
  | { type: "approval"; id: string; ref: string; total: number; threshold: number }
  | { type: "order"; id: string; order: Order }
  /** A small form in the chat, shown when an order or a search needs to know where the user is. */
  | { type: "address"; id: string; need: "address" | "city" }
  /** `code` is for tests and logs. The page never shows it. */
  | { type: "error"; id: string; code: string; message: string; action: "retry" | "browse" | "new_chat" };

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  at: string;
  parts: Part[];
}

/** The order that waits for the user's yes, if there is one. */
export interface PendingView {
  ref: string;
  stage: "preview" | "high_value";
  total: number;
  expires_at: string;
}

export interface Usage {
  model: string;
  calls: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  estimated_cost_usd: number;
}

export type ChatEvent =
  | { type: "start"; conversation_id: string; title: string; user: ChatMessage; assistant_id: string }
  | { type: "text"; id: string; delta: string }
  | { type: "discard"; id: string }
  | { type: "part"; part: Part }
  | { type: "cart"; cart: Cart }
  | { type: "pending"; pending: PendingView | null }
  | { type: "profile"; profile: Profile }
  | { type: "done"; usage: Usage; state: OrderState }
  | { type: "failed"; code: string; message: string };

export type OrderState =
  | "IDLE" | "SEARCHING" | "SELECTING" | "CART_UPDATED" | "PREVIEW_GENERATED"
  | "AWAITING_USER_CONFIRMATION" | "ORDER_PLACED";

// ---------- input from the browser ----------
export const ChatInput = z.strictObject({
  conversation_id: z.uuid().optional(),
  input: z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("message"),
      // The database cannot store a NUL character.
      text: z.string().transform((s) => s.replaceAll("\0", "").trim()).pipe(z.string().min(1).max(2000)),
    }),
    z.strictObject({ kind: z.literal("confirm"), ref: z.uuid() }),
    z.strictObject({ kind: z.literal("checkout") }),
  ]),
});
export type ChatInput = z.infer<typeof ChatInput>;

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"] as const;
/** Where restaurants deliver. The full list of cities that a user can choose comes from GET /api/cities. */
export const SERVED_CITIES = ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"] as const;
export const CUISINES = ["Biryani", "North Indian", "South Indian", "Chinese", "Street Food", "Seafood", "Healthy", "Desserts"] as const;

export interface City { name: string; state: string; aliases: string[]; served: boolean; lat: number; lng: number }

export interface Profile {
  id: string;
  email: string;
  name: string;
  address: string | null;
  city: string | null;
  diet_preference: {
    diet: (typeof DIETS)[number];
    allergens: string[];
    default_budget: number | null;
  } | null;
}
export interface ConversationSummary {
  id: string;
  title: string;
  updated_at: string;
}
/** One of the user's most ordered dishes that they can still eat. */
export interface Usual {
  restaurant_id: string; restaurant_name: string; dish_id: string; name: string; price: number;
  times_ordered: number; usual_quantity: number; city: string;
}

// ---------- restaurant pages ----------
export interface BrowseRestaurant {
  id: string; name: string; city: string; cuisine: string; price_band: number; rating: number; is_open: boolean;
  matching_dishes: number; min_price: number; eta_minutes: number | null; top_dishes: string[];
}
export interface BrowseDish {
  id: string; name: string; category: string; food_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean;
  spice_level: number; allergens: string[] | null; price: number; prep_minutes: number; rating: number | null;
}

/** Ordering with friends. Holds names and dishes, never a diet, an allergy or an address. */
export interface Group {
  code: string; status: "OPEN" | "CLOSED" | "EXPIRED";
  restaurant_id: string; restaurant_name: string; restaurant_is_open: boolean;
  host_name: string; is_host: boolean;
  people: { name: string; is_you: boolean; is_host: boolean; subtotal: number; picks: { id: number; dish_id: string; name: string; quantity: number; line_total: number }[] }[];
  subtotal: number; taxes: number; delivery_fee: number; total: number;
  order_status: OrderStatus | null;
}
