import "server-only";
import { z } from "zod";
import type { BrowseDish, BrowseRestaurant, Cart, City, ConversationSummary, Group, Order, Profile, Usual } from "@/lib/types";
import { getConfig } from "./config";
import { GenieError, signInAgain } from "./errors";

const Failure = z.object({
  error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }),
});

/** Calls the Commerce API as one user. Used for sign-in, profile, order history and saved chats. */
export async function commerce<T>(
  token: string | null, method: string, path: string, body?: unknown,
): Promise<T> {
  const { COMMERCE_API_URL, COMMERCE_API_TIMEOUT_MS } = getConfig();
  let response: Response;
  let json: unknown = null;
  try {
    response = await fetch(COMMERCE_API_URL.replace(/\/+$/, "") + path, {
      method,
      cache: "no-store",
      headers: {
        ...(token && { authorization: `Bearer ${token}` }),
        ...(body !== undefined && { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(COMMERCE_API_TIMEOUT_MS),
    });
    if (response.status !== 204) json = await response.json();
  } catch {
    throw new GenieError("TWIGGY_UNAVAILABLE", "Twiggy is not reachable right now. Try again in a moment.", 503);
  }
  if (response.ok) return json as T;
  if (response.status === 401 && token) throw signInAgain();
  const failure = Failure.safeParse(json);
  if (!failure.success) throw new GenieError("TWIGGY_ERROR", "Twiggy could not do that.", 502);
  const { code, message, details } = failure.data.error;
  throw new GenieError(code, message, response.status, details ?? null);
}

// ---------- the few shapes that differ from the MCP tools ----------
interface ApiBill { subtotal: number; taxes: number; delivery_fee: number; total: number }
interface ApiCart extends ApiBill {
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean | null;
  items: Cart["items"];
  eta_minutes: number | null;
  budget: number | null;
  warnings: string[];
}
interface ApiOrder extends ApiBill {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: Order["status"];
  placed_at: string;
  estimated_delivery_at: string | null;
  can_cancel: boolean;
  delivery_address: string;
  items: { dish_id: string; dish_name: string; unit_price: number; quantity: number }[];
  history: { to_status: Order["status"]; changed_at: string }[];
}
export interface Conversation extends ConversationSummary {
  version: number;
  messages: unknown[];
  transcript: unknown[];
}

export async function getCart(token: string): Promise<Cart> {
  const c = await commerce<ApiCart>(token, "GET", "/api/cart");
  return {
    restaurant: c.restaurant_id === null ? null : {
      restaurant_id: c.restaurant_id, name: c.restaurant_name ?? "", is_open: c.restaurant_is_open ?? false,
    },
    items: c.items.map(({ dish_id, name, quantity, unit_price, line_total }) => ({ dish_id, name, quantity, unit_price, line_total })),
    subtotal: c.subtotal, taxes: c.taxes, delivery_fee: c.delivery_fee, final_total: c.total,
    estimated_delivery_minutes: c.eta_minutes, budget: c.budget, warnings: c.warnings,
  };
}

const toOrder = (o: ApiOrder): Order => ({
  order_id: o.id, status: o.status,
  restaurant: { restaurant_id: o.restaurant_id, name: o.restaurant_name },
  items: o.items.map((i) => ({
    dish_id: i.dish_id, name: i.dish_name, quantity: i.quantity, unit_price: i.unit_price,
    line_total: Math.round(i.unit_price * i.quantity * 100) / 100,
  })),
  subtotal: o.subtotal, taxes: o.taxes, delivery_fee: o.delivery_fee, final_total: o.total,
  delivery_address: o.delivery_address, placed_at: o.placed_at,
  estimated_delivery_time: o.estimated_delivery_at, can_cancel: o.can_cancel,
  status_history: o.history.map((h) => ({ status: h.to_status, at: h.changed_at })),
});

export const getProfile = (token: string) => commerce<Profile>(token, "GET", "/api/me");
export const getUsuals = (token: string) => commerce<Usual[]>(token, "GET", "/api/me/usuals");

/** Coordinates belong to the old address. Without them, delivery times start at the city centre. */
export const saveProfile = (token: string, change: { name?: string; address?: string | null; city?: string }) =>
  commerce<Profile>(token, "PATCH", "/api/me", { ...change, lat: null, lng: null });

let cities: Promise<City[]> | undefined;
/** The list only changes with a new version of the API, so it is read once. */
export function getCities(): Promise<City[]> {
  cities ??= commerce<City[]>(null, "GET", "/api/cities").catch((error: unknown) => {
    cities = undefined;
    throw error;
  });
  return cities;
}

// ---------- restaurant pages. Descriptions are third-party text, some with instructions for AI, so they are dropped ----------
type Query = Record<string, string | number | boolean | string[] | undefined>;
function queryString(query: Query): string {
  const out = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (Array.isArray(value)) value.forEach((v) => out.append(key, v));
    else if (value !== undefined && value !== "") out.set(key, String(value));
  }
  return out.toString();
}
export async function browseRestaurants(query: Query): Promise<{ items: BrowseRestaurant[]; total: number }> {
  const page = await commerce<{ items: (BrowseRestaurant & { description?: string })[]; total: number }>(null, "GET", `/api/restaurants?${queryString(query)}`);
  return { total: page.total, items: page.items.map(({ description: _, ...r }) => r) };
}
export async function browseMenu(id: string, query: Query) {
  const path = `/api/restaurants/${encodeURIComponent(id)}`;
  const [{ description: _, ...restaurant }, menu, everything] = await Promise.all([
    commerce<Omit<BrowseRestaurant, "matching_dishes" | "min_price" | "eta_minutes" | "top_dishes"> & { description?: string; opening_hours: { opens_at: string; closes_at: string }[] }>(null, "GET", path),
    commerce<{ items: (BrowseDish & { description?: string })[]; total: number }>(null, "GET", `${path}/dishes?${queryString({ ...query, page_size: 100 })}`),
    commerce<{ total: number }>(null, "GET", `${path}/dishes?page_size=1`),
  ]);
  return { restaurant, dishes: menu.items.map(({ description: __, ...d }) => d), hidden: everything.total - menu.total };
}

const groupPath = (code: string) => `/api/groups/${encodeURIComponent(code)}`;
export const startGroup = (token: string, restaurant_id: string) => commerce<Group>(token, "POST", "/api/groups", { restaurant_id });
export const getGroup = (token: string, code: string) => commerce<Group>(token, "GET", groupPath(code));
export async function getGroupMenu(token: string, code: string) {
  const menu = await commerce<{ items: (BrowseDish & { description?: string })[]; hidden_dishes: number }>(token, "GET", `${groupPath(code)}/menu`);
  return { dishes: menu.items.map(({ description: _, ...d }) => d), hidden: menu.hidden_dishes };
}
export const pickForGroup = (token: string, code: string, dish: string, quantity: number) =>
  commerce<Group>(token, "PUT", `${groupPath(code)}/dishes/${encodeURIComponent(dish)}`, { quantity });
export const removeFromGroup = (token: string, code: string, pick: number) => commerce<Group>(token, "DELETE", `${groupPath(code)}/picks/${pick}`);
export const closeGroup = (token: string, code: string, total: number) => commerce<Group>(token, "POST", `${groupPath(code)}/close`, { total });
export const reopenGroup = (token: string, code: string) => commerce<Group>(token, "POST", `${groupPath(code)}/reopen`);

export const getOrder = async (token: string, id: string) =>
  toOrder(await commerce<ApiOrder>(token, "GET", `/api/orders/${encodeURIComponent(id)}`));

/** Only ids and statuses, for the live updates. */
export const getStatuses = async (token: string) =>
  (await commerce<{ items: { id: string; status: Order["status"] }[] }>(token, "GET", "/api/orders?page_size=10")).items;

export async function getOrders(token: string, limit: number): Promise<Order[]> {
  const page = await commerce<{ items: { id: string }[] }>(token, "GET", `/api/orders?page_size=${limit}`);
  return Promise.all(page.items.map((o) => getOrder(token, o.id)));
}

export const createConversation = (token: string, title: string) =>
  commerce<Conversation>(token, "POST", "/api/conversations", { title });
export const getConversation = (token: string, id: string) =>
  commerce<Conversation>(token, "GET", `/api/conversations/${encodeURIComponent(id)}`);
export const saveConversation = (token: string, c: Conversation) =>
  commerce<ConversationSummary>(token, "PUT", `/api/conversations/${c.id}`, {
    version: c.version, title: c.title, messages: c.messages, transcript: c.transcript,
  });
