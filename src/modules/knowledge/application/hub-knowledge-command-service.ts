import type { CallerContext } from "@/modules/identity/domain/caller-context";
import type { KnowledgeUnitOfWork } from "../ports/unit-of-work";
import { createDocumentInTransaction, type CreateHubDocumentInput } from "./internal/create-document";
import { createFolderInTransaction } from "./internal/create-folder";
import { createRevisionInTransaction, type CreateRevisionInput, type CreateRevisionResult } from "./internal/create-revision";
import { moveTreeNodeInTransaction } from "./internal/move-tree-node";
import { renameFolderInTransaction } from "./internal/rename-folder";
import { reorderTreeNodeInTransaction } from "./internal/reorder-tree-node";
import { archiveDocumentInTransaction, restoreDocumentInTransaction } from "./internal/set-document-lifecycle";
import { archiveFolderInTransaction, restoreFolderInTransaction } from "./internal/set-folder-lifecycle";
import { duplicateDocumentInTransaction } from "./internal/duplicate-document";
import { setDocumentIconInTransaction } from "./internal/set-document-icon";
import { setDocumentLockInTransaction, type DocumentLockState } from "./internal/set-document-lock";

export type { CreateHubDocumentInput, CreateRevisionInput, DocumentLockState };

export type MoveTreeNodeInput = {
  nodeId: string;
  newParentId: string | null;
  newPosition: number;
};

/**
 * Phase 1 shared Hub command contract (plan §3, verbatim). Document, revision,
 * tree, and lifecycle operations are all implemented on the class below.
 */
export interface HubKnowledgeCommandService {
  createDocument(caller: CallerContext, input: CreateHubDocumentInput): Promise<{ documentId: string; revisionId: string; treeNodeId: string }>;
  duplicateDocument(caller: CallerContext, documentId: string): Promise<{ documentId: string; revisionId: string; treeNodeId: string }>;
  setDocumentIcon(caller: CallerContext, documentId: string, icon: string | null): Promise<{ icon: string | null }>;
  /** Locks (true) or unlocks (false) a page; any editor may do either (page lock design). No revision. */
  setDocumentLock(caller: CallerContext, documentId: string, locked: boolean): Promise<DocumentLockState>;
  createRevision(caller: CallerContext, input: CreateRevisionInput): Promise<CreateRevisionResult>;
  renameFolder(caller: CallerContext, input: { nodeId: string; name: string }): Promise<void>;
  createFolder(caller: CallerContext, input: { sourceId: string; parentId: string | null; name: string; position?: number }): Promise<{ treeNodeId: string }>;
  moveTreeNode(caller: CallerContext, input: MoveTreeNodeInput): Promise<void>;
  reorderTreeNode(caller: CallerContext, input: { nodeId: string; newPosition: number }): Promise<void>;
  archiveDocument(caller: CallerContext, documentId: string, expectedRevisionId?: string): Promise<void>;
  restoreDocument(caller: CallerContext, documentId: string): Promise<void>;
  archiveFolder(caller: CallerContext, treeNodeId: string): Promise<void>;
  restoreFolder(caller: CallerContext, treeNodeId: string): Promise<void>;
}

/**
 * Hub commands for HUB_MANAGED content. Every operation runs inside one READ
 * COMMITTED transaction (owned by the injected unit of work) following plan
 * §6: caller → resolve/lock Source on this connection → transaction-scoped
 * WorkspaceAccessPolicy → ACTIVE + ownership checks → locks/validation/writes.
 * Caller identity comes only from the explicit first parameter; command
 * payloads cannot carry caller or workspace authorization evidence, and no
 * force/bypass/isSync escape flag exists.
 *
 * Lifecycle operations additionally update the linked SourceEntry in the same
 * transaction when one exists, through the Knowledge linked-entry port.
 */
export class HubKnowledgeCommandServiceImpl implements HubKnowledgeCommandService {
  private readonly unitOfWork: KnowledgeUnitOfWork;

  constructor(unitOfWork: KnowledgeUnitOfWork, private readonly clock: () => Date = () => new Date()) {
    this.unitOfWork = unitOfWork;
  }

  async createDocument(
    caller: CallerContext,
    input: CreateHubDocumentInput,
  ): Promise<{ documentId: string; revisionId: string; treeNodeId: string }> {
    return this.unitOfWork.run((repositories) => createDocumentInTransaction(repositories, caller, input));
  }

  async createRevision(
    caller: CallerContext,
    input: CreateRevisionInput,
  ): Promise<CreateRevisionResult> {
    return this.unitOfWork.run((repositories) => createRevisionInTransaction(repositories, caller, input, this.clock()));
  }

  async duplicateDocument(
    caller: CallerContext,
    documentId: string,
  ): Promise<{ documentId: string; revisionId: string; treeNodeId: string }> {
    return this.unitOfWork.run((repositories) => duplicateDocumentInTransaction(repositories, caller, documentId));
  }

  async setDocumentIcon(caller: CallerContext, documentId: string, icon: string | null): Promise<{ icon: string | null }> {
    return this.unitOfWork.run((repositories) => setDocumentIconInTransaction(repositories, caller, documentId, icon));
  }

  async setDocumentLock(caller: CallerContext, documentId: string, locked: boolean): Promise<DocumentLockState> {
    return this.unitOfWork.run((repositories) => setDocumentLockInTransaction(repositories, caller, documentId, locked, this.clock()));
  }

  async createFolder(
    caller: CallerContext,
    input: { sourceId: string; parentId: string | null; name: string; position?: number },
  ): Promise<{ treeNodeId: string }> {
    return this.unitOfWork.run((repositories) => createFolderInTransaction(repositories, caller, input));
  }

  async renameFolder(caller: CallerContext, input: { nodeId: string; name: string }): Promise<void> {
    return this.unitOfWork.run((repositories) => renameFolderInTransaction(repositories, caller, input));
  }

  async moveTreeNode(caller: CallerContext, input: MoveTreeNodeInput): Promise<void> {
    return this.unitOfWork.run((repositories) => moveTreeNodeInTransaction(repositories, caller, input));
  }

  async reorderTreeNode(caller: CallerContext, input: { nodeId: string; newPosition: number }): Promise<void> {
    return this.unitOfWork.run((repositories) => reorderTreeNodeInTransaction(repositories, caller, input));
  }

  async archiveDocument(caller: CallerContext, documentId: string, expectedRevisionId?: string): Promise<void> {
    return this.unitOfWork.run((repositories) => archiveDocumentInTransaction(repositories, caller, documentId, expectedRevisionId));
  }

  async restoreDocument(caller: CallerContext, documentId: string): Promise<void> {
    return this.unitOfWork.run((repositories) => restoreDocumentInTransaction(repositories, caller, documentId));
  }

  async archiveFolder(caller: CallerContext, treeNodeId: string): Promise<void> {
    return this.unitOfWork.run((repositories) => archiveFolderInTransaction(repositories, caller, treeNodeId));
  }

  async restoreFolder(caller: CallerContext, treeNodeId: string): Promise<void> {
    return this.unitOfWork.run((repositories) => restoreFolderInTransaction(repositories, caller, treeNodeId));
  }
}
