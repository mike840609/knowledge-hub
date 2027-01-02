// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { clearAccountStorage } from "@/components/shell/deleted-session";

const spies = vi.hoisted(() => ({ clear: vi.fn(), forget: vi.fn() }));
vi.mock("@/components/knowledge/diagram-cache", () => ({ clearDiagramCache: spies.clear }));
vi.mock("@/components/imports/folder-handle-store", () => ({ forgetAccountFolders: spies.forget }));

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

it("removes the account's drafts, searches, saved locations and handles without wiping another account", async () => {
  const keys = [
    "kh:templates:u:ws", "kh:searches:u:ws", "kh:move:u:ws:src", "kh:reading:u:id", "kh:caret:u:id",
    "kh:draft:edit:u:id", "kh:draft:new:u:ws", "kh:draft:new:u:ws:title", "kh:tree-expanded:ws",
    "kh:persistent:/api/workspaces/ws/personal:draft:new", "kh:tree-collapsed:ws:src", "kh:tree-filter:ws",
    "kh:tree-filter-open:ws", "kh:document-shortcuts:ws", "kh:favorites-migrated:ws", "km:import-exclusions:ws:src",
  ];
  const keep = ["kh:theme", "kh:review-draft:user:other:new:link", "kh:review-draft:reply:id", "kh:templates:uu:ws", "kh:draft:new:uu:wss", "kh:tree-filter:wss",
    "kh:persistent:/api/workspaces/wss/personal:draft:new", "km:import-exclusions:wss:src", "external"];
  for (const store of [localStorage, sessionStorage]) {
    for (const key of [...keys, ...keep]) store.setItem(key, "sensitive");
  }
  sessionStorage.setItem("kh:review-draft:user:u:new:link:anchor", "excerpt");
  sessionStorage.setItem("kh:review-draft:user:u:reply:id:mentions", "people");
  await clearAccountStorage("u", "ws", { sourceIds: ["src"], snapshotIds: ["snp"] });
  for (const store of [localStorage, sessionStorage]) expect(Object.keys(store).sort()).toEqual(keep.sort());
  expect(spies.forget).toHaveBeenCalledExactlyOnceWith(["src"], ["snp"]);
  expect(spies.clear).toHaveBeenCalledOnce();
});

it("still forgets the account's other data if a browser blocks storage access", async () => {
  sessionStorage.setItem("kh:draft:new:u:ws", "discarded");
  vi.spyOn(window, "localStorage", "get").mockImplementation(() => { throw new Error("denied"); });
  await clearAccountStorage("u", "ws", { sourceIds: ["src"], snapshotIds: [] });
  expect(sessionStorage.length).toBe(0);
  expect(spies.forget).toHaveBeenCalledWith(["src"], []);
  expect(spies.clear).toHaveBeenCalledOnce();
});
