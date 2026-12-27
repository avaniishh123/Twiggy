import "server-only";
import { cookies } from "next/headers";
import { z } from "zod";
import type { City } from "@/lib/types";
import { getConfig } from "./config";
import { log } from "./log";

export type Mood = "rain" | "cold" | "hot" | "mild";
export interface Weather { mood: Mood; temperature: number; feels_like: number; sky: string }

/** Dishes of the dataset for each kind of weather, some for every diet. */
export const WEATHER_DISHES: Record<Mood, string[]> = {
  rain: ["Vada Pav", "Pav Bhaji", "Veg Manchurian", "Masala Dosa", "Chicken Kathi Roll", "Aloo Paratha", "Medu Vada", "Rava Upma", "Fish Fry"],
  cold: ["Butter Chicken", "Dal Makhani", "Rogan Josh", "Idli Sambar", "Gulab Jamun", "Paneer Butter Masala", "Millet Khichdi", "Mutton Biryani"],
  hot: ["Fruit Custard", "Bhel Puri", "Lemon Rice", "Rasmalai", "Sprouts Chaat", "Quinoa Salad", "Grilled Chicken Bowl", "Idli Sambar"],
  mild: ["Pani Puri", "Veg Dum Biryani", "Hyderabadi Chicken Biryani", "Kadai Paneer", "Mysore Masala Dosa", "Chole Bhature", "Dabeli", "Veg Hakka Noodles", "Rava Upma", "Paneer Butter Masala"],
};

const degrees = z.number().min(-70).max(70);
export const Answer = z.object({
  current: z.object({ temperature_2m: degrees, apparent_temperature: degrees, precipitation: z.number().min(0), weather_code: z.number().int().min(0).max(99) }),
});

/** WMO weather codes, https://open-meteo.com/en/docs */
function skyOf(code: number): string {
  if (code >= 95) return "thunderstorm";
  if (code >= 85 || (code >= 71 && code <= 77)) return "snow";
  if (code >= 80) return "rain showers";
  if (code >= 51) return code < 60 ? "drizzle" : "rain";
  if (code >= 45) return "fog";
  if (code === 3) return "cloudy";
  return code === 0 ? "clear sky" : "a few clouds";
}

export function read(answer: unknown): Weather {
  const { temperature_2m, apparent_temperature, precipitation, weather_code } = Answer.parse(answer).current;
  const sky = skyOf(weather_code);
  const wet = precipitation > 0 || ["thunderstorm", "rain showers", "drizzle", "rain"].includes(sky);
  const mood = wet ? "rain" : apparent_temperature <= 18 || sky === "snow" ? "cold" : apparent_temperature >= 32 ? "hot" : "mild";
  return { mood, temperature: Math.round(temperature_2m), feels_like: Math.round(apparent_temperature), sky: wet && !/rain|drizzle|thunder/.test(sky) ? "light rain" : sky };
}

const FRESH_MS = 20 * 60_000;
const RETRY_MS = 60_000;
const known = new Map<string, { until: number; weather: Promise<Weather | null> }>();

/** The weather in a city now, or null. Only the city's position is sent, nothing about the user. */
export function getWeather(city: City): Promise<Weather | null> {
  const found = known.get(city.name);
  if (found && found.until > Date.now()) return found.weather;
  const entry = { until: Date.now() + FRESH_MS, weather: ask(city) };
  known.set(city.name, entry);
  void entry.weather.then((w) => { if (!w) entry.until = Date.now() + RETRY_MS; });
  return entry.weather;
}

async function ask({ lat, lng }: City): Promise<Weather | null> {
  const url = new URL(getConfig().WEATHER_URL);
  url.search = new URLSearchParams({ latitude: String(lat), longitude: String(lng), current: "temperature_2m,apparent_temperature,precipitation,weather_code" }).toString();
  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(2500) });
    if (!response.ok) throw new Error(String(response.status));
    return read(await response.json());
  } catch (error) {
    // The page and the chat work without it.
    log("warn", "weather_unavailable", { reason: error instanceof Error ? error.name : "unknown" });
    return null;
  }
}

// ---------- from the browser ----------
// A free host shares its address with other sites, so the weather service may refuse it. The visitor's
// browser then asks instead, and the answer is kept in a cookie. It counts for this visitor only.
const COOKIE = "twiggy_weather";
const Kept = Answer.extend({ city: z.string(), at: z.number() });

export async function keepWeather(city: string, answer: z.infer<typeof Answer>): Promise<void> {
  (await cookies()).set(COOKIE, JSON.stringify({ city, at: Date.now(), current: answer.current }), { httpOnly: true, sameSite: "strict", path: "/", maxAge: FRESH_MS / 1000 });
}

export async function keptWeather(): Promise<{ city: string; weather: Weather } | null> {
  try {
    const kept = Kept.parse(JSON.parse((await cookies()).get(COOKIE)?.value ?? ""));
    return Date.now() - kept.at < FRESH_MS ? { city: kept.city, weather: read(kept) } : null;
  } catch {
    return null;
  }
}

/** Only messages like these get the weather, so that it never changes any other answer. */
export const asksAboutWeather = (text: string) =>
  /\b(weather|rain\w*|monsoon|baa?ri?sh|mausam|garmi|sardi|thand\w*|cold|chilly|winter|summer|humid|hot (day|today|outside|out)|(so|too|very) hot)\b/i.test(text);
