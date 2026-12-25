import { getConfig } from "@/server/config";
import { route } from "@/server/session";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const config = getConfig();
  // The MCP server's own health check includes the Commerce API and the database.
  const tools = await fetch(new URL("/health", config.MCP_URL), { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false);
  const ai = Boolean(config.ANTHROPIC_API_KEY);
  return Response.json({ status: tools && ai ? "ok" : "degraded", tools, ai_key: ai }, { status: tools && ai ? 200 : 503 });
});
