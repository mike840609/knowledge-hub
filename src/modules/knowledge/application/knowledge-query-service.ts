import type { UntitledDocument } from "@/lib/untitled-hint";
import { readAsCaller, syncCallerIdentity } from "@/modules/identity/application/sync-caller-identity";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import {
  IntegrityViolationError,
  RevisionNotFoundError,
  SourceNotFoundError,
  TreeNodeNotFoundError,
} from "../domain/errors";
import type { KnowledgeRevision, KnowledgeRevisionSummary } from "../domain/revision";
import type { SourcePolicy, SourceRole } from "../domain/source-policy";
import { collectAncestors } from "../domain/tree-rules";
import { requireSourcePolicy, requireVisibleDocument, visibleDocuments } from "./internal/require-visible-document";
import type { DocumentSummary, DocumentSummaryOptions, TreeViewNode } from "../ports/tree-repository";
import type { KnowledgeRepositories, KnowledgeUnitOfWork } from "../ports/unit-of-work";

export type SourceView = {
  id: string;
  workspaceId: string;
  name: string;
  sourceType: "FOLDER_SYNC" | "FILE_UPLOAD" | "HUB";
  status: "ACTIVE" | "ARCHIVED";
  ownership: "SOURCE_MANAGED" | "HUB_MANAGED";
  /** Marks the one Source an agent writes to; null for every other Source. Never decided from the name. */
  sourceRole?: SourceRole | null;
  syncVersion: number;
};

export type KnowledgeTreeItem =
  | {
      type: "folder";
      id: string;
      parentId: string | null;
      label: string;
      position: number;
      status: "ACTIVE" | "ARCHIVED";
    }
  | {
      type: "document";
      id: string;
      parentId: string | null;
      documentId: string;
      label: string;
      currentRevisionId: string;
      position: number;
      status: "ACTIVE" | "ARCHIVED";
      /** The page's chosen emoji, or null for the file glyph. */
      pageIcon?: string | null;
      /** Only for a document titled "Untitled": what tells it from the next one. */
      untitled?: UntitledDocument;
    };

export type KnowledgeRevisionView = {
  id: string;
  documentId: string;
  revisionNo: number;
  title: string;
  markdown: string;
  metadata: Record<string, unknown>;
  contentHash: string;
  createdBy: string;
  createdAt: Date;
  history?: KnowledgeRevision["history"];
};

/** Who locked a page and when (page lock design); a name, like a revision's author, for the Workspace's readers. */
export type DocumentLockView = { lockedBy: string; lockedByName: string | null; lockedAt: Date };

type CurrentRevision = {
  node: Extract<KnowledgeTreeItem, { type: "document" }>;
  revision: KnowledgeRevisionView;
  /** Only the ids attached to this revision, even if other revisions include more. */
  imageIds: ReadonlySet<string>;
};
type RevisionVisitor = (tree: readonly KnowledgeTreeItem[], batch: readonly CurrentRevision[]) => void;
type VisitOptions = {
  includeArchived?: boolean;
  /** Called once per available upload before the first batch that needs it. */
  visitImage?: (assetId: string, bytes: Uint8Array) => void;
};

export interface KnowledgeQueryService {
  hasDocumentsIncludingArchived(caller: CallerContext, workspaceId: string): Promise<boolean>;
  listDocumentSummaries(caller: CallerContext, workspaceId: string, input?: DocumentSummaryOptions): Promise<DocumentSummary[]>;
  listDocumentSummariesByIds(caller: CallerContext, workspaceId: string, documentIds: readonly string[], input?: { includeArchived?: boolean }): Promise<DocumentSummary[]>;
  listSources(caller: CallerContext, workspaceId: string, input?: { includeArchived?: boolean }): Promise<SourceView[]>;
  getSource(caller: CallerContext, sourceId: string, input?: { includeArchived?: boolean }): Promise<SourceView>;
  listTree(caller: CallerContext, sourceId: string, input?: { includeArchived?: boolean; pathToDocumentId?: string }): Promise<KnowledgeTreeItem[]>;
  /** Stream a Source's tree and current revisions in bounded batches inside one unit of work. */
  visitSourceCurrentRevisions(
    caller: CallerContext,
    sourceId: string,
    visitor: RevisionVisitor,
    input?: VisitOptions,
  ): Promise<void>;
  getDocument(caller: CallerContext, documentId: string, input?: { includeArchived?: boolean }): Promise<{ documentId: string; sourceId: string; workspaceId: string; status: "ACTIVE" | "ARCHIVED"; pageIcon: string | null; lock: DocumentLockView | null; currentRevision: KnowledgeRevisionView }>;
  /** Where each readable document lives, in one unit of work and without its revision; unreadable IDs are absent. */
  locateDocuments(caller: CallerContext, documentIds: readonly string[], input?: { includeArchived?: boolean }): Promise<Map<string, { sourceId: string; workspaceId: string }>>;
  getCurrentRevision(caller: CallerContext, documentId: string, input?: { includeArchived?: boolean }): Promise<KnowledgeRevisionView>;
  getRevision(caller: CallerContext, documentId: string, revisionNo: number, input?: { includeArchived?: boolean }): Promise<KnowledgeRevisionView>;
  listRevisions(caller: CallerContext, documentId: string, input?: { includeArchived?: boolean }): Promise<KnowledgeRevisionView[]>;
  listRevisionSummaries(caller: CallerContext, documentId: string, input?: { includeArchived?: boolean }): Promise<KnowledgeRevisionSummary[]>;
  getAncestors(caller: CallerContext, nodeId: string, input?: { includeArchived?: boolean }): Promise<KnowledgeTreeItem[]>;
}

async function visitRevisionImages(
  repositories: KnowledgeRepositories,
  sourceId: string,
  attachments: Map<string, Set<string>>,
  seen: Set<string>,
  visitImage: NonNullable<VisitOptions["visitImage"]>,
) {
  const pending: string[] = [];
  const references = await repositories.imageReferences.listForRevisions(sourceId, [...attachments.keys()]);
  for (const { revisionId, assetId } of references) {
    const ids = attachments.get(revisionId);
    if (!ids) continue;
    ids.add(assetId);
    if (seen.has(assetId)) continue;
    seen.add(assetId);
    pending.push(assetId);
  }
  // Uploaded images are at most 4 MiB each. Let the visitor enforce its
  // remaining budget after at most 16 MiB of reads, including for one large note.
  for (let i = 0; i < pending.length; i += 4) {
    const batch = pending.slice(i, i + 4);
    const images = await repositories.assetStorage.getMany(batch);
    for (const id of batch) {
      const bytes = images.get(id);
      if (bytes) visitImage(id, bytes);
    }
  }
}

function toRevisionView(revision: KnowledgeRevision): KnowledgeRevisionView {
  return {
    id: revision.id,
    documentId: revision.documentId,
    revisionNo: revision.revisionNo,
    title: revision.title,
    markdown: revision.markdown,
    metadata: { ...revision.metadata },
    contentHash: revision.contentHash,
    createdBy: revision.createdBy,
    createdAt: revision.createdAt,
    ...(revision.history ? { history: revision.history } : {}),
  };
}

function toSourceView(policy: SourcePolicy): SourceView {
  return {
    id: policy.id,
    workspaceId: policy.workspaceId,
    name: policy.name,
    sourceType: policy.sourceType,
    status: policy.status,
    ownership: policy.ownership,
    sourceRole: policy.sourceRole ?? null,
    syncVersion: policy.syncVersion,
  };
}

function toTreeItem(node: TreeViewNode, includeArchived: boolean): KnowledgeTreeItem | null {
  if (!includeArchived && node.status !== "ACTIVE") return null;
  if (node.nodeType === "FOLDER") {
    if (node.name === null) throw new IntegrityViolationError("A folder tree node is missing its name.");
    return { type: "folder", id: node.id, parentId: node.parentId, label: node.name, position: node.position, status: node.status };
  }
  if (!includeArchived && node.documentStatus !== "ACTIVE") return null;
  if (!node.documentId || node.title === null || node.currentRevisionId === null) {
    throw new IntegrityViolationError("A document tree node is missing its current revision.");
  }
  return {
    type: "document",
    id: node.id,
    parentId: node.parentId,
    documentId: node.documentId,
    label: node.title,
    currentRevisionId: node.currentRevisionId,
    position: node.position,
    status: node.status,
    pageIcon: node.pageIcon,
    ...(node.untitled ? { untitled: node.untitled } : {}),
  };
}

export class KnowledgeQueryServiceImpl implements KnowledgeQueryService {
  private readonly unitOfWork: KnowledgeUnitOfWork;

  constructor(unitOfWork: KnowledgeUnitOfWork) {
    this.unitOfWork = unitOfWork;
  }

  async hasDocumentsIncludingArchived(caller: CallerContext, workspaceId: string): Promise<boolean> {
    return readAsCaller(this.unitOfWork, caller, async (repositories) => {
      await syncCallerIdentity(repositories.users, caller);
      await repositories.workspaceAccess.requireWorkspaceRead(caller, workspaceId);
      return repositories.tree.hasDocumentsIncludingArchived(workspaceId);
    });
  }

  async listDocumentSummaries(caller: CallerContext, workspaceId: string, input: DocumentSummaryOptions = {}): Promise<DocumentSummary[]> {
    return readAsCaller(this.unitOfWork, caller, async (repositories) => {
      await syncCallerIdentity(repositories.users, caller);
      await repositories.workspaceAccess.requireWorkspaceRead(caller, workspaceId);
      return repositories.tree.listDocumentsByWorkspace(workspaceId, input);
    });
  }

  async listDocumentSummariesByIds(
    caller: CallerContext,
    workspaceId: string,
    documentIds: readonly string[],
    input: { includeArchived?: boolean } = {},
  ): Promise<DocumentSummary[]> {
    return readAsCaller(this.unitOfWork, caller, async (repositories) => {
      await syncCallerIdentity(repositories.users, caller);
      await repositories.workspaceAccess.requireWorkspaceRead(caller, workspaceId);
      return repositories.tree.listDocumentsByIds(workspaceId, documentIds, input.includeArchived ?? false);
    });
  }

  async listSources(caller: CallerContext, workspaceId: string, input: { includeArchived?: boolean } = {}): Promise<SourceView[]> {
    return readAsCaller(this.unitOfWork, caller, async (repositories) => {
      await syncCallerIdentity(repositories.users, caller);
      await repositories.workspaceAccess.requireMembership(caller, workspaceId);
      const policies = await repositories.sourcePolicy.listByWorkspaceId(workspaceId, input);
      return policies.map(toSourceView);
    });
  }

  async getSource(caller: CallerContext, sourceId: string, input: { includeArchived?: boolean } = {}): Promise<SourceView> {
    return readAsCaller(this.unitOfWork, caller, async (repositories) => {
      await syncCallerIdentity(repositories.users, caller);
      const policy = await requireSourcePolicy(repositories, sourceId);
      await repositories.workspaceAccess.requireMembership(caller, policy.workspaceId);
      if (!input.includeArchived && policy.status !== "ACTIVE") throw new SourceNotFoundError();
      return toSourceView(policy);
    });
  }

  async listTree(caller: CallerContext, sourceId: string, input: { includeArchived?: boolean; pathToDocumentId?: string } = {}): Promise<KnowledgeTreeItem[]> {
    const includeArchived = input.includeArchived ?? false;
    return readAsCaller(this.unitOfWork, caller, async (repositories) => {
      await syncCallerIdentity(repositories.users, caller);
      const policy = await requireSourcePolicy(repositories, sourceId);
      await repositories.workspaceAccess.requireMembership(caller, policy.workspaceId);
      if (!includeArchived && policy.status !== "ACTIVE") return [];
      const nodes = await repositories.tree.listBySource(sourceId, input.pathToDocumentId);
      return nodes.flatMap((node) => {
        const item = toTreeItem(node, includeArchived);
        return item ? [item] : [];
      });
    });
  }

  async visitSourceCurrentRevisions(
    caller: CallerContext,
    sourceId: string,
    visitor: RevisionVisitor,
    input: VisitOptions = {},
  ): Promise<void> {
    const includeArchived = input.includeArchived ?? false;
    // Limit read-ahead before the visitor checks the export cap. At 3.5 MiB per
    // saved document, 16 revisions hold up to 56 MiB of Markdown per query.
    const batchSize = 16;
    await readAsCaller(this.unitOfWork, caller, async (repositories) => {
      await syncCallerIdentity(repositories.users, caller);
      const policy = await requireSourcePolicy(repositories, sourceId);
      await repositories.workspaceAccess.requireMembership(caller, policy.workspaceId);
      if (!includeArchived && policy.status !== "ACTIVE") return;
      const nodes = await repositories.tree.listBySource(sourceId);
      const tree = nodes.flatMap((node) => {
        const item = toTreeItem(node, includeArchived);
        return item ? [item] : [];
      });
      const documentNodes = tree.filter((node): node is Extract<KnowledgeTreeItem, { type: "document" }> => node.type === "document");
      const seenImages = new Set<string>();
      for (let start = 0; start < documentNodes.length; start += batchSize) {
        const slice = documentNodes.slice(start, start + batchSize);
        const revisionIds = [...new Set(slice.map((node) => node.currentRevisionId))];
        const revisions = await repositories.revisions.findByIds(revisionIds);
        const revisionsById = new Map(revisions.map((revision) => [revision.id, revision]));
        const resolved: CurrentRevision[] = [];
        const attachments = new Map<string, Set<string>>();
        for (const node of slice) {
          let current = revisionsById.get(node.currentRevisionId);
          if (!current || current.documentId !== node.documentId) {
            // Under READ COMMITTED, a concurrent autosave can advance current_revision_id
            // and prune the previous WORKING revision between listBySource and findByIds.
            const latest = await repositories.revisions.findCurrent(node.documentId);
            if (!latest || latest.documentId !== node.documentId) {
              throw new IntegrityViolationError("Document current revision is missing.");
            }
            current = latest;
          }
          const imageIds = new Set<string>();
          if (input.visitImage && policy.ownership === "HUB_MANAGED" && current.markdown.includes("![")) {
            attachments.set(current.id, imageIds);
          }
          resolved.push({ node, revision: toRevisionView(current), imageIds });
        }
        if (input.visitImage && attachments.size) {
          await visitRevisionImages(repositories, sourceId, attachments, seenImages, input.visitImage);
        }
        visitor(tree, resolved);
      }
    });
  }

  async getDocument(
    caller: CallerContext,
    documentId: string,
    input: { includeArchived?: boolean } = {},
  ): Promise<{ documentId: string; sourceId: string; workspaceId: string; status: "ACTIVE" | "ARCHIVED"; pageIcon: string | null; lock: DocumentLockView | null; currentRevision: KnowledgeRevisionView }> {
    return readAsCaller(this.unitOfWork, caller, async (repositories) => {
      const { document, policy } = await requireVisibleDocument(repositories, caller, documentId, input.includeArchived ?? false);
      const current = await repositories.revisions.findCurrent(document.id);
      if (!current) throw new IntegrityViolationError("Document current revision is missing.");
      return {
        documentId: document.id,
        sourceId: document.sourceId,
        workspaceId: policy.workspaceId,
        status: document.status,
        pageIcon: document.pageIcon ?? null,
        lock: document.lockedBy && document.lockedAt
          ? { lockedBy: document.lockedBy, lockedByName: (await repositories.users.findById(document.lockedBy))?.name ?? null, lockedAt: document.lockedAt }
          : null,
        currentRevision: toRevisionView(current),
      };
    });
  }

  async locateDocuments(caller: CallerContext, documentIds: readonly string[], input: { includeArchived?: boolean } = {}): Promise<Map<string, { sourceId: string; workspaceId: string }>> {
    if (documentIds.length === 0) return new Map();
    return readAsCaller(this.unitOfWork, caller, async (repositories) => {
      const found = await visibleDocuments(repositories, caller, documentIds, input.includeArchived ?? false);
      return new Map([...found].map(([documentId, { document, policy }]) => [documentId, { sourceId: document.sourceId, workspaceId: policy.workspaceId }]));
    });
  }

  async getCurrentRevision(caller: CallerContext, documentId: string, input: { includeArchived?: boolean } = {}): Promise<KnowledgeRevisionView> {
    return readAsCaller(this.unitOfWork, caller, async (repositories) => {
      const { document } = await requireVisibleDocument(repositories, caller, documentId, input.includeArchived ?? false);
      const current = await repositories.revisions.findCurrent(document.id);
      if (!current) throw new IntegrityViolationError("Document current revision is missing.");
      return toRevisionView(current);
    });
  }

  async getRevision(caller: CallerContext, documentId: string, revisionNo: number, input: { includeArchived?: boolean } = {}): Promise<KnowledgeRevisionView> {
    return readAsCaller(this.unitOfWork, caller, async (repositories) => {
      const { document } = await requireVisibleDocument(repositories, caller, documentId, input.includeArchived ?? false);
      const revision = await repositories.revisions.findByRevisionNo(document.id, revisionNo);
      if (!revision) throw new RevisionNotFoundError();
      return toRevisionView(revision);
    });
  }

  async listRevisions(caller: CallerContext, documentId: string, input: { includeArchived?: boolean } = {}): Promise<KnowledgeRevisionView[]> {
    return readAsCaller(this.unitOfWork, caller, async (repositories) => {
      const { document } = await requireVisibleDocument(repositories, caller, documentId, input.includeArchived ?? false);
      const revisions = await repositories.revisions.listByDocument(document.id);
      return revisions.map(toRevisionView);
    });
  }

  async listRevisionSummaries(caller: CallerContext, documentId: string, input: { includeArchived?: boolean } = {}): Promise<KnowledgeRevisionSummary[]> {
    return readAsCaller(this.unitOfWork, caller, async (repositories) => {
      const { document } = await requireVisibleDocument(repositories, caller, documentId, input.includeArchived ?? false);
      return repositories.revisions.listSummariesByDocument(document.id);
    });
  }

  async getAncestors(caller: CallerContext, nodeId: string, input: { includeArchived?: boolean } = {}): Promise<KnowledgeTreeItem[]> {
    const includeArchived = input.includeArchived ?? false;
    return readAsCaller(this.unitOfWork, caller, async (repositories) => {
      await syncCallerIdentity(repositories.users, caller);
      const node = await repositories.tree.findById(nodeId);
      if (!node) throw new TreeNodeNotFoundError();
      const policy = await requireSourcePolicy(repositories, node.sourceId);
      await repositories.workspaceAccess.requireMembership(caller, policy.workspaceId);
      if (!includeArchived && policy.status !== "ACTIVE") throw new TreeNodeNotFoundError();
      if (!includeArchived && node.status !== "ACTIVE") throw new TreeNodeNotFoundError();
      const chain = collectAncestors(await repositories.tree.listBySource(node.sourceId), nodeId);
      return chain.flatMap((ancestor) => {
        const item = toTreeItem(ancestor, includeArchived);
        return item ? [item] : [];
      });
    });
  }
}
