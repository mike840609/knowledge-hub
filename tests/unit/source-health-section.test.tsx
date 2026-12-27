import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { SourceHealthPage } from "@/modules/sources/application/get-source-health";
import type { SourceDetailModel } from "@/server/source-read";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {}, refresh() {}, replace() {} }), usePathname: () => "/w/ws/sources/s1", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/sources/source-share-action", () => ({ SourceShareAction: () => null, SourceSharedMarker: () => null }));
vi.mock("@/components/sources/source-lifecycle-actions", () => ({ SourceLifecycleActions: () => null }));
vi.mock("@/components/sources/source-sync-actions", () => ({ SourceSyncActions: () => null }));
vi.mock("@/components/sources/remembered-folder-row", () => ({ RememberedFolderRow: () => null }));
const read = vi.hoisted(() => ({ detail: vi.fn(), health: vi.fn() }));
vi.mock("@/server/source-read", () => ({ getSourceDetailModel: read.detail }));
vi.mock("@/server/source-health", () => ({ getSourceHealth: read.health }));
vi.mock("@/server/import-config", () => ({ importRuntimeConfig: () => ({ limits: {} }) }));
import WorkspaceSourceDetailPage from "@/app/w/[workspaceId]/sources/[sourceId]/page";
import { SourceHealth } from "@/components/sources/source-health";
import { SourceDetail } from "@/components/sources/source-detail";

const model: SourceHealthPage = { sourceName: "Docs", workspaceId: "ws", sourceId: "s1", indexIncomplete: false, legacyWarnings: 0, diagnostics: [], nextCursor: null };
const first = "/w/ws/sources/s1#source-health";

it("says there is nothing to fix, with no way on", () => {
  const html = renderToStaticMarkup(<SourceHealth model={model} />);
  expect(html).toContain("No link issues or recorded import warnings.");
  expect(html).not.toContain("<a");
});

it("leads on and back within the Source's page", () => {
  const html = renderToStaticMarkup(<SourceHealth model={{ ...model, nextCursor: "link:d:00000001" }} firstHref={first} />);
  expect(html).toContain('href="/w/ws/sources/s1?after=link%3Ad%3A00000001#source-health"');
  expect(html).toContain(`href="${first}"`);
});

it("says a check failed instead of reporting no issues, and leads out of an unreadable place", () => {
  expect(renderToStaticMarkup(<SourceHealth model={null} />)).toContain("Reload the page to try again.");
  const html = renderToStaticMarkup(<SourceHealth model={null} firstHref={first} />);
  expect(html).toContain('role="alert"');
  expect(html).toContain(`href="${first}"`);
  expect(html).not.toContain("No link issues");
});

it("is a section of the Source's page only when it is given", () => {
  const detail = { workspace: { id: "ws", name: "My Space" }, actions: { canImport: false }, runs: [], runActors: {}, source: { id: "s1", workspaceId: "ws", name: "Docs", sourceType: "FOLDER_SYNC", ownership: "SOURCE_MANAGED", status: "ACTIVE", syncVersion: 1 } } as unknown as SourceDetailModel;
  const html = renderToStaticMarkup(<SourceDetail model={detail} health={<p>checked</p>} />);
  expect(html.indexOf("Overview")).toBeLessThan(html.indexOf('id="source-health"'));
  expect(html.indexOf('id="source-health"')).toBeLessThan(html.indexOf("Import history"));
  expect(html).not.toContain("/health");
  expect(renderToStaticMarkup(<SourceDetail model={detail} health={null} />)).not.toContain("source-health");
});

it("is offered by the page for an active Source only: an archived one is not checked", async () => {
  const open = async (status: "ACTIVE" | "ARCHIVED") => {
    read.detail.mockResolvedValue({ workspace: { id: "ws", name: "My Space" }, actions: { canImport: false }, runs: [], runActors: {}, source: { id: "s1", workspaceId: "ws", name: "Docs", sourceType: "FOLDER_SYNC", ownership: "SOURCE_MANAGED", status, syncVersion: 1 } });
    return renderToStaticMarkup(await WorkspaceSourceDetailPage({ params: Promise.resolve({ workspaceId: "ws", sourceId: "s1" }), searchParams: Promise.resolve({}) }));
  };
  // The page is sent with the section waiting, not held back by the check.
  read.health.mockReturnValue(new Promise(() => {}));
  const active = await open("ACTIVE");
  expect(active).toContain('id="source-health"');
  expect(active).toContain("Checking links and import warnings…");
  read.health.mockClear();
  const archived = await open("ARCHIVED");
  expect(archived).toContain("Import history");
  expect(archived).not.toContain("source-health");
  expect(read.health).not.toHaveBeenCalled();
});
