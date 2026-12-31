import { describe, expect, it } from "vitest";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import type { KnowledgeDocument } from "@/modules/knowledge/domain/document";
import type { KnowledgeRevision } from "@/modules/knowledge/domain/revision";
import type { KnowledgeTreeNode } from "@/modules/knowledge/domain/tree-node";
import type { NodePlacement, TreeViewNode } from "@/modules/knowledge/ports/tree-repository";
import type { SourceEntry } from "@/modules/sources/domain/source-entry";
import type { FolderImportPlan } from "@/modules/sources/domain/import-plan";
import type { KnowledgeSource } from "@/modules/sources/domain/source";
import type { SourcePolicy } from "@/modules/knowledge/domain/source-policy";
import { executeFolderImportPlan } from "@/modules/sources/application/source-import-plan-executor";
import { bindSourceProjection } from "@/modules/sources/application/source-knowledge-projection-service";
import { SourceTreeDraft } from "@/modules/sources/application/source-tree-draft";
import type { SourceRepositories } from "@/modules/sources/ports/unit-of-work";

const DOC_COUNT = 50;

function buildPlan(sourceId: string, workspaceId: string): FolderImportPlan {
  return {
    planVersion: "phase2:v2",
    sourceBinding: { workspaceId, sourceId, basedOnVersion: 1 },
    folders: { create: [], restore: [], archive: [] },
    documents: {
      create: Array.from({ length: DOC_COUNT }, (_, i) => ({
        sourcePath: `doc-${i}.md`,
        parentPath: null,
        desiredPosition: i,
        externalId: null,
        content: { title: `Doc ${i}`, markdown: `# Doc ${i}\n`, metadata: {}, contentHash: `hash-${i}` },
      })),
      restore: [],
      move: [],
      revise: [],
      archive: [],
      updateLocator: [],
      adoptExternalId: [],
    },
    assets: { upsert: [], remove: [] },
    ordering: Array.from({ length: DOC_COUNT }, (_, i) => ({
      nodeKey: `document:doc-${i}.md`,
      parentPath: null,
      position: i,
    })),
    preview: [],
    summary: {
      documents: { added: DOC_COUNT, updated: 0, moved: 0, renamed: 0, archived: 0, restored: 0, unchanged: 0 },
      folders: { added: 0, archived: 0, restored: 0 },
      assets: { added: 0, updated: 0, removed: 0, unchanged: 0 },
      warnings: 0,
      blockers: 0,
      affectedDocuments: DOC_COUNT,
      changed: true,
    },
  };
}

/** In-memory counting stub: emulates the tx-local tree/document/entry state. */
function stubRepositories(source: KnowledgeSource) {
  const counts = { listBySource: 0, upsertIdentity: 0, sourcePolicyLockById: 0, workspaceLockById: 0, bulkWrites: 0 };
  const linkIndexWrites: { documentId: string; revisionId: string; links: number }[] = [];
  const nodes = new Map<string, TreeViewNode>();
  const documents = new Map<string, KnowledgeDocument>();
  const revisions = new Map<string, KnowledgeRevision>();
  const entries = new Map<string, SourceEntry>();

  const repositories = {
    users: {
      upsertIdentity: async () => {
        counts.upsertIdentity += 1;
      },
    },
    sourcePolicy: {
      lockById: async (id: string) => {
        counts.sourcePolicyLockById += 1;
        if (id !== source.id) return null;
        return {
          id: source.id,
          workspaceId: source.workspaceId,
          name: source.name,
          sourceType: source.sourceType,
          ownership: source.ownership,
          status: source.status,
          syncVersion: source.syncVersion,
        };
      },
    },
    workspaces: {
      // Apply is a writer: it takes the Workspace row shared, never exclusive.
      lockSharedById: async (id: string) => {
        counts.workspaceLockById += 1;
        if (id !== source.workspaceId) return null;
        return { id, name: "ws", workspaceType: "PERSONAL", personalOwnerUserId: "user-1", lifecycleState: "ACTIVE" };
      },
      lockById: async () => { throw new Error("Apply must not lock the Workspace row exclusively"); },
    },
    workspaceAccess: {
      requireMembership: async () => undefined,
    },
    workspaceMemberships: {
      find: async () => ({ workspaceId: source.workspaceId, userId: "user-1", membershipSource: "SYSTEM_PERSONAL", role: "OWNER" as const }),
    },
    tree: {
      insert: async (node: KnowledgeTreeNode) => {
        nodes.set(node.id, { ...node, title: null, documentStatus: "ACTIVE", currentRevisionId: null });
      },
      insertMany: async (many: KnowledgeTreeNode[]) => {
        counts.bulkWrites += 1;
        for (const node of many) nodes.set(node.id, { ...node, title: null, documentStatus: "ACTIVE", currentRevisionId: null });
      },
      findById: async (id: string) => nodes.get(id) ?? null,
      findByIds: async (ids: readonly string[]) => ids.flatMap((id) => nodes.get(id) ?? []),
      listBySource: async (sourceId: string) => {
        counts.listBySource += 1;
        return [...nodes.values()].filter((node) => node.sourceId === sourceId).map((node) => ({ ...node }));
      },
      updatePlacements: async (placements: readonly NodePlacement[]) => {
        for (const { nodeId, parentId, position } of placements) Object.assign(nodes.get(nodeId)!, { parentId, position });
      },
      updateStatuses: async (nodeIds: readonly string[], status: "ACTIVE" | "ARCHIVED") => {
        for (const nodeId of nodeIds) nodes.get(nodeId)!.status = status;
      },
    },
    documents: {
      insertDraft: async (document: KnowledgeDocument) => {
        documents.set(document.id, { ...document });
      },
      insertDrafts: async (many: KnowledgeDocument[]) => {
        counts.bulkWrites += 1;
        for (const document of many) documents.set(document.id, { ...document });
      },
      setCurrentRevisions: async (changes: readonly { documentId: string; revisionId: string }[]) => {
        for (const { documentId, revisionId } of changes) documents.get(documentId)!.currentRevisionId = revisionId;
      },
      assertCompleteMany: async (documentIds: string[]) => {
        if (documentIds.some((documentId) => !documents.get(documentId)?.currentRevisionId)) throw new Error("incomplete document");
      },
      findById: async (id: string) => documents.get(id) ?? null,
      lockInSource: async (sourceId: string, ids: readonly string[]) =>
        ids.flatMap((id) => documents.get(id) ?? []).filter((document) => document.sourceId === sourceId),
      updateStatuses: async (ids: readonly string[], status: "ACTIVE" | "ARCHIVED") => {
        for (const id of ids) documents.get(id)!.status = status;
      },
    },
    revisions: {
      insert: async (revision: KnowledgeRevision) => {
        revisions.set(revision.id, { ...revision });
      },
      insertMany: async (many: KnowledgeRevision[]) => {
        for (const revision of many) revisions.set(revision.id, { ...revision });
      },
      findByIds: async (ids: readonly string[]) => ids.flatMap((id) => revisions.get(id) ?? []),
      nextRevisionNumbers: async (documentIds: readonly string[]) =>
        new Map(documentIds.map((documentId) => [documentId, [...revisions.values()].filter((revision) => revision.documentId === documentId).length + 1])),
    },
    entries: {
      findByIds: async (ids: readonly string[]) => ids.flatMap((id) => entries.get(id) ?? []),
      findByExternalIds: async () => [],
      insertMany: async (many: SourceEntry[]) => {
        for (const entry of many) entries.set(entry.id, { ...entry });
      },
      setExternalIds: async () => undefined,
      updateLocators: async () => undefined,
      updateStatuses: async () => undefined,
    },
    // The link index is written with every revision (graph spec §7.3). Here it
    // only records the calls, so the perf contract below can say how many.
    links: {
      replaceForDocuments: async (many: { documentId: string; revisionId: string; links: readonly unknown[] }[]) => {
        for (const input of many) linkIndexWrites.push({ documentId: input.documentId, revisionId: input.revisionId, links: input.links.length });
      },
    },
    assets: {
      upsertMany: async () => undefined,
      deleteMany: async () => undefined,
    },
  } as unknown as SourceRepositories;
  return { repositories, counts, nodes, entries, linkIndexWrites };
}

describe("executeFolderImportPlan read amplification (issue #9 item 17a)", () => {
  it(`applies a ${DOC_COUNT}-document plan with O(1) tree reads and one binding resolution`, async () => {
    const now = new Date("2026-09-15T00:00:00.000Z");
    const source: KnowledgeSource = {
      id: "src-1",
      name: "source",
      workspaceId: "ws-1",
      sourceType: "FOLDER_SYNC",
      ownership: "SOURCE_MANAGED",
      status: "ACTIVE",
      syncVersion: 1,
      createdBy: "user-1",
      updatedBy: "user-1",
      archivedBy: null,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    const caller = callerFromIdentity({ id: "user-1", emp_id: "E001", name: "Test", org_code: "HRSD" });
    const { repositories, counts, nodes, entries, linkIndexWrites } = stubRepositories(source);

    await executeFolderImportPlan(repositories, caller, source, buildPlan(source.id, source.workspaceId), {
      stagingEntriesByUploadKey: new Map(),
      folders: [],
      now: () => now,
    });

    // Functional outcome: every planned document projected with its mapping.
    expect(nodes.size).toBe(DOC_COUNT);
    expect(entries.size).toBe(DOC_COUNT);

    // Perf contract: 1 hoisted tree read (+ documented renumber spillover at most),
    // and exactly one source-binding resolution per Apply.
    expect(counts.listBySource).toBeLessThanOrEqual(2);
    expect(counts.upsertIdentity).toBe(1);
    expect(counts.sourcePolicyLockById).toBe(1);
    expect(counts.workspaceLockById).toBe(1);
    // New documents and their tree nodes are written in bulk: one call each, whatever the count.
    expect(counts.bulkWrites).toBe(2);

    // Indexing adds a constant amount of work per document, not per link and not
    // per Apply: one replacement for each revision written, each against the
    // revision it was extracted from.
    expect(linkIndexWrites).toHaveLength(DOC_COUNT);
    expect(new Set(linkIndexWrites.map((write) => write.documentId)).size).toBe(DOC_COUNT);
    expect(linkIndexWrites.every((write) => write.revisionId.length > 0)).toBe(true);
  });
});

describe("bindSourceProjection tree-view field sync (issue #9 item 17a follow-up)", () => {
  const now = new Date("2026-09-15T00:00:00.000Z");

  function seedSource() {
    const source: KnowledgeSource = {
      id: "src-view",
      name: "source",
      workspaceId: "ws-1",
      sourceType: "FOLDER_SYNC",
      ownership: "SOURCE_MANAGED",
      status: "ACTIVE",
      syncVersion: 1,
      createdBy: "user-1",
      updatedBy: "user-1",
      archivedBy: null,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    const caller = callerFromIdentity({ id: "user-1", emp_id: "E001", name: "Test", org_code: "HRSD" });
    const boundPolicy: SourcePolicy = {
      id: source.id,
      workspaceId: source.workspaceId,
      name: source.name,
      sourceType: source.sourceType,
      ownership: source.ownership,
      status: source.status,
      syncVersion: source.syncVersion,
    };
    return { source, caller, boundPolicy };
  }

  it.each([
    { notes: 450, characters: 20, parts: [200, 200, 50] },
    { notes: 12, characters: 3 * 1024 * 1024, parts: [5, 5, 2] },
  ])("holds the present texts of $parts notes at a time when it revises $notes of $characters characters", async ({ notes, characters, parts }) => {
    const { source, caller, boundPolicy } = seedSource();
    const { repositories } = stubRepositories(source);
    const ids = Array.from({ length: notes }, (_, n) => `doc-${n}`);
    for (const id of ids) {
      await repositories.documents.insertDraft({ id, sourceId: source.id, currentRevisionId: `${id}-now`, status: "ACTIVE", createdBy: "user-1", updatedBy: "user-1", archivedBy: null, archivedAt: null, createdAt: now, updatedAt: now });
      await repositories.revisions.insert({ id: `${id}-now`, documentId: id, revisionNo: 1, title: id, markdown: "a".repeat(characters), metadata: {}, contentHash: "", createdBy: "user-1", createdAt: now });
    }
    const read: number[] = [];
    const findByIds = repositories.revisions.findByIds;
    repositories.revisions.findByIds = (wanted) => { read.push(wanted.length); return findByIds(wanted); };

    const projection = bindSourceProjection(repositories, { id: source.id, workspaceId: source.workspaceId }, { boundPolicy });
    const results = await projection.projectRevisions(caller, ids.map((documentId) => ({ documentId, expectedCurrentRevisionId: `${documentId}-now`, title: documentId, markdown: "b".repeat(characters), metadata: {} })));

    expect(read).toEqual(parts);
    expect(results.map(({ revisionNo, changed }) => ({ revisionNo, changed }))).toEqual(ids.map(() => ({ revisionNo: 2, changed: true })));
  });

  async function seedDocumentView(
    status: "ACTIVE" | "ARCHIVED",
    currentRevisionId: string,
  ) {
    const { source, caller, boundPolicy } = seedSource();
    const { repositories, nodes } = stubRepositories(source);
    const viewNode: TreeViewNode = {
      id: "node-1",
      sourceId: source.id,
      parentId: null,
      nodeType: "DOCUMENT",
      name: null,
      documentId: "doc-1",
      position: 0,
      status,
      updatedBy: "user-1",
      archivedBy: null,
      archivedAt: null,
      title: "Doc",
      documentStatus: status,
      currentRevisionId,
    };
    nodes.set(viewNode.id, { ...viewNode });
    await repositories.documents.insertDraft({
      id: "doc-1",
      sourceId: source.id,
      currentRevisionId,
      status,
      createdBy: "user-1",
      updatedBy: "user-1",
      archivedBy: null,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    });
    await repositories.revisions.insert({
      id: currentRevisionId,
      documentId: "doc-1",
      revisionNo: 1,
      title: "Doc",
      markdown: "# Doc\n",
      metadata: {},
      contentHash: "hash-1",
      createdBy: "user-1",
      createdAt: now,
    });
    const projection = bindSourceProjection(
      repositories,
      { id: source.id, workspaceId: source.workspaceId },
      { boundPolicy, tree: new SourceTreeDraft([viewNode]) },
    );
    return { caller, projection, viewNode };
  }

  it("syncs both view status fields when a projected document is archived", async () => {
    const { caller, projection, viewNode } = await seedDocumentView("ACTIVE", "rev-1");

    await projection.archiveProjectedDocument(caller, "doc-1");

    expect(viewNode.status).toBe("ARCHIVED");
    expect(viewNode.documentStatus).toBe("ARCHIVED");
  });

  it("syncs both view status fields when a projected document is restored", async () => {
    const { caller, projection, viewNode } = await seedDocumentView("ARCHIVED", "rev-1");

    await projection.restoreProjectedDocument(caller, "doc-1");

    expect(viewNode.status).toBe("ACTIVE");
    expect(viewNode.documentStatus).toBe("ACTIVE");
  });

  it("syncs the view currentRevisionId after a projected revision is written", async () => {
    const { caller, projection, viewNode } = await seedDocumentView("ACTIVE", "rev-1");

    const result = await projection.projectRevision(caller, {
      documentId: "doc-1",
      expectedCurrentRevisionId: "rev-1",
      title: "Doc v2",
      markdown: "# Doc v2\n",
      metadata: {},
    });

    expect(result.changed).toBe(true);
    expect(viewNode).toMatchObject({ currentRevisionId: result.revisionId, title: "Doc v2" });
  });
});
