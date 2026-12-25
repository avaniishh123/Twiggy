import { randomUUID } from "node:crypto";
import { NodeStreamableHTTPServerTransport } from "@modelcontextprotocol/node";
import type { McpServer } from "@modelcontextprotocol/server";
import type { Logger } from "./logger.js";

interface Session {
  transport: NodeStreamableHTTPServerTransport;
  userId: string;
  lastUsed: number;
}

/** Open sessions of clients that use the 2025 protocol. Newer clients have no sessions. */
export class SessionStore {
  private readonly sessions = new Map<string, Session>();
  private readonly sweeper: NodeJS.Timeout;

  constructor(
    private readonly buildServer: () => McpServer,
    private readonly log: Logger,
    private readonly idleMs: number,
    private readonly maxSessions: number,
  ) {
    this.sweeper = setInterval(() => this.closeIdle(), Math.min(idleMs, 60_000));
    this.sweeper.unref();
  }

  get size(): number {
    return this.sessions.size;
  }

  /** A session belongs to the user who opened it. For anyone else it does not exist. */
  find(sessionId: string, userId: string): NodeStreamableHTTPServerTransport | undefined {
    const session = this.sessions.get(sessionId);
    if (session?.userId !== userId) return undefined;
    session.lastUsed = Date.now();
    return session.transport;
  }

  async open(userId: string): Promise<NodeStreamableHTTPServerTransport> {
    if (this.sessions.size >= this.maxSessions) this.closeOldest();
    const transport = new NodeStreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      enableJsonResponse: true,
      onsessioninitialized: (id) => {
        this.sessions.set(id, { transport, userId, lastUsed: Date.now() });
        this.log.info("session_opened", { open: this.sessions.size });
      },
    });
    const server = this.buildServer();
    await server.connect(transport);
    // Set after connect, which installs its own handler that must still run.
    const closed = transport.onclose;
    transport.onclose = () => {
      if (transport.sessionId) this.sessions.delete(transport.sessionId);
      closed?.();
    };
    return transport;
  }

  closeIdle(now = Date.now()): void {
    for (const session of this.sessions.values()) {
      if (now - session.lastUsed >= this.idleMs) void session.transport.close();
    }
  }

  private closeOldest(): void {
    const all = [...this.sessions.values()];
    const oldest = all.reduce((a, b) => (b.lastUsed < a.lastUsed ? b : a));
    void oldest.transport.close();
  }

  async closeAll(): Promise<void> {
    clearInterval(this.sweeper);
    await Promise.all([...this.sessions.values()].map((s) => s.transport.close()));
  }
}
