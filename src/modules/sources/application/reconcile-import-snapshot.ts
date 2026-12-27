import type { ImportSafetySummary } from "../domain/import-safety";
import { importError } from "@/modules/sources/domain/import-errors";
import { compareImportText } from "@/modules/sources/domain/import-path";
import type { ImportSnapshot } from "@/modules/sources/domain/import-snapshot";
import { reconcileFolderImport } from "@/modules/sources/domain/import-reconciler";
import type {
  CanonicalImportState,
  FolderImportPlan,
  ImportDiffSummary,
  ImportPreviewChange,
  ReadyImportContent,
} from "@/modules/sources/domain/import-plan";

export type ImportPreview = {
  snapshotId: string;
  importScope?: import("../domain/import-scope").ImportScope;
  planHash?: string | null;
  safety?: ImportSafetySummary;
  state: "READY" | "APPLIED" | "STALE";
  expired: boolean;
  workspaceId: string;
  /** Human-readable Workspace name; null when the lookup fails. Never throws. */
  workspaceName: string | null;
  sourceId: string | null;
  /** Human-readable Source name for existing Sources; null for new Sources or failed lookups. */
  sourceName: string | null;
  proposedSourceName: string | null;
  /** For a new Source: an active one in this Workspace that already has its name. `updatable`: a folder feeds it. */
  sameNameSource?: { id: string; name: string; updatable: boolean };
  basedOnVersion: number | null;
  expiresAt: Date;
  hasBlockers: boolean;
  summary: ImportDiffSummary;
  changes: ImportPreviewChange[];
};

function emptySummary(): ImportDiffSummary {
  return {
    documents: { added: 0, updated: 0, moved: 0, renamed: 0, archived: 0, restored: 0, unchanged: 0 },
    folders: { added: 0, archived: 0, restored: 0 },
    assets: { added: 0, updated: 0, removed: 0, unchanged: 0 },
    warnings: 0,
    blockers: 0,
    affectedDocuments: 0,
    changed: false,
  };
}

export function summarizeImportChanges(changes: readonly ImportPreviewChange[]): ImportDiffSummary {
  const summary = emptySummary();
  for (const change of changes) {
    for (const diagnostic of change.diagnostics) {
      if (diagnostic.severity === "WARNING") summary.warnings += 1;
      else summary.blockers += 1;
    }
    const labels = new Set(change.labels);
    if (change.kind === "DOCUMENT") {
      if (labels.has("ADDED")) summary.documents.added += 1;
      if (labels.has("UPDATED")) summary.documents.updated += 1;
      if (labels.has("MOVED")) summary.documents.moved += 1;
      if (labels.has("RENAMED")) summary.documents.renamed += 1;
      if (labels.has("ARCHIVED")) summary.documents.archived += 1;
      if (labels.has("RESTORED")) summary.documents.restored += 1;
      if (labels.has("UNCHANGED")) summary.documents.unchanged += 1;
      if ([...labels].some((label) => label !== "UNCHANGED")) summary.affectedDocuments += 1;
    } else if (change.kind === "FOLDER") {
      if (labels.has("ADDED")) summary.folders.added += 1;
      if (labels.has("ARCHIVED")) summary.folders.archived += 1;
      if (labels.has("RESTORED")) summary.folders.restored += 1;
    } else {
      if (labels.has("ADDED")) summary.assets.added += 1;
      if (labels.has("UPDATED")) summary.assets.updated += 1;
      if (labels.has("REMOVED")) summary.assets.removed += 1;
      if (labels.has("UNCHANGED")) summary.assets.unchanged += 1;
    }
    if ([...labels].some((label) => label !== "UNCHANGED")) summary.changed = true;
  }
  return summary;
}

function sortChanges(changes: ImportPreviewChange[]): ImportPreviewChange[] {
  return changes.sort((left, right) => compareImportText(left.sourcePath, right.sourcePath) || compareImportText(left.kind, right.kind));
}

export function reconcileImportSnapshot(
  content: ReadyImportContent,
  current: CanonicalImportState,
  extraChanges: ImportPreviewChange[] = [],
  blockedPaths: ReadonlySet<string> = new Set(),
): FolderImportPlan {
  const plan = reconcileFolderImport(content, current, blockedPaths);
  plan.preview = sortChanges([...plan.preview, ...extraChanges]);
  plan.summary = summarizeImportChanges(plan.preview);
  return plan;
}

export function blockedImportPlan(content: ReadyImportContent, changes: ImportPreviewChange[]): FolderImportPlan {
  const preview = sortChanges([...changes]);
  return {
    planVersion: "phase2:v2",
    sourceBinding: content.sourceBinding,
    folders: { create: [], restore: [], archive: [] },
    documents: { create: [], restore: [], move: [], revise: [], archive: [], adoptExternalId: [], updateLocator: [] },
    assets: { upsert: [], remove: [] },
    ordering: [],
    preview,
    summary: summarizeImportChanges(preview),
  };
}

export function previewFromSnapshot(snapshot: ImportSnapshot, now: Date): ImportPreview {
  if (snapshot.state !== "READY" && snapshot.state !== "APPLIED" && snapshot.state !== "STALE") {
    throw importError("IMPORT_SNAPSHOT_NOT_READY", "Import snapshot does not have a persisted Preview.");
  }
  if (!snapshot.plan || !snapshot.summary) {
    throw importError("IMPORT_SNAPSHOT_INVALID", "Import snapshot is missing its persisted plan or summary.");
  }
  return {
    snapshotId: snapshot.id,
    ...(snapshot.importScope ? { importScope: snapshot.importScope } : {}),
    planHash: snapshot.planHash,
    state: snapshot.state,
    expired: snapshot.expiresAt.getTime() <= now.getTime(),
    workspaceId: snapshot.workspaceId,
    workspaceName: null,
    sourceId: snapshot.sourceId,
    sourceName: null,
    proposedSourceName: snapshot.proposedSourceName,
    basedOnVersion: snapshot.basedOnVersion,
    expiresAt: snapshot.expiresAt,
    hasBlockers: snapshot.hasBlockers,
    summary: snapshot.summary,
    changes: snapshot.plan.preview,
  };
}

/** Minimal repository surface needed to resolve human-readable preview names. */
export type ImportPreviewNameSources = {
  workspaces: { findById(workspaceId: string): Promise<{ name: string } | null> };
  sources: {
    findById(sourceId: string): Promise<{ name: string } | null>;
    findByWorkspaceId(workspaceId: string): Promise<{ id: string; name: string; ownership: string }[]>;
  };
};

/**
 * Attaches workspaceName/sourceName to a preview built by previewFromSnapshot.
 * Name lookups never throw: any failure (missing row, database error) falls
 * back to null and the UI renders the id or proposed name instead.
 */
export async function resolveImportPreviewNames(
  repositories: ImportPreviewNameSources,
  preview: ImportPreview,
): Promise<ImportPreview> {
  let workspaceName: string | null = null;
  try {
    workspaceName = (await repositories.workspaces.findById(preview.workspaceId))?.name ?? null;
  } catch {
    workspaceName = null;
  }
  let sourceName: string | null = null;
  if (preview.sourceId !== null) {
    try {
      sourceName = (await repositories.sources.findById(preview.sourceId))?.name ?? null;
    } catch {
      sourceName = null;
    }
  }
  const sameNameSource = preview.sourceId === null && preview.proposedSourceName !== null
    ? await findSameName(repositories, preview.workspaceId, preview.proposedSourceName) : undefined;
  return { ...preview, workspaceName, sourceName, ...(sameNameSource ? { sameNameSource } : {}) };
}

/** Names as a reader tells them apart: neither case nor the spaces around one make it another. */
async function findSameName(repositories: ImportPreviewNameSources, workspaceId: string, proposed: string): Promise<ImportPreview["sameNameSource"]> {
  const key = (name: string) => name.trim().toLowerCase();
  try {
    const same = (await repositories.sources.findByWorkspaceId(workspaceId)).filter((source) => key(source.name) === key(proposed));
    const found = same.find((source) => source.ownership === "SOURCE_MANAGED") ?? same[0];
    return found && { id: found.id, name: found.name, updatable: found.ownership === "SOURCE_MANAGED" };
  } catch {
    return undefined;
  }
}
