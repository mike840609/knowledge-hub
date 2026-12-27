// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ImportPreview as Preview } from "@/modules/sources/application/reconcile-import-snapshot";
import { resolveImportPreviewNames } from "@/modules/sources/application/reconcile-import-snapshot";

/** What an import into a new source says before it is applied (2026-12-27-operation-gaps-design.md, part 3). */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/shell/use-workspace-authorization", () => ({
  requestWorkspaceAccessCheck: vi.fn(),
  useWorkspaceAuthorization: () => ({ access: { actions: { canImport: true } }, confirmed: true }),
}));

import { ImportPreview } from "@/components/imports/import-preview";

const documents = { added: 0, updated: 0, moved: 0, renamed: 0, archived: 0, restored: 0, unchanged: 0 };
function preview(overrides: Partial<Preview> = {}, added = 1): Preview {
  return {
    snapshotId: "snap", state: "READY", expired: false, workspaceId: "w1", workspaceName: "My Space",
    sourceId: null, sourceName: null, proposedSourceName: "Handbook", basedOnVersion: null,
    expiresAt: new Date(Date.now() + 30 * 60 * 1000), hasBlockers: false, changes: [],
    summary: {
      documents: { ...documents, added }, folders: { added: 0, archived: 0, restored: 0 },
      assets: { added: 1, updated: 0, removed: 0, unchanged: 0 }, warnings: 0, blockers: 0, affectedDocuments: added, changed: true,
    },
    ...overrides,
  };
}
let root: Root;
let host: HTMLElement;
beforeEach(() => { host = document.body.appendChild(document.createElement("div")); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
const show = (value: Preview) => act(async () => root.render(<ImportPreview workspaceId="w1" preview={value} />));
const apply = () => [...host.querySelectorAll("button")].find(item => item.textContent === "Apply changes")!;

describe("a folder with no Markdown in it", () => {
  it("is not applied into an empty source, and says why", async () => {
    await show(preview({}, 0));
    expect(apply().disabled).toBe(true);
    expect(host.textContent).toContain("This folder has no Markdown files, so there is nothing to import.");
    expect([...host.querySelectorAll("a")].find(item => item.textContent === "Choose another folder")?.getAttribute("href")).toBe("/w/w1/sources/import");
  });
  it("is not what is said of a folder whose files are blocked", async () => {
    await show(preview({ hasBlockers: true }, 0));
    expect(apply().disabled).toBe(true);
    expect(host.textContent).not.toContain("no Markdown files");
  });
  it("is applied when it has some", async () => {
    await show(preview());
    expect(apply().disabled).toBe(false);
    expect(host.textContent).not.toContain("no Markdown files");
  });
  it("can still empty a source that exists: that is what its folder now holds", async () => {
    await show(preview({ sourceId: "s1", sourceName: "Handbook", basedOnVersion: 3 }, 0));
    expect(apply().disabled).toBe(false);
  });
});

describe("a source of the same name", () => {
  const existing = { id: "s1", name: "Handbook", updatable: true };
  it("is named before a second one is made, with the way to update it instead", async () => {
    await show(preview({ sameNameSource: existing }));
    const note = host.querySelector('[aria-label="Same name"]')!;
    expect(note.textContent).toContain("You already have a source named “Handbook”.");
    expect(note.textContent).toContain("Applying this import makes a second one.");
    expect(note.querySelector("a")?.getAttribute("href")).toBe("/w/w1/sources/s1/update");
    expect(note.querySelector("a")?.textContent).toBe("Update the existing source");
    expect(apply().disabled).toBe(false);
  });
  it("offers no update for one that no folder feeds", async () => {
    await show(preview({ sameNameSource: { ...existing, updatable: false } }));
    expect(host.querySelector('[aria-label="Same name"] a')?.getAttribute("href")).toBe("/w/w1/sources/s1");
  });
  it("is not mentioned once the import was applied: it is the source just made", async () => {
    await show(preview({ state: "APPLIED", sameNameSource: existing }));
    expect(host.querySelector('[aria-label="Same name"]')).toBeNull();
  });

  const repositories = (sources: { id: string; name: string; ownership: string }[]) => ({
    workspaces: { findById: async () => ({ name: "My Space" }) },
    sources: { findById: async () => null, findByWorkspaceId: async () => sources },
  });
  it("is found by name, whatever its case and outer spaces", async () => {
    const found = await resolveImportPreviewNames(repositories([
      { id: "s0", name: "Other", ownership: "SOURCE_MANAGED" }, { id: "s1", name: "handbook ", ownership: "SOURCE_MANAGED" },
    ]) as never, preview());
    expect(found.sameNameSource).toEqual({ id: "s1", name: "handbook ", updatable: true });
  });
  it("prefers the one a folder feeds", async () => {
    const found = await resolveImportPreviewNames(repositories([
      { id: "s0", name: "Handbook", ownership: "HUB_MANAGED" }, { id: "s1", name: "Handbook", ownership: "SOURCE_MANAGED" },
    ]) as never, preview());
    expect(found.sameNameSource?.id).toBe("s1");
  });
  it("is not looked for when updating a source, and a failed lookup says nothing", async () => {
    const one = repositories([{ id: "s1", name: "Handbook", ownership: "SOURCE_MANAGED" }]);
    expect((await resolveImportPreviewNames(one as never, preview({ sourceId: "s1" }))).sameNameSource).toBeUndefined();
    const failing = { ...one, sources: { ...one.sources, findByWorkspaceId: async () => { throw new Error("down"); } } };
    expect((await resolveImportPreviewNames(failing as never, preview())).sameNameSource).toBeUndefined();
  });
});
