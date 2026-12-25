type Level = "debug" | "info" | "warn" | "error";
type Fields = Record<string, string | number | boolean | undefined>;

const ORDER: Record<Level, number> = { debug: 0, info: 1, warn: 2, error: 3 };

export type Logger = Record<Level, (event: string, fields?: Fields) => void>;

/**
 * One JSON object per line. Callers pass named fields, never whole requests or results, so tokens,
 * confirmation ids and addresses stay out of the log.
 */
export function createLogger(
  minimum: Level,
  write: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
): Logger {
  const at = (level: Level) => (event: string, fields: Fields = {}) => {
    if (ORDER[level] < ORDER[minimum]) return;
    write(JSON.stringify({ time: new Date().toISOString(), level, event, ...fields }));
  };
  return { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") };
}
