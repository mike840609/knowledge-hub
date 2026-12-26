import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProfilePage, ProfileSyncItem } from "@/modules/personal/domain/personal-profile";

/**
 * 2026-12-24-page-merges-design.md §2: Sources' `sync` filter shows the rows Insights counted, read through the same
 * service, every page of them; a refusal or an unknown filter shows no filter at all.
 */
const service = vi.hoisted(() => ({ pages: [] as ProfilePage<ProfileSyncItem>[], calls: [] as { filter: string; after?: string }[], refuse: false }));
vi.mock("@/server/personal-profile", () => ({
  personalProfileRequest: async <T,>(read: (services: unknown, caller: unknown) => Promise<T>) => {
    if (service.refuse) return null;
    return read({ personalProfile: { syncItems: async (_caller: unknown, _ws: string, input: { filter: string; after?: string }) => {
      service.calls.push(input);
      return service.pages.shift() ?? { items: [], total: 0, nextCursor: null };
    } } }, { identity: { id: "u" } });
  },
}));
import { isSyncFilter, sourceSyncFilter, SYNC_FILTER_LABELS } from "@/server/source-sync-filter";

const row = (id: string, over: Partial<ProfileSyncItem> = {}): ProfileSyncItem => ({ id, sourceId: id, name: `Folder ${id}`, previewId: null, lastSyncedAt: null, ...over });
beforeEach(() => { service.pages = []; service.calls = []; service.refuse = false; });

describe("the sync filter's rows", () => {
  it("are the service's rows for that filter, across every page", async () => {
    service.pages = [
      { items: [row("a"), row("b")], total: 3, nextCursor: "b" },
      { items: [row("c")], total: 3, nextCursor: null },
    ];
    const view = await sourceSyncFilter("ws", "failed");
    expect(view).toEqual({ filter: "failed", label: "Last sync failed", sourceIds: ["a", "b", "c"], newFolders: [] });
    expect(service.calls).toEqual([{ filter: "failed", after: undefined }, { filter: "failed", after: "b" }]);
  });

  it("keep a preview for a folder with no Source yet apart, by its preview", async () => {
    service.pages = [{ items: [row("p1", { sourceId: "s1", previewId: "p1" }), row("p2", { sourceId: null, previewId: "p2", name: "New notes" })], total: 2, nextCursor: null }];
    const view = await sourceSyncFilter("ws", "pending");
    expect(view?.sourceIds).toEqual(["s1"]);
    expect(view?.newFolders).toEqual([{ previewId: "p2", name: "New notes" }]);
  });

  it("count a Source once however many of its previews await Apply, as Sources lists it once", async () => {
    service.pages = [
      { items: [row("p1", { sourceId: "s1", previewId: "p1" }), row("p2", { sourceId: "s1", previewId: "p2" })], total: 3, nextCursor: "p2" },
      { items: [row("p3", { sourceId: "s1", previewId: "p3" })], total: 3, nextCursor: null },
    ];
    const view = await sourceSyncFilter("ws", "pending");
    expect(view?.sourceIds).toEqual(["s1"]);
    expect(view?.newFolders).toEqual([]);
    expect(view?.pendingBySource).toEqual({ s1: "p3" });
  });

  it("are no filter at all when the service refuses the caller", async () => {
    service.refuse = true;
    expect(await sourceSyncFilter("ws", "folders")).toBeNull();
  });

  it("are no filter at all for an unknown, missing or repeated value, and the service is never asked", async () => {
    for (const value of [undefined, "", "archived", ["failed", "pending"]]) expect(await sourceSyncFilter("ws", value)).toBeNull();
    expect(service.calls).toEqual([]);
  });

  it("stop after a bounded number of pages if a cursor never ends", async () => {
    service.pages = Array.from({ length: 500 }, (_, i) => ({ items: [row(`r${i}`)], total: 500, nextCursor: `r${i}` }));
    const view = await sourceSyncFilter("ws", "folders");
    expect(view!.sourceIds).toHaveLength(200);
    expect(view?.truncated).toBe(true);
    expect(service.calls).toHaveLength(200);
  });
});

describe("the filter's names", () => {
  it("are the four Insights used, and nothing else is a filter", () => {
    expect(SYNC_FILTER_LABELS).toEqual({ folders: "Synced folders", successful: "Last sync successful", failed: "Last sync failed", pending: "Awaiting Apply" });
    expect(["folders", "successful", "failed", "pending"].every(isSyncFilter)).toBe(true);
    expect(["", "all", "FAILED", 1, null].some(isSyncFilter)).toBe(false);
  });
});
