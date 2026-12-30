import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { requireSourceManagedSource } from "@/modules/knowledge/application/internal/tree-transaction";
import { importError } from "@/modules/sources/domain/import-errors";
import type { CanonicalFolderState, FolderImportPlan, RevisionPayload, RevisionReference } from "@/modules/sources/domain/import-plan";
import type { ImportSnapshotEntry } from "@/modules/sources/domain/import-snapshot";
import type { KnowledgeSource } from "@/modules/sources/domain/source";
import type { SourceRepositories } from "@/modules/sources/ports/unit-of-work";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { adoptSourceExternalIds } from "./source-entry-mapping-service";
import { bindSourceProjection, type BoundProjectionHints } from "./source-knowledge-projection-service";
import { SourceTreeDraft } from "./source-tree-draft";

export type ImportApplyFailurePoint =
  | "after-folders"
  | "after-documents"
  | "after-revisions"
  | "after-assets"
  | "before-run";

export type ExecuteFolderImportPlanOptions = {
  stagingEntriesByUploadKey: ReadonlyMap<string, ImportSnapshotEntry>;
  /** The Source's folders, archived ones too, as the owning transaction read them under the Source lock. */
  folders: readonly CanonicalFolderState[];
  failurePoint?: ImportApplyFailurePoint;
  now?: () => Date;
  linksOf?: BoundProjectionHints["linksOf"];
};

function failAt(options: ExecuteFolderImportPlanOptions, point: ImportApplyFailurePoint): void {
  if (options.failurePoint === point) throw importError("TEST_IMPORT_FAILURE", `Injected import failure at ${point}.`);
}

function parentPath(path: string): string | null {
  const index = path.lastIndexOf("/");
  return index < 0 ? null : path.slice(0, index);
}

function isLegacyPayload(content: RevisionReference | RevisionPayload): content is RevisionPayload {
  return typeof (content as RevisionPayload).markdown === "string";
}

function resolveContent(
  stagingEntriesByUploadKey: ReadonlyMap<string, ImportSnapshotEntry>,
  content: RevisionReference | RevisionPayload,
): RevisionPayload {
  if (isLegacyPayload(content)) return content;
  const entry = stagingEntriesByUploadKey.get(content.uploadKey);
  if (!entry || entry.entryType !== "DOCUMENT" || entry.markdown === null || entry.revisionContentHash !== content.contentHash) {
    throw importError("IMPORT_SNAPSHOT_INTEGRITY_MISMATCH", "Staging entry referenced by the persisted plan is unavailable or changed; create a fresh preview before applying.");
  }
  return { title: content.title, markdown: entry.markdown, metadata: content.metadata, contentHash: content.contentHash };
}

/**
 * Applies a persisted plan in the order of spec §16.1. Each step takes all of its actions at once
 * and writes them in a few statements (list read batching design, "Folder sync"): the Source and
 * its Workspace stay locked until the last one, so none may take a round trip for each action.
 */
export async function executeFolderImportPlan(
  repositories: SourceRepositories,
  caller: CallerContext,
  source: KnowledgeSource,
  plan: FolderImportPlan,
  options: ExecuteFolderImportPlanOptions,
): Promise<void> {
  if (plan.planVersion !== "phase2:v2") throw importError("IMPORT_PLAN_VERSION_UNSUPPORTED", "Unsupported import plan version; create a fresh Preview.");
  if (plan.sourceBinding.workspaceId !== source.workspaceId) throw importError("IMPORT_PLAN_BINDING_MISMATCH", "Import plan Workspace binding does not match the Source.");
  if (plan.sourceBinding.sourceId !== null && plan.sourceBinding.sourceId !== source.id) throw importError("IMPORT_PLAN_BINDING_MISMATCH", "Import plan Source binding does not match the Source.");

  const now = options.now ?? (() => new Date());
  const actor = caller.identity.id;
  // The binding is resolved and the tree read once, here. From then on the tree changes in memory,
  // and where its nodes end up is written once, after the ordering pass. The commands below write
  // everything else. Post-Apply verification reads stay on the database.
  const boundPolicy = await requireSourceManagedSource(repositories, caller, source.id);
  const tree = new SourceTreeDraft(await repositories.tree.listBySource(source.id));
  const projection = bindSourceProjection(repositories, { id: source.id, workspaceId: source.workspaceId }, { boundPolicy, tree, linksOf: options.linksOf });
  const folderNodeByPath = new Map(options.folders.map((folder) => [folder.sourcePath, folder.treeNodeId]));
  const createdNodeByKey = new Map<string, string>();

  /** The folder at a path of the plan; null is the top of the Source. */
  function folderAt(path: string | null, role: string): string | null {
    if (path === null) return null;
    const nodeId = folderNodeByPath.get(path);
    if (!nodeId) throw importError("IMPORT_PLAN_PARENT_MISSING", `${role} ${path} is unavailable.`);
    return nodeId;
  }

  /**
   * Every sibling group this Apply mutates — membership, status, or position
   * alike — is renumbered once at the end (spec §16.1 "normalize sibling
   * positions", §23). `plan.ordering` alone is not enough: a document can be
   * archived out of one group while another is created or moved elsewhere,
   * and archive/restore never appear in the ordering pass at all.
   */
  const touchedParents = new Set<string | null>();
  /** Call it before the action moves the node: the group it leaves is touched too. */
  function touchGroupOf(treeNodeId: string): void {
    const node = tree.nodes.get(treeNodeId);
    if (node) touchedParents.add(node.parentId);
  }

  for (const action of plan.folders.restore) {
    touchGroupOf(action.treeNodeId);
    folderNodeByPath.set(action.sourcePath, action.treeNodeId);
  }
  await projection.restoreProjectedFolders(caller, plan.folders.restore.map((action) => action.treeNodeId));
  await projection.projectFolders(caller, plan.folders.create.map((action) => {
    const parentId = folderAt(action.parentPath, "Folder parent");
    touchedParents.add(parentId);
    // Named here, so that the folders after it can lie in it.
    const treeNodeId = uuidv7();
    folderNodeByPath.set(action.sourcePath, treeNodeId);
    createdNodeByKey.set(`folder:${action.sourcePath}`, treeNodeId);
    return {
      sourceId: source.id,
      mapping: { sourceEntryId: uuidv7(), externalId: null, sourcePath: action.sourcePath },
      parentId,
      name: action.name,
      position: action.desiredPosition,
      treeNodeId,
    };
  }));
  failAt(options, "after-folders");

  const projectedDocuments = await projection.projectDocuments(caller, plan.documents.create.map((action) => {
    const parentId = folderAt(action.parentPath, "Document parent");
    touchedParents.add(parentId);
    const content = resolveContent(options.stagingEntriesByUploadKey, action.content);
    return {
      sourceId: source.id,
      parentId,
      position: action.desiredPosition,
      title: content.title,
      markdown: content.markdown,
      metadata: content.metadata,
      mapping: { sourceEntryId: uuidv7(), externalId: action.externalId, sourcePath: action.sourcePath },
    };
  }));
  plan.documents.create.forEach((action, index) => createdNodeByKey.set(`document:${action.sourcePath}`, projectedDocuments[index].treeNodeId));

  // A document that is restored and moved goes straight to its new folder: the old one may be archived.
  const moves = new Map(plan.documents.move.map((action) => [action.treeNodeId, action]));
  const movedTo = (action: FolderImportPlan["documents"]["move"][number]) => {
    const parentId = folderAt(action.parentPath, "Moved document parent");
    touchedParents.add(parentId);
    return { parentId, position: action.desiredPosition };
  };
  await projection.restoreProjectedDocuments(caller, plan.documents.restore.map(({ documentId, treeNodeId }) => {
    touchGroupOf(treeNodeId);
    const move = moves.get(treeNodeId);
    moves.delete(treeNodeId);
    return { documentId, to: move && movedTo(move) };
  }));
  await projection.moveProjectedNodes(caller, [...moves.values()].map((action) => {
    touchGroupOf(action.treeNodeId);
    const { parentId, position } = movedTo(action);
    return { nodeId: action.treeNodeId, newParentId: parentId, newPosition: position };
  }));
  failAt(options, "after-documents");

  await projection.projectRevisions(caller, plan.documents.revise.map((action) => {
    const content = resolveContent(options.stagingEntriesByUploadKey, action.content);
    return {
      documentId: action.documentId,
      expectedCurrentRevisionId: action.expectedCurrentRevisionId,
      title: content.title,
      markdown: content.markdown,
      metadata: content.metadata,
    };
  }));
  await adoptSourceExternalIds(repositories, caller, source.id, plan.documents.adoptExternalId);
  const entries = new Map((await repositories.entries.findByIds(plan.documents.updateLocator.map((action) => action.entryId))).map((entry) => [entry.id, entry]));
  for (const action of plan.documents.updateLocator) {
    const entry = entries.get(action.entryId);
    if (!entry || entry.sourceId !== source.id || entry.entryType !== "DOCUMENT") throw importError("IMPORT_PLAN_ENTRY_MISSING", "Document SourceEntry referenced by the plan is unavailable.");
  }
  await repositories.entries.updateLocators(plan.documents.updateLocator, actor, now());
  failAt(options, "after-revisions");

  const timestamp = now();
  await repositories.assets.upsertMany(plan.assets.upsert.map(({ sourcePath, sourcePathHash, mimeType, contentHash, metadata }) => ({
    id: uuidv7(), sourceId: source.id, sourcePath, sourcePathHash, mimeType, contentHash, metadata, createdAt: timestamp, updatedAt: timestamp,
  })));
  for (const action of plan.documents.archive) touchGroupOf(action.treeNodeId);
  await projection.archiveProjectedDocuments(caller, plan.documents.archive.map((action) => action.documentId));
  await repositories.assets.deleteMany(source.id, plan.assets.remove.map((action) => action.assetId));
  for (const action of plan.folders.archive) {
    touchGroupOf(action.treeNodeId);
    folderNodeByPath.delete(action.sourcePath);
  }
  await projection.archiveProjectedFolders(caller, plan.folders.archive.map((action) => action.treeNodeId));
  failAt(options, "after-assets");

  for (const target of plan.ordering) {
    const nodeId = target.nodeKey.startsWith("tree:") ? target.nodeKey.slice("tree:".length) : createdNodeByKey.get(target.nodeKey);
    if (!nodeId) throw importError("IMPORT_PLAN_NODE_MISSING", `Ordering node ${target.nodeKey} is unavailable.`);
    const expectedParentId = folderAt(target.parentPath, "Ordering parent");
    touchedParents.add(expectedParentId);
    const node = tree.nodes.get(nodeId);
    if (!node || node.status !== "ACTIVE") throw importError("IMPORT_PLAN_NODE_MISSING", "Ordering target is unavailable in the bound Source.");
    if (node.parentId !== expectedParentId) {
      // Ordering is not allowed to silently reparent anything; reparenting belongs to the persisted move/create actions.
      throw importError("IMPORT_PLAN_PARENT_MISMATCH", `Ordering target parent does not match ${target.parentPath ?? "root"}.`);
    }
    node.position = target.position;
  }

  // Normalize sibling positions (spec §16.1, §23). The ordering pass above
  // sets raw desired positions for ACTIVE nodes only, so archived siblings
  // can still collide with them. Phase 1 owns the invariant and renumbers a
  // group over ALL of its members — `ORDER BY position, id` with no status
  // filter (tree-rules §8) — which keeps archived nodes inside the same
  // contiguous run rather than behind the active block, exactly as a Phase 1
  // move/reorder would leave them. Keeping its rule is what keeps
  // `placeNodeAtIndex`'s index arithmetic sound on the next sync.
  for (const parentId of touchedParents) tree.renumber(parentId);
  await repositories.tree.updatePlacements(tree.changes(), actor);

  // Defensive invariant: every desired active document must still sit beneath its persisted source-path parent.
  const placed = new Map((await repositories.tree.findByIds([...entries.values()].flatMap((entry) => entry.treeNodeId ?? []))).map((node) => [node.id, node]));
  for (const action of plan.documents.updateLocator) {
    const treeNodeId = entries.get(action.entryId)!.treeNodeId;
    if (!treeNodeId) continue;
    const expectedParentPath = parentPath(action.sourcePath);
    const expectedParentId = expectedParentPath === null ? null : folderNodeByPath.get(expectedParentPath) ?? null;
    const node = placed.get(treeNodeId);
    if (!node || node.parentId !== expectedParentId) throw importError("IMPORT_PLAN_PARENT_MISMATCH", "Document placement no longer matches the persisted import plan.");
  }
}
