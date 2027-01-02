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

describe("what the preview puts ahead of scan details", () => {
  const scan = { paths: [], previousPaths: [], excludedCount: 0 };
  const safety = { previousDocuments: 0, incomingDocuments: 1, matchedDocuments: 0, archivedDocuments: 0, archiveRatio: 0, highRisk: false, reasons: [] };
  const path = "handbook/expenses.md";
  const conflict = {
    code: "TITLE_CONFLICT", severity: "WARNING" as const, sourcePath: path,
    message: "frontmatter.title differs from the first H1",
    details: { frontmatterTitle: "報帳規則", h1: "報帳政策（草稿）" },
  };
  const change = { kind: "DOCUMENT" as const, sourcePath: path, previousPath: null, labels: [], diagnostics: [conflict] };

  it("explains both titles before the optional scan details without losing the original diagnostic", async () => {
    const base = preview();
    await show({ ...base, summary: { ...base.summary, warnings: 1 }, safety, importScope: scan, changes: [change] });
    const warnings = host.querySelector('[aria-labelledby="import-warnings-heading"]')!;
    const details = host.querySelector('[aria-label="Folder scope"]')!.closest("details");
    expect(details?.open).toBe(false);
    expect(warnings.compareDocumentPosition(details!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect([...warnings.querySelectorAll("bdi")].map(title => title.textContent)).toEqual(["報帳規則", "報帳政策（草稿）"]);
    expect(warnings.querySelector("bdi")!.closest("details")).toBeNull();
    expect(warnings.textContent).toContain("do not block import");
    expect(warnings.querySelector("details")?.textContent).toContain(conflict.message);
    expect(warnings.querySelector("details")?.textContent).toContain("TITLE_CONFLICT");
    expect(host.textContent).toContain("No documents will be archived.");
    expect(apply().disabled).toBe(false);
  });

  it("keeps changed exclusions visible and never invites Apply over a blocker", async () => {
    const blocker = { code: "DUPLICATE_PATH", message: "Duplicate path", severity: "BLOCKING" as const, sourcePath: path };
    await show(preview({
      safety, importScope: { ...scan, paths: ["private"], previousPaths: ["old-path"] },
      summary: { ...preview().summary, warnings: 1, blockers: 1 },
      hasBlockers: true, changes: [{ ...change, diagnostics: [blocker, { ...conflict, details: undefined }] }],
    }));
    const scope = host.querySelector('[aria-label="Import scope"]')!;
    expect(scope.textContent).toContain("Exclusion rules changed");
    expect(scope.textContent).toContain("private");
    expect(scope.textContent).toContain("old-path");
    expect(scope.closest("details:not([open])")).toBeNull();
    const blockers = host.querySelector('[aria-labelledby="import-blockers-heading"]')!;
    expect(scope.compareDocumentPosition(blockers) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(blockers.closest("details")).toBeNull();
    expect(blockers.textContent).toContain("Duplicate path");
    expect(host.querySelector('[aria-labelledby="import-warnings-heading"]')?.textContent).toContain(conflict.message);
    expect(host.textContent).not.toContain("No documents will be archived.");
    expect(host.textContent).not.toContain("Apply may proceed");
    expect(apply().disabled).toBe(true);
  });

  it("separates paths containing commas and only asks for archive review when documents will be archived", async () => {
    const base = preview({ safety, importScope: { ...scan, paths: ["sales, 2026"], previousPaths: ["sales", "2026"] } });
    await show(base);
    const scope = host.querySelector('[aria-label="Import scope"]')!;
    expect(scope.querySelectorAll('[aria-label="Excluded paths"] li')).toHaveLength(1);
    expect(scope.querySelectorAll('[aria-label="Previously"] li')).toHaveLength(2);
    expect(scope.textContent).not.toContain("Review archived documents");
    await show({ ...base, summary: { ...base.summary, documents: { ...documents, archived: 1 } } });
    expect(scope.textContent).toContain("Review archived documents");
  });

  it("does not warn when the same rules have only been reordered", async () => {
    await show(preview({ safety, importScope: { ...scan, paths: ["private", "drafts"], previousPaths: ["drafts", "private"] } }));
    expect(host.textContent).not.toContain("Exclusion rules changed");
    expect(host.querySelector('[aria-label="Excluded paths"]')!.closest("details")?.open).toBe(false);
  });

  it("keeps the archive warning and confirmation outside collapsed details", async () => {
    const base = preview();
    await show({
      ...base, sourceName: "Handbook", sourceId: "s1", basedOnVersion: 4,
      safety: { ...safety, previousDocuments: 4, archivedDocuments: 4, archiveRatio: 1, highRisk: true },
      summary: { ...base.summary, documents: { ...documents, archived: 4 } },
      importScope: { ...scan, excludedCount: 2 },
    });
    const risk = host.querySelector('[aria-label="Folder scope"]')!;
    expect(risk.closest("details")).toBeNull();
    expect(risk.textContent).toContain("Archive 4 (100%)");
    expect(host.querySelector("summary")?.textContent).toContain("2 files excluded");
    expect(host.querySelector('[aria-label="Confirm source name"]')!.closest("details")).toBeNull();
    expect(host.textContent).not.toContain("No documents will be archived.");
    expect(apply().disabled).toBe(true);
  });

  it("keeps empty groups compact and names a new source once if its name is missing", async () => {
    await show(preview({ proposedSourceName: null, safety }));
    const summary = host.querySelector('[aria-labelledby="import-summary-heading"]')!;
    expect(summary.textContent?.match(/New source/g)).toHaveLength(1);
    expect(summary.textContent).toContain("1 added");
    expect(summary.textContent).not.toContain("0 added");
    expect(host.querySelector('[aria-label="Updated"] button')?.getAttribute("aria-expanded")).toBe("false");
  });

  it.each(["STALE", "APPLIED", "expired"] as const)("does not invite applying a %s preview", async state => {
    await show(preview({ safety, ...(state === "expired" ? { expired: true } : { state }) }));
    expect(apply().disabled).toBe(true);
    expect(host.textContent).not.toContain("No documents will be archived.");
  });
});
