import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/server/source-read", () => ({ getSourceListModel: async () => ({ workspace: { type: "PERSONAL" }, items: [] }) }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("notFound"); } }));
vi.mock("@/components/shell/use-workspace-authorization", () => ({ useWorkspaceAuthorization: () => ({ confirmed: true, access: { workspace: { id: "ws" }, actions: { canImport: true } } }) }));

import SourceHealthOverview from "@/app/w/[workspaceId]/sources/health/page";

it("leads an empty Source health page with the import that fills it", async () => {
  const html = renderToStaticMarkup(await SourceHealthOverview({ params: Promise.resolve({ workspaceId: "ws" }) }));
  expect(html).toMatch(/<h2[^>]*>No synced folders yet<\/h2>/);
  expect(html).toContain('href="/w/ws/sources/import"');
});
