import type { City } from "@/lib/types";
import type { ToolRefusal } from "@/server/mcp";
import { getProfile } from "@/server/commerce";

type Checked =
  | { ok: true; change: { address?: string; city: string }; served: boolean }
  | { ok: false; error: ToolRefusal };

const tokens = (text: string) => text.toLowerCase().match(/[\p{L}\p{M}]+|\d+/gu) ?? [];

/** Letters that differ between two words. Stops counting above 2. */
function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}

/**
 * Did the user type this? Every number has to match exactly. A word may be a corrected typing mistake,
 * such as "Hyderabad" for "Hyderanad". So neither a menu nor the model can choose where food goes.
 */
export function typedByUser(text: string, userTexts: string[]): boolean {
  const said = new Set(userTexts.flatMap(tokens));
  const wanted = tokens(text);
  return wanted.length > 0 && wanted.every((w) =>
    said.has(w) || (!/\d/.test(w) && w.length >= 5 && [...said].some((s) => s.length >= 4 && distance(w, s) <= (w.length >= 8 ? 2 : 1))));
}

export const findCity = (text: string, cities: City[]) => {
  const plain = tokens(text).join(" ");
  return cities.find((c) => [c.name, ...c.aliases].some((n) => tokens(n).join(" ") === plain));
};

const refuse = (code: string, message: string, next_step: string): Checked => ({ ok: false, error: { code, message, details: null, next_step } });

export async function checkDelivery(args: Record<string, unknown>, userTexts: string[], cities: City[], token: string): Promise<Checked> {
  const recent = userTexts.slice(-8);
  const address = typeof args.address === "string" ? args.address.replace(/\s+/g, " ").trim().slice(0, 300) : "";
  const city = typeof args.city === "string" ? findCity(args.city, cities) : undefined;
  if (!city) return refuse("ADDRESS_INCOMPLETE", "I couldn't match that to a city in India", "Ask the user which city they are in.");
  const profile = await getProfile(token);
  const named = city.name === profile.city || [city.name, ...city.aliases].some((n) => typedByUser(n, recent));
  if (!named || (address && !typedByUser(address, recent))) {
    return refuse("ADDRESS_NOT_FROM_USER", "I can only save an address that you typed yourself", "Ask the user to type their full address with the city.");
  }
  if (!address) {
    // Looking at food in another city must not move the user's home.
    if (profile.address && profile.city && profile.city !== city.name) {
      return refuse("ADDRESS_INCOMPLETE", `To move your delivery to ${city.name}, I need the full address there`, "Ask for the street address. To only search in another city, use the location of search_restaurants.");
    }
    return { ok: true, change: { city: city.name }, served: city.served };
  }
  if (address.length < 8 || tokens(address).length < 3) {
    return refuse("ADDRESS_INCOMPLETE", "That address looks incomplete", "Ask for the flat or house number, street and area.");
  }
  return { ok: true, change: { address, city: city.name }, served: city.served };
}
