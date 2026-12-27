// Runs all of Twiggy in one container, behind one public port:
//   /mcp and /api/eval/token -> MCP server      everything else -> the web app
// The Commerce API stays private. If one part stops, the container stops, so the host restarts it.
import { spawn } from "node:child_process";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC_PORT = Number(process.env.PORT || 3000);
const [API, MCP, WEB] = [8000, 3333, 3001].map((p) => p + Number(process.env.INNER_PORT_OFFSET || 0));
const python = process.env.PYTHON || "python";
const { DATABASE_URL, JWT_SECRET, GEMINI_API_KEY, ...shared } = process.env;

const children = new Set();
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill("SIGTERM");
  setTimeout(() => process.exit(code), 3000);
}
process.on("SIGTERM", () => stop(0));
process.on("SIGINT", () => stop(0));

/** Each part only gets the secrets that it needs. */
function start(command, args, cwd, env) {
  const child = spawn(command, args, { cwd: path.join(root, cwd), env: { ...shared, ...env }, stdio: "inherit" });
  children.add(child);
  child.on("error", (e) => (console.error(`${command}: ${e.message}`), stop(1)));
  child.on("exit", () => children.delete(child));
  return child;
}
const finished = (child) => new Promise((done) => child.on("exit", (code) => done(code === 0)));

function proxy(req, res) {
  const { pathname } = new URL(req.url, "http://x");
  const toMcp = pathname === "/mcp" || pathname === "/api/eval/token";
  const headers = { ...req.headers };
  // The MCP server only trusts known host names. This proxy is the one that calls it.
  if (toMcp) headers.host = `127.0.0.1:${MCP}`;
  const upstream = http.request(
    { host: "127.0.0.1", port: toMcp ? MCP : WEB, method: req.method, path: req.url, headers },
    (reply) => {
      res.writeHead(reply.statusCode, reply.headers);
      res.flushHeaders();
      reply.pipe(res);
      reply.on("error", () => res.destroy());
    },
  );
  upstream.on("error", () => {
    if (res.headersSent) return res.destroy();
    res.writeHead(503, { "content-type": "text/plain; charset=utf-8", "retry-after": "10" });
    res.end("Twiggy is starting. Please try again in a moment.");
  });
  res.on("close", () => upstream.destroy()); // the visitor left, so stop the stream behind it too
  req.pipe(upstream);
}
// Listen first: hosts look for an open port while the database is still being prepared.
http.createServer(proxy).listen(PUBLIC_PORT, "0.0.0.0", () => console.log(`Twiggy listens on port ${PUBLIC_PORT}`));

const secrets = { DATABASE_URL, JWT_SECRET };
for (const args of [["-m", "alembic", "upgrade", "head"], ["-m", "scripts.seed"]]) {
  if (!(await finished(start(python, args, ".", secrets)))) {
    console.error(`Could not prepare the database: ${args.join(" ")}`);
    process.exit(1);
  }
}
const COMMERCE_API_URL = `http://127.0.0.1:${API}`;
const parts = [
  start(python, ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", String(API)], ".", secrets),
  start("node", ["dist/index.js"], "mcp-server", { COMMERCE_API_URL, MCP_HOST: "127.0.0.1", MCP_PORT: String(MCP) }),
  start("node", ["server.js"], process.env.GENIE_DIR || "genie", {
    COMMERCE_API_URL, GEMINI_API_KEY: GEMINI_API_KEY ?? "", MCP_URL: `http://127.0.0.1:${MCP}/mcp`,
    HOSTNAME: "127.0.0.1", PORT: String(WEB),
  }),
];
for (const child of parts) child.on("exit", (code) => stop(code || 1));
