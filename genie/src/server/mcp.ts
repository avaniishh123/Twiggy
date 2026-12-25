import "server-only";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { z } from "zod";
import { getConfig } from "./config";
import { GenieError } from "./errors";

const Refusal = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.string(), z.unknown()).nullable(),
    next_step: z.string().nullable(),
  }),
});
export type ToolRefusal = z.infer<typeof Refusal>["error"];
export type McpResult = { ok: true; data: unknown } | { ok: false; error: ToolRefusal };
export type McpTool = Awaited<ReturnType<Client["listTools"]>>["tools"][number];

/** One user's connection to the Twiggy MCP server. The bearer token is the only identity it gets. */
export class TwiggyMcp {
  private constructor(private readonly client: Client) {}

  static async open(token: string): Promise<TwiggyMcp> {
    const client = new Client({ name: "genie", version: "0.3.0" }, { versionNegotiation: { mode: "auto" } });
    try {
      await client.connect(
        new StreamableHTTPClientTransport(new URL(getConfig().MCP_URL), {
          requestInit: { headers: { authorization: `Bearer ${token}` } },
        }),
      );
    } catch {
      await client.close().catch(() => undefined);
      throw new GenieError("TOOLS_UNAVAILABLE", "Genie can't reach Twiggy's ordering tools right now. Please try again in a moment.", 503);
    }
    return new TwiggyMcp(client);
  }

  async tools(): Promise<McpTool[]> {
    return (await this.client.listTools()).tools;
  }

  /** Never throws. The MCP server checks the input, the client checks the output against its schema. */
  async call(name: string, args: Record<string, unknown>): Promise<McpResult> {
    try {
      const result = await this.client.callTool({ name, arguments: args }, { timeout: 20_000 });
      if (!result.isError) return { ok: true, data: result.structuredContent };
      const text = result.content.find((c) => c.type === "text")?.text ?? "";
      const refusal = Refusal.safeParse(parseJson(text));
      if (refusal.success) return { ok: false, error: refusal.data.error };
      return { ok: false, error: { code: "INVALID_TOOL_INPUT", message: text.slice(0, 500), details: null, next_step: null } };
    } catch {
      const message = name === "place_order" || name === "cancel_order"
        ? "Twiggy did not answer, so it is not known whether this went through."
        : "This tool did not answer.";
      return { ok: false, error: { code: "TOOL_UNAVAILABLE", message, details: null, next_step: null } };
    }
  }

  async close(): Promise<void> {
    await this.client.close().catch(() => undefined);
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
