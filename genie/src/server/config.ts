import "server-only";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { z } from "zod";

/** Models that take the request shape in claude.ts, with US dollars per million tokens. */
export const MODELS = {
  "claude-opus-5-6": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-sonnet-5-6": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
} as const;
export type ModelId = keyof typeof MODELS;

const flag = z.enum(["true", "false"]).transform((v) => v === "true");
const Env = z.object({
  ANTHROPIC_API_KEY: z.string().trim().min(1).optional().catch(undefined),
  ANTHROPIC_BASE_URL: z.url().default("https://api.anthropic.com"),
  GENIE_MODEL: z.enum(Object.keys(MODELS) as [ModelId, ...ModelId[]]).default("claude-opus-5-6"),
  GENIE_EFFORT: z.enum(["low", "medium", "high"]).default("medium"),
  GENIE_AI_TIMEOUT_MS: z.coerce.number().int().positive().default(120_000),
  GENIE_AI_MAX_RETRIES: z.coerce.number().int().min(0).max(8).default(3),
  GENIE_TURNS_PER_MINUTE: z.coerce.number().int().positive().default(20),
  /** Shows "Use a test profile" on the sign-in page. Off unless someone turns it on. */
  GENIE_EVAL_LOGIN: flag.default(false),
  COMMERCE_API_URL: z.url().default("http://127.0.0.1:8000"),
  COMMERCE_API_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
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
