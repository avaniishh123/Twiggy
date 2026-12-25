import {
  hostHeaderValidation,
  originValidation,
  toNodeHandler,
  toWebRequest,
} from "@modelcontextprotocol/node";
import {
  type AuthInfo,
  createMcpHandler,
  isLegacyRequest,
  legacyStatelessFallback,
} from "@modelcontextprotocol/server";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { CommerceClient } from "./commerceClient.js";
import type { Config } from "./config.js";
import { invalidToken, TwiggyError } from "./errors.js";
import type { Logger } from "./logger.js";
import { buildServer } from "./server.js";
import { SessionStore } from "./sessions.js";

type AuthedRequest = Request & { auth: AuthInfo };

export interface TwiggyMcpApp {
  app: express.Express;
  sessions: SessionStore;
  close: () => Promise<void>;
}

export function createApp(config: Config, log: Logger): TwiggyMcpApp {
  const build = () => buildServer({ config, log });
  const onerror = (error: Error) => log.warn("mcp_transport", { reason: error.message });

  const sessions = new SessionStore(build, log, config.sessionIdleMs, config.maxSessions);
  const modern = createMcpHandler(build, { legacy: "reject", onerror });
  const serveModern = toNodeHandler(modern);
  const serveStateless = toNodeHandler({ fetch: legacyStatelessFallback(build, onerror) });

  const app = express();
  app.disable("x-powered-by");
  // Stops a web page from reaching a local server through a DNS trick. Both answer 403 themselves.
  const validateHost = hostHeaderValidation(config.allowedHosts);
  const validateOrigin = originValidation(config.allowedOrigins);
  app.use((req, res, next) => {
    if (validateHost(req, res) && validateOrigin(req, res)) next();
    else log.warn("host_or_origin_refused", { path: req.path });
  });
  // The origin was checked just above, so it can be reflected.
  app.use(cors({ origin: true, exposedHeaders: ["Mcp-Session-Id", "WWW-Authenticate"] }));
  app.use(express.json({ limit: "256kb" }));

  app.get("/health", async (_req, res) => {
    const reply = await fetch(`${config.commerceApiUrl}/health`, {
      signal: AbortSignal.timeout(config.commerceApiTimeoutMs),
    }).catch(() => undefined);
    res.status(reply?.ok ? 200 : 503).json({ status: reply?.ok ? "ok" : "commerce_api_unreachable" });
  });

  // The Commerce API owns this endpoint. It is passed on here so that a test client needs one address.
  app.post("/api/eval/token", async (req, res) => {
    const reply = await fetch(`${config.commerceApiUrl}/api/eval/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(req.body ?? null),
      signal: AbortSignal.timeout(config.commerceApiTimeoutMs),
    }).catch(() => undefined);
    if (!reply) throw new TwiggyError("COMMERCE_API_UNAVAILABLE", "Twiggy is not reachable", null, 503);
    res.status(reply.status).type("application/json").send(await reply.text());
  });

  app.all("/mcp", authenticate(config), async (request, res) => {
    const req = request as AuthedRequest;
    if (!(await isLegacyRequest(await toWebRequest(req, req.body), req.body))) {
      return serveModern(req, res, req.body);
    }
    const userId = req.auth.clientId;
    const sessionId = req.header("mcp-session-id");
    if (sessionId) {
      const transport = sessions.find(sessionId, userId);
      if (!transport) return sendRpcError(res, 404, -32001, "Session not found", "SESSION_NOT_FOUND");
      return transport.handleRequest(req, res, req.body);
    }
    if (isInitialize(req.body)) {
      return (await sessions.open(userId)).handleRequest(req, res, req.body);
    }
    // A single call without a session, for clients that never send `initialize`.
    return serveStateless(req, res, req.body);
  });

  app.use((_req, res) => sendError(res, new TwiggyError("NOT_FOUND", "No such endpoint", null, 404)));
  app.use((error: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(error);
    const failure = toTwiggyError(error);
    if (failure.status >= 500) log.error("request_failed", { path: req.path, code: failure.code });
    if (req.path === "/mcp") sendRpcError(res, failure.status, -32000, failure.message, failure.code);
    else sendError(res, failure);
  });

  return {
    app,
    sessions,
    close: async () => {
      await Promise.all([sessions.closeAll(), modern.close()]);
    },
  };
}

/** Checks the token with the Commerce API on every request, so a deleted user is out at once. */
function authenticate(config: Config) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const token = /^Bearer ([^\s]+)$/i.exec(req.header("authorization") ?? "")?.[1];
    if (!token) throw invalidToken();
    const api = new CommerceClient(config.commerceApiUrl, token, config.commerceApiTimeoutMs);
    (req as AuthedRequest).auth = { token, clientId: await api.userId(), scopes: [] };
    next();
  };
}

function isInitialize(body: unknown): boolean {
  const messages: unknown[] = Array.isArray(body) ? body : [body];
  return messages.some(
    (m) => typeof m === "object" && m !== null && "method" in m && m.method === "initialize",
  );
}

function toTwiggyError(error: unknown): TwiggyError {
  if (error instanceof TwiggyError) return error;
  // express.json() reports bad or oversized bodies as errors that carry an HTTP status.
  const status = typeof error === "object" && error !== null && "status" in error ? error.status : 500;
  if (typeof status === "number" && status >= 400 && status < 500) {
    return new TwiggyError("INVALID_REQUEST_BODY", "The request body could not be read", null, status);
  }
  return new TwiggyError("INTERNAL_ERROR", "Something went wrong on our side", null, 500);
}

function sendError(res: Response, { status, code, message, details }: TwiggyError): void {
  res.status(status).json({ error: { code, message, details } });
}

function sendRpcError(res: Response, status: number, rpcCode: number, message: string, code: string): void {
  if (status === 401) res.setHeader("WWW-Authenticate", 'Bearer realm="twiggy", error="invalid_token"');
  res.status(status).json({ jsonrpc: "2.0", id: null, error: { code: rpcCode, message, data: { code } } });
}
