import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import SourceKnowledgePage from "@/app/w/[workspaceId]/knowledge/[sourceId]/page";

const state = vi.hoisted(() => ({ source: {} as Record<string, unknown>, canWrite: true }));
vi.mock("next/navigation", () => ({ notFound: vi.fn(), redirect: vi.fn(), useRouter: () => ({ refresh: () => {} }), usePathname: () => "/" }));
vi.mock("@/server/knowledge-read", () => ({
  getKnowledgeExplorerModel: async () => ({ source: state.source, tree: [] }),
  getWorkspaceShellModel: async () => ({ access: { actions: { canWrite: state.canWrite } } }),
}));

async function page(source: Record<string, unknown>, canWrite = true) {
  Object.assign(state, { source: { id: "s", status: "ACTIVE", sourceType: "HUB", ...source }, canWrite });
  return renderToStaticMarkup(await SourceKnowledgePage({ params: Promise.resolve({ workspaceId: "ws", sourceId: "s" }) }));
}

it("names the empty source, and offers a document where one would be made", async () => {
  const notes = await page({ name: "My notes", sourceRole: "NOTES" });
  expect(notes).toMatch(/<h1[^>]*>My notes<\/h1>/);
  expect(notes).toContain("Create document</a>");
  expect(notes).toContain("Go to Sources</a>");
});

it("does not offer or ask for a document it would put elsewhere, or that the reader may not make", async () => {
  for (const html of [
    await page({ name: "Agent Documents", sourceRole: "AGENT_DOCUMENTS" }),
    await page({ name: "Handbook", sourceType: "FOLDER_SYNC", sourceRole: null }),
    await page({ name: "Notes", sourceRole: "NOTES" }, false),
    await page({ name: "Notes", sourceRole: "NOTES", status: "ARCHIVED" }),
  ]) {
    expect(html).not.toMatch(/create a document/i);
    expect(html).not.toContain("Create document");
    expect(html).toContain("Go to Sources</a>");
  }
});
