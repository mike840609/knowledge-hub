import { expect, it, vi } from "vitest";
import { AgentContextService } from "@/modules/knowledge/application/agent-context-service";
import { AgentContextFormatter, validateContextSelection } from "@/modules/knowledge/domain/agent-context";
import type { KnowledgeRepositories } from "@/modules/knowledge/ports/unit-of-work";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
const id = "00000000-0000-0000-0000-000000000001";
const caller = callerFromIdentity({ id, emp_id: "1", name: "Mike", org_code: "A" });
it("rejects empty, duplicate, invalid and oversized selections", () => {
  for (const ids of [[], [id, id], ["bad"], Array.from({ length: 21 }, (_, i) => `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`)]) expect(() => validateContextSelection(ids)).toThrow();
});
it("formats saved revisions with provenance and pinned links and bounds UTF-8 bytes", () => {
  const doc = { documentId: id, sourceId: id, sourceName: "Wiki", sourcePath: "docs/a.md", revisionId: id, revisionNo: 2, title: "中文", markdown: "# 中文\nbody", updatedAt: new Date("2026-10-04T00:00:00Z") };
  const format = (d: typeof doc) => { const f = new AgentContextFormatter(id); f.addDocument(d); return f.finish(); };
  const out = format(doc);
  expect(out.markdown).toContain("docs/a.md"); expect(out.markdown).toContain("?revision=2"); expect(out.bytes).toBe(new TextEncoder().encode(out.markdown).length);
  expect(() => format({ ...doc, markdown: "字".repeat(100000) })).toThrow();
});
function selection(workspaceId = id) {
  const r = {
    users: { upsertIdentity: vi.fn() },
    workspaceAccess: { requireWorkspaceRead: vi.fn(), requireMembership: vi.fn() },
    workspaces: { findById: vi.fn(async () => ({ workspaceType: "PERSONAL", personalOwnerUserId: id, lifecycleState: "ACTIVE" })) },
    documents: { findByIds: vi.fn(async () => [{ id, sourceId: id, status: "ACTIVE" }]) },
    sourcePolicy: { listByWorkspaceId: vi.fn(async () => [{ id, workspaceId, status: "ACTIVE", name: "Wiki" }]) },
    tree: { listDocumentChains: vi.fn() },
    revisions: { loadContextDocuments: vi.fn() },
    links: { loadCatalog: vi.fn(), loadValidEdges: vi.fn() },
  } as unknown as KnowledgeRepositories;
  return { r, build: () => new AgentContextService({ run: work => work(r), read: work => work(r) }).build(caller, id, [id]) };
}

it("does not return partial context for a foreign workspace even when both are readable", async () => {
  const { r, build } = selection("other");
  await expect(build()).rejects.toMatchObject({ code: "DOCUMENT_NOT_FOUND" });
  expect(r.revisions.loadContextDocuments).not.toHaveBeenCalled();
  expect(r.links.loadValidEdges).not.toHaveBeenCalled();
});

it("does not read saved content through an archived placement", async () => {
  const { r, build } = selection();
  vi.mocked(r.tree.listDocumentChains).mockResolvedValue(new Map([[id, [{ id, sourceId: id, nodeType: "DOCUMENT", parentId: null, status: "ARCHIVED" }]]]));
  await expect(build()).rejects.toMatchObject({ code: "DOCUMENT_NOT_FOUND" });
  expect(r.revisions.loadContextDocuments).not.toHaveBeenCalled();
});

it.each(["ARCHIVED", "ACTIVE"] as const)("rejects an archived or cross-source parent before reading content (%s)", async status => {
  const { r, build } = selection();
  vi.mocked(r.tree.listDocumentChains).mockResolvedValue(new Map([[id, [
    { id, sourceId: id, nodeType: "DOCUMENT", parentId: "p", status: "ACTIVE" },
    { id: "p", sourceId: status === "ACTIVE" ? "other" : id, nodeType: "FOLDER", parentId: null, status },
  ]]]));
  await expect(build()).rejects.toMatchObject({ code: "INVALID_PARENT" });
  expect(r.revisions.loadContextDocuments).not.toHaveBeenCalled();
});
