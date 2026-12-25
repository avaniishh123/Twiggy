import type { McpServer, ToolAnnotations } from "@modelcontextprotocol/server";
import type { z } from "zod";
import { CommerceClient } from "../commerceClient.js";
import type { Config } from "../config.js";
import { invalidToken, toErrorResult, TwiggyError } from "../errors.js";
import type { Logger } from "../logger.js";

export interface ToolContext {
  config: Config;
  log: Logger;
}

interface ToolDefinition<In extends z.ZodObject, Out extends z.ZodObject> {
  name: string;
  title: string;
  description: string;
  input: In;
  output: Out;
  annotations: ToolAnnotations;
  /** `api` already acts as the signed-in user. No tool takes a user id. */
  run: (args: z.output<In>, api: CommerceClient) => Promise<z.input<Out>>;
}

/** The one place that connects a tool to the user's token, to error results and to the log. */
export function defineTool<In extends z.ZodObject, Out extends z.ZodObject>(
  server: McpServer,
  { config, log }: ToolContext,
  tool: ToolDefinition<In, Out>,
): void {
  server.registerTool(
    tool.name,
    {
      title: tool.title,
      description: tool.description,
      inputSchema: tool.input as z.ZodObject,
      outputSchema: tool.output as z.ZodObject,
      annotations: { openWorldHint: false, ...tool.annotations },
    },
    async (args, ctx) => {
      const started = performance.now();
      const done = (outcome: string) =>
        log.info("tool_call", { tool: tool.name, outcome, ms: Math.round(performance.now() - started) });
      try {
        // The token of this very request, not the one the session was opened with.
        const token = ctx.http?.authInfo?.token;
        if (!token) throw invalidToken();
        const api = new CommerceClient(config.commerceApiUrl, token, config.commerceApiTimeoutMs);
        const result = tool.output.parse(await tool.run(args as z.output<In>, api));
        done("ok");
        return {
          structuredContent: result,
          content: [{ type: "text", text: JSON.stringify(result) }],
        };
      } catch (error) {
        if (error instanceof TwiggyError) {
          done(error.code);
          return toErrorResult(error);
        }
        done("INTERNAL_ERROR");
        log.error("tool_crashed", { tool: tool.name, reason: error instanceof Error ? error.name : "unknown" });
        return toErrorResult(new TwiggyError("INTERNAL_ERROR", "Something went wrong on our side", null, 500));
      }
    },
  );
}
