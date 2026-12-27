import { beforeEach, expect, it, vi } from "vitest";

/** Where the page of a source sends the reader (operation gaps design, part 4). */
const mocks = vi.hoisted(() => ({ model: vi.fn(), redirect: vi.fn((href: string) => { throw new Error(href); }) }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/server/knowledge-read", () => ({ getKnowledgeExplorerModel: mocks.model }));
import SourceKnowledgePage from "@/app/w/[workspaceId]/knowledge/[sourceId]/page";

const page = (id: string, position: number, status = "ACTIVE") => ({ type: "document", id: `node-${id}`, parentId: null, documentId: id, label: id, currentRevisionId: "r", position, status });
const tree = [page("first", 0), page("gone", 1, "ARCHIVED"), page("next", 2)];
beforeEach(() => {
  mocks.model.mockReset().mockImplementation(async (_workspace: string, _source: string, { includeArchived }: { includeArchived: boolean }) => ({ source: { sourceType: "HUB" }, tree: includeArchived ? tree : tree.filter(item => item.status === "ACTIVE") }));
});
const landing = (query: { near?: string; includeArchived?: string }) =>
  SourceKnowledgePage({ params: Promise.resolve({ workspaceId: "w1", sourceId: "s1" }), searchParams: Promise.resolve(query) }).then(() => "stayed", (error: Error) => error.message);

it("opens the page beside the one just archived, the first one for anything else", async () => {
  expect(await landing({ near: "gone" })).toBe("/w/w1/knowledge/s1/next");
  expect(await landing({ near: "gone", includeArchived: "true" })).toBe("/w/w1/knowledge/s1/next?includeArchived=true");
  expect(await landing({ near: "not-here" })).toBe("/w/w1/knowledge/s1/first");
  expect(await landing({})).toBe("/w/w1/knowledge/s1/first");
});

it("asks for the archived ones only when there is one to stand beside", async () => {
  await landing({});
  expect(mocks.model.mock.calls.map(call => call[2].includeArchived)).toEqual([false]);
});
