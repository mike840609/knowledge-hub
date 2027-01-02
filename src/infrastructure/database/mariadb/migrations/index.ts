import { autosaveHistoryMigration } from "./023-autosave-history";
import { reviewThreadFollowsMigration } from "./024-review-thread-follows";
import { queryPathIndexesMigration } from "./025-query-path-indexes";
import { documentPageIconMigration } from "./026-document-page-icon";
import { usersAccountMigration } from "./027-users-account";
import { folderShareLinksMigration } from "./028-folder-share-links";
import { reviewCommentMentionsMigration } from "./029-review-comment-mentions";
import { namedShareRecipientsMigration } from "./030-named-share-recipients";
import { feedbackStatusMigration } from "./031-feedback-status";
import { shareLinkProposalsMigration } from "./032-share-link-proposals";
import { taskKnowledgeExportMigration } from "./033-task-knowledge-export";
import { taskResultSearchMigration } from "./034-task-result-search";
import { sourceShareLinksMigration } from "./035-source-share-links";
import { searchAndUnreadIndexesMigration } from "./036-search-and-unread-indexes";
import { agentDocumentsSourceRoleMigration } from "./037-agent-documents-source-role";
import { taskRevisionCompletedAtMigration } from "./038-task-revision-completed-at";
import { documentPageLockMigration } from "./039-document-page-lock";
import { notesSourceRoleMigration } from "./040-notes-source-role";
import { taskSearchCodexMigration } from "./041-task-search-codex";
import { noteImagesMigration } from "./042-note-images";
import { accountDeletionMigration } from "./043-account-deletion";
import { shareCommentEventsMigration } from "./022-share-comment-events";
import { reviewCommentEditDeleteMigration } from "./021-review-comment-edit-delete";
import { feedbackReportsMigration } from "./020-feedback-reports";
import { savedDocumentSharesMigration } from "./019-saved-document-shares";
import { lookupIndexesMigration } from "./018-lookup-indexes";
import { documentReviewMigration } from "./017-document-review";
import { readingActivityMigration } from "./016-reading-activity";
import { sourceImportScopeMigration } from "./015-source-import-scope";
import { folderSyncReadingMigration } from "./014-folder-sync-reading";
import { personalItemsMigration } from "./013-personal-items";
import { coreMigration } from "./001-core";
import { currentRevisionMigration } from "./002-current-revision";
import { requiredLifecycleActorsMigration } from "./003-required-lifecycle-actors";
import { treeMappingMigration } from "./004-phase-1-tree-mapping";
import { treeMappingConstraintsMigration } from "./005-phase-1-tree-mapping-constraints";
import { phase2ImportStagingMigration } from "./006-phase-2-import-staging";
import { phase2AssetProjectionMigration } from "./007-phase-2-asset-projection";
import { phase3WorkspaceGovernanceAdditiveMigration } from "./008-phase-3-workspace-governance-additive";
import { phase3WorkspaceGovernanceFinalizeMigration } from "./009-phase-3-workspace-governance-finalize";
import { phase2StableSourceIdentityMigration } from "./010-phase-2-stable-source-identity";
import { documentShareLinksMigration } from "./011-document-share-links";
import { documentLinkIndexMigration } from "./012-document-link-index";

export const migrations = [
  coreMigration,
  currentRevisionMigration,
  requiredLifecycleActorsMigration,
  treeMappingMigration,
  treeMappingConstraintsMigration,
  phase2ImportStagingMigration,
  phase2AssetProjectionMigration,
  phase3WorkspaceGovernanceAdditiveMigration,
  phase3WorkspaceGovernanceFinalizeMigration,
  phase2StableSourceIdentityMigration,
  documentShareLinksMigration,
  documentLinkIndexMigration,
  personalItemsMigration,
  folderSyncReadingMigration,
  sourceImportScopeMigration,
  readingActivityMigration,
  documentReviewMigration,
  lookupIndexesMigration,
  savedDocumentSharesMigration,
  feedbackReportsMigration,
  reviewCommentEditDeleteMigration,
  shareCommentEventsMigration,
  autosaveHistoryMigration,
  reviewThreadFollowsMigration,
  queryPathIndexesMigration,
  documentPageIconMigration,
  usersAccountMigration,
  folderShareLinksMigration,
  reviewCommentMentionsMigration,
  namedShareRecipientsMigration,
  feedbackStatusMigration,
  shareLinkProposalsMigration,
  taskKnowledgeExportMigration,
  taskResultSearchMigration,
  sourceShareLinksMigration,
  searchAndUnreadIndexesMigration,
  agentDocumentsSourceRoleMigration,
  taskRevisionCompletedAtMigration,
  documentPageLockMigration,
  notesSourceRoleMigration,
  taskSearchCodexMigration,
  noteImagesMigration,
  accountDeletionMigration,
] as const;
