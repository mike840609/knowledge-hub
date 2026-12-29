import { expect, it, vi } from "vitest";
import { MariaDbPersonalStore } from "@/infrastructure/database/mariadb/repositories/personal-items";

it("asks the database for favorite rows only", async () => {
  const query = vi.fn<(sql: string, params: unknown[]) => Promise<Record<string, unknown>[]>>(async () => []);
  const store = new MariaDbPersonalStore({ query } as never);
  await store.listFavorites("user", "workspace");
  const sql = query.mock.calls[0][0];
  expect(sql).toContain("item_key LIKE 'favorite:%'");
  expect(sql).not.toContain("draft:");
});

it("retrieves only the requested keys in one statement, including cleared values", async () => {
  const query = vi.fn().mockResolvedValue([{ item_key: "prefs:onboarding", payload: null, version: 4, updated_at: new Date(0) }]);
  const store = new MariaDbPersonalStore({ query } as never);
  const keys = ["prefs:freshness", "prefs:onboarding"];
  expect(await store.getMany("me", "mine", keys)).toEqual([
    { key: keys[1], value: null, version: 4, updatedAt: new Date(0).toISOString() },
  ]);
  expect(query).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("item_key IN (?,?)"), ["me", "mine", ...keys]);
  expect(query.mock.calls[0][0]).not.toContain("payload IS NOT NULL");
  expect(await store.getMany("me", "mine", [])).toEqual([]);
  expect(query).toHaveBeenCalledOnce();
});
