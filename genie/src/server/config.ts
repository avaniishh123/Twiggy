import "server-only";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { z } from "zod";

/** Models that take the request shape in gemini.ts, with US dollars per million tokens. */
export const MODELS = {
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5, cacheRead: 0.03 },
  "gemini-3.1-flash-lite": { input: 0.25, output: 1.5, cacheRead: 0.025 },
} as const;
export type ModelId = keyof typeof MODELS;

const flag = z.enum(["true", "false"]).transform((v) => v === "true");
const Env = z.object({
  GEMINI_API_KEY: z.string().trim().min(1).optional().catch(undefined),
  GEMINI_BASE_URL: z.url().default("https://generativelanguage.googleapis.com"),
  GENIE_MODEL: z.enum(Object.keys(MODELS) as [ModelId, ...ModelId[]]).default("gemini-3.5-flash-lite"),
  GENIE_THINKING: z.enum(["MINIMAL", "LOW", "MEDIUM", "HIGH"]).default("MEDIUM"),
  GENIE_AI_TIMEOUT_MS: z.coerce.number().int().positive().default(120_000),
  GENIE_AI_MAX_RETRIES: z.coerce.number().int().min(0).max(8).default(3),
  GENIE_TURNS_PER_MINUTE: z.coerce.number().int().positive().default(20),
  /** Shows "Use a test profile" on the sign-in page. Off unless someone turns it on. */
  GENIE_EVAL_LOGIN: flag.default(false),
  COMMERCE_API_URL: z.url().default("http://127.0.0.1:8000"),
  COMMERCE_API_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  /** Weather for the suggestions. Free without a key for non-commercial use. */
  WEATHER_URL: z.url().default("https://api.open-meteo.com/v1/forecast"),
  MCP_URL: z.url().default("http://127.0.0.1:3333/mcp"),
});
export type Config = z.infer<typeof Env>;

let cached: Config | undefined;

/**
 * Twiggy keeps one .env file, next to the Commerce API. Only the names above are read from it, so
 * the database password and the JWT secret never enter this process. Real variables win.
 */
export function getConfig(): Config {
  if (cached) return cached;
  const file = path.join(/* turbopackIgnore: true */ process.cwd(), "..", ".env");
  const fromFile = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
  const values = Object.fromEntries(
    Object.keys(Env.shape).map((name) => [name, process.env[name] || fromFile[name] || undefined]),
  );
  return (cached = Env.parse(values));
}
