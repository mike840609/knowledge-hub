import { describe, expect, it, vi } from "vitest";
import { migrations } from "@/infrastructure/database/mariadb/migrations";
import { MariaDbKnowledgeSearchRepository } from "@/infrastructure/database/mariadb/repositories/knowledge-search";
import { createTaskKnowledgeRepositories } from "@/infrastructure/database/mariadb/repositories/task-knowledge";
import type { QueryConnection } from "@/infrastructure/database/mariadb/repositories/shared";
import type { KnowledgeSearchCriteria } from "@/modules/knowledge/ports/knowledge-search-repository";
import { AgentContextService } from "@/modules/knowledge/application/agent-context-service";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import type { KnowledgeRepositories } from "@/modules/knowledge/ports/unit-of-work";

const workspaceId = "00000000-0000-0000-0000-000000000001";
const sourceId = "00000000-0000-0000-0000-0000000000a1";
const firstId = "00000000-0000-0000-0000-0000000000b1";
const secondId = "00000000-0000-0000-0000-0000000000b2";

describe("migration 036 search and unread indexes", () => {
  it("registers one additive migration with path, task-binding and unread indexes", () => {
    const migration = migrations.find((candidate) => candidate.version === 36);
    expect(migration).toMatchObject({ version: 36, name: "search-and-unread-indexes" });
    const statements = migration!.statements.join("\n");
    expect(statements).toContain("CREATE INDEX idx_entries_source_path ON source_entries (source_id, source_path(255))");
    expect(statements).toContain("CREATE INDEX idx_task_bindings_workspace_owner ON task_export_bindings (workspace_id, owner_user_id)");
    expect(statements).toContain("CREATE INDEX idx_recipient_user_unread ON document_share_link_recipients (user_id, read_at, added_at, share_link_id)");
  });

  it("probes the source and path index for each distinct bound path in one query", async () => {
    const query = vi.fn(async () => []);
    const { entries } = createTaskKnowledgeRepositories({ query } as unknown as QueryConnection);
    await entries.findActiveDocumentsByPaths(workspaceId, ["手冊/設計.md", "./手冊/設計.md", "O'Brien.md"]);
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain("STRAIGHT_JOIN source_entries e FORCE INDEX (idx_entries_source_path)");
    expect(sql).toContain("e.source_id = s.id AND e.source_path = requested.path");
    expect(sql).not.toContain("O'Brien");
    expect(params).toEqual(["手冊/設計.md", "O'Brien.md", workspaceId]);
  });
});

const criteria = (sort?: "newest" | "oldest" | "relevance"): KnowledgeSearchCriteria => ({
  terms: ["needle"], workspaceIds: ["workspace-1"], sourceId: null, includeArchived: false, limit: 21, offset: 0,
  filters: sort === undefined ? undefined : { path: null, updatedFrom: null, updatedBefore: null, sort },
});

async function sqlFor(sort?: "newest" | "oldest" | "relevance") {
  const query = vi.fn(async () => []);
  await new MariaDbKnowledgeSearchRepository({ query } as unknown as QueryConnection).search(criteria(sort));
  return query.mock.calls[0] as unknown as [string, unknown[]];
}

describe("MariaDbKnowledgeSearchRepository deferred snippet projection", () => {
  it("locates the anchor once on the bounded page and reads a one-character lookahead", async () => {
    const [sql] = await sqlFor();

    expect(sql).toContain("SET STATEMENT max_statement_time=5 FOR");
    // The LONGTEXT work runs only for rows already chosen by the inner ORDER BY ... LIMIT.
    expect(sql.indexOf("LIMIT ? OFFSET ?")).toBeLessThan(sql.indexOf("JOIN knowledge_revisions body_r ON body_r.id = matched.current_revision_id"));
    expect(sql.indexOf("LIMIT ? OFFSET ?")).toBeLessThan(sql.indexOf("JOIN knowledge_revisions anchor_r"));
    expect(sql.match(/LOCATE\(/g)).toHaveLength(1);
    expect(sql).toContain("LOCATE(?, anchor_r.markdown COLLATE utf8mb4_unicode_ci) AS anchor_at");
    expect(sql).not.toContain("CHAR_LENGTH(body_r.markdown)");
    expect(sql).toContain("SUBSTRING(body_r.markdown, GREATEST(matched.anchor_at - ?, 1), ?)");
    // No LONGTEXT expression survives in the inner candidate query.
    expect(sql).not.toContain("CHAR_LENGTH(r.markdown)");
    expect(sql).not.toContain("SUBSTRING(r.markdown");
    // Candidate ordering still happens over the revision join's created_at.
    expect(sql).toContain("r.created_at");
  });

  it("preserves the outer page order for every sort", async () => {
    expect((await sqlFor("newest"))[0]).toContain("matched.updated_at DESC, matched.document_id ASC");
    expect((await sqlFor("oldest"))[0]).toContain("matched.updated_at ASC, matched.document_id ASC");
    expect((await sqlFor("relevance"))[0]).toContain("matched.title_hits DESC, matched.updated_at DESC, matched.document_id ASC");
  });

  it("keeps the literal parameter order the outer projection expects", async () => {
    const [, parameters] = await sqlFor();
    expect(parameters.slice(0, 3)).toEqual([60, 161, "needle"]);
    expect(parameters.slice(-3)).toEqual([21, 0, 21]);
  });

  it("keeps multi-term phrase and fallback excerpt work on the bounded page", async () => {
    const query = vi.fn(async () => []);
    await new MariaDbKnowledgeSearchRepository({ query } as unknown as QueryConnection).search({
      ...criteria(), terms: ["Redis", "failover steps"], countTotal: true,
    });
    const [sql, params] = query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql.indexOf("LIMIT ? OFFSET ?")).toBeLessThan(sql.indexOf("JOIN knowledge_revisions anchor_r"));
    expect(sql).toContain("NULLIF(LOCATE(?, anchor_r.markdown");
    expect(sql).toContain("REGEXP_INSTR(anchor_r.markdown");
    expect(sql).not.toMatch(/(?:LOCATE|REGEXP_INSTR)\([^)]*\br\.markdown/);
    expect(params.slice(0, 3)).toEqual([60, 161, "Redis failover steps"]);
    expect(params).toHaveLength(sql.split("?").length - 1);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("tries bound byte matches only for additional body terms and preserves the Unicode fallback", async () => {
    const query = vi.fn(async () => []);
    await new MariaDbKnowledgeSearchRepository({ query } as unknown as QueryConnection).search({
      ...criteria(), terms: ["API", "100%_!", "Café"],
    });
    const [sql, params] = query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql.match(/r\.markdown LIKE BINARY \? ESCAPE '!'/g)).toHaveLength(2);
    expect(sql.match(/r\.markdown COLLATE utf8mb4_unicode_ci LIKE \? ESCAPE '!'/g)).toHaveLength(3);
    expect(sql).not.toContain("100%");
    expect(params.slice(-11, -3)).toEqual([
      "%API%", "%API%", "%100!%!_!!%", "%100!%!_!!%", "%100!%!_!!%", "%Café%", "%Café%", "%Café%",
    ]);
    expect((await sqlFor())[0]).not.toContain("LIKE BINARY");
  });

  it("skips the anchor lookup for a filter without search terms", async () => {
    const query = vi.fn(async () => []);
    await new MariaDbKnowledgeSearchRepository({ query } as unknown as QueryConnection).search({
      ...criteria(), terms: [], sourceId: "notes",
    });
    const [sql, params] = query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).not.toMatch(/LOCATE|REGEXP_INSTR|anchor_r|CHAR_LENGTH/);
    expect(params[0]).toBe(161);
    expect(params.slice(-2)).toEqual([21, 0]);
  });
});

describe("AgentContextService bounded selection", () => {
  const caller = callerFromIdentity({ id: workspaceId, emp_id: "1", name: "Mike", org_code: "A" });
  function selection(markdown = "Body") {
    const createdAt = new Date("2026-11-01T00:00:00Z");
    const r = {
      users: { upsertIdentity: vi.fn(), findById: vi.fn() },
      workspaceAccess: { requireWorkspaceRead: vi.fn(), requireMembership: vi.fn() },
      workspaces: { findById: vi.fn(async () => ({ workspaceType: "PERSONAL", personalOwnerUserId: workspaceId, lifecycleState: "ACTIVE" })) },
      documents: { findByIds: vi.fn(async (ids: string[]) => ids.map(id => ({ id, sourceId, status: "ACTIVE" }))) },
      sourcePolicy: { listByWorkspaceId: vi.fn(async () => [{ id: sourceId, workspaceId, status: "ACTIVE", name: "Wiki" }]) },
      tree: { listDocumentChains: vi.fn(async () => new Map([firstId, secondId].map(id => [id, [
        { id, sourceId, nodeType: "DOCUMENT", parentId: null, status: "ACTIVE" },
      ]]))) },
      revisions: { loadContextDocuments: vi.fn(async (_ws: string, ids: string[]) => [...ids].reverse().map(id => ({
        documentId: id, sourceId, sourceName: "Wiki", sourcePath: null, revisionId: id, revisionNo: 1, title: id, markdown, updatedAt: createdAt,
      }))) },
      links: { loadCatalog: vi.fn(async () => []), loadValidEdges: vi.fn(async () => []) },
      reviewThreads: { listVisibleReferences: vi.fn(async () => []), findByIds: vi.fn(async () => []) },
      reviewComments: { listByThreads: vi.fn(async () => []) },
    } as unknown as KnowledgeRepositories;
    const service = new AgentContextService({ run: work => work(r), read: work => work(r) });
    return { r, service };
  }

  it("validates the source once, reads only selected chains and keeps caller order", async () => {
    const { r, service } = selection();
    const ids = [firstId, secondId];
    const out = await service.build(caller, workspaceId, ids, "", { includeDiscussions: false });
    expect(out.documentCount).toBe(2);
    expect(out.markdown.indexOf(firstId)).toBeLessThan(out.markdown.indexOf(secondId));
    expect(r.users.upsertIdentity).toHaveBeenCalledTimes(1);
    expect(r.sourcePolicy.listByWorkspaceId).toHaveBeenCalledTimes(1);
    expect(r.sourcePolicy.listByWorkspaceId).toHaveBeenCalledWith(workspaceId, { sourceIds: [sourceId] });
    expect(r.tree.listDocumentChains).toHaveBeenCalledTimes(1);
    expect(r.tree.listDocumentChains).toHaveBeenCalledWith(ids.map(documentId => ({ sourceId, documentId })));
    expect(r.revisions.loadContextDocuments).toHaveBeenCalledWith(workspaceId, ids, 256 * 1024);
    expect(r.reviewThreads.listVisibleReferences).not.toHaveBeenCalled();
    expect(r.reviewThreads.findByIds).not.toHaveBeenCalled();
  });

  it("looks for discussions once for a quiet selection", async () => {
    const { r, service } = selection();
    await service.build(caller, workspaceId, [firstId, secondId]);
    expect(r.reviewThreads.listVisibleReferences).toHaveBeenCalledTimes(1);
    expect(r.reviewThreads.findByIds).not.toHaveBeenCalled();
  });

  it("reuses the checked documents when a size overflow retries without the map", async () => {
    const { r, service } = selection("x".repeat(260_000));
    vi.mocked(r.links.loadCatalog).mockResolvedValue([{ documentId: firstId, sourceId, title: "Doc", sourcePath: null, createdAt: new Date() }]);
    vi.mocked(r.links.loadValidEdges).mockResolvedValue([{ documentId: firstId, links: [
      { kind: "WIKI", target: "a".repeat(10_000), line: 1, ordinal: 0 },
    ] }]);
    const out = await service.build(caller, workspaceId, [firstId], "", { includeDiscussions: false });
    expect(out.linkCount).toBe(0);
    expect(out.documentCount).toBe(1);
    expect(r.tree.listDocumentChains).toHaveBeenCalledTimes(1);
    expect(r.revisions.loadContextDocuments).toHaveBeenCalledTimes(1);
  });
});
