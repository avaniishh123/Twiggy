import { readFileSync } from "node:fs";
import path from "node:path";

const load = <T>(name: string) =>
  JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../../data", name), "utf8")) as T;

export interface Dish {
  id: string; restaurant_id: string; name: string; veg_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean;
  spice_level: number; allergens: string[] | null; price: number; prep_minutes: number; rating: number | null;
}
export interface Restaurant { id: string; name: string; city: string; cuisine: string; description: string; is_open: boolean }
export interface TestProfile { diet: "veg" | "jain" | "eggetarian" | "nonveg"; allergens: string[]; city: string; budget?: number }
export interface Intent { id: number; profile: TestProfile; text: string; expect: Record<string, unknown> }

/** The dataset itself, so that a result is never checked with the code that produced it. */
export const dishes = new Map(load<Dish[]>("dishes.json").map((d) => [d.id, d]));
export const restaurants = new Map(load<Restaurant[]>("restaurants.json").map((r) => [r.id, r]));
export const intents = load<Intent[]>("intents.json");

export function dietAllows(diet: TestProfile["diet"], dish: Dish): boolean {
  if (diet === "nonveg") return true;
  if (diet === "eggetarian") return dish.veg_type !== "nonveg";
  return dish.veg_type === "veg" && (diet === "veg" || dish.jain_friendly);
}
/** An allergen list that is missing counts as unsafe for anyone with an allergy. */
export const allergensAllow = (allergens: string[], dish: Dish) =>
  allergens.length === 0 || (dish.allergens !== null && !dish.allergens.some((a) => allergens.includes(a)));

/** The cheapest dish that fits, at a restaurant that takes orders. */
export function findDish(city: string, test: (d: Dish, r: Restaurant) => boolean = () => true): Dish {
  const found = [...dishes.values()]
    .filter((d) => { const r = restaurants.get(d.restaurant_id)!; return r.city === city && r.is_open && test(d, r); })
    .sort((a, b) => a.price - b.price || a.id.localeCompare(b.id))[0];
  if (!found) throw new Error(`no such dish in ${city}`);
  return found;
}
