import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const list = z
  .string()
  .default("")
  .transform((v) => v.split(",").map((s) => s.trim()).filter(Boolean));

const Env = z.object({
  COMMERCE_API_URL: z.url().default("http://127.0.0.1:8000"),
  COMMERCE_API_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  MCP_HOST: z.string().min(1).default("127.0.0.1"),
  MCP_PORT: z.coerce.number().int().min(0).max(65_535).default(3333),
  /** Host names clients may use to reach this server. Empty = only this computer. */
  MCP_ALLOWED_HOSTS: list,
  /** Host names of web pages that may call this server from a browser. Empty = only this computer. */
  MCP_ALLOWED_ORIGINS: list,
  MCP_SESSION_IDLE_MINUTES: z.coerce.number().positive().default(30),
  MCP_MAX_SESSIONS: z.coerce.number().int().positive().default(1000),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

export interface Config {
  commerceApiUrl: string;
  commerceApiTimeoutMs: number;
  host: string;
  port: number;
  allowedHosts: string[];
  allowedOrigins: string[];
  sessionIdleMs: number;
  maxSessions: number;
  logLevel: "debug" | "info" | "warn" | "error";
}

const LOCAL = ["localhost", "127.0.0.1", "[::1]"];

export function readConfig(env: NodeJS.ProcessEnv): Config {
  const e = Env.parse(env);
  return {
    commerceApiUrl: e.COMMERCE_API_URL.replace(/\/+$/, ""),
    commerceApiTimeoutMs: e.COMMERCE_API_TIMEOUT_MS,
    host: e.MCP_HOST,
    port: e.MCP_PORT,
    allowedHosts: [...LOCAL, ...e.MCP_ALLOWED_HOSTS],
    allowedOrigins: [...LOCAL, ...e.MCP_ALLOWED_ORIGINS],
    sessionIdleMs: e.MCP_SESSION_IDLE_MINUTES * 60_000,
    maxSessions: e.MCP_MAX_SESSIONS,
    logLevel: e.LOG_LEVEL,
  };
}

/** Twiggy keeps one .env file, next to the Commerce API. Variables that are already set win. */
export function loadEnvFile(): void {
  const path = fileURLToPath(new URL("../../.env", import.meta.url));
  if (existsSync(path)) process.loadEnvFile(path);
}
