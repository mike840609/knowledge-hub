import type { CatalogDocument } from "../domain/link-resolution";
import type { UntitledDocument } from "@/lib/untitled-hint";
import type { TreeChainNode } from "../domain/document-share-link";
import type { KnowledgeTreeNode } from "../domain/tree-node";

/** `untitled` here and below: only for a document titled "Untitled", what tells it from the next one. */
export type TreeViewNode = KnowledgeTreeNode & { title: string | null; untitled?: UntitledDocument; pageIcon?: string | null; documentStatus: "ACTIVE" | "ARCHIVED" | null; currentRevisionId: string | null };

export type DocumentSummaryOptions = {
  includeArchived?: boolean;
  excludeArchivedAncestors?: boolean;
  /** Home displays the path of an active document. */
  includeSourcePaths?: boolean;
};

export type DocumentSummary = {
  sourcePath?: string;
  /** The current revision of a Hub document with no text, icon or properties, whatever its title and history. */
  emptyRevisionId?: string;
  untitled?: UntitledDocument;
  documentId: string; sourceId: string; title: string; updatedAt: Date;
  ownership: "SOURCE_MANAGED" | "HUB_MANAGED";
  status: "ACTIVE" | "ARCHIVED"; sourceStatus: "ACTIVE" | "ARCHIVED";
  pageIcon?: string | null;
};

/** A document's current revision, without its body or metadata. */
export type CurrentRevisionSummary = { documentId: string; title: string; revisionId: string; revisionNo: number; updatedAt: Date };

export type DocumentLocation = { documentId: string; sourceId: string };

/** Where a node stands: under which parent, and at which place among its siblings. */
export type NodePlacement = { nodeId: string; parentId: string | null; position: number };

/** Only the fields shown or searched in the Copy for Agent picker. */
export type ContextChoice = DocumentLocation & { title: string; sourceName: string; sourcePath: string | null };

/** Link resolution also needs creation time when the picker opens around a document. */
export type ContextInventory = { choices: ContextChoice[]; catalog?: CatalogDocument[] };

export interface TreeRepository {
  /** Active, placed documents, by current revision time then document id. */
  loadContextInventory(workspaceId: string, includeCatalog: boolean): Promise<ContextInventory>;
  /** Whether the workspace inventory contains a document, archived items included. */
  hasDocumentsIncludingArchived(workspaceId: string): Promise<boolean>;
  /** Current metadata only; never loads document bodies, but for the first words of an untitled one. */
  listDocumentsByWorkspace(workspaceId: string, options: DocumentSummaryOptions): Promise<DocumentSummary[]>;
  /** The named documents in the workspace, with `getDocument()`'s visibility. Missing IDs are simply absent. */
  listDocumentsByIds(workspaceId: string, documentIds: readonly string[], includeArchived: boolean): Promise<DocumentSummary[]>;
  insert(node: KnowledgeTreeNode): Promise<void>;
  insertMany(nodes: readonly KnowledgeTreeNode[]): Promise<void>;
  findById(id: string): Promise<KnowledgeTreeNode | null>;
  /** Many nodes in few statements; missing ids are simply absent. */
  findByIds(ids: readonly string[]): Promise<KnowledgeTreeNode[]>;
  /** The one node that places a document (`uq_tree_one_document`), or null. */
  findByDocumentId(documentId: string): Promise<KnowledgeTreeNode | null>;
  lockById(id: string): Promise<KnowledgeTreeNode | null>;
  /** The nodes directly under one folder, or at the top of the Source, archived ones included, in sibling order. */
  listChildren(sourceId: string, parentId: string | null): Promise<KnowledgeTreeNode[]>;
  /** For a breadcrumb, return only the nodes on one document's path in this source. */
  listBySource(sourceId: string, pathToDocumentId?: string): Promise<TreeViewNode[]>;
  /**
   * The ACTIVE documents placed by ACTIVE nodes of one Source, newest current revision first
   * (ties by document id), at most `limit`. One query; never loads a body or metadata.
   */
  listCurrentRevisionSummaries(sourceId: string, limit: number): Promise<CurrentRevisionSummary[]>;
  /** The ACTIVE descendants of one folder, in `listBySource`'s projection and sibling order; the folder itself is not included. */
  listSubtree(sourceId: string, folderNodeId: string): Promise<TreeViewNode[]>;
  updateParent(nodeId: string, parentId: string | null, actorId: string): Promise<void>;
  updateName(nodeId: string, name: string, actorId: string): Promise<void>;
  /** Several nodes in one statement per batch; each node must exist. */
  updatePositions(updates: readonly { nodeId: string; position: number }[], actorId: string): Promise<void>;
  /** The same for a parent and a position together. */
  updatePlacements(placements: readonly NodePlacement[], actorId: string): Promise<void>;
  updateStatus(nodeId: string, status: "ACTIVE" | "ARCHIVED", actorId: string): Promise<void>;
  /** Many nodes in few statements; each must exist. */
  updateStatuses(nodeIds: readonly string[], status: "ACTIVE" | "ARCHIVED", actorId: string): Promise<void>;
  updateStatusForDocument(documentId: string, status: "ACTIVE" | "ARCHIVED", actorId: string): Promise<void>;
  hasDescendant(nodeId: string, possibleDescendantId: string): Promise<boolean>;
  /** The node, then each parent in turn through `parent_id`, at most 1000 nodes; empty when the node does not exist. */
  listChain(nodeId: string): Promise<TreeChainNode[]>;
  /**
   * Each document's own node, then each parent in turn through `parent_id`, at most 1000 nodes; a document that is not in
   * its Source has none. Batch a page of authorized documents across sources. Each chain stays in its own source.
   */
  listDocumentChains(documents: readonly DocumentLocation[]): Promise<Map<string, TreeChainNode[]>>;
}
