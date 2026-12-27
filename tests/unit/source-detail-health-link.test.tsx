import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { SourceDetail } from "@/components/sources/source-detail";

vi.mock("@/components/sources/source-share-action", () => ({ SourceShareAction: () => null, SourceSharedMarker: () => null }));
vi.mock("@/components/sources/source-sync-actions", () => ({ SourceSyncActions: () => null }));
vi.mock("@/components/sources/source-lifecycle-actions", () => ({ SourceLifecycleActions: () => null }));
vi.mock("@/components/sources/remembered-folder-row", () => ({ RememberedFolderRow: () => null }));
vi.mock("@/components/sources/import-history", () => ({ ImportHistory: () => null }));

const page = (status: "ACTIVE" | "ARCHIVED") => renderToStaticMarkup(<SourceDetail model={{
  workspace: { id: "ws", name: "My Space" },
  source: { id: "src", name: "Notes", status, ownership: "HUB_MANAGED", sourceType: "MANUAL" },
  runs: [],
  actions: { canImport: false },
} as unknown as React.ComponentProps<typeof SourceDetail>["model"]} />);

it("offers the health check for an active source only: an archived one's health page is not found", () => {
  expect(page("ACTIVE")).toContain('href="/w/ws/sources/src/health"');
  expect(page("ARCHIVED")).not.toContain("/health");
});
