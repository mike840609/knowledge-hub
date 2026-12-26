import { describe, expect, it, vi } from "vitest";
import { KnowledgeQueryServiceImpl } from "@/modules/knowledge/application/knowledge-query-service";
import { DomainError } from "@/shared/domain/errors";
import { workspaceExport } from "@/server/knowledge-export";

const caller = { identity: { id: "user-1" }, identitySynced: true, validatedExternalGroupIds: [] } as never;

function extractZipFiles(zip: Uint8Array): Map<string, string> {
  const buf = Buffer.from(zip);
  const files = new Map<string, string>();
  let offset = 0;
  while (offset + 30 <= buf.length && buf.readUInt32LE(offset) === 0x04034b50) {
    const dataLen = buf.readUInt32LE(offset + 18);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const name = buf.subarray(nameStart, nameStart + nameLen).toString("utf8");
    const content = buf.subarray(dataStart, dataStart + dataLen).toString("utf8");
    files.set(name, content);
    offset = dataStart + dataLen;
  }
  return files;
}

type FakeRevision = {
  id: string;
  documentId: string;
  revisionNo: number;
  title: string;
  markdown: string;
  metadata: Record<string, unknown>;
  contentHash: string;
  createdBy: string;
  createdAt: Date;
};

function buildFixture(
  docCount: number,
  options: {
    member?: boolean;
    dropLastRevision?: boolean;
    fallbackLastRevision?: FakeRevision;
    markdownFor?: (index: number) => string;
  } = {},
) {
  const member = options.member ?? true;
  const sourcePolicy = {
    id: "src-1",
    workspaceId: "ws-1",
    name: "Engineering Notes",
    sourceType: "HUB",
    status: "ACTIVE" as const,
    ownership: "HUB_MANAGED" as const,
    sourceRole: null,
    syncVersion: 1,
  };

  const folderRoot = {
    id: "folder-root",
    sourceId: "src-1",
    parentId: null,
    nodeType: "FOLDER" as const,
    name: "Guides",
    documentId: null,
    title: null,
    currentRevisionId: null,
    documentStatus: null,
    position: 0,
    status: "ACTIVE" as const,
    pageIcon: null,
  };
  const folderNested = {
    id: "folder-nested",
    sourceId: "src-1",
    parentId: "folder-root",
    nodeType: "FOLDER" as const,
    name: "Runbooks",
    documentId: null,
    title: null,
    currentRevisionId: null,
    documentStatus: null,
    position: 1,
    status: "ACTIVE" as const,
    pageIcon: null,
  };

  const treeNodes: unknown[] = [folderRoot, folderNested];
  const revisionsById = new Map<string, FakeRevision>();

  for (let i = 1; i <= docCount; i++) {
    const docId = `doc-${i}`;
    const revId = `rev-${i}`;
    const status = i === docCount ? ("ARCHIVED" as const) : ("ACTIVE" as const);
    treeNodes.push({
      id: `node-${i}`,
      sourceId: "src-1",
      parentId: i % 2 === 0 ? "folder-nested" : "folder-root",
      nodeType: "DOCUMENT" as const,
      name: null,
      documentId: docId,
      title: `Doc ${i}`,
      currentRevisionId: revId,
      documentStatus: status,
      position: i + 1,
      status,
      pageIcon: null,
    });
    if (!(options.dropLastRevision && i === docCount)) {
      revisionsById.set(revId, {
        id: revId,
        documentId: docId,
        revisionNo: i,
        title: `Doc ${i}`,
        markdown: options.markdownFor ? options.markdownFor(i) : `Body for document ${i}.`,
        metadata: { order: i },
        contentHash: `hash-${i}`,
        createdBy: "user-1",
        createdAt: new Date("2026-12-23T00:00:00Z"),
      });
    }
  }

  const repositories = {
    users: { upsertIdentity: vi.fn(async () => undefined) },
    workspaceAccess: {
      requireMembership: vi.fn(async () => {
        if (!member) throw new DomainError("WORKSPACE_ACCESS_DENIED", "Forbidden");
      }),
    },
    sourcePolicy: {
      listByWorkspaceId: vi.fn(async () => [sourcePolicy]),
      findById: vi.fn(async (id: string) => (id === "src-1" ? sourcePolicy : null)),
    },
    tree: {
      listBySource: vi.fn(async () => treeNodes),
    },
    documents: {
      findById: vi.fn(async () => null),
    },
    revisions: {
      findCurrent: vi.fn(async (documentId: string) =>
        options.fallbackLastRevision && options.fallbackLastRevision.documentId === documentId
          ? options.fallbackLastRevision
          : null,
      ),
      findByIds: vi.fn(async (ids: readonly string[]) =>
        ids.flatMap((id) => {
          const found = revisionsById.get(id);
          return found ? [found] : [];
        }),
      ),
    },
  };

  const uow = {
    run: vi.fn(async (work: (r: unknown) => unknown) => work(repositories)),
    read: vi.fn(async (work: (r: unknown) => unknown) => work(repositories)),
  };

  return { queries: new KnowledgeQueryServiceImpl(uow as never), uow, repositories };
}

describe("workspaceExport batched reads (#547)", () => {
  it("authorizes once per Source and loads current revisions in bounded batches", async () => {
    const docCount = 25;
    const { queries, uow, repositories } = buildFixture(docCount);

    const zip = await workspaceExport(queries, caller, "ws-1");
    const files = extractZipFiles(zip);

    // 1 read for listSources + 1 read for visitSourceCurrentRevisions (constant w.r.t. docCount).
    expect(uow.read).toHaveBeenCalledTimes(2);
    expect(uow.run).not.toHaveBeenCalled();
    expect(repositories.workspaceAccess.requireMembership).toHaveBeenCalledTimes(2);
    expect(repositories.revisions.findByIds.mock.calls.map(([ids]) => ids.length)).toEqual([16, 9]);
    expect(repositories.revisions.findCurrent).not.toHaveBeenCalled();
    expect(repositories.documents.findById).not.toHaveBeenCalled();

    // Verify nested folder paths, archived document inclusion, and manifest structure.
    expect(files.size).toBe(docCount + 1);
    const manifestRaw = files.get("manifest.json");
    expect(manifestRaw).toBeDefined();
    const manifest = JSON.parse(manifestRaw!) as {
      format: number;
      documents: Array<{ documentId: string; sourceId: string; path: string; status: string; revisionNo: number }>;
    };
    expect(manifest.format).toBe(1);
    expect(manifest.documents).toHaveLength(docCount);
    expect(manifest.documents[1]).toEqual({
      documentId: "doc-2",
      sourceId: "src-1",
      path: "Engineering Notes-src-1/Guides-folder-root/Runbooks-folder-nested/Doc 2-doc-2.md",
      status: "ACTIVE",
      revisionNo: 2,
    });
    expect(manifest.documents[docCount - 1]).toMatchObject({
      documentId: `doc-${docCount}`,
      status: "ARCHIVED",
      revisionNo: docCount,
    });
    expect(files.get(manifest.documents[1]!.path)).toContain("Body for document 2.");
  });

  it("skips revisions.findByIds when a Source has no documents", async () => {
    const { queries, uow, repositories } = buildFixture(0);

    const zip = await workspaceExport(queries, caller, "ws-1");
    const files = extractZipFiles(zip);

    expect(uow.read).toHaveBeenCalledTimes(2);
    expect(repositories.revisions.findByIds).not.toHaveBeenCalled();
    expect(JSON.parse(files.get("manifest.json")!).documents).toEqual([]);
  });

  it("re-resolves via findCurrent when a concurrent autosave pruned the revision ID returned by listBySource", async () => {
    const fallback: FakeRevision = {
      id: "rev-3-fresh",
      documentId: "doc-3",
      revisionNo: 4,
      title: "Doc 3 (saved)",
      markdown: "Freshly autosaved body.",
      metadata: { order: 3 },
      contentHash: "hash-3-fresh",
      createdBy: "user-1",
      createdAt: new Date("2026-12-23T00:01:00Z"),
    };
    const { queries, repositories } = buildFixture(3, {
      dropLastRevision: true,
      fallbackLastRevision: fallback,
    });

    const zip = await workspaceExport(queries, caller, "ws-1");
    const files = extractZipFiles(zip);
    const manifest = JSON.parse(files.get("manifest.json")!) as {
      documents: Array<{ documentId: string; path: string; revisionNo: number }>;
    };

    expect(repositories.revisions.findCurrent).toHaveBeenCalledTimes(1);
    expect(repositories.revisions.findCurrent).toHaveBeenCalledWith("doc-3");
    expect(manifest.documents[2]).toMatchObject({ documentId: "doc-3", revisionNo: 4 });
    expect(files.get(manifest.documents[2]!.path)).toContain("Freshly autosaved body.");
  });

  it("throws IntegrityViolationError when both findByIds and findCurrent miss a document's current revision", async () => {
    const { queries, repositories } = buildFixture(3, { dropLastRevision: true });

    await expect(workspaceExport(queries, caller, "ws-1")).rejects.toMatchObject({
      code: "INTEGRITY_VIOLATION",
    });
    expect(repositories.revisions.findCurrent).toHaveBeenCalledWith("doc-3");
  });

  it("stops fetching subsequent batches as soon as the 64 MiB export cap is crossed", async () => {
    const largeChunk = "x".repeat(3.5 * 1024 * 1024);
    const { queries, repositories } = buildFixture(250, {
      markdownFor: () => largeChunk,
    });

    await expect(workspaceExport(queries, caller, "ws-1")).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    // Document 19 crosses the cap. Do not fetch the remaining hundreds of large revisions.
    expect(repositories.revisions.findByIds.mock.calls.map(([ids]) => ids.length)).toEqual([16, 16]);
  });

  it("denies export when the caller lacks workspace membership", async () => {
    const { queries, repositories } = buildFixture(5, { member: false });

    await expect(workspaceExport(queries, caller, "ws-1")).rejects.toMatchObject({
      code: "WORKSPACE_ACCESS_DENIED",
    });
    expect(repositories.revisions.findByIds).not.toHaveBeenCalled();
  });
});
