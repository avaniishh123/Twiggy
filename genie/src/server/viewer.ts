import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { type City, CUISINES, type Profile } from "@/lib/types";
import { browseRestaurants, getCities, getProfile } from "./commerce";
import { GenieError } from "./errors";
import { readToken } from "./session";

export type Viewer = { state: "in"; profile: Profile; token: string } | { state: "out" | "down"; profile: null; token: null };

/** Who is looking at the page. Asked once for each page view. */
export const getViewer = cache(async (): Promise<Viewer> => {
  const token = await readToken();
  if (!token) return { state: "out", profile: null, token: null };
  try {
    return { state: "in", profile: await getProfile(token), token };
  } catch (error) {
    return { state: error instanceof GenieError && error.status === 401 ? "out" : "down", profile: null, token: null };
  }
});

const distance = (a: City, b: City) => {
  const x = (a.lng - b.lng) * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  return Math.hypot(x, a.lat - b.lat);
};

/** The city to browse: the one picked at the top of the page, else the user's own, else Bengaluru. */
export const getPlace = cache(async (): Promise<{ city: City; nearest: City[] } | null> => {
  const cities = await getCities().catch(() => null);
  if (!cities) return null;
  const picked = decodeURIComponent((await cookies()).get("twiggy_city")?.value ?? "");
  const find = (name: string | null | undefined) => cities.find((c) => c.name === name);
  const city = find(picked) ?? find((await getViewer()).profile?.city) ?? find("Bengaluru")!;
  const nearest = cities.filter((c) => c.served && c !== city).sort((a, b) => distance(city, a) - distance(city, b)).slice(0, 3);
  return { city, nearest };
});

/** Every list of food follows the user's own diet and allergies. */
export function foodFilters(profile: Profile | null) {
  const p = profile?.diet_preference;
  return { diet: p?.diet, exclude_allergens: p?.allergens ?? [] };
}

/** The cuisines that this city really has for this user, so that no choice leads to an empty page. */
export const getCuisines = cache(async (): Promise<string[]> => {
  const [place, { profile }] = await Promise.all([getPlace(), getViewer()]);
  if (!place?.city.served) return [];
  const all = await browseRestaurants({ ...foodFilters(profile), city: place.city.name, page_size: 100 }).catch(() => null);
  return all ? CUISINES.filter((c) => all.items.some((r) => r.cuisine === c)) : [...CUISINES];
});
