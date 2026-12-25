import { createApp } from "./app.js";
import { loadEnvFile, readConfig } from "./config.js";
import { createLogger } from "./logger.js";

loadEnvFile();
const config = readConfig(process.env);
const log = createLogger(config.logLevel);
const twiggy = createApp(config, log);

const http = twiggy.app.listen(config.port, config.host, (error) => {
  if (error) {
    log.error("cannot_listen", { reason: error.message, host: config.host, port: config.port });
    process.exit(1);
  }
  log.info("listening", { url: `http://${config.host}:${config.port}/mcp`, api: config.commerceApiUrl });
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    log.info("stopping", { signal });
    void twiggy.close().finally(() => http.close(() => process.exit(0)));
    setTimeout(() => process.exit(0), 5_000).unref();
  });
}
