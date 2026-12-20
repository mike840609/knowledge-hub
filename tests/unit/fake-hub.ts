import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Socket } from "node:net";

export type Reply = { status: number; body?: unknown; raw?: string; location?: string } | "timeout";
export type Received = { method: string | undefined; url: URL; token: string | undefined; body: Buffer };

/** A stand-in Linkwell: answers reads from a queue and records every request. */
export class FakeHub {
  private server!: Server;
  private sockets = new Set<Socket>();
  replies: Reply[] = [];
  received: Received[] = [];
  tokenHeader = "x-linkwell-export-token";
  url = "";

  async start() {
    this.server = createServer((request, response) => void this.handle(request, response));
    this.server.on("connection", (socket) => { this.sockets.add(socket); socket.on("close", () => this.sockets.delete(socket)); });
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    const address = this.server.address();
    this.url = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  }

  async stop() {
    for (const socket of this.sockets) socket.destroy();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private async handle(request: IncomingMessage, response: ServerResponse) {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks);
    this.received.push({
      method: request.method,
      url: new URL(request.url ?? "/", "http://hub.invalid"),
      token: request.headers[this.tokenHeader] as string | undefined,
      body,
    });
    const reply = this.replies.shift() ?? { status: 500, raw: "unexpected request" };
    if (reply === "timeout") return;
    response.writeHead(reply.status, {
      "content-type": reply.raw === undefined ? "application/json" : "text/html",
      ...(reply.location ? { location: reply.location } : {}),
    });
    response.end(reply.raw ?? JSON.stringify(reply.body ?? {}));
  }
}
