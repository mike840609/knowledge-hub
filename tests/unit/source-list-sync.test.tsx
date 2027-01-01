// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SourceList } from "@/components/sources/source-list";
import { SourceLifecycleActions } from "@/components/sources/source-lifecycle-actions";
import type { runFolderImport } from "@/components/imports/folder-import-form";
import type { SourceListItemModel } from "@/server/source-read";

const state = vi.hoisted(() => ({ canImport: true, confirmed: true, supported: true, remembered: true, handleAvailable: true, push: vi.fn(), run: vi.fn<typeof runFolderImport>(async () => "preview-1") }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search), useRouter: () => ({ push: state.push }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => vi.fn() }));
vi.mock("@/components/shell/use-workspace-authorization", () => ({ useWorkspaceAuthorization: () => ({ confirmed: state.confirmed, access: { workspace: { id: "ws", lifecycleState: "ACTIVE" }, actions: { canImport: state.canImport } } }) }));
vi.mock("@/components/imports/folder-handle-store", () => ({
  isDirectoryPickerSupported: () => state.supported,
  getRememberedFolderMeta: () => state.remembered ? {rootName:"notes",lastSyncAt:"2026-10-02T00:00:00Z"} : null,
  loadRememberedHandle: async () => state.handleAvailable ? ({handle:{},rootName:"notes"}) : null,
  collectHandleFiles: async () => [], rememberFolderHandle: async () => {},
}));
vi.mock("@/components/imports/folder-import-form", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/components/imports/folder-import-form")>()), runFolderImport: state.run }));
let root: Root; let container: HTMLDivElement;
const source = (id: string, overrides = {}): SourceListItemModel => ({ source: {id,workspaceId:"ws",name:`Source ${id}`,sourceType:"FOLDER_SYNC",ownership:"SOURCE_MANAGED",status:"ACTIVE",syncVersion:1,...overrides}, latestRun:null });
beforeEach(() => {
  window.history.replaceState(null, "", "/w/ws/sources");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  Object.assign(state,{canImport:true,confirmed:true,supported:true,remembered:true,handleAvailable:true});
  state.push.mockReset(); state.run.mockReset(); state.run.mockResolvedValue("preview-1");
  container=document.createElement("div");document.body.appendChild(container);root=createRoot(container);
});
afterEach(async () => {await act(async () => root.unmount());container.remove();vi.unstubAllGlobals();});
const limits = {maxMarkdownFileBytes: 5 * 1024 * 1024, maxAssetFileBytes:8,maxAssetTotalBytes:16};
async function render(items=[source("one"),source("two")]) {await act(async () => root.render(<SourceList workspaceId="ws" items={items} limits={limits} />));}
it("syncs only the clicked source and opens its preview without nesting the button in the detail link",async () => {
  await render();
  const button=container.querySelector<HTMLButtonElement>('button[aria-label="Check for changes: Source two"]');
  expect(button).not.toBeNull();expect(button!.closest("a")).toBeNull();
  expect(container.querySelector('a[data-list-row][href="/w/ws/sources/two"]')).not.toBeNull();
  await act(async () => button!.click());
  expect(state.run).toHaveBeenCalledTimes(1);
  expect(state.run).toHaveBeenCalledWith(expect.objectContaining({target:{kind:"existing",workspaceId:"ws",sourceId:"two",sourceName:""},limits}));
  expect(state.push).toHaveBeenCalledWith("/w/ws/sources/imports/preview-1");
});
it("groups sources by how they are managed and labels both groups", async () => {
  await render([
    source("sync", { name: "Vendor Compliance Vault" }),
    source("hub", { name: "Obsidian Wiki", sourceType: "HUB", ownership: "HUB_MANAGED" }),
    source("upload", { name: "Uploaded brief", sourceType: "FILE_UPLOAD", ownership: "HUB_MANAGED" }),
  ]);
  const headings = [...container.querySelectorAll("h2")].map((heading) => heading.textContent);
  expect(headings).toEqual(["Managed in Hub", "Synced folders"]);
  const sections = [...container.querySelectorAll("section")];
  expect(sections).toHaveLength(2);
  expect(sections[0]?.textContent).toContain("Obsidian Wiki");
  expect(sections[0]?.textContent).toContain("Uploaded brief");
  expect(sections[0]?.textContent).not.toContain("Vendor Compliance Vault");
  expect(sections[1]?.textContent).toContain("Vendor Compliance Vault");
});

it("hides the group's type label from its rows but keeps File upload", async () => {
  await render([
    source("hub", { name: "Notes", sourceType: "HUB", ownership: "HUB_MANAGED" }),
    source("upload", { name: "Uploads", sourceType: "FILE_UPLOAD", ownership: "HUB_MANAGED" }),
    source("sync", { name: "Vendor" }),
  ]);
  const row = (name: string) => [...container.querySelectorAll("a[data-list-row]")].find((link) => link.textContent?.includes(name));
  expect(row("Notes")?.textContent).not.toContain("Hub");
  expect(row("Uploads")?.textContent).toContain("File upload");
  expect(row("Vendor")?.textContent).not.toContain("Folder sync");
});

it("keeps the type label in a flat list", async () => {
  await render([source("hub", { sourceType: "HUB", ownership: "HUB_MANAGED" })]);
  expect(container.querySelector("a[data-list-row]")?.textContent).toContain("Hub");
});

it("puts the group with an attention item first when sorting by attention", async () => {
  const failed = source("sync");
  failed.latestRun = {
    id: "run",
    sourceId: "sync",
    triggeredBy: "user",
    basedOnVersion: 0,
    resultVersion: null,
    status: "FAILED",
    summary: {},
    startedAt: new Date("2026-10-02T00:00:00Z"),
    completedAt: null,
  };
  await render([source("hub", { sourceType: "HUB", ownership: "HUB_MANAGED" }), failed]);
  const headings = [...container.querySelectorAll("h2")].map((heading) => heading.textContent);
  expect(headings).toEqual(["Synced folders", "Managed in Hub"]);
});

it("does not label a list with only one kind of source", async () => {
  await render([source("one")]);
  expect(container.querySelector("h2")).toBeNull();
  expect(container.querySelectorAll("section")).toHaveLength(0);

  await render([source("hub", { sourceType: "HUB", ownership: "HUB_MANAGED" })]);
  expect(container.querySelector("h2")).toBeNull();
  expect(container.querySelectorAll("section")).toHaveLength(0);
});

it("keeps the chosen order inside each group", async () => {
  await render([
    source("hub-z", { name: "Zeta notes", sourceType: "HUB", ownership: "HUB_MANAGED" }),
    source("hub-a", { name: "Alpha notes", sourceType: "HUB", ownership: "HUB_MANAGED" }),
    source("sync-z", { name: "Zulu folder" }),
    source("sync-a", { name: "Alpha folder" }),
  ]);
  const sections = [...container.querySelectorAll("section")];
  const names = (section: Element | undefined) => [...(section?.querySelectorAll("a[data-list-row] > span:first-child") ?? [])].map((span) => span.textContent);
  expect(names(sections[0])).toEqual(["Alpha notes", "Zeta notes"]);
  expect(names(sections[1])).toEqual(["Alpha folder", "Zulu folder"]);
});

it("hides both group labels when a filter leaves one group", async () => {
  const failed = source("sync");
  failed.latestRun = {
    id: "run",
    sourceId: "sync",
    triggeredBy: "user",
    basedOnVersion: 0,
    resultVersion: null,
    status: "FAILED",
    summary: {},
    startedAt: new Date("2026-10-02T00:00:00Z"),
    completedAt: null,
  };
  await render([failed, source("hub", { sourceType: "HUB", ownership: "HUB_MANAGED" })]);
  expect(container.querySelectorAll("h2")).toHaveLength(2);

  const attention = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
    .find((input) => input.parentElement?.textContent?.includes("Needs attention"));
  expect(attention).not.toBeUndefined();
  await act(async () => attention!.click());

  expect(container.querySelectorAll("h2")).toHaveLength(0);
  expect(container.textContent).toContain("Source sync");
  expect(container.textContent).not.toContain("Source hub");
});

it("moves row focus across source groups", async () => {
  await render([
    source("hub", { sourceType: "HUB", ownership: "HUB_MANAGED" }),
    source("sync"),
  ]);
  const rows = [...container.querySelectorAll<HTMLAnchorElement>("a[data-list-row]")];
  expect(rows).toHaveLength(2);
  await act(async () => rows[0]!.focus());
  const arrow = new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true });
  await act(async () => rows[0]!.dispatchEvent(arrow));
  expect(arrow.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(rows[1]);
});

it("hides the result count when every source is visible", async () => {
  await render();
  expect(container.querySelector('p[role="status"]')).toBeNull();
});

it("shows the result count when a filter hides sources", async () => {
  await render([source("one")]);
  const attention = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
    .find((input) => input.parentElement?.textContent?.includes("Needs attention"));
  await act(async () => attention!.click());
  expect(container.querySelector('p[role="status"]')?.textContent).toContain("0 of 1 source");
});

it("counts what needs attention in the filter's name, and says no zero", async () => {
  await render([source("one")]);
  const toggle = () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.parentElement!;
  expect(toggle().textContent).toBe("Needs attention");
  await render([source("one"), { ...source("two"), pendingPreviewId: "preview" }]);
  expect(toggle().textContent).toBe("Needs attention 1");
});

it("keeps the order and Show archived in the Display menu, which says when it was changed", async () => {
  await render([source("one"), source("old", { status: "ARCHIVED" })]);
  const display = () => [...container.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.startsWith("Display"))!;
  expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(1);
  expect(container.textContent).not.toContain("Source old");
  expect(display().textContent).toBe("Display");
  await act(async () => display().click());
  expect([...document.querySelectorAll('[role="menuitemradio"]')].map((row) => [row.textContent, row.getAttribute("aria-checked")]))
    .toEqual([["Attention first", "true"], ["Name", "false"], ["Last successful sync", "false"]]);
  await act(async () => document.querySelector<HTMLElement>('[role="menuitemcheckbox"]')!.click());
  expect(container.textContent).toContain("Source old");
  expect(display().textContent).toBe("Display, changed");
});

it.each([{sourceType:"HUB",ownership:"HUB_MANAGED"},{sourceType:"FILE_UPLOAD"},{status:"ARCHIVED"},{ownership:"HUB_MANAGED"}])("does not offer folder sync for ineligible source %j",async overrides => {
  await render([source("one",overrides)]);expect(container.querySelector('button[aria-label^="Check for changes:"]')).toBeNull();
});
it.each(["canImport","confirmed","supported","remembered"] as const)("keeps sync hidden when %s is false",async key => {
  state[key]=false;await render();expect(container.querySelector('button[aria-label^="Check for changes:"]')).toBeNull();
  if (key === "canImport" || key === "confirmed") expect(container.querySelector('a[aria-label^="Update from folder"]')).toBeNull();
});
it("disables a running source and keeps row keyboard navigation out of the secondary action",async () => {
  let resolve!: (snapshot:string)=>void;state.run.mockImplementationOnce(() => new Promise<string>(r => {resolve=r;}));
  await render();const button=container.querySelector<HTMLButtonElement>('button[aria-label="Check for changes: Source one"]');expect(button).not.toBeNull();
  const arrow=new KeyboardEvent("keydown",{key:"ArrowDown",bubbles:true,cancelable:true});await act(async () => {button!.focus();button!.dispatchEvent(arrow);});expect(arrow.defaultPrevented).toBe(false);expect(document.activeElement).toBe(button);
  await act(async () => button!.click());expect(button!.disabled).toBe(true);expect(container.querySelector('li [role="status"]')).not.toBeNull();
  await act(async () => button!.click());expect(state.run).toHaveBeenCalledTimes(1);
  await act(async () => resolve("preview-1"));
});

it.each(["supported","remembered"] as const)("offers folder selection in the row when %s is unavailable",async key => {
  state[key]=false;await render([source("one")]);
  const link=container.querySelector<HTMLAnchorElement>('a[aria-label="Update from folder: Source one"]');
  expect(link).not.toBeNull();expect(link!.getAttribute("href")).toBe("/w/ws/sources/one/update");
  expect(link!.hasAttribute("data-list-row")).toBe(false);
});
it("offers just one action when the folder is remembered",async () => {
  await render([source("one")]);expect(container.querySelector('button[aria-label="Check for changes: Source one"]')).not.toBeNull();
  expect(container.querySelector('a[aria-label="Update from folder: Source one"]')).toBeNull();
});

it("puts sync before the detail link in keyboard order", async () => {
  await render([source("one")]);
  const controls = [...container.querySelectorAll("li button, li a")];
  expect(controls[0]?.getAttribute("aria-label")).toBe("Check for changes: Source one");
  expect(controls[1]?.getAttribute("href")).toBe("/w/ws/sources/one");
});

it("explains source sync and the preview/apply step on focus", async () => {
  await render([source("one")]);
  await act(async () => container.querySelector<HTMLButtonElement>("li button")!.focus());
  expect(document.body.textContent).toContain("Check for changes");
  expect(document.body.textContent).toContain("preview changes before Apply");
});
it("explains folder selection separately on focus", async () => {
  state.remembered=false; await render([source("one")]);
  await act(async () => container.querySelector<HTMLAnchorElement>('a[aria-label^="Update from folder"]')!.focus());
  expect(document.body.textContent).toContain("Choose a folder to sync");
  expect(document.body.textContent).toContain("preview changes before Apply");
});
it("omits irrelevant sync status for a Hub source", async () => {
  await render([source("hub",{sourceType:"HUB",ownership:"HUB_MANAGED"})]);
  expect(container.textContent).not.toContain("Never synced");
});
it("shows last successful apply even when the latest attempt failed", async () => {
  const item=source("one");
  const run={id:"applied",sourceId:"one",triggeredBy:"user",basedOnVersion:0,resultVersion:1,status:"APPLIED" as const,summary:{},startedAt:new Date("2026-10-02T00:00:00Z"),completedAt:new Date("2026-10-02T01:00:00Z")};
  await render([{...item,latestRun:{...run,id:"failed",status:"FAILED",resultVersion:null,startedAt:new Date("2026-10-03T00:00:00Z")},latestSuccessfulRun:run}]);
  expect(container.textContent).toContain("Failed");
  expect(container.textContent).toContain("Last synced");
  expect(container.querySelector('time')?.getAttribute('datetime')).toBe("2026-10-02T01:00:00.000Z");
});
it("offers a source-scoped retry after a failed sync", async () => {
  state.run.mockRejectedValueOnce(new Error("Upload failed"));await render([source("one")]);
  await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label^="Check for changes"]')!.click());
  expect(container.querySelector('li [role="status"]')?.textContent).toContain("Upload failed");
  const retry=container.querySelector<HTMLButtonElement>('button[aria-label="Retry sync: Source one"]');
  expect(retry).not.toBeNull();await act(async () => retry!.click());
  expect(state.push).toHaveBeenCalledWith("/w/ws/sources/imports/preview-1");
});
it("offers folder reselection instead of retry when the saved folder is unavailable", async () => {
  state.handleAvailable=false;await render([source("one")]);
  await act(async () => container.querySelector<HTMLButtonElement>("li button")!.click());
  expect(container.querySelector('a[aria-label="Choose folder to sync: Source one"]')?.getAttribute("href")).toBe("/w/ws/sources/one/update");
  expect(container.querySelector('button[aria-label^="Retry sync"]')).toBeNull();
});

it("shows scanning, upload counts, preview preparation, and the required Apply step", async () => {
  let resolve!: (snapshot:string)=>void;
  state.run.mockImplementationOnce(() => new Promise<string>(r=>{resolve=r;}));
  await render([source("one")]);
  await act(async () => container.querySelector<HTMLButtonElement>("li button")!.click());
  const progress=state.run.mock.calls[0][0].onProgress;
  expect(container.querySelector('li [role="status"]')?.textContent).toContain("Apply is required");
  await act(async () => progress({kind:"UPLOADING",uploaded:2,total:5}));
  expect(container.querySelector('li [role="status"]')?.textContent).toContain("2/5");
  await act(async () => progress({kind:"FINALIZING",files:6000,startedAt:Date.now()}));
  expect(container.querySelector('li [role="status"]')?.textContent).toContain("Analyzing 6,000 Markdown files and building the preview");
  await act(async () => resolve("preview-1"));
  expect(container.querySelector('li [role="status"]')?.textContent).toContain("select Apply");
});

async function sourceMenu(id: string) {
  const link = container.querySelector<HTMLAnchorElement>(`a[data-list-row][href="/w/ws/sources/${id}"]`)!;
  await act(async () => { link.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 })); });
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
}

it("checks only the remembered folder on the row whose context menu is used", async () => {
  await render();
  const menu = await sourceMenu("two");
  const check = menu.find(item => item.textContent === "Check for changes");
  expect(check).toBeDefined();
  await act(async () => check!.click());
  expect(state.run).toHaveBeenCalledTimes(1);
  expect(state.run).toHaveBeenCalledWith(expect.objectContaining({ target: expect.objectContaining({ sourceId: "two" }), limits }));
  expect(state.push).toHaveBeenCalledWith("/w/ws/sources/imports/preview-1");
});

it.each(["canImport", "confirmed"] as const)("limits the menu to the source address when %s is false", async gate => {
  state[gate] = false;
  await render();
  const menu = await sourceMenu("one");
  expect(menu.map(item => item.textContent)).toEqual(["Open in new tab", "Copy source link"]);
  expect(state.run).not.toHaveBeenCalled();
});

it("discards the old archive confirmation if source management access changes", async () => {
  await render();
  const menu = await sourceMenu("one");
  await act(async () => menu.find(item => item.textContent === "Archive source")!.click());
  expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
  state.canImport = false;
  await render();
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  state.canImport = true;
  await render();
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
});

it("never turns an open archive confirmation into a restore after a refresh", async () => {
  const show = (status: "ACTIVE" | "ARCHIVED") => act(async () => root.render(
    <SourceLifecycleActions workspaceId="ws" sourceId="one" sourceName="Source one" status={status} />
  ));
  await show("ACTIVE");
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Source actions"]')!.click());
  await act(async () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent === "Archive source")!.click());
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain("Archive Source one?");
  await show("ARCHIVED");
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  await show("ACTIVE");
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
});
