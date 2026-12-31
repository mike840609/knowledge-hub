import type { ShareProposalRepository } from "./share-proposal-repository";
import type { SavedShareRepository } from "./saved-share-repository";
import type { AssetStorage, ImageReferenceRepository } from "./asset-storage";
import type { ShareCommentEventRepository } from "./share-comment-event-repository";
import type { ReviewFollowRepository } from "./review-follow-repository";
import type { ReviewMentionRepository } from "./review-mention-repository";
import type { DocumentReviewThreadRepository } from "./document-review-thread-repository";
import type { DocumentReviewCommentRepository } from "./document-review-comment-repository";
import type { DocumentReviewWriteLedger } from "./document-review-write-ledger";
import type { UserRepository } from "@/modules/identity/ports/user-repository";
import type { DocumentRepository } from "./document-repository";
import type { DocumentLinkRepository } from "./document-link-repository";
import type { DocumentShareLinkRepository } from "./document-share-link-repository";
import type { KnowledgeSearchRepository } from "./knowledge-search-repository";
import type { LinkedEntryRepository } from "./linked-entry";
import type { RevisionRepository } from "./revision-repository";
import type { SourcePolicyPort } from "./source-policy";
import type { TreeRepository } from "./tree-repository";
import type { WorkspaceAccessPolicy } from "@/modules/workspaces/ports/workspace-access-policy";
import type { WorkspaceMembershipRepository } from "@/modules/workspaces/ports/workspace-membership-repository";
import type { WorkspaceRepository } from "@/modules/workspaces/ports/workspace-repository";
import type { WorkspaceAuditEventRepository } from "@/modules/workspaces/ports/workspace-audit-event-repository";

export type KnowledgeRepositories = {
  assetStorage: AssetStorage;
  imageReferences: ImageReferenceRepository;
  reviewThreads: DocumentReviewThreadRepository;
  reviewComments: DocumentReviewCommentRepository;
  reviewWriteLedger: DocumentReviewWriteLedger;
  shareCommentEvents: ShareCommentEventRepository;
  reviewFollows: ReviewFollowRepository;
  reviewMentions: ReviewMentionRepository;
  users: UserRepository;
  documents: DocumentRepository;
  revisions: RevisionRepository;
  tree: TreeRepository;
  linkedEntries: LinkedEntryRepository;
  sourcePolicy: SourcePolicyPort;
  /** Phase 4 keyword discovery; read-only and never used by mutation paths. */
  search: KnowledgeSearchRepository;
  /**
   * Phase 3 §14.2: every Hub content mutation holds the parent Workspace
   * row FOR UPDATE before writing. The MariaDB implementation already
   * supplies this repository at runtime; the port makes it available to
   * the shared Tree preamble.
   */
  workspaces: WorkspaceRepository;
  workspaceAccess: WorkspaceAccessPolicy;
  /** Current direct and group grants are re-read under the Workspace lock. */
  workspaceMemberships: WorkspaceMembershipRepository;
  shareLinks: DocumentShareLinkRepository;
  savedShares: SavedShareRepository;
  shareProposals: ShareProposalRepository;
  /**
   * The derived link index (graph spec §7). Every path that writes a revision
   * replaces the document's edges in the same transaction; reads use it for
   * backlinks and the graph and never for authorization.
   */
  links: DocumentLinkRepository;
  /** Share-link create/revoke append governance events in the same transaction (share-link spec §7.3). */
  auditEvents: WorkspaceAuditEventRepository;
};

/** Use one committed view for the grant, its scope and the protected content. */
export type TransactionOptions = { readOnlySnapshot: true };

export interface KnowledgeUnitOfWork {
  run<T>(work: (repositories: KnowledgeRepositories) => Promise<T>, options?: TransactionOptions): Promise<T>;
  /** SELECT-only work, without the BEGIN/COMMIT of `run`. */
  read<T>(work: (repositories: KnowledgeRepositories) => Promise<T>): Promise<T>;
}
