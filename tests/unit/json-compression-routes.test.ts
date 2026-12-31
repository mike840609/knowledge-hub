import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import config from "../../next.config";

/**
 * `next start` compresses an answer only when its type reached the response as a string, and a
 * route handler's own type reaches it as a list. `next.config.ts` therefore names, for the JSON
 * answers that can be large, the type their handlers set. What it costs to name a route that can
 * answer with anything else is a response with two types, so every name is checked here.
 * That the answers really are compressed is `tests/e2e/zz-json-compression.spec.ts`.
 */
const typed = (await config.headers!()).flatMap((rule) =>
  rule.headers.filter((header) => header.key.toLowerCase() === "content-type").map((header) => ({ source: rule.source, type: header.value })));

describe("the routes whose type next.config.ts names", () => {
  it.each([
    ["a source's tree, which every page with the sidebar reads", "/api/workspaces/:workspaceId/sources/:sourceId/tree"],
    ["the pages a link can name, which the editor reads", "/api/workspaces/:workspaceId/link-targets"],
    ["the discussions the Inbox lists", "/api/review-notifications/inbox"],
    ["a document an agent reads", "/api/agent/documents"],
  ])("are there for %s", (_, source) => {
    expect(typed).toContainEqual({ source, type: "application/json" });
  });

  it.each(typed)("$source answers with JSON and nothing else", ({ source, type }) => {
    expect(type).toBe("application/json");
    // One route each: a pattern would take in what is added under it later.
    const file = path.join("src/app", source.replace(/:(\w+)/g, "[$1]"), "route.ts");
    expect(existsSync(file), file).toBe(true);
    expect(readFileSync(file, "utf8")).not.toMatch(/new (Next)?Response\(|\.redirect\(|["'`](text|image|application)\/(?!json)/);
  });
});
