// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SourceList } from "@/components/sources/source-list";
import type { SourceListItemModel } from "@/server/source-read";
import type { SourceSyncFilterView } from "@/server/source-sync-filter";

/**
 * 2026-12-24-page-merges-design.md §2: a sync filter from Insights limits Sources to the rows its service named, says
 * so in a removable button, lists new-folder previews first, and leaves the toggle and Display working on top.
 */
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search), useRouter: () => ({ push: () => {} }) }));
vi.mock("@/components/shell/use-workspace-authorization", () => ({ useWorkspaceAuthorization: () => ({ confirmed: true, access: { workspace: { id: "ws", lifecycleState: "ACTIVE" }, actions: { canImport: true } } }) }));
vi.mock("@/components/imports/folder-handle-store", () => ({
  isDirectoryPickerSupported: () => false, getRememberedFolderMeta: () => null, loadRememberedHandle: async () => null,
  collectHandleFiles: async () => [], rememberFolderHandle: async () => {},
}));

let root: Root; let container: HTMLDivElement;
const source = (id: string, overrides: Partial<SourceListItemModel> = {}): SourceListItemModel => ({
  source: { id, workspaceId: "ws", name: `Source ${id}`, sourceType: "FOLDER_SYNC", ownership: "SOURCE_MANAGED", status: "ACTIVE", syncVersion: 1 } as SourceListItemModel["source"],
  latestRun: null, ...overrides,
});
const filter = (over: Partial<SourceSyncFilterView> = {}): SourceSyncFilterView => ({ filter: "failed", label: "Last sync failed", sourceIds: ["two"], newFolders: [], ...over });
const rows = () => [...container.querySelectorAll<HTMLAnchorElement>("a[data-list-row]")].map(a => a.getAttribute("href"));
const chip = () => container.querySelector<HTMLAnchorElement>('a[aria-label^="Remove filter"]');

beforeEach(() => {
  window.history.replaceState(null, "", "/w/ws/sources");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
async function render(items: SourceListItemModel[], syncFilter: SourceSyncFilterView | null) {
  await act(async () => root.render(<SourceList workspaceId="ws" items={items} syncFilter={syncFilter} />));
}

describe("a sync filter on Sources", () => {
  it("shows only the rows its service named", async () => {
    await render([source("one"), source("two"), source("three")], filter({ sourceIds: ["two", "three"] }));
    expect(rows()).toEqual(["/w/ws/sources/three", "/w/ws/sources/two"]);
    expect(container.textContent).toContain("2 of 3 sources");
  });

  it("names itself and its count in a button that removes it", async () => {
    await render([source("one"), source("two")], filter());
    expect(chip()?.getAttribute("href")).toBe("/w/ws/sources");
    // The count is in the name too, so what it says is what a screen reader hears (WCAG 2.5.3).
    expect(chip()?.getAttribute("aria-label")).toBe("Remove filter: Last sync failed (1)");
    expect(chip()?.textContent).toBe("Last sync failed · 1");
  });

  it("lists previews for folders with no Source yet first, linking to each preview, and counts them", async () => {
    await render([source("one"), source("two")], filter({ filter: "pending", label: "Awaiting Apply", sourceIds: ["two"], newFolders: [{ previewId: "p9", name: "Research notes" }] }));
    expect(rows()).toEqual(["/w/ws/sources/imports/p9", "/w/ws/sources/two"]);
    const newRow = container.querySelector('ul[aria-label="New folders awaiting Apply"] a')!;
    expect(newRow.textContent).toContain("Research notes");
    expect(newRow.querySelector('[data-status-kind="pending"]')?.textContent).toBe("New folder");
    expect(newRow.textContent).toContain("Review preview");
    expect(chip()?.textContent).toBe("Awaiting Apply · 2");
    expect(container.querySelector('[role="status"]')?.textContent).toBe("1 of 2 sources · 1 new folder");
  });

  it("draws a new folder as a folder to add, with its status under the name at phone width, as a Source row does", async () => {
    await render([], filter({ filter: "pending", label: "Awaiting Apply", sourceIds: [], newFolders: [{ previewId: "p1", name: "A folder whose name is long enough to need the whole row on a phone" }] }));
    const row = container.querySelector('ul[aria-label="New folders awaiting Apply"] li')!;
    expect(row.querySelector("svg.lucide-folder-plus")).not.toBeNull();
    expect(row.querySelector("svg.lucide-database")).toBeNull();
    const status = row.querySelector('[data-status-kind="pending"]')!.parentElement!;
    expect(status.className.split(" ")).toEqual(expect.arrayContaining(["order-last", "w-full", "sm:order-none", "sm:w-auto"]));
  });

  it("counts new folders beside the sources in its count line, in the plural when there are several", async () => {
    await render([source("one")], filter({ filter: "pending", label: "Awaiting Apply", sourceIds: [], newFolders: [{ previewId: "p1", name: "A" }, { previewId: "p2", name: "B" }] }));
    expect(container.querySelector('[role="status"]')?.textContent).toBe("0 of 1 source · 2 new folders");
  });

  it("shows a new-folder preview even before any Source exists, instead of the empty state", async () => {
    await render([], filter({ filter: "pending", label: "Awaiting Apply", sourceIds: [], newFolders: [{ previewId: "p1", name: "First folder" }] }));
    expect(rows()).toEqual(["/w/ws/sources/imports/p1"]);
    expect(container.textContent).not.toContain("No sources yet");
    // No "0 of 0 sources": with no Source there are only new folders to count.
    expect(container.querySelector('[role="status"]')?.textContent).toBe("1 new folder");
  });

  it("says what Insights said when nothing matches", async () => {
    await render([source("one")], filter({ sourceIds: [] }));
    expect(rows()).toEqual([]);
    expect(container.textContent).toContain("No active folders have a failed latest sync attempt.");
  });

  it("lets Needs attention narrow it further", async () => {
    await render([source("one"), source("two", { pendingPreviewId: "pp" }), source("three")], filter({ filter: "folders", label: "Synced folders", sourceIds: ["one", "two", "three"] }));
    const toggle = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(async () => toggle.click());
    expect(rows()).toEqual(["/w/ws/sources/two"]);
    expect(container.querySelector('[role="status"]')?.textContent).toBe("1 of 3 sources · failed sync or awaiting Apply");
  });

  it("puts Needs attention beside the sources it narrows, before the new folders", async () => {
    await render([source("one"), source("two", { pendingPreviewId: "pp" })], filter({ filter: "pending", label: "Awaiting Apply", sourceIds: ["one", "two"], newFolders: [{ previewId: "p1", name: "A" }] }));
    await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    expect(container.querySelector('[role="status"]')?.textContent).toBe("1 of 2 sources · failed sync or awaiting Apply · 1 new folder");
  });

  it("is absent without one: every source, and no button", async () => {
    await render([source("one"), source("two")], null);
    expect(rows()).toEqual(["/w/ws/sources/one", "/w/ws/sources/two"]);
    expect(chip()).toBeNull();
  });
});

it("links to the eligible preview passed by the filtered page", async () => {
  await render([source("two", { pendingPreviewId: "eligible" })],
    filter({ filter: "pending", pendingBySource: { two: "eligible" } }));
  expect(container.querySelector('a[href="/w/ws/sources/imports/eligible"]')).not.toBeNull();
  expect(container.querySelector('a[href="/w/ws/sources/imports/blocked"]')).toBeNull();
});

it("counts only visible sources that Needs attention would keep", async () => {
  await render([source("one", { pendingPreviewId: "pending" }), source("two")], filter());
  expect(container.querySelector("label")?.textContent?.trim()).toBe("Needs attention");
});
