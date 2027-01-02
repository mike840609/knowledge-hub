import { MariaDbSavedShareRepository } from "./saved-shares";
import { MariaDbShareCommentEventsRepository } from "./share-comment-events";
import { MariaDbReviewFollowsRepository } from "./review-follows";
import { MariaDbReviewMentionsRepository } from "./review-mentions";
import { MariaDbDocumentReviewThreadsRepository } from "./document-review-threads";
import { MariaDbDocumentReviewCommentsRepository } from "./document-review-comments";
import { MariaDbDocumentReviewWriteLedger } from "./document-review-write-ledger";
import { MariaDbPersonalProfileRepository } from "./personal-profile";
import { MariaDbSyncRunChangeRepository } from "./sync-run-changes";
import { MariaDbDocumentReadProgressRepository } from "./document-read-progress";
import type { DatabaseConnection } from "../pool";
import { MariaDbUserRepository } from "./users";
import { MariaDbSourceRepository } from "./sources";
import { MariaDbSourcePolicyRepository } from "./source-policy";
import { MariaDbDocumentRepository } from "./documents";
import { MariaDbKnowledgeSearchRepository } from "./knowledge-search";
import { MariaDbRevisionRepository } from "./revisions";
import { MariaDbTreeRepository } from "./tree";
import { MariaDbEntryRepository } from "./entries";
import { MariaDbLinkedEntryRepository } from "./linked-entries";
import { MariaDbAssetRepository } from "./assets";
import { MariaDbAssetStorage, MariaDbImageReferences } from "./asset-storage";
import { MariaDbOwnImageRepository } from "./own-images";
import { MariaDbUnusedImageRepository } from "./unused-images";
import { MariaDbSyncRunRepository } from "./sync-runs";
import { MariaDbWorkspaceRepository } from "./workspaces";
import { MariaDbWorkspaceMembershipRepository } from "./workspace-memberships";
import { MariaDbWorkspaceAuditEventRepository } from "./workspace-audit-events";
import { MariaDbDocumentLinkRepository } from "./document-links";
import { MariaDbDocumentShareLinkRepository } from "./document-share-links";
import { MariaDbShareProposalRepository } from "./share-proposals";
import { MariaDbExternalIdentityLinkRepository } from "./external-identity-links";
import { MariaDbImportSnapshotRepository } from "./import-snapshots";
import { MariaDbImportSnapshotEntryRepository } from "./import-snapshot-entries";
import { MariaDbImportCanonicalStateRepository } from "./import-canonical-state";
import { WorkspaceMembershipPolicy } from "@/modules/workspaces/application/workspace-query-service";
import type { SourceRepositories } from "@/modules/sources/ports/unit-of-work";

export function createRepositories(connection: DatabaseConnection): SourceRepositories {
  const users = new MariaDbUserRepository(connection);
  const sources = new MariaDbSourceRepository(connection);
  const documents = new MariaDbDocumentRepository(connection);
  const revisions = new MariaDbRevisionRepository(connection);
  const tree = new MariaDbTreeRepository(connection);
  const workspaces = new MariaDbWorkspaceRepository(connection);
  const workspaceMemberships = new MariaDbWorkspaceMembershipRepository(connection);
  const workspaceAccess = new WorkspaceMembershipPolicy(workspaces);
  return {
    reviewThreads: new MariaDbDocumentReviewThreadsRepository(connection),
    reviewComments: new MariaDbDocumentReviewCommentsRepository(connection),
    reviewWriteLedger: new MariaDbDocumentReviewWriteLedger(connection),
    shareCommentEvents: new MariaDbShareCommentEventsRepository(connection),
    reviewFollows: new MariaDbReviewFollowsRepository(connection),
    reviewMentions: new MariaDbReviewMentionsRepository(connection),
    personalProfile: new MariaDbPersonalProfileRepository(connection),
    users,
    sources,
    entries: new MariaDbEntryRepository(connection),
    assets: new MariaDbAssetRepository(connection),
    assetStorage: new MariaDbAssetStorage(connection),
    ownImages: new MariaDbOwnImageRepository(connection),
    unusedImages: new MariaDbUnusedImageRepository(connection),
    imageReferences: new MariaDbImageReferences(connection),
    syncRuns: new MariaDbSyncRunRepository(connection),
    syncRunChanges: new MariaDbSyncRunChangeRepository(connection),
    documentReadProgress: new MariaDbDocumentReadProgressRepository(connection),
    importSnapshots: new MariaDbImportSnapshotRepository(connection),
    importSnapshotEntries: new MariaDbImportSnapshotEntryRepository(connection),
    importCanonicalState: new MariaDbImportCanonicalStateRepository(connection),
    documents,
    revisions,
    tree,
    linkedEntries: new MariaDbLinkedEntryRepository(connection),
    sourcePolicy: new MariaDbSourcePolicyRepository(sources),
    search: new MariaDbKnowledgeSearchRepository(connection),
    workspaces,
    workspaceMemberships,
    workspaceAccess,
    auditEvents: new MariaDbWorkspaceAuditEventRepository(connection),
    shareLinks: new MariaDbDocumentShareLinkRepository(connection),
    savedShares: new MariaDbSavedShareRepository(connection),
    shareProposals: new MariaDbShareProposalRepository(connection),
    links: new MariaDbDocumentLinkRepository(connection),
    identityLinks: new MariaDbExternalIdentityLinkRepository(connection),
  };
}
