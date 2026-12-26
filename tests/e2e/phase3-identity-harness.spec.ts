import { expect, test } from "./fixtures/test";
import { phase3Origin, phase3UnconfiguredOrigin } from "./fixtures/phase3-identities";

test.describe("trusted Phase 3 HTTP identity harness", () => {
  test.skip(!process.env.KM_PHASE3_APP_ROOT, "Run npm run test:e2e to provision the isolated persona applications.");

  test("ordinary production entry cannot enable a fixture reader with environment variables", { tag: "@smoke-legacy" }, async ({ playwright }) => {
    const normal = await playwright.request.newContext({ baseURL: phase3UnconfiguredOrigin() });
    try {
      const response = await normal.get("/api/workspaces");
      expect(response.status()).toBe(503);
      expect((await response.json()).error.code).toBe("AUTH_UNAVAILABLE");
    } finally { await normal.dispose(); }
  });

  test("personal spaces are isolated across independent sessions", { tag: "@smoke-legacy" }, async ({ playwright }) => {
    const owner = await playwright.request.newContext({ baseURL: phase3Origin("owner") });
    const other = await playwright.request.newContext({ baseURL: phase3Origin("viewer") });
    try {
      const { items } = await (await owner.get("/api/workspaces")).json();
      expect(items).toHaveLength(1);
      expect(items[0].type).toBe("PERSONAL");
      const path = `/api/workspaces/${items[0].id}`;
      expect((await other.get(path)).status()).toBe(404);
      expect((await owner.patch(path, { data: { name: "New" } })).status()).toBe(405);
      for (const section of ["members", "groups", "audit", "archive", "restore"]) {
        expect((await owner.post(`${path}/${section}`)).status()).toBe(404);
      }
    } finally {
      await owner.dispose();
      await other.dispose();
    }
  });
});
