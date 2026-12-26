// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AttentionList } from "@/components/knowledge/home-attention";
import { FreshnessSettings } from "@/components/knowledge/freshness-settings";
import { SourceList } from "@/components/sources/source-list";
import { knowledgeFreshness, type FreshnessThreshold } from "@/modules/personal/application/knowledge-freshness";
import type { SourceListItemModel } from "@/server/source-read";
import type { SourceSyncFilterView } from "@/server/source-sync-filter";

/** 2026-12-26-one-attention-rule-design.md: Home's number and Sources' Needs attention are one rule. */
const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search), useRouter: () => ({ push: () => {}, refresh }) }));
vi.mock("@/components/shell/use-workspace-authorization", () => ({ useWorkspaceAuthorization: () => ({ confirmed: true, access: { workspace: { id: "ws", lifecycleState: "ACTIVE" }, actions: { canImport: true } } }) }));
vi.mock("@/components/imports/folder-handle-store", () => ({
  isDirectoryPickerSupported: () => false, getRememberedFolderMeta: () => null, loadRememberedHandle: async () => null,
  collectHandleFiles: async () => [], rememberFolderHandle: async () => {},
}));

// The setting's own list opens on pointer events jsdom does not have; a native one asks for the same change.
vi.mock("@/components/ui/select-menu", () => ({ SelectMenu: ({ value, disabled, onValueChange, options, "aria-label": label }: { disabled?: boolean; value: number; onValueChange: (value: number) => void; options: { value: number; label: string }[]; "aria-label": string }) => (
  <select aria-label={label} value={value} disabled={disabled} onChange={(event) => onValueChange(Number(event.target.value))}>{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
) }));

const NOW = "2026-12-26T00:00:00Z";
const daysAgo = (days: number) => new Date(new Date(NOW).getTime() - days * 86400000);
const run = (id: string, status: "APPLIED" | "FAILED", days: number) => ({ id: `run-${id}`, sourceId: id, triggeredBy: "u", basedOnVersion: 0, resultVersion: 1, status, summary: {}, startedAt: daysAgo(days), completedAt: daysAgo(days) });
const item = (id: string, over: Partial<SourceListItemModel> = {}, source = {}): SourceListItemModel => ({
  source: { id, workspaceId: "ws", name: id, sourceType: "FOLDER_SYNC", ownership: "SOURCE_MANAGED", status: "ACTIVE", syncVersion: 1, ...source } as SourceListItemModel["source"],
  latestRun: run(id, "APPLIED", 1), latestSuccessfulRun: run(id, "APPLIED", 1), ...over,
});
const old = (id: string, days = 20) => item(id, { latestRun: run(id, "APPLIED", days), latestSuccessfulRun: run(id, "APPLIED", days) });
/** Named so that the order by name is not the order by urgency. */
const ITEMS = [
  old("a-old"),
  item("b-never", { latestRun: null, latestSuccessfulRun: null }),
  item("c-pending", { pendingPreviewId: "p1" }),
  item("d-failed", { latestRun: run("d-failed", "FAILED", 1) }),
  item("e-fresh"),
  item("f-notes", { latestRun: null, latestSuccessfulRun: null }, { sourceType: "HUB", ownership: "HUB_MANAGED" }),
  item("g-archived", { latestRun: null, latestSuccessfulRun: null }, { status: "ARCHIVED" }),
];

let root: Root; let container: HTMLDivElement;
beforeEach(() => {
  refresh.mockClear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  window.history.replaceState(null, "", "/w/ws/sources");
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
const freshness = (thresholdDays: FreshnessThreshold = 14) => ({ preference: { thresholdDays, version: 3 }, now: NOW });
async function render(items = ITEMS, options: { freshness?: ReturnType<typeof freshness> | null; syncFilter?: SourceSyncFilterView } = {}) {
  await act(async () => root.render(<SourceList workspaceId="ws" items={items} freshness={options.freshness === undefined ? freshness() : options.freshness} syncFilter={options.syncFilter} />));
}
const rows = () => [...container.querySelectorAll<HTMLAnchorElement>("a[data-list-row]")].map((a) => a.getAttribute("href")!.split("/").pop());
const row = (id: string) => container.querySelector(`a[data-list-row][href$="/${id}"]`)!;
const chooseMonth = async () => {
  const select = container.querySelector<HTMLSelectElement>('[aria-label="Freshness threshold"]')!;
  await act(async () => { select.value = "30"; select.dispatchEvent(new Event("change", { bubbles: true })); });
};
const toggle = () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;

describe("Needs attention in My Space", () => {
  it("lists exactly what Home counts, and opens on it from Home's link", async () => {
    const reminders = knowledgeFreshness(ITEMS, 14, new Date(NOW));
    const home = document.createElement("div");
    home.innerHTML = renderToStaticMarkup(<AttentionList workspaceId="ws" reminders={reminders} />);
    expect(home.textContent).toContain("4 sources need attention");
    const link = [...home.querySelectorAll("a")].find((a) => a.textContent?.includes("need attention"))!;
    window.history.replaceState(null, "", link.getAttribute("href")!);

    await render();
    expect(toggle().checked).toBe(true);
    expect(toggle().parentElement!.textContent).toBe("Needs attention 4");
    expect([...rows()].sort()).toEqual(reminders.map((reminder) => reminder.sourceId).sort());
    expect(container.querySelector('p[role="status"]')?.textContent).toBe("4 of 7 sources · failed, awaiting Apply, never imported or due for an update");
  });

  it("puts the most pressing first: failed, awaiting Apply, never imported, old", async () => {
    window.history.replaceState(null, "", "/w/ws/sources?attention=1");
    await render();
    expect(rows()).toEqual(["d-failed", "c-pending", "b-never", "a-old"]);
  });

  it("says on the row why it is listed, instead of Synced", async () => {
    await render();
    expect(row("a-old").textContent).toContain("Check for folder updates");
    expect(row("a-old").textContent).not.toContain("Synced");
    expect(row("e-fresh").textContent).toContain("Synced");
    expect(row("d-failed").textContent).toContain("Failed");
    expect(row("b-never").textContent).toContain("Never synced");
  });

  it("does not flag a folder exactly at the threshold", async () => {
    await render([old("edge", 14)]);
    expect(toggle().parentElement!.textContent).toBe("Needs attention");
  });
});

describe("the filter's address", () => {
  it("follows the toggle, and keeps the other parameters", async () => {
    window.history.replaceState(null, "", "/w/ws/sources?sync=folders");
    await render();
    await act(async () => toggle().click());
    expect(window.location.search).toBe("?sync=folders&attention=1");
    await act(async () => toggle().click());
    expect(window.location.search).toBe("?sync=folders");
    expect(rows()).toContain("e-fresh");
  });

  it("is cleared by Show all sources", async () => {
    window.history.replaceState(null, "", "/w/ws/sources?attention=1");
    await render([item("e-fresh")]);
    expect(rows()).toEqual([]);
    await act(async () => [...container.querySelectorAll("button")].find((button) => button.textContent === "Show all sources")!.click());
    expect(window.location.search).toBe("");
    expect(rows()).toEqual(["e-fresh"]);
  });

  it("is taken up when a link changes it on the open page", async () => {
    window.history.replaceState(null, "", "/w/ws/sources?attention=1");
    await render();
    window.history.replaceState(null, "", "/w/ws/sources");
    await render();
    expect(toggle().checked).toBe(false);
  });

  it("uses the same short address from Home and when removing an Insights filter in personal mode", () => {
    const workspaceId = "0199f100-0000-7000-8000-000000000001";
    const syncFilter: SourceSyncFilterView = { filter: "folders", label: "Synced folders", sourceIds: ["a-old"], newFolders: [] };
    window.history.replaceState(null, "", "/sources?sync=folders&attention=1");
    document.documentElement.dataset.workspaceUrls = "personal";
    try {
      const reminders = knowledgeFreshness(ITEMS, 14, new Date(NOW));
      const home = renderToStaticMarkup(<AttentionList workspaceId={workspaceId} reminders={reminders} />);
      const list = renderToStaticMarkup(<SourceList workspaceId={workspaceId} items={ITEMS} freshness={freshness()} syncFilter={syncFilter} />);
      expect(home).toContain('href="/sources?attention=1"');
      expect(list).toContain('href="/sources?attention=1"');
    } finally {
      delete document.documentElement.dataset.workspaceUrls;
    }
  });

  it("survives removing an Insights filter", async () => {
    const syncFilter: SourceSyncFilterView = { filter: "folders", label: "Synced folders", sourceIds: ["a-old"], newFolders: [] };
    const chip = () => container.querySelector('a[aria-label^="Remove filter"]')!.getAttribute("href");
    await render(ITEMS, { syncFilter });
    expect(chip()).toBe("/w/ws/sources");
    await act(async () => toggle().click());
    expect(chip()).toBe("/w/ws/sources?attention=1");
  });
});

describe("the threshold setting", () => {
  it("shows, collapsed, only while the filter is on", async () => {
    await render();
    expect(container.querySelector('[aria-label="Knowledge freshness"]')).toBeNull();
    await act(async () => toggle().click());
    expect(container.querySelector('[aria-label="Knowledge freshness"] details')?.hasAttribute("open")).toBe(false);
  });

  it("applies a saved threshold to the list at once, and sends the version it read", async () => {
    window.history.replaceState(null, "", "/w/ws/sources?attention=1");
    const request = vi.fn(async (url: string, init: RequestInit) => { void url; void init; return new Response(JSON.stringify({ version: 4 })); });
    vi.stubGlobal("fetch", request);
    await render();
    await chooseMonth();
    const [, init] = request.mock.calls.find(([url]) => url === "/api/workspaces/ws/personal/freshness")!;
    expect(JSON.parse(init.body as string)).toEqual({ value: { thresholdDays: 30 }, version: 3 });
    expect(rows()).not.toContain("a-old");
    // Back would otherwise show Sources and Home as they were counted before the change.
    expect(refresh).toHaveBeenCalledTimes(1);
    // A newer answer from the server (another tab's change) wins over what was saved here.
    await act(async () => root.render(<SourceList workspaceId="ws" items={ITEMS} freshness={{ preference: { thresholdDays: 7, version: 5 }, now: NOW }} />));
    expect(rows()).toContain("a-old");
  });

  it("says it is saving, and takes no other choice, until the refresh has landed", async () => {
    window.history.replaceState(null, "", "/w/ws/sources?attention=1");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ version: 4 }))));
    let land = () => {};
    refresh.mockImplementationOnce(() => new Promise<void>((resolve) => { land = resolve; }));
    await render();
    await chooseMonth();
    const select = () => container.querySelector<HTMLSelectElement>('[aria-label="Freshness threshold"]')!;
    expect(container.textContent).toContain("Saving reminder preference…");
    expect(select().disabled).toBe(true);
    await act(async () => land());
    expect(container.textContent).not.toContain("Saving reminder preference…");
    expect(select().disabled).toBe(false);
  });

  it("keeps the list and says so when saving fails", async () => {
    window.history.replaceState(null, "", "/w/ws/sources?attention=1");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { message: "Changed elsewhere." } }), { status: 409 })));
    await render();
    await chooseMonth();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Changed elsewhere.");
    expect(rows()).toContain("a-old");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("is absent without an active synced folder", () => {
    const html = (items: SourceListItemModel[]) => renderToStaticMarkup(<FreshnessSettings workspaceId="ws" items={items} preference={{ thresholdDays: 14, version: 0 }} onChange={() => {}} />);
    expect(html([])).toBe("");
    expect(html([ITEMS[5]!, ITEMS[6]!])).toBe("");
    expect(html([ITEMS[4]!])).toContain("Freshness reminder settings");
  });
});

it("in a team, only a failed or waiting run needs attention, and there is no threshold", async () => {
  window.history.replaceState(null, "", "/w/ws/sources?attention=1");
  const archivedFailed = item("h-archived-failed", { latestRun: run("h-archived-failed", "FAILED", 1) }, { status: "ARCHIVED" });
  await render([...ITEMS, archivedFailed], { freshness: null });
  expect(toggle().parentElement!.textContent).toBe("Needs attention 2");
  expect(rows()).toEqual(["d-failed", "c-pending"]);
  expect(container.querySelector('p[role="status"]')?.textContent).toContain("failed sync or awaiting Apply");
  expect(container.querySelector('[aria-label="Knowledge freshness"]')).toBeNull();
});
