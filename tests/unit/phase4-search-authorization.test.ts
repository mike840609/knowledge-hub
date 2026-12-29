import { describe, expect, it, vi } from "vitest";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import type { UserIdentity } from "@/modules/identity/domain/user-identity";
import { KnowledgeSearchService } from "@/modules/knowledge/application/knowledge-search-service";
import type { KnowledgeSearchCriteria } from "@/modules/knowledge/ports/knowledge-search-repository";
import type { KnowledgeRepositories, KnowledgeUnitOfWork } from "@/modules/knowledge/ports/unit-of-work";
import type { Workspace } from "@/modules/workspaces/domain/workspace";
import type { WorkspaceCapability } from "@/modules/workspaces/domain/workspace-capability";
import { WorkspaceQueryService } from "@/modules/workspaces/application/workspace-query-service";
import type { WorkspaceRepositories, WorkspaceUnitOfWork } from "@/modules/workspaces/ports/unit-of-work";

// Model a discover-only grant to verify that all-scope search independently checks read access.
vi.mock("@/modules/workspaces/application/workspace-authorization", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/workspaces/application/workspace-authorization")>();
  return { ...actual, evaluateWorkspaceCapabilities: vi.fn() };
});

import { evaluateWorkspaceCapabilities } from "@/modules/workspaces/application/workspace-authorization";

const caller = callerFromIdentity({
  id: "00000000-0000-0000-0000-0000000004a1", emp_id: "P4-U5", name: "U5 Caller", org_code: "HRSD",
} satisfies UserIdentity);

const READABLE_WORKSPACE_ID = "00000000-0000-0000-0000-0000000004a2";
const DISCOVER_ONLY_WORKSPACE_ID = "00000000-0000-0000-0000-0000000004a3";

function fakeWorkspace(id: string): Workspace {
  return { id, name: `WS ${id}`, createdAt: new Date(), updatedAt: new Date(), workspaceType: "PERSONAL", personalOwnerUserId: caller.identity.id, lifecycleState: "ACTIVE" };
}

function fakeWorkspaceUnitOfWork(id = READABLE_WORKSPACE_ID): WorkspaceUnitOfWork {
  const repositories = {
    users: { upsertIdentity: vi.fn(async () => {}) },
    workspaces: {
      findPersonalByOwnerUserId: vi.fn(async () => fakeWorkspace(id)),
      findById: vi.fn(async () => null),
    },
    workspaceMemberships: { find: vi.fn(async () => ({ role: "OWNER", membershipSource: "SYSTEM_PERSONAL" })) },
    auditEvents: {},
    identityLinks: {},
  } as unknown as WorkspaceRepositories;
  return { run: (work) => work(repositories), read: (work) => work(repositories) };
}

function fakeKnowledgeUnitOfWork(searchSpy: (criteria: KnowledgeSearchCriteria) => void): KnowledgeUnitOfWork {
  const repositories = {
    users: { upsertIdentity: vi.fn(async () => {}) },
    workspaceMemberships: { find: vi.fn() },
    workspaceAccess: { requireWorkspaceRead: vi.fn() },
    search: {
      search: vi.fn(async (criteria: KnowledgeSearchCriteria) => {
        searchSpy(criteria);
        return [];
      }),
    },
  } as unknown as KnowledgeRepositories;
  return { run: (work) => work(repositories), read: (work) => work(repositories) };
}

describe("KnowledgeSearchService all-scope authorization filter (U5)", () => {
  it("excludes a discover-only Workspace from the workspaceIds handed to the repository", async () => {
    vi.mocked(evaluateWorkspaceCapabilities).mockImplementation(async (_repositories, _caller, workspaceId: string) => {
      const capabilities = new Set<WorkspaceCapability>(["workspace.discover", "source.discover", "document.discover"]);
      if (workspaceId === READABLE_WORKSPACE_ID) capabilities.add("document.read");
      return capabilities;
    });

    let seenCriteria: KnowledgeSearchCriteria | undefined;
    const service = new KnowledgeSearchService(
      fakeKnowledgeUnitOfWork((criteria) => { seenCriteria = criteria; }),
      new WorkspaceQueryService(fakeWorkspaceUnitOfWork()),
    );

    const result = await service.search(caller, { q: "needle", scope: { kind: "all" } });

    expect(seenCriteria?.workspaceIds).toEqual([READABLE_WORKSPACE_ID]);
    expect(seenCriteria?.workspaceIds).not.toContain(DISCOVER_ONLY_WORKSPACE_ID);
    expect(result.hits).toEqual([]);

    const hiddenSearch = vi.fn();
    await new KnowledgeSearchService(
      fakeKnowledgeUnitOfWork(hiddenSearch),
      new WorkspaceQueryService(fakeWorkspaceUnitOfWork(DISCOVER_ONLY_WORKSPACE_ID)),
    ).search(caller, { q: "needle", scope: { kind: "all" } });
    expect(hiddenSearch).toHaveBeenCalledWith(expect.objectContaining({ workspaceIds: [] }));
  });
});

it("limits a palette lookup in SQL without changing full search pagination", async () => {
  const search = vi.fn();
  const service = new KnowledgeSearchService(fakeKnowledgeUnitOfWork(search), new WorkspaceQueryService(fakeWorkspaceUnitOfWork()));
  const input = { q: "new  york new york", scope: { kind: "workspace" as const, workspaceId: READABLE_WORKSPACE_ID }, page: 2 };
  await service.search(caller, { ...input, palette: true });
  expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ terms: ["new", "york"], phrase: "new york new york", limit: 8, offset: 0 }));
  await service.search(caller, input);
  expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 21, offset: 20 }));
});

it("loads only displayed folder breadcrumbs in one batch, without the lookahead or imported files", async () => {
  const rows = Array.from({ length: 21 }, (_, i) => ({
    documentId: String(i), sourceId: i % 2 ? "design" : "notes",
    ...(i === 0 ? { sourcePath: "intro.md" } : i > 17 ? { needsFolderPath: true } : {}),
  }));
  const listDocumentChains = vi.fn(async () => new Map(["18", "19"].map(id => [id, [
    { nodeType: "DOCUMENT", status: "ACTIVE" },
    { nodeType: "FOLDER", name: "Design", status: "ACTIVE" },
    { nodeType: "FOLDER", name: "Archive", status: "ARCHIVED" },
    { nodeType: "FOLDER", name: "Handbook", status: "ACTIVE" },
  ]])));
  const repositories = {
    users: { upsertIdentity: vi.fn() }, workspaceAccess: { requireWorkspaceRead: vi.fn() },
    search: { search: async () => rows }, tree: { listDocumentChains },
  } as unknown as KnowledgeRepositories;
  const service = new KnowledgeSearchService(
    { run: work => work(repositories), read: work => work(repositories) }, new WorkspaceQueryService(fakeWorkspaceUnitOfWork()),
  );
  const input = { q: "guide", scope: { kind: "workspace" as const, workspaceId: READABLE_WORKSPACE_ID }, locations: "full" as const };
  const result = await service.search(caller, input);
  expect(result.hasNext).toBe(true);
  expect(result.hits[0].sourcePath).toBe("intro.md");
  expect(listDocumentChains).toHaveBeenCalledExactlyOnceWith([rows[18], rows[19]]);
  expect(result.hits[18].folderPath).toBe("Handbook › Design");
  expect(result.hits[19]).not.toHaveProperty("needsFolderPath");
  const archived = await service.search(caller, { ...input, includeArchived: true });
  expect(archived.hits[19].folderPath).toBe("Handbook › Archive › Design");
  listDocumentChains.mockClear();
  await service.search(caller, { ...input, palette: true });
  expect(listDocumentChains).not.toHaveBeenCalled();
});
