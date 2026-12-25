import "server-only";

type Fields = Record<string, string | number | boolean | undefined>;

/** One JSON object per line. Callers pass named fields, never messages, tokens or whole errors. */
export function log(level: "info" | "warn" | "error", event: string, fields: Fields = {}): void {
  process.stdout.write(`${JSON.stringify({ time: new Date().toISOString(), level, event, ...fields })}\n`);
}
