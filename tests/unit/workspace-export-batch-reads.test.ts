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
    attachedImages?: (revisionId: string) => readonly string[];
    imageBytes?: Uint8Array;
    extraLevels?: number;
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
  let nestedParent = folderNested.id;
  for (let i = 0; i < (options.extraLevels ?? 0); i++) {
    const folder = { ...folderNested, id: `0199f010-0000-7000-8000-${String(i).padStart(12, "0")}`,
      name: "海".repeat(60), parentId: nestedParent };
    treeNodes.push(folder);
    nestedParent = folder.id;
  }
  const revisionsById = new Map<string, FakeRevision>();

  for (let i = 1; i <= docCount; i++) {
    const docId = `doc-${i}`;
    const revId = `rev-${i}`;
    const status = i === docCount ? ("ARCHIVED" as const) : ("ACTIVE" as const);
    treeNodes.push({
      id: `node-${i}`,
      sourceId: "src-1",
      parentId: i % 2 === 0 ? nestedParent : "folder-root",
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
    imageReferences: {
      listForRevisions: vi.fn(async (_sourceId: string, ids: readonly string[]) =>
        ids.flatMap(revisionId => (options.attachedImages?.(revisionId) ?? []).map(assetId => ({ revisionId, assetId })))),
    },
    assetStorage: {
      getMany: vi.fn(async (ids: readonly string[]) =>
        new Map(ids.map(id => [id, options.imageBytes ?? Buffer.from("image")]))),
    },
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
    expect(repositories.imageReferences.listForRevisions).not.toHaveBeenCalled();
    expect(repositories.assetStorage.getMany).not.toHaveBeenCalled();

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

describe("workspaceExport with uploaded note images", () => {
  const id = "0199f010-0000-7000-8000-000000000123";
  const image = `![Photo](/api/assets/${id})`;
  const path = `assets/${id}.webp`;

  it("compacts long UTF-8 paths before computing relative links and records the hierarchy", async () => {
    const { queries } = buildFixture(4, {
      markdownFor: () => image, attachedImages: () => [id], extraLevels: 20,
    });
    for (const includeImages of [true, false]) {
      const files = extractZipFiles(await workspaceExport(queries, caller, "ws-1", { includeImages }));
      const { documents } = JSON.parse(files.get("manifest.json")!);
      expect(documents[0].originalPath).toBeUndefined();
      for (const index of [2, 4]) {
        const doc = documents[index - 1];
        expect(doc.path).toBe(`Engineering Notes-src-1/_deep/Doc ${index}-doc-${index}.md`);
        expect(Buffer.byteLength(doc.originalPath)).toBeGreaterThan(4096);
        expect(doc.originalPath).toContain("/Guides-folder-root/Runbooks-folder-nested/海");
        expect(files.get(doc.path)).toContain(includeImages ? `![Photo](../../${path})` : image);
      }
    }
  });

  it("loads authorized uploads once across batches and rewrites each revision independently", async () => {
    const { queries, repositories } = buildFixture(18, {
      markdownFor: () => image,
      attachedImages: revisionId => revisionId === "rev-3" ? [] : [id],
    });
    const files = extractZipFiles(await workspaceExport(queries, caller, "ws-1"));
    const manifest = JSON.parse(files.get("manifest.json")!);
    expect(manifest.images).toEqual([{ assetId: id, path, sizeBytes: 5 }]);
    expect(manifest.unavailableImageCount).toBe(1);
    expect(files.size).toBe(20);
    expect(files.get(path)).toBe("image");
    expect(files.get(manifest.documents[0].path)).toContain(`![Photo](../../${path})`);
    expect(files.get(manifest.documents[1].path)).toContain(`![Photo](../../../${path})`);
    // An authorized link elsewhere is no authority to change a pasted id in this revision.
    expect(files.get(manifest.documents[2].path)).toContain(image);
    expect(files.get(manifest.documents[17].path)).toContain(`![Photo](../../../${path})`);
    expect(repositories.imageReferences.listForRevisions.mock.calls.map(([source, ids]) => [source, ids.length]))
      .toEqual([["src-1", 16], ["src-1", 2]]);
    expect(repositories.assetStorage.getMany.mock.calls).toEqual([[[id]]]);
  });

  it("retains unresolved links if the attachment exists without its bytes", async () => {
    const { queries, repositories } = buildFixture(1, {
      markdownFor: () => image, attachedImages: () => [id],
    });
    repositories.assetStorage.getMany.mockResolvedValueOnce(new Map());
    const files = extractZipFiles(await workspaceExport(queries, caller, "ws-1"));
    const manifest = JSON.parse(files.get("manifest.json")!);
    expect(files.get(manifest.documents[0].path)).toContain(image);
    expect(manifest.images).toEqual([]);
    expect(manifest.unavailableImageCount).toBe(1);
    expect(files.has(path)).toBe(false);
  });

  it("stops reading further images when the ZIP reaches 64 MiB, then permits a Markdown-only retry", async () => {
    const ids = Array.from({ length: 24 }, (_, index) => id.slice(0, -2) + String(index).padStart(2, "0"));
    const markdown = ids.map(id => `![Photo](/api/assets/${id})`).join("\n");
    const { queries, repositories } = buildFixture(1, {
      markdownFor: () => markdown,
      attachedImages: () => ids,
      imageBytes: Buffer.alloc(4 * 1024 * 1024),
    });
    await expect(workspaceExport(queries, caller, "ws-1")).rejects.toMatchObject({
      code: "VALIDATION_ERROR", message: expect.stringMatching(/64 MiB.+without images/),
    });
    const reads = repositories.assetStorage.getMany.mock.calls.map(([ids]) => ids.length);
    expect(Math.max(...reads)).toBeLessThanOrEqual(4);
    expect(reads.reduce((sum, n) => sum + n, 0)).toBe(16);
    repositories.assetStorage.getMany.mockClear();
    repositories.imageReferences.listForRevisions.mockClear();
    const legacy = extractZipFiles(await workspaceExport(queries, caller, "ws-1", { includeImages: false }));
    expect(legacy.size).toBe(2);
    const manifest = JSON.parse(legacy.get("manifest.json")!);
    expect(manifest.format).toBe(1);
    expect(manifest.images).toBeUndefined();
    expect(legacy.get(manifest.documents[0].path)).toContain(markdown);
    expect(repositories.imageReferences.listForRevisions).not.toHaveBeenCalled();
    expect(repositories.assetStorage.getMany).not.toHaveBeenCalled();
  });
});
