import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  interface ProvidedContext {
    apiUrl: string;
    databaseUrl: string;
  }
}

const root = fileURLToPath(new URL("../..", import.meta.url));

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

function python(): string {
  const venv = ["Scripts/python.exe", "bin/python"].map((p) => `${root}.venv/${p}`);
  return process.env.TWIGGY_PYTHON ?? venv.find(existsSync) ?? "python";
}

/** Starts the real Commerce API on the test database. Nothing in these tests is mocked. */
export default async function setup(project: TestProject) {
  const envFile = existsSync(`${root}.env`) ? parseEnv(readFileSync(`${root}.env`, "utf8")) : {};
  const databaseUrl = process.env.TEST_DATABASE_URL ?? envFile.TEST_DATABASE_URL;
  if (!databaseUrl?.endsWith("_test")) throw new Error("TEST_DATABASE_URL must name a database ending in _test");

  const port = await freePort();
  const api = spawn(python(), ["-m", "scripts.test_api", String(port)], {
    cwd: root,
    env: { ...process.env, TEST_DATABASE_URL: databaseUrl },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let output = "";
  api.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));

  const apiUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 50_000;
  while (!(await fetch(`${apiUrl}/health`).then((r) => r.ok, () => false))) {
    if (api.exitCode !== null || Date.now() > deadline) {
      api.kill();
      throw new Error(`The Commerce API did not start:\n${output}`);
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  project.provide("apiUrl", apiUrl);
  project.provide("databaseUrl", databaseUrl.replace("postgresql+psycopg", "postgresql"));
  return () => void api.kill();
}
