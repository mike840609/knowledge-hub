import { spawn } from "node:child_process";
import { createServer, type Server, type Socket } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Deploy link reindex spec §2: the repair keeps its own time limit, so a connection that never answers cannot hold
// the build. Run through npm as the build runs it, the whole chain (npm, tsx, node) must end and close its output.
let server: Server;
const sockets: Socket[] = [];
beforeAll(async () => {
  // Accepts and never says a word: the server's greeting the client waits for never comes.
  server = createServer(socket => { sockets.push(socket); });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
});
afterAll(async () => {
  for (const socket of sockets) socket.destroy();
  await new Promise<void>(resolve => server.close(() => resolve()));
});

describe("db:reindex-document-links time limit", () => {
  it.skipIf(process.platform === "win32")("stops itself at KM_REINDEX_TIMEOUT_MS while a connection hangs, and exits non-zero", async () => {
    const port = (server.address() as { port: number }).port;
    const started = Date.now();
    const child = spawn("npm", ["run", "-s", "db:reindex-document-links"], {
      env: { ...process.env, KM_DB_URL: `mysql://user:secret@127.0.0.1:${port}/hub`, KM_DB_SSL: "off", KM_DB_CONNECT_TIMEOUT_MS: "120000", KM_DB_ACQUIRE_TIMEOUT_MS: "120000", KM_REINDEX_TIMEOUT_MS: "3000" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", chunk => { stderr += String(chunk); });
    child.stdout.resume();
    // `close`, not `exit`: every process holding the output has let it go.
    const code = await new Promise<number | null>(resolve => child.on("close", resolve));
    expect(code).not.toBe(0);
    expect(stderr).toContain("stopped at the time limit (3000 ms)");
    expect(Date.now() - started).toBeLessThan(60_000);
    expect(stderr).not.toContain("secret");
  }, 90_000);
});
