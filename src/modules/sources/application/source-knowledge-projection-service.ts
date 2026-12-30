import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { fingerprintRevisionContent } from "@/modules/knowledge/domain/content";
import type { KnowledgeDocument } from "@/modules/knowledge/domain/document";
import { extractDocumentLinks, type ExtractedLink } from "@/modules/knowledge/domain/document-links";
import {
  CrossSourceMoveError,
  DocumentArchivedError,
  DocumentNotFoundError,
  FolderNotEmptyError,
  IntegrityViolationError,
  InvalidSourceMappingError,
  RevisionConflictError,
  SourceEntryConflictError,
  TreeCycleError,
  TreeNodeNotFoundError,
  ValidationError,
} from "@/modules/knowledge/domain/errors";
import { isRevisionContentUnchanged, type KnowledgeRevision } from "@/modules/knowledge/domain/revision";
import type { SourcePolicy } from "@/modules/knowledge/domain/source-policy";
import { normalizeFolderName, normalizeTreePosition } from "@/modules/knowledge/domain/tree-rules";
import type { RevisionLinks } from "@/modules/knowledge/ports/document-link-repository";
import type { TreeViewNode } from "@/modules/knowledge/ports/tree-repository";
import type {
  CreateHubDocumentInput,
  CreateRevisionInput,
  MoveTreeNodeInput,
} from "@/modules/knowledge/application/hub-knowledge-command-service";
import { assertActiveFolderAncestry } from "@/modules/knowledge/application/tree-validation";
import { requireSourceManagedSource } from "@/modules/knowledge/application/internal/tree-transaction";
import { batchesOf } from "@/shared/batches";
import { uuidv7 } from "@/shared/ids/uuidv7";
import type { SourceEntry } from "../domain/source-entry";
import type { SourceRepositories } from "../ports/unit-of-work";
import { SourceTreeDraft } from "./source-tree-draft";

export type SourceMappingInput = {
  sourceEntryId: string;
  externalId: string | null;
  sourcePath: string;
};

type ProjectDocumentInput = CreateHubDocumentInput & { mapping: SourceMappingInput };
type ProjectedDocument = { documentId: string; revisionId: string; treeNodeId: string };
type ProjectedRevision = { revisionId: string; revisionNo: number; changed: boolean };
/** `treeNodeId` is for a caller that names the folder as a parent in the same call. */
type ProjectFolderInput = { sourceId: string; mapping: SourceMappingInput; parentId: string | null; name: string; position?: number; treeNodeId?: string };
/** Without `to` the document comes back where it was, which must then be below active folders only. */
type RestoreDocumentInput = { documentId: string; to?: { parentId: string | null; position: number } };

/**
 * A command for many does to its items, in order, what the same command for one does: the same
 * checks, rows and positions, written in a few statements instead of about a dozen for each item.
 * When it refuses one of them, the transaction must not go on.
 */
export interface SourceKnowledgeProjectionService {
  projectDocument(caller: CallerContext, input: ProjectDocumentInput): Promise<ProjectedDocument>;
  projectDocuments(caller: CallerContext, inputs: readonly ProjectDocumentInput[]): Promise<ProjectedDocument[]>;
  projectRevision(caller: CallerContext, input: CreateRevisionInput): Promise<ProjectedRevision>;
  projectRevisions(caller: CallerContext, inputs: readonly CreateRevisionInput[]): Promise<ProjectedRevision[]>;
  projectFolder(caller: CallerContext, input: ProjectFolderInput): Promise<{ treeNodeId: string }>;
  projectFolders(caller: CallerContext, inputs: readonly ProjectFolderInput[]): Promise<{ treeNodeId: string }[]>;
  renameProjectedFolder(caller: CallerContext, input: { nodeId: string; name: string }): Promise<void>;
  archiveProjectedFolder(caller: CallerContext, nodeId: string): Promise<void>;
  archiveProjectedFolders(caller: CallerContext, nodeIds: readonly string[]): Promise<void>;
  restoreProjectedFolder(caller: CallerContext, nodeId: string): Promise<void>;
  restoreProjectedFolders(caller: CallerContext, nodeIds: readonly string[]): Promise<void>;
  moveProjectedNode(caller: CallerContext, input: MoveTreeNodeInput): Promise<void>;
  moveProjectedNodes(caller: CallerContext, inputs: readonly MoveTreeNodeInput[]): Promise<void>;
  archiveProjectedDocument(caller: CallerContext, documentId: string): Promise<void>;
  archiveProjectedDocuments(caller: CallerContext, documentIds: readonly string[]): Promise<void>;
  restoreProjectedDocument(caller: CallerContext, documentId: string): Promise<void>;
  restoreProjectedDocuments(caller: CallerContext, inputs: readonly RestoreDocumentInput[]): Promise<void>;
}

export type BoundProjectionSource = {
  id: string;
  workspaceId: string;
};

/**
 * What an owning orchestration has already read on this connection, under the Source lock, so that
 * its commands do not read it again (issue #9 item 17a). Without the hints, a command resolves the
 * binding and reads the tree itself.
 *
 * With `tree`, the owner also writes the tree: a command changes the draft, writes every row but the
 * places of nodes that already exist, and leaves those for the owner's one write of `tree.changes()`.
 */
export type BoundProjectionHints = {
  boundPolicy?: SourcePolicy;
  tree?: SourceTreeDraft;
  /** Links already extracted outside the transaction; must equal extractDocumentLinks(markdown). */
  linksOf?: (markdown: string) => ExtractedLink[];
};

/**
 * Documents revised at a time, and the characters of their new texts. The texts they have now, about
 * as long, are read to compare, and a Source can hold 256 MiB of them.
 */
const REVISIONS_AT_ONCE = 200;
const CHARACTERS_AT_ONCE = 16 * 1024 * 1024;

async function requireBoundSource(
  repositories: SourceRepositories,
  caller: CallerContext,
  bound: BoundProjectionSource,
  hints?: BoundProjectionHints,
): Promise<void> {
  // Hoisted fast path: the binding was already resolved once per Apply on
  // this connection under the Source X-lock. Only the cheap in-memory
  // workspaceId equality check repeats per command (no DB, no new locks).
  const source = hints?.boundPolicy ?? await requireSourceManagedSource(repositories, caller, bound.id);
  if (source.workspaceId !== bound.workspaceId || source.id !== bound.id) {
    throw new InvalidSourceMappingError("Bound source workspace changed during projection.");
  }
}

function requireMapping(mapping: SourceMappingInput): void {
  if (!mapping.sourceEntryId) throw new InvalidSourceMappingError("Projected objects require a preallocated SourceEntry ID.");
  if (!mapping.sourcePath) throw new InvalidSourceMappingError("Projected objects require a non-empty source path.");
  if (mapping.externalId !== null && mapping.externalId.length === 0) {
    throw new InvalidSourceMappingError("Projected external ID must be null or non-empty.");
  }
}

/** The SourceEntry that maps a new node. */
function entryOf(node: TreeViewNode, mapping: SourceMappingInput, contentHash: string | null, seenAt: Date): SourceEntry {
  return {
    id: mapping.sourceEntryId, sourceId: node.sourceId, externalId: mapping.externalId, sourcePath: mapping.sourcePath,
    entryType: node.nodeType, contentHash, documentId: node.documentId, treeNodeId: node.id, status: "ACTIVE",
    updatedBy: node.updatedBy, archivedBy: null, archivedAt: null, firstSeenAt: seenAt, lastSeenAt: seenAt,
  };
}

/**
 * Binds the §3 projection commands to the caller's already-open
 * SourceRepositories transaction and the authorized Source resolved by the
 * owning unit of work (spec §15.3).
 *
 * The returned commands never open a nested unit of work and never commit:
 * the owning orchestration commits once. Caller identity comes only from the
 * explicit first parameter of each command; a client-supplied sourceId or
 * mapping never overrides the bound scope — every command verifies its
 * target belongs to the bound Source and re-validates SOURCE_MANAGED
 * ownership, lifecycle, and transaction-scoped Workspace access on this
 * connection before writing. Projected objects and their SourceEntry mapping
 * are created in the same transaction from a preallocated sourceEntryId that
 * needs no preexisting committed row.
 *
 * The Source row stays locked for the whole transaction, and every writer of
 * its tree and documents takes that lock first. So the tree is read once, and
 * a node has no lock of its own.
 */
export function bindSourceProjection(
  repositories: SourceRepositories,
  bound: BoundProjectionSource,
  hints?: BoundProjectionHints,
): SourceKnowledgeProjectionService {
  const linksOf = hints?.linksOf ?? extractDocumentLinks;

  /** Runs a command on the owner's draft, or on one of its own whose places it then writes. */
  async function onTree<T>(caller: CallerContext, command: (tree: SourceTreeDraft) => Promise<T>): Promise<T> {
    await requireBoundSource(repositories, caller, bound, hints);
    if (hints?.tree) return command(hints.tree);
    const tree = new SourceTreeDraft(await repositories.tree.listBySource(bound.id));
    const result = await command(tree);
    await repositories.tree.updatePlacements(tree.changes(), caller.identity.id);
    return result;
  }

  function requireNode(tree: SourceTreeDraft, nodeId: string): TreeViewNode {
    const node = tree.nodes.get(nodeId);
    if (!node) throw new TreeNodeNotFoundError("Tree node was not found in this source.");
    return node;
  }

  async function requireNodeOfDocument(tree: SourceTreeDraft, documentId: string): Promise<TreeViewNode> {
    const node = tree.nodeOfDocument(documentId);
    if (node) return node;
    const document = await repositories.documents.findById(documentId);
    throw document?.sourceId === bound.id ? new TreeNodeNotFoundError("Document tree node was not found.") : new DocumentNotFoundError();
  }

  /** Refuses a folder that is archived, or that lies below an archived one; the top of the Source is always fine. */
  async function requireActiveFolder(tree: SourceTreeDraft, folderId: string | null): Promise<void> {
    if (folderId !== null) await assertActiveFolderAncestry(repositories, bound.id, folderId, tree.nodes);
  }

  /** An external id names one entry of the Source, archived ones included. */
  async function requireUnusedExternalIds(inputs: readonly { mapping: SourceMappingInput }[]): Promise<void> {
    const externalIds = inputs.flatMap(({ mapping }) => mapping.externalId ?? []);
    const repeated = new Set(externalIds).size !== externalIds.length;
    if (repeated || (await repositories.entries.findByExternalIds(bound.id, externalIds)).length > 0) throw new SourceEntryConflictError();
  }

  async function move(tree: SourceTreeDraft, node: TreeViewNode, parentId: string | null, position: number): Promise<void> {
    if (parentId !== null) {
      if (parentId === node.id) throw new TreeCycleError();
      if (!tree.nodes.has(parentId) && await repositories.tree.findById(parentId)) throw new CrossSourceMoveError();
      await requireActiveFolder(tree, parentId);
      if (tree.isWithin(parentId, node.id)) throw new TreeCycleError();
    }
    tree.place(node, parentId, position);
  }

  /** Writes the status that nodes of the draft now have, to them, their documents and their entries. */
  async function writeStatus(caller: CallerContext, nodes: readonly TreeViewNode[], status: "ACTIVE" | "ARCHIVED"): Promise<void> {
    const actor = caller.identity.id;
    const nodeIds = nodes.map((node) => node.id);
    await repositories.documents.updateStatuses(nodes.flatMap((node) => node.documentId ?? []), status, actor);
    await repositories.tree.updateStatuses(nodeIds, status, actor);
    await repositories.entries.updateStatuses(bound.id, nodeIds, status, actor, new Date());
  }

  async function revise(caller: CallerContext, inputs: readonly CreateRevisionInput[]): Promise<ProjectedRevision[]> {
    const documents = new Map((await repositories.documents.lockInSource(bound.id, inputs.map((input) => input.documentId))).map((document) => [document.id, document]));
    const currentIds = [...documents.values()].flatMap((document) => document.currentRevisionId ?? []);
    const current = new Map((await repositories.revisions.findByIds(currentIds)).map((revision) => [revision.documentId, revision]));
    const nextNumbers = await repositories.revisions.nextRevisionNumbers([...documents.keys()]);
    const createdAt = new Date();
    const added: KnowledgeRevision[] = [];
    const results = inputs.map((input) => {
      const document = documents.get(input.documentId);
      if (!document) throw new DocumentNotFoundError();
      if (document.status !== "ACTIVE") throw new DocumentArchivedError();
      const before = current.get(document.id);
      if (!before) throw new IntegrityViolationError("Document current revision is missing.");
      if (before.id !== input.expectedCurrentRevisionId) throw new RevisionConflictError();
      if (isRevisionContentUnchanged(before, input)) return { revisionId: before.id, revisionNo: before.revisionNo, changed: false };
      const { normalized: content, contentHash } = fingerprintRevisionContent(input);
      const revision = { id: uuidv7(), documentId: document.id, revisionNo: nextNumbers.get(document.id)!, ...content, contentHash, createdBy: caller.identity.id, createdAt };
      // The document's current one from here on, so another input for it conflicts.
      current.set(document.id, revision);
      added.push(revision);
      return { revisionId: revision.id, revisionNo: revision.revisionNo, changed: true };
    });
    await writeRevisions(caller, added);
    return results;
  }

  /** Stores revisions as the current ones of their documents, and what they link to as those documents' links. */
  async function writeRevisions(caller: CallerContext, revisions: readonly KnowledgeRevision[]): Promise<void> {
    const links: RevisionLinks[] = revisions.map(({ id, documentId, markdown }) => ({ documentId, revisionId: id, links: linksOf(markdown) }));
    await repositories.revisions.insertMany(revisions);
    await repositories.documents.setCurrentRevisions(links, caller.identity.id);
    await repositories.links.replaceForDocuments(links);
    await repositories.documents.assertCompleteMany(links.map(({ documentId }) => documentId));
    for (const { id, documentId, title } of revisions) {
      const node = hints?.tree?.nodeOfDocument(documentId);
      if (node) Object.assign(node, { currentRevisionId: id, title });
    }
  }

  const commands: SourceKnowledgeProjectionService = {
    projectDocument: async (caller, input) => (await commands.projectDocuments(caller, [input]))[0],
    async projectDocuments(caller, inputs) {
      for (const input of inputs) {
        if (input.sourceId !== bound.id) throw new InvalidSourceMappingError("Projected documents must target the bound authorized source.");
        requireMapping(input.mapping);
      }
      if (inputs.length === 0) return [];
      return onTree(caller, async (tree) => {
        await requireUnusedExternalIds(inputs);
        for (const parentId of new Set(inputs.map((input) => input.parentId))) await requireActiveFolder(tree, parentId);
        const actor = caller.identity.id;
        const now = new Date();
        const documents: KnowledgeDocument[] = [];
        const revisions: KnowledgeRevision[] = [];
        const nodes: TreeViewNode[] = [];
        const entries: SourceEntry[] = [];
        const results = inputs.map((input) => {
          const position = input.position === undefined ? undefined : normalizeTreePosition(input.position);
          const { normalized: content, contentHash } = fingerprintRevisionContent(input);
          const created = { documentId: uuidv7(), revisionId: uuidv7(), treeNodeId: uuidv7() };
          documents.push({
            id: created.documentId, sourceId: bound.id, currentRevisionId: null, status: "ACTIVE",
            createdBy: actor, updatedBy: actor, archivedBy: null, archivedAt: null, createdAt: now, updatedAt: now,
          });
          revisions.push({ id: created.revisionId, documentId: created.documentId, revisionNo: 1, ...content, contentHash, createdBy: actor, createdAt: now });
          const node: TreeViewNode = {
            id: created.treeNodeId, sourceId: bound.id, parentId: input.parentId, nodeType: "DOCUMENT",
            name: null, documentId: created.documentId, position: 0, status: "ACTIVE",
            updatedBy: actor, archivedBy: null, archivedAt: null,
            title: content.title, documentStatus: "ACTIVE", currentRevisionId: created.revisionId,
          };
          tree.add(node, position);
          nodes.push(node);
          entries.push(entryOf(node, input.mapping, contentHash, now));
          return created;
        });
        // Each row after the rows it points at. The nodes' places are final: all of them are in the draft by now.
        await repositories.documents.insertDrafts(documents);
        await writeRevisions(caller, revisions);
        await repositories.tree.insertMany(nodes);
        tree.markStored(nodes);
        await repositories.entries.insertMany(entries);
        return results;
      });
    },

    projectRevision: async (caller, input) => (await commands.projectRevisions(caller, [input]))[0],
    async projectRevisions(caller, inputs) {
      if (inputs.length === 0) return [];
      await requireBoundSource(repositories, caller, bound, hints);
      const results: ProjectedRevision[] = [];
      for (const batch of batchesOf(inputs, REVISIONS_AT_ONCE, (input) => input.markdown.length, CHARACTERS_AT_ONCE)) {
        results.push(...await revise(caller, batch));
      }
      return results;
    },

    projectFolder: async (caller, input) => (await commands.projectFolders(caller, [input]))[0],
    async projectFolders(caller, inputs) {
      for (const input of inputs) {
        if (input.sourceId !== bound.id) throw new InvalidSourceMappingError("Projected folders must target the bound authorized source.");
        requireMapping(input.mapping);
      }
      if (inputs.length === 0) return [];
      return onTree(caller, async (tree) => {
        await requireUnusedExternalIds(inputs);
        const now = new Date();
        const nodes: TreeViewNode[] = [];
        const entries: SourceEntry[] = [];
        for (const input of inputs) {
          // Checked as each is added: its parent may be the one before it.
          await requireActiveFolder(tree, input.parentId);
          const node: TreeViewNode = {
            id: input.treeNodeId ?? uuidv7(), sourceId: bound.id, parentId: input.parentId, nodeType: "FOLDER",
            name: normalizeFolderName(input.name), documentId: null, position: 0, status: "ACTIVE",
            updatedBy: caller.identity.id, archivedBy: null, archivedAt: null,
            title: null, documentStatus: null, currentRevisionId: null,
          };
          tree.add(node, input.position === undefined ? undefined : normalizeTreePosition(input.position));
          nodes.push(node);
          entries.push(entryOf(node, input.mapping, null, now));
        }
        await repositories.tree.insertMany(nodes);
        tree.markStored(nodes);
        await repositories.entries.insertMany(entries);
        return nodes.map((node) => ({ treeNodeId: node.id }));
      });
    },

    async renameProjectedFolder(caller, input) {
      const name = normalizeFolderName(input.name);
      await onTree(caller, async (tree) => {
        const node = requireNode(tree, input.nodeId);
        if (node.nodeType !== "FOLDER") throw new ValidationError("Only folders can be renamed.");
        if (node.status !== "ACTIVE") throw new ValidationError("Archived folders cannot be renamed.");
        await requireActiveFolder(tree, node.parentId);
        await repositories.tree.updateName(node.id, name, caller.identity.id);
        node.name = name;
        const linked = await repositories.entries.findByTreeNodeId(node.id);
        if (linked && linked.sourceId === bound.id) {
          await repositories.entries.update({ ...linked, updatedBy: caller.identity.id, lastSeenAt: new Date() });
        }
      });
    },

    archiveProjectedFolder: (caller, nodeId) => commands.archiveProjectedFolders(caller, [nodeId]),
    async archiveProjectedFolders(caller, nodeIds) {
      if (nodeIds.length === 0) return;
      await onTree(caller, async (tree) => {
        const archived: TreeViewNode[] = [];
        for (const nodeId of nodeIds) {
          const node = requireNode(tree, nodeId);
          if (node.nodeType !== "FOLDER") throw new ValidationError("Only folders can be archived.");
          if (node.status === "ARCHIVED") continue;
          await requireActiveFolder(tree, node.parentId);
          if (tree.children(node.id).some((child) => child.status === "ACTIVE")) throw new FolderNotEmptyError();
          node.status = "ARCHIVED";
          archived.push(node);
        }
        await writeStatus(caller, archived, "ARCHIVED");
      });
    },

    restoreProjectedFolder: (caller, nodeId) => commands.restoreProjectedFolders(caller, [nodeId]),
    async restoreProjectedFolders(caller, nodeIds) {
      if (nodeIds.length === 0) return;
      await onTree(caller, async (tree) => {
        const restored: TreeViewNode[] = [];
        for (const nodeId of nodeIds) {
          const node = requireNode(tree, nodeId);
          if (node.nodeType !== "FOLDER") throw new ValidationError("Only folders can be restored.");
          if (node.status === "ACTIVE") continue;
          await requireActiveFolder(tree, node.parentId);
          node.status = "ACTIVE";
          restored.push(node);
        }
        await writeStatus(caller, restored, "ACTIVE");
      });
    },

    moveProjectedNode: (caller, input) => commands.moveProjectedNodes(caller, [input]),
    async moveProjectedNodes(caller, inputs) {
      if (inputs.length === 0) return;
      await onTree(caller, async (tree) => {
        for (const { nodeId, newParentId, newPosition } of inputs) {
          const node = requireNode(tree, nodeId);
          if (node.status !== "ACTIVE") throw new ValidationError("Archived tree nodes cannot be moved.");
          await move(tree, node, newParentId, normalizeTreePosition(newPosition));
        }
      });
    },

    archiveProjectedDocument: (caller, documentId) => commands.archiveProjectedDocuments(caller, [documentId]),
    async archiveProjectedDocuments(caller, documentIds) {
      if (documentIds.length === 0) return;
      await onTree(caller, async (tree) => {
        const archived: TreeViewNode[] = [];
        for (const documentId of documentIds) {
          const node = await requireNodeOfDocument(tree, documentId);
          if (node.documentStatus === "ARCHIVED") continue;
          node.status = node.documentStatus = "ARCHIVED";
          archived.push(node);
        }
        await writeStatus(caller, archived, "ARCHIVED");
      });
    },

    restoreProjectedDocument: (caller, documentId) => commands.restoreProjectedDocuments(caller, [{ documentId }]),
    async restoreProjectedDocuments(caller, inputs) {
      if (inputs.length === 0) return;
      await onTree(caller, async (tree) => {
        const restored: TreeViewNode[] = [];
        for (const { documentId, to } of inputs) {
          const node = await requireNodeOfDocument(tree, documentId);
          // Only the place it comes back to is checked: the folder it leaves may be archived, and an
          // active document never stands below archived ancestry.
          if (to) await move(tree, node, to.parentId, normalizeTreePosition(to.position));
          if (node.documentStatus === "ACTIVE") continue;
          if (!to) await requireActiveFolder(tree, node.parentId);
          node.status = node.documentStatus = "ACTIVE";
          restored.push(node);
        }
        await writeStatus(caller, restored, "ACTIVE");
      });
    },
  };
  return commands;
}
