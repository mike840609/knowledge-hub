import { beforeEach, expect, it, vi } from "vitest";
import { SearchTimeoutError } from "@/modules/knowledge/domain/errors";
import type { applicationServices as ApplicationServices } from "@/server/composition";
vi.mock("@/server/composition", () => ({ applicationServices: vi.fn() }));
import { applicationServices } from "@/server/composition";
import { getSearchPageModel } from "@/server/search-read";
const listDocuments = vi.fn(), search = vi.fn(), listChains = vi.fn();
const input = { q: "needle", scope: "workspace" as const, sourceId: null, includeArchived: false, page: 1 };
const emptyResult = { terms: ["needle"], hits: [], page: 1, hasNext: false, tooLong: false };
beforeEach(() => {
  vi.clearAllMocks(); listDocuments.mockResolvedValue([]); search.mockResolvedValue(emptyResult);
  listChains.mockResolvedValue(new Map());
  const workspace = { id: "ws", name: "My Space", type: "PERSONAL" };
  vi.mocked(applicationServices).mockReturnValue({
    establishTrustedCaller: async () => ({ caller: { identity: { id: "owner" } } }),
    workspaceAccess: { navigation: async () => ({ items: [workspace] }), workspaceState: async () => ({ actions: { canSearch: true } }) },
    queries: { listSources: async () => [], listDocumentSummaries: listDocuments },
    search: { search }, personalPreferences: { get: async () => ({ value: { completed: true } }) },
    unitOfWork: {
      run: async (work: (repositories: unknown) => unknown) => work({ entries: { findByDocumentIds: async () => [] } }),
      read: async (work: (repositories: unknown) => unknown) => work({
        entries: { findByDocumentIds: async () => [] }, tree: { listChainsByDocumentIds: listChains },
      }),
    },
  } as unknown as ReturnType<typeof ApplicationServices>);
});
it("detects an empty workspace before the first query without executing search", async () => {
  expect(await getSearchPageModel("ws", { ...input, q: "" })).toMatchObject({ hasDocuments: false, result: null });
  expect(search).not.toHaveBeenCalled(); expect(listDocuments).toHaveBeenCalledOnce();
});
it("uses document presence to distinguish a no-hit query from missing content", async () => {
  listDocuments.mockResolvedValue([{ documentId: "doc" }]);
  expect(await getSearchPageModel("ws", input)).toMatchObject({ hasDocuments: true });
});
it("avoids an extra document-list query for successful live search results", async () => {
  search.mockResolvedValue({ ...emptyResult, hits: [{ documentId: "doc", sourceId: "notes" }] });
  listChains.mockResolvedValue(new Map([["doc", [
    { nodeType: "DOCUMENT", status: "ACTIVE" },
    { nodeType: "FOLDER", name: "Design", status: "ACTIVE" },
    { nodeType: "FOLDER", name: "Handbook", status: "ACTIVE" },
  ]]]));
  const model = await getSearchPageModel("ws", input);
  expect(model.result?.hits[0]?.folderPath).toBe("Handbook › Design");
  expect(listChains).toHaveBeenCalledWith(["doc"], "notes");
  expect(listDocuments).not.toHaveBeenCalled();
});
it("does not inspect local content for all-workspace queries or search errors", async () => {
  await getSearchPageModel("ws", { ...input, scope: "all" });
  expect(listDocuments).not.toHaveBeenCalled();
  search.mockRejectedValueOnce(new SearchTimeoutError());
  expect(await getSearchPageModel("ws", input)).toMatchObject({ timedOut: true });
  expect(listDocuments).not.toHaveBeenCalled();
});

it("skips the source menu and the document inventory on a palette miss", async () => {
  const sources = vi.spyOn(applicationServices().queries, "listSources");
  const model = await getSearchPageModel("ws", input, "palette");
  expect(search).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
    scope: { kind: "workspace", workspaceId: "ws" }, palette: true, includeArchived: false,
  }));
  expect(sources).not.toHaveBeenCalled();
  expect(listDocuments).not.toHaveBeenCalled();
  expect(model.result?.hits).toEqual([]);
});
