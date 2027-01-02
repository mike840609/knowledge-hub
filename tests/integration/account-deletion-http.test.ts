import { randomUUID } from "node:crypto";
import type { Pool } from "mariadb";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import type { GoogleSession } from "@/infrastructure/identity/google-identity-provider";
import { hasGoogleLink, resolveGoogleIdentity } from "@/server/google-identity";
import { DELETE } from "@/app/api/account/route";

// Only Auth.js's cookie reader is replaced. Use the real provider, request bootstrap and deletion transaction.
let pool: Pool;
let unit: MariaDbUnitOfWork;
let session: GoogleSession | null;
vi.mock("@/server/database-pool", () => ({ getDatabasePool: () => pool, closeDatabasePool: async () => {} }));
vi.mock("@/auth", () => ({ auth: async () => session, signOut: async () => { session = null; } }));

const origin = "https://hub.example.test";
const body = JSON.stringify({ confirmation: "DELETE" });
function request(userId: string, headers: Record<string, string> = {}, input = body) {
  return new Request("http://127.0.0.1:3000/api/account", {
    method: "DELETE", body: input,
    headers: { origin, "content-type": "application/json", "if-match": `"${userId}"`, ...headers },
  });
}
beforeAll(() => {
  pool = createDatabasePool(databaseConfig("test"));
  unit = new MariaDbUnitOfWork(pool);
  vi.stubEnv("AUTH_SECRET", randomUUID());
  vi.stubEnv("AUTH_GOOGLE_ID", "test");
  vi.stubEnv("AUTH_GOOGLE_SECRET", "test");
  vi.stubEnv("KM_PUBLIC_ORIGIN", origin);
});
beforeEach(() => { session = null; vi.stubEnv("KM_IDENTITY_PROVIDER", "google"); });
afterAll(async () => { vi.unstubAllEnvs(); await pool.end(); });

async function signIn() {
  const identity = await resolveGoogleIdentity({ subject: randomUUID(), name: "Robin", email: "test@example.test" }, unit);
  session = { user: { hubUserId: identity.id, empId: identity.emp_id, displayName: identity.name, orgCode: identity.org_code } };
  return identity.id;
}

it.each(["local", "company-sso"])("never accepts a self-service request under %s", async kind => {
  const id = await signIn();
  vi.stubEnv("KM_IDENTITY_PROVIDER", kind);
  expect((await DELETE(request(id))).status).toBe(404);
  expect(await hasGoogleLink(id, unit)).toBe(true);
});

it("sends mixed-provider accounts to the operator without detaching either identity", async () => {
  const id = await signIn();
  await pool.query("INSERT INTO external_identity_links (id, provider, subject_bytes, hub_user_id) VALUES (?, 'company-sso', ?, ?)",
    [randomUUID(), randomUUID(), id]);
  const result = await DELETE(request(id));
  expect(result.status).toBe(409);
  expect(await result.json()).toMatchObject({ error: { code: "ACCOUNT_REQUIRES_OPERATOR" } });
  expect(await pool.query("SELECT provider FROM external_identity_links WHERE hub_user_id=?", [id])).toHaveLength(2);
});

it("requires an authenticated same-origin browser and rejects spoofed forwarding headers", async () => {
  expect((await DELETE(request(randomUUID()))).status).toBe(401);
  const id = await signIn();
  for (const from of ["", "null", "https://other.example.test", "http://hub.example.test", "https://hub.example.test:8443"]) {
    const input = request(id, { origin: from, "sec-fetch-site": "same-origin", "x-forwarded-host": "other.example.test" });
    if (!from) input.headers.delete("origin");
    expect((await DELETE(input)).status, from).toBe(403);
  }
  expect((await DELETE(request(id, { "sec-fetch-site": "cross-site" }))).status).toBe(403);
  expect(await hasGoogleLink(id, unit)).toBe(true);
});

it("fails closed on old tabs, account selectors, missing preconditions and mistyped confirmations", async () => {
  const first = await signIn();
  const current = await signIn();
  for (const invalid of ["", "{", "null", "[]", "{}", '{"confirmation":"delete"}', '{"confirmation":" DELETE"}',
    JSON.stringify({ userId: first, confirmation: "DELETE" }), " ".repeat(513) + body]) {
    expect((await DELETE(request(current, {}, invalid))).status).toBe(400);
  }
  expect((await DELETE(request(current, { "content-type": "text/plain" }))).status).toBe(400);
  expect((await DELETE(request(current, { "if-match": "*" }))).status).toBe(400);
  expect((await DELETE(request(first))).status).toBe(409);
  expect(await hasGoogleLink(first, unit)).toBe(true);
  expect(await hasGoogleLink(current, unit)).toBe(true);
  const stale = session;
  const result = await DELETE(request(current));
  expect(result.status).toBe(200);
  expect(result.headers.get("cache-control")).toContain("no-store");
  expect(await result.json()).toEqual({ sourceIds: [], snapshotIds: [] });
  expect(await hasGoogleLink(first, unit)).toBe(true);
  expect(await hasGoogleLink(current, unit)).toBe(false);
  session = stale;
  expect((await DELETE(request(current))).status).toBe(401);
  expect(await unit.read(r => r.users.findById(current))).toBeNull();
});
