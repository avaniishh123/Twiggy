import { z } from "zod";
import { invalidToken, TwiggyError } from "./errors.js";
import { Diet, OrderStatus } from "./schemas.js";

// ---------- what the Commerce API sends. Unlisted fields, descriptions included, are dropped ----------
/** The database answers in its own time zone. Tools always answer in UTC. */
const time = z.string().transform((v) => new Date(v).toISOString());
const Dish = z.object({
  id: z.string(),
  name: z.string(),
  category: z.string(),
  food_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()).nullable(),
  price: z.number(),
  prep_minutes: z.number(),
  rating: z.number().nullable(),
  is_available: z.boolean(),
});
const SearchReply = z.object({
  applied: z.object({
    city: z.string(),
    diet: Diet.nullable(),
    excluded_allergens: z.array(z.string()),
    max_budget: z.number().nullable(),
    eta_measured_from: z.enum(["saved_address", "city_centre"]),
  }),
  total: z.number(),
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      cuisine: z.string(),
      city: z.string(),
      rating: z.number(),
      price_band: z.number(),
      is_open: z.boolean(),
      distance_km: z.number().nullable(),
      eta_minutes: z.number().nullable(),
      matching_dishes: z.number(),
      dishes: z.array(Dish.extend({ eta_minutes: z.number() })),
    }),
  ),
});
const MenuReply = z.object({
  restaurant_id: z.string(),
  restaurant_name: z.string(),
  cuisine: z.string(),
  city: z.string(),
  is_open: z.boolean(),
  items: z.array(Dish),
  hidden_dishes: z.number(),
});
const Bill = z.object({
  subtotal: z.number(),
  taxes: z.number(),
  delivery_fee: z.number(),
  total: z.number(),
});
const CartLine = z.object({
  dish_id: z.string(),
  name: z.string(),
  unit_price: z.number(),
  quantity: z.number(),
  line_total: z.number(),
  is_available: z.boolean(),
});
const CartReply = Bill.extend({
  restaurant_id: z.string().nullable(),
  restaurant_name: z.string().nullable(),
  restaurant_is_open: z.boolean().nullable(),
  items: z.array(CartLine),
  eta_minutes: z.number().nullable(),
  budget: z.number().nullable(),
  warnings: z.array(z.string()),
});
const PreviewReply = Bill.extend({
  confirmation_id: z.string(),
  expires_at: time,
  confirmation_required: z.literal(true),
  additional_confirmation_required: z.boolean(),
  order_summary: z.string(),
  restaurant_id: z.string(),
  restaurant_name: z.string(),
  delivery_address: z.string(),
  items: z.array(CartLine),
  eta_minutes: z.number().nullable(),
  estimated_delivery_at: time.nullable(),
  warnings: z.array(z.string()),
});
const OrderReply = Bill.extend({
  id: z.string(),
  restaurant_id: z.string(),
  restaurant_name: z.string(),
  status: OrderStatus,
  eta_minutes: z.number().nullable(),
  placed_at: time,
  status_updated_at: time,
  estimated_delivery_at: time.nullable(),
  can_cancel: z.boolean(),
  delivery_address: z.string(),
  items: z.array(
    z.object({
      dish_id: z.string(),
      dish_name: z.string(),
      unit_price: z.number(),
      quantity: z.number(),
    }),
  ),
  history: z.array(z.object({ to_status: OrderStatus, changed_at: time })),
});
const ErrorReply = z.object({
  error: z.object({ code: z.string(), message: z.string(), details: z.unknown() }),
});

export type ApiDish = z.infer<typeof Dish>;
export type ApiCart = z.infer<typeof CartReply>;
export type ApiOrder = z.infer<typeof OrderReply>;

export interface SearchParams {
  q?: string;
  cuisine?: string;
  diet?: string;
  max_budget?: number;
  min_rating?: number;
  max_eta?: number;
  spice?: string;
  location?: string;
  page_size?: number;
}
export interface CartChange {
  dish_id: string;
  quantity: number;
  mode: string;
  restaurant_id?: string;
  budget?: number;
}

/** The Commerce API as seen by one user. The bearer token is the only identity that is ever sent. */
export class CommerceClient {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
    private readonly timeoutMs: number,
  ) {}

  async userId(): Promise<string> {
    return (await this.call("GET", "/api/me", z.object({ id: z.string() }))).id;
  }

  search(params: SearchParams) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) query.set(key, String(value));
    }
    return this.call("GET", `/api/me/restaurants?${query}`, SearchReply);
  }

  async menu(restaurantId: string) {
    // Never let an id with "/" or ".." choose another endpoint.
    if (!/^[\w-]+$/.test(restaurantId)) {
      throw new TwiggyError("RESTAURANT_NOT_FOUND", "Restaurant not found", null, 404);
    }
    return this.call("GET", `/api/me/restaurants/${restaurantId}/menu`, MenuReply);
  }

  cart() {
    return this.call("GET", "/api/cart", CartReply);
  }

  changeCart(change: CartChange) {
    return this.call("POST", "/api/cart/items", CartReply, change);
  }

  preview(budget?: number) {
    return this.call("POST", "/api/orders/preview", PreviewReply, { budget });
  }

  placeOrder(confirmationId: string, additionalConfirmationId?: string) {
    return this.call("POST", "/api/orders", OrderReply, {
      confirmation_id: confirmationId,
      additional_confirmation_id: additionalConfirmationId,
    });
  }

  async order(orderId: string) {
    return this.call("GET", `/api/orders/${this.orderPath(orderId)}`, OrderReply);
  }

  async cancelOrder(orderId: string) {
    return this.call("POST", `/api/orders/${this.orderPath(orderId)}/cancel`, OrderReply);
  }

  /** An id that cannot exist gets the same answer as one that does not. */
  private orderPath(orderId: string): string {
    if (!z.guid().safeParse(orderId).success) {
      throw new TwiggyError("ORDER_NOT_FOUND", "Order not found", null, 404);
    }
    return orderId;
  }

  private async call<T>(method: string, path: string, reply: z.ZodType<T>, body?: object): Promise<T> {
    let status: number;
    let json: unknown;
    try {
      const response = await fetch(this.baseUrl + path, {
        method,
        headers: {
          authorization: `Bearer ${this.token}`,
          ...(body && { "content-type": "application/json" }),
        },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      status = response.status;
      json = await response.json();
    } catch {
      // Never retried here: a lost reply to place_order may still have placed the order.
      throw new TwiggyError(
        "COMMERCE_API_UNAVAILABLE",
        method === "GET"
          ? "Twiggy is not reachable right now. Try again in a moment."
          : "Twiggy did not answer, so it is not known whether this went through. Check before you repeat it.",
        null,
        503,
      );
    }
    if (status === 401) throw invalidToken();
    if (status >= 400) {
      const failure = ErrorReply.safeParse(json);
      if (!failure.success) throw new TwiggyError("COMMERCE_API_ERROR", "Twiggy could not do that", null, 502);
      const { code, message, details } = failure.data.error;
      throw new TwiggyError(code, message, details ?? null, status);
    }
    const parsed = reply.safeParse(json);
    if (!parsed.success) {
      throw new TwiggyError("COMMERCE_API_ERROR", "Twiggy sent an answer in an unexpected shape", null, 502);
    }
    return parsed.data;
  }
}
