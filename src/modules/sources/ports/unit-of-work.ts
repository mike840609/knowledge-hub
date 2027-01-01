import type { PersonalProfileRepository } from "@/modules/personal/ports/personal-profile-repository";
import type { SyncRunChangeRepository } from "./sync-run-change-repository";
import type { DocumentReadProgressRepository } from "@/modules/personal/ports/document-read-progress-repository";
import type { KnowledgeRepositories, TransactionOptions } from "@/modules/knowledge/ports/unit-of-work";
import type { AssetRepository } from "./asset-repository";
import type { OwnImageRepository } from "./own-image-repository";
import type { UnusedImageRepository } from "./unused-image-repository";
import type { EntryRepository } from "./entry-repository";
import type { SourceRepository } from "./source-repository";
import type { SyncRunRepository } from "./sync-run-repository";
import type { ImportSnapshotRepository } from "./import-snapshot-repository";
import type { ImportSnapshotEntryRepository } from "./import-snapshot-entry-repository";
import type { ImportCanonicalStateRepository } from "./import-canonical-state-repository";

import type { WorkspaceRepository } from "@/modules/workspaces/ports/workspace-repository";
import type { WorkspaceMembershipRepository } from "@/modules/workspaces/ports/workspace-membership-repository";
import type { WorkspaceAuditEventRepository } from "@/modules/workspaces/ports/workspace-audit-event-repository";
import type { ExternalIdentityLinkRepository } from "@/modules/identity/ports/external-identity-link-repository";

export type SourceRepositories = KnowledgeRepositories & {
  sources: SourceRepository;
  entries: EntryRepository;
  assets: AssetRepository;
  ownImages: OwnImageRepository;
  unusedImages: UnusedImageRepository;
  syncRuns: SyncRunRepository;
  syncRunChanges: SyncRunChangeRepository;
  documentReadProgress: DocumentReadProgressRepository;
  personalProfile: PersonalProfileRepository;
  importSnapshots: ImportSnapshotRepository;
  importSnapshotEntries: ImportSnapshotEntryRepository;
  importCanonicalState: ImportCanonicalStateRepository;
  workspaces: WorkspaceRepository;
  workspaceMemberships: WorkspaceMembershipRepository;
  auditEvents: WorkspaceAuditEventRepository;
  identityLinks: ExternalIdentityLinkRepository;
};

export interface SourceUnitOfWork {
  run<T>(work: (repositories: SourceRepositories) => Promise<T>, options?: TransactionOptions): Promise<T>;
  /** SELECT-only work, without the BEGIN/COMMIT of `run`. */
  read<T>(work: (repositories: SourceRepositories) => Promise<T>): Promise<T>;
  /**
   * Serializes import quota checks per creator across the full transaction.
   * The creator lock is acquired on the backing connection before the
   * transaction begins and released only after commit/rollback, so a
   * concurrent quota check cannot pass on still-uncommitted state.
   */
  runWithCreatorQuotaLock<T>(
    creatorId: string,
    timeoutSeconds: number,
    work: (repositories: SourceRepositories) => Promise<T>,
  ): Promise<T>;
}
