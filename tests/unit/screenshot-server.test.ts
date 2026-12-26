import { createServer } from "node:http";
import { once } from "node:events";
import { expect, it } from "vitest";
import { screenshotWorkspace } from "../../scripts/screenshots/screenshot-server";

it.each([false, true])("contacts the workspace API only on the expected screenshot server (matches %s)", async matches => {
  const paths: string[] = [];
  const server = createServer((request, response) => {
    paths.push(request.url!);
    if (request.url === "/api/workspaces") response.end(JSON.stringify({ items: [{ type: "PERSONAL", id: "ws" }] }));
    else response.end(matches ? "this-run" : "another-run");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected TCP address");
    const result = screenshotWorkspace(`http://127.0.0.1:${address.port}`, "this-run", () => false);
    if (matches) await expect(result).resolves.toBe("ws");
    else await expect(result).rejects.toThrow(/another server/);
    expect(paths).toEqual(matches ? ["/ui-review-run.txt", "/api/workspaces"] : ["/ui-review-run.txt"]);
  } finally {
    server.close();
  }
});
