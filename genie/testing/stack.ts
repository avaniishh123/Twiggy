import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { parseEnv } from "node:util";

const genie = path.resolve(import.meta.dirname, "..");
const root = path.resolve(genie, "..");

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer().once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
}

/**
 * The real Commerce API on the test database, the real MCP server and the production build of Genie.
 * The test database is emptied, and its restaurants are open at any hour.
 */
export class Stack {
  apiUrl = "";
  mcpUrl = "";
  databaseUrl = "";
  private readonly running: ChildProcess[] = [];

  async start(): Promise<this> {
    const envFile = existsSync(`${root}/.env`) ? parseEnv(readFileSync(`${root}/.env`, "utf8")) : {};
    const url = process.env.GENIE_TEST_DATABASE_URL ?? envFile.TEST_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
    if (!url?.endsWith("_test")) throw new Error("TEST_DATABASE_URL must name a database ending in _test");
    this.databaseUrl = url.replace("postgresql+psycopg", "postgresql");
    if (!existsSync(`${root}/mcp-server/dist/index.js`)) throw new Error('Run "npm run build" in mcp-server first');
    const venv = ["Scripts/python.exe", "bin/python"].map((p) => path.join(root, ".venv", p)).find(existsSync);
    const [apiPort, mcpPort] = await Promise.all([freePort(), freePort()]);
    this.apiUrl = `http://127.0.0.1:${apiPort}`;
    this.mcpUrl = `http://127.0.0.1:${mcpPort}/mcp`;
    await Promise.all([
      this.run(process.env.TWIGGY_PYTHON ?? venv ?? "python", ["-m", "scripts.test_api", String(apiPort)], root, { TEST_DATABASE_URL: url }, `${this.apiUrl}/health`),
      this.run(process.execPath, ["dist/index.js"], `${root}/mcp-server`, { MCP_PORT: String(mcpPort), MCP_HOST: "127.0.0.1", COMMERCE_API_URL: this.apiUrl }, `http://127.0.0.1:${mcpPort}/health`),
    ]);
    return this;
  }

  /** Can be called more than once, for servers with different settings. */
  async genie(env: Record<string, string>): Promise<string> {
    if (!existsSync(`${genie}/.next/BUILD_ID`)) throw new Error('Run "npm run build" in genie first');
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    await this.run(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port), "-H", "127.0.0.1"], genie,
      { COMMERCE_API_URL: this.apiUrl, MCP_URL: this.mcpUrl, NODE_ENV: "production", ...env }, `${url}/login`);
    return url;
  }

  private async run(command: string, args: string[], cwd: string, env: Record<string, string>, ready: string): Promise<void> {
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    this.running.push(child);
    let output = "";
    const keep = (chunk: Buffer) => { output = (output + chunk.toString()).slice(-4000); };
    child.stdout!.on("data", keep);
    child.stderr!.on("data", keep);
    const deadline = Date.now() + 60_000;
    while (!(await fetch(ready).then((r) => r.ok, () => false))) {
      if (child.exitCode !== null || Date.now() > deadline) {
        this.stop();
        throw new Error(`${path.basename(command)} ${args[0]} did not start:\n${output}`);
      }
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  stop(): void {
    for (const child of this.running) child.kill();
  }
}
