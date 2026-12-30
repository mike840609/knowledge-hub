import type { UserIdentity } from "@/modules/identity/domain/user-identity";

/**
 * Local views of Workspace, Source, SourceEntry and Document state. The
 * module never imports `sources`; the infrastructure adapter implements these.
 */

export type TaskWorkspaceState = {
  workspaceId: string;
  kind: "TEAM" | "PERSONAL";
  status: "ACTIVE" | "ARCHIVED";
  ownerUserId: string | null;
};

export type TaskSourceState = {
  sourceId: string;
  workspaceId: string;
  sourceType: string;
  status: "ACTIVE" | "ARCHIVED";
};

/** `title` is the current revision's title; null before a document has one. */
export type TaskDocumentState = { documentId: string; sourceId: string; status: "ACTIVE" | "ARCHIVED"; title: string | null };

/** Share mode only: task-knowledge writers never take the Workspace FOR UPDATE. */
export interface TaskWorkspaceLookup {
  lockSharedById(workspaceId: string): Promise<TaskWorkspaceState | null>;
}

export interface TaskSourceLookup {
  getById(sourceId: string): Promise<TaskSourceState | null>;
}

export interface TaskEntryLookup {
  /**
   * ACTIVE documents and entries across this Workspace's ACTIVE synced folders.
   * Keys are the original paths, compared byte-exactly after Folder Sync normalization.
   * Invalid paths are absent. Valid paths without a match have an empty list.
   */
  findActiveDocumentsByPaths(workspaceId: string, rawPaths: readonly string[]): Promise<ReadonlyMap<string, readonly string[]>>;
}

export interface TaskDocumentLookup {
  getState(documentId: string): Promise<TaskDocumentState | null>;
}

export interface TaskUserLookup {
  getIdentity(userId: string): Promise<UserIdentity | null>;
}
