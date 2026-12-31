import { setImmediate as othersFirst } from "node:timers/promises";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { lockWorkspaceForMutation } from "@/modules/workspaces/application/workspace-mutation-guard";
import { parseGenericMarkdownText } from "@/modules/sources/adapters/generic-markdown-folder-adapter";
import type { ImportDiagnostic } from "@/modules/sources/domain/import-diagnostic";
import { importError, SourceImportError } from "@/modules/sources/domain/import-errors";
import { hashImportPlan, hashReadyImportSnapshot } from "@/modules/sources/domain/import-integrity";
import { DEFAULT_IMPORT_LIMITS, type ImportLimits } from "@/modules/sources/domain/import-limits";
import { compareImportText, isIgnoredImportPath, normalizeImportPath } from "@/modules/sources/domain/import-path";
import type { FolderImportPlan, ImportDiffSummary, ReadyImportAsset, ReadyImportContent, ReadyImportDocument, ImportPreviewChange } from "@/modules/sources/domain/import-plan";
import type { FinalizedImportSnapshotEntry, ImportSnapshot, ImportSnapshotEntry } from "@/modules/sources/domain/import-snapshot";
import type { SourceRepositories, SourceUnitOfWork } from "@/modules/sources/ports/unit-of-work";
import { translateKnownSnapshotAccessError } from "./import-snapshot-access";
import type { ImportMemoryBudget } from "./import-memory-budget";
import {
  blockedImportPlan,
  previewFromSnapshot,
  reconcileImportSnapshot,
  resolveImportPreviewNames,
  type ImportPreview,
} from "./reconcile-import-snapshot";

export type { ImportPreview } from "./reconcile-import-snapshot";

type Options = { limits?: ImportLimits; now?: () => Date; readyTtlMs?: number; memoryBudget?: ImportMemoryBudget };

type NormalizedEntry = {
  staged: ImportSnapshotEntry;
  sourcePath: string | null;
  sourcePathHash: string | null;
  ignored: boolean;
  diagnostics: ImportDiagnostic[];
};

function blocker(code: string, sourcePath: string | null, message: string): ImportDiagnostic {
  return { code, severity: "BLOCKING", sourcePath, message };
}

function hasBlocker(diagnostics: readonly ImportDiagnostic[]): boolean {
  return diagnostics.some((diagnostic) => diagnostic.severity === "BLOCKING");
}

const MAX_RESOLVED_TITLE_CHARS = 512;

function normalizeEntries(entries: ImportSnapshotEntry[]): NormalizedEntry[] {
  return entries.map((staged) => {
    const diagnostics = [...staged.diagnostics];
    try {
      const normalized = normalizeImportPath(staged.clientRelativePath);
      return {
        staged,
        sourcePath: normalized.sourcePath,
        sourcePathHash: normalized.sourcePathHash,
        ignored: isIgnoredImportPath(normalized.sourcePath),
        diagnostics,
      };
    } catch (error) {
      if (!(error instanceof SourceImportError)) throw error;
      diagnostics.push(blocker(error.code, staged.clientRelativePath, error.message));
      return { staged, sourcePath: null, sourcePathHash: null, ignored: false, diagnostics };
    }
  });
}

function applyCollisions(entries: NormalizedEntry[]): void {
  const groups = new Map<string, NormalizedEntry[]>();
  for (const entry of entries) {
    if (entry.ignored || entry.sourcePath === null) continue;
    const group = groups.get(entry.sourcePath) ?? [];
    group.push(entry);
    groups.set(entry.sourcePath, group);
  }
  for (const [sourcePath, group] of groups) {
    if (group.length < 2) continue;
    for (const entry of group) {
      entry.sourcePathHash = null;
      entry.diagnostics.push(blocker("PATH_COLLISION", sourcePath, `Multiple imported files normalize to ${sourcePath}.`));
    }
  }
}

function diagnosticChange(entry: NormalizedEntry): ImportPreviewChange {
  return {
    kind: entry.staged.entryType,
    sourcePath: entry.sourcePath ?? entry.staged.clientRelativePath,
    previousPath: null,
    labels: [],
    diagnostics: [...entry.diagnostics],
  };
}

function finalizedBase(entry: NormalizedEntry): FinalizedImportSnapshotEntry {
  return {
    ...entry.staged,
    sourcePath: entry.sourcePath,
    sourcePathHash: entry.sourcePathHash,
    uploadStatus: "RECEIVED",
    rawMarkdown: null,
    diagnostics: [...entry.diagnostics],
    previewChange: null,
  };
}

type PreparedFinalize = {
  persistedEntries: FinalizedImportSnapshotEntry[];
  snapshotHash: string;
  planHash: string;
  summary: ImportDiffSummary;
  plan: FolderImportPlan;
  hasBlockers: boolean;
  expiresAt: Date;
};

type FinalizePreparation =
  | { kind: "preview"; preview: ImportPreview }
  | { kind: "prepared"; artifacts: PreparedFinalize };

export class FinalizeFolderImportService {
  private readonly limits: ImportLimits;
  private readonly now: () => Date;
  private readonly readyTtlMs: number;
  private readonly memoryBudget?: ImportMemoryBudget;
  private readonly quotaLockTimeoutSeconds = 10;

  constructor(private readonly uow: SourceUnitOfWork, options: Options = {}) {
    this.limits = options.limits ?? DEFAULT_IMPORT_LIMITS;
    this.now = options.now ?? (() => new Date());
    this.readyTtlMs = options.readyTtlMs ?? 30 * 60 * 1000;
    this.memoryBudget = options.memoryBudget;
  }

  async finalize(caller: CallerContext, snapshotId: string): Promise<ImportPreview> {
    const budget = this.memoryBudget;
    if (!budget) return this.finalizeNow(caller, snapshotId);
    const bytes = await this.uow.run((repositories) => repositories.importSnapshotEntries.markdownBytes(snapshotId));
    return budget.run(bytes, () => this.finalizeNow(caller, snapshotId));
  }

  private async finalizeNow(caller: CallerContext, snapshotId: string): Promise<ImportPreview> {
    const now = this.now();
    // Lock order in both phases is snapshot → Source → Workspace. Phase A
    // holds no quota lock; only Phase B runs under runWithCreatorQuotaLock.
    const preparation = await this.uow.run((repositories) =>
      this.finalizePrepare(caller, snapshotId, now, repositories),
    );
    const preview =
      preparation.kind === "preview"
        ? preparation.preview
        : await this.uow.runWithCreatorQuotaLock(caller.identity.id, this.quotaLockTimeoutSeconds, async (repositories) =>
            this.finalizeCommit(caller, snapshotId, now, preparation.artifacts, repositories),
          );
    // Display-only names resolve in their own transaction, after both critical
    // sections have committed. Inside them it would widen the quota lock and
    // the snapshot/Source/Workspace row locks that §19 requires to stay short,
    // and resolveImportPreviewNames swallows errors — swallowing a
    // transaction-aborting error (a deadlock rolls the whole thing back) would
    // let a rolled-back finalize still report a READY preview.
    return this.uow.run((repositories) => resolveImportPreviewNames(repositories, preview));
  }

  private async finalizePrepare(
    caller: CallerContext,
    snapshotId: string,
    now: Date,
    repositories: SourceRepositories,
  ): Promise<FinalizePreparation> {
    const snapshot = await repositories.importSnapshots.lockById(snapshotId);
    if (!snapshot || snapshot.createdBy !== caller.identity.id) throw importError("IMPORT_SNAPSHOT_NOT_FOUND", "Import snapshot was not found.");
    if (snapshot.state === "READY") {
      return { kind: "preview", preview: previewFromSnapshot(snapshot, now) };
    }
    if (snapshot.state !== "BUILDING") throw importError("IMPORT_SNAPSHOT_NOT_BUILDING", "Only BUILDING snapshots can be finalized.");
    if (snapshot.expiresAt.getTime() <= now.getTime()) throw importError("IMPORT_SNAPSHOT_EXPIRED", "Import snapshot has expired.");
    const lockedSource = snapshot.sourceId === null ? null : await repositories.sources.lockById(snapshot.sourceId);
    try {
      await lockWorkspaceForMutation(repositories, caller, snapshot.workspaceId, "source-import");
    } catch (error) {
      throw translateKnownSnapshotAccessError(error);
    }

    if (snapshot.sourceId !== null) {
      if (!lockedSource) throw importError("IMPORT_SOURCE_NOT_FOUND", "Import source was not found.");
      if (lockedSource.syncVersion !== snapshot.basedOnVersion) {
        throw importError("SOURCE_VERSION_CONFLICT", "The source changed after this import snapshot was created.", {
          snapshotVersion: snapshot.basedOnVersion,
          currentVersion: lockedSource.syncVersion,
        });
      }
    }

    // Advisory pre-check: cheap reject for already-over-quota users before
    // parse/reconcile/canonical work. TOCTOU-unsafe by design — quota may
    // fill before Phase B, whose authoritative count is the real gate; Phase
    // A work is then discarded, which is correct.
    const advisoryReady = await repositories.importSnapshots.countActiveByCreatorAndState(caller.identity.id, "READY", now);
    if (advisoryReady >= this.limits.maxReadySnapshotsPerUser) {
      throw importError("IMPORT_READY_QUOTA_EXCEEDED", "Too many active READY import snapshots.");
    }

    const staged = await repositories.importSnapshotEntries.listBySnapshotId(snapshot.id);
    if (staged.some((entry) => entry.entryType === "DOCUMENT" && entry.uploadStatus !== "RECEIVED")) {
      throw importError("UPLOAD_INCOMPLETE", "Every Markdown file must be received before finalization.");
    }

    const normalized = normalizeEntries(staged);
    applyCollisions(normalized);
    const kept = normalized.filter((entry) => !entry.ignored);
    // Ignored files never reach a parse, so their received bytes have no use
    // past path normalization. Drop them before the kept entries are parsed so
    // the finalize peak does not include every ignored body.
    for (const entry of normalized) {
      if (entry.ignored) (entry.staged as { rawMarkdown: string | null }).rawMarkdown = null;
    }
    const documents: ReadyImportDocument[] = [];
    const assets: ReadyImportAsset[] = [];
    const finalized: FinalizedImportSnapshotEntry[] = [];
    const extraChanges: ImportPreviewChange[] = [];
    const blockedPaths = new Set<string>();

    for (const entry of kept.sort((left, right) => compareImportText(left.sourcePath ?? left.staged.clientRelativePath, right.sourcePath ?? right.staged.clientRelativePath) || compareImportText(left.staged.uploadKey, right.staged.uploadKey))) {
      let row = finalizedBase(entry);
      if (entry.staged.entryType === "DOCUMENT") {
        if (!hasBlocker(entry.diagnostics) && entry.sourcePath !== null && entry.staged.rawMarkdown !== null && entry.staged.sourceFileHash !== null) {
          try {
            const parsed = parseGenericMarkdownText({ sourcePath: entry.sourcePath, text: entry.staged.rawMarkdown, sourceFileHash: entry.staged.sourceFileHash, unreadableFrontmatter: "warn" });
            const diagnostics = [...entry.diagnostics, ...parsed.diagnostics];
            if (new TextEncoder().encode(JSON.stringify(parsed.metadata)).byteLength > this.limits.maxMetadataBytes) {
              diagnostics.push(blocker("METADATA_TOO_LARGE", entry.sourcePath, "Parsed frontmatter metadata exceeds the configured byte limit."));
            }
            const titleTooLong = Array.from(parsed.resolvedTitle).length > MAX_RESOLVED_TITLE_CHARS;
            if (titleTooLong) {
              diagnostics.push(blocker("TITLE_TOO_LONG", entry.sourcePath, `Resolved title exceeds the ${MAX_RESOLVED_TITLE_CHARS}-character storage limit; shorten the frontmatter title or H1.`));
            }
            entry.diagnostics = diagnostics;
            row = {
              ...row,
              externalId: parsed.externalId,
              resolvedTitle: titleTooLong ? null : parsed.resolvedTitle,
              titleSource: titleTooLong ? null : parsed.titleSource,
              markdown: parsed.markdown,
              metadata: parsed.metadata,
              revisionContentHash: parsed.revisionContentHash,
              reconciliationFingerprint: parsed.reconciliationFingerprint,
              diagnostics,
            };
            if (!hasBlocker(diagnostics)) {
              documents.push({
                sourcePath: parsed.sourcePath,
                uploadKey: entry.staged.uploadKey,
                externalId: parsed.externalId,
                title: parsed.resolvedTitle,
                markdown: parsed.markdown,
                metadata: parsed.metadata,
                revisionContentHash: parsed.revisionContentHash,
                reconciliationFingerprint: parsed.reconciliationFingerprint,
                diagnostics,
              });
            }
          } catch (error) {
            if (!(error instanceof SourceImportError)) throw error;
            entry.diagnostics.push(blocker(error.code, entry.sourcePath, error.message));
            row = { ...row, diagnostics: [...entry.diagnostics] };
          }
        }
        // `row.markdown` holds the canonical body now (or the entry was
        // skipped as blocked), so the raw upload is dead weight. Release it
        // before moving on rather than retaining every raw body until the
        // loop ends.
        (entry.staged as { rawMarkdown: string | null }).rawMarkdown = null;
        if (hasBlocker(entry.diagnostics)) extraChanges.push(diagnosticChange(entry));
        // One thread answers everybody: whoever else waits for it goes before the next note.
        await othersFirst();
      } else {
        if (!hasBlocker(entry.diagnostics) && entry.sourcePath !== null && entry.sourcePathHash !== null && entry.staged.assetContentHash !== null) {
          const metadata = {
            size: entry.staged.assetSize,
            lastModified: entry.staged.assetLastModified?.toISOString() ?? null,
          };
          assets.push({
            sourcePath: entry.sourcePath,
            sourcePathHash: entry.sourcePathHash,
            contentHash: entry.staged.assetContentHash,
            mimeType: entry.staged.mimeType,
            metadata,
            diagnostics: [...entry.diagnostics],
          });
          row = { ...row, metadata };
        }
        if (hasBlocker(entry.diagnostics)) extraChanges.push(diagnosticChange(entry));
      }
      if (hasBlocker(entry.diagnostics) && entry.sourcePath !== null) blockedPaths.add(entry.sourcePath);
      finalized.push(row);
    }

    const content: ReadyImportContent = {
      sourceBinding: { workspaceId: snapshot.workspaceId, sourceId: snapshot.sourceId, basedOnVersion: snapshot.basedOnVersion },
      documents,
      assets,
    };

    let plan;
    try {
      const current = snapshot.sourceId === null
        ? { documents: [], folders: [], assets: [] }
        : await repositories.importCanonicalState.load(snapshot.sourceId);
      plan = reconcileImportSnapshot(content, current, extraChanges, blockedPaths);
    } catch (error) {
      if (!(error instanceof SourceImportError)) throw error;
      const globalChange: ImportPreviewChange = {
        kind: "FOLDER",
        sourcePath: snapshot.rootName,
        previousPath: null,
        labels: [],
        diagnostics: [blocker(
          error.code === "CANONICAL_PATH_CONFLICT" ? "CANONICAL_SOURCE_PATH_CONFLICT" : error.code,
          null,
          error.message,
        )],
      };
      plan = blockedImportPlan(content, [...extraChanges, globalChange]);
    }

    const previewByPath = new Map(plan.preview.map((change) => [change.sourcePath, change]));
    const persistedEntries = finalized.map((entry) => ({ ...entry, previewChange: entry.sourcePath === null ? null : (previewByPath.get(entry.sourcePath) ?? null) }));
    const snapshotHash = hashReadyImportSnapshot(snapshot, persistedEntries);
    const planHash = hashImportPlan(plan);
    const expiresAt = new Date(now.getTime() + this.readyTtlMs);
    const hasBlockers = plan.summary.blockers > 0;

    return {
      kind: "prepared",
      artifacts: { persistedEntries, snapshotHash, planHash, summary: plan.summary, plan, hasBlockers, expiresAt },
    };
  }

  private async finalizeCommit(
    caller: CallerContext,
    snapshotId: string,
    now: Date,
    artifacts: PreparedFinalize,
    repositories: SourceRepositories,
  ): Promise<ImportPreview> {
    const snapshot = await repositories.importSnapshots.lockById(snapshotId);
    if (!snapshot || snapshot.createdBy !== caller.identity.id) throw importError("IMPORT_SNAPSHOT_NOT_FOUND", "Import snapshot was not found.");
    if (snapshot.state !== "BUILDING") throw importError("IMPORT_SNAPSHOT_STATE_CONFLICT", "Import snapshot state changed concurrently.");
    if (snapshot.expiresAt.getTime() <= now.getTime()) throw importError("IMPORT_SNAPSHOT_EXPIRED", "Import snapshot has expired.");
    const lockedSource = snapshot.sourceId === null ? null : await repositories.sources.lockById(snapshot.sourceId);
    try {
      await lockWorkspaceForMutation(repositories, caller, snapshot.workspaceId, "source-import");
    } catch (error) {
      throw translateKnownSnapshotAccessError(error);
    }

    if (snapshot.sourceId !== null) {
      if (!lockedSource) throw importError("IMPORT_SOURCE_NOT_FOUND", "Import source was not found.");
      if (lockedSource.syncVersion !== snapshot.basedOnVersion) {
        throw importError("SOURCE_VERSION_CONFLICT", "The source changed after this import snapshot was created.", {
          snapshotVersion: snapshot.basedOnVersion,
          currentVersion: lockedSource.syncVersion,
        });
      }
    }

    const activeReady = await repositories.importSnapshots.countActiveByCreatorAndState(caller.identity.id, "READY", now);
    if (activeReady >= this.limits.maxReadySnapshotsPerUser) {
      throw importError("IMPORT_READY_QUOTA_EXCEEDED", "Too many active READY import snapshots.");
    }

    await repositories.importSnapshotEntries.replaceFinalizedEntries(snapshot.id, artifacts.persistedEntries);
    await repositories.importSnapshots.markReady({
      snapshotId: snapshot.id,
      snapshotHash: artifacts.snapshotHash,
      planHash: artifacts.planHash,
      summary: artifacts.summary,
      plan: artifacts.plan,
      hasBlockers: artifacts.hasBlockers,
      finalizedAt: now,
      expiresAt: artifacts.expiresAt,
    });

    const ready: ImportSnapshot = {
      ...snapshot,
      state: "READY",
      snapshotHash: artifacts.snapshotHash,
      planHash: artifacts.planHash,
      summary: artifacts.summary,
      plan: artifacts.plan,
      hasBlockers: artifacts.hasBlockers,
      finalizedAt: now,
      expiresAt: artifacts.expiresAt,
    };
    return previewFromSnapshot(ready, now);
  }
}
