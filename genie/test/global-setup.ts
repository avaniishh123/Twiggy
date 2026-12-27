import type { TestProject } from "vitest/node";
import { startFakeGemini } from "../testing/fake-gemini";
import { Stack } from "../testing/stack";

declare module "vitest" {
  interface ProvidedContext {
    urls: { apiUrl: string; mcpUrl: string; genieUrl: string; fakeUrl: string; bareUrl: string; brokenUrl: string };
    databaseUrl: string;
  }
}

/** Only the language model is scripted. The API, database, MCP server and Genie are the real ones. */
export default async function setup(project: TestProject) {
  const [fake, stack] = await Promise.all([startFakeGemini(), new Stack().start()]);
  const base = {
    GEMINI_API_KEY: "test-key", GEMINI_BASE_URL: fake.url, GENIE_AI_TIMEOUT_MS: "4000", GENIE_AI_MAX_RETRIES: "2",
    GENIE_TURNS_PER_MINUTE: "10000", GENIE_EVAL_LOGIN: "true",
    WEATHER_URL: `${fake.url}/forecast`,
  };
  const [genieUrl, bareUrl, brokenUrl] = await Promise.all([
    stack.genie(base),
    stack.genie({ ...base, GEMINI_API_KEY: " ", GENIE_TURNS_PER_MINUTE: "3", GENIE_EVAL_LOGIN: "false" }),
    stack.genie({ ...base, MCP_URL: "http://127.0.0.1:9/mcp" }),
  ]);
  project.provide("urls", { apiUrl: stack.apiUrl, mcpUrl: stack.mcpUrl, genieUrl, fakeUrl: fake.url, bareUrl, brokenUrl });
  project.provide("databaseUrl", stack.databaseUrl);
  return () => { stack.stop(); fake.stop(); };
}
