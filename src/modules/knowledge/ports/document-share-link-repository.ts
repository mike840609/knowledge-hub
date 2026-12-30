import type { ManagedShareLink, ShareManagementQuery } from "../domain/share-management";
import type { DocumentShareLink } from "../domain/document-share-link";

export type ShareLinkViewTotals = { totalViews: number; lastViewedAt: Date | null };

export type NamedRecipient = { userId: string; addedAt: Date };
export type ReceivedShareLink = { link: DocumentShareLink; addedAt: Date; readAt: Date | null };

export type OpenFolderLink = { folderNodeId: string; name: string };
export type OpenSourceLink = { sourceId: string; name: string };

export interface DocumentShareLinkRepository {
  listForWorkspace(workspaceId: string, callerId: string, query: ShareManagementQuery, now: Date, limit: number, offset: number): Promise<ManagedShareLink[]>;
  /**
   * The folders of this My Space with at least one link that opens now: unrevoked, unexpired, the folder
   * ACTIVE in an ACTIVE Source and Workspace, the creator its owner and still a member. By name, then id.
   */
  listOpenFolderLinks(workspaceId: string, ownerId: string, now: Date): Promise<OpenFolderLink[]>;
  insert(link: DocumentShareLink): Promise<void>;
  findByToken(token: string): Promise<DocumentShareLink | null>;
  findById(id: string): Promise<DocumentShareLink | null>;
  /** Many links in few statements; missing ids are simply absent. */
  findByIds(ids: readonly string[]): Promise<DocumentShareLink[]>;
  lockById(id: string): Promise<DocumentShareLink | null>;
  /** Newest first, including revoked and expired links. */
  listByDocument(documentId: string): Promise<DocumentShareLink[]>;
  countActiveByDocument(documentId: string, now: Date): Promise<number>;
  /** Newest first, including revoked and expired links. */
  listByFolder(folderNodeId: string): Promise<DocumentShareLink[]>;
  /** Several folders' links in few statements, each folder's newest first, including revoked and expired ones. */
  listByFolders(folderNodeIds: readonly string[]): Promise<DocumentShareLink[]>;
  countActiveByFolder(folderNodeId: string, now: Date): Promise<number>;
  /** Newest first, including revoked and expired links. */
  listBySource(sourceId: string): Promise<DocumentShareLink[]>;
  countActiveBySource(sourceId: string, now: Date): Promise<number>;
  /**
   * The Sources of this My Space with at least one link that opens now: unrevoked, unexpired, the Source
   * ACTIVE in an ACTIVE Workspace, the creator its owner and still a member. By name, then id.
   */
  listOpenSourceLinks(workspaceId: string, ownerId: string, now: Date): Promise<OpenSourceLink[]>;
  /** Only an unrevoked link is revoked; revocation is final (spec §5.4). */
  revoke(id: string, revokedBy: string, revokedAt: Date): Promise<void>;
  viewTotals(linkIds: readonly string[]): Promise<Map<string, ShareLinkViewTotals>>;
  /** One row per link per UTC day; carries nothing about the viewer (spec §7.2). */
  recordView(linkId: string, at: Date): Promise<void>;
  /** Ids are already normalised; naming a user twice is a no-op. */
  insertRecipients(linkId: string, userIds: readonly string[], addedBy: string, at: Date): Promise<void>;
  /** True when a recipient row was removed. */
  removeRecipient(linkId: string, userId: string): Promise<boolean>;
  isRecipient(linkId: string, userId: string): Promise<boolean>;
  /** Which of these links name this user, in few statements. */
  listNaming(userId: string, linkIds: readonly string[]): Promise<string[]>;
  /** Newest first. */
  listRecipients(linkId: string): Promise<NamedRecipient[]>;
  /** How many people each link names, in few statements; a link that names no one is absent. */
  countRecipientsOf(linkIds: readonly string[]): Promise<Map<string, number>>;
  /** Links naming this user, newest first, unfiltered: whether each opens now is judged by the caller. */
  listForRecipient(userId: string, limit: number): Promise<ReceivedShareLink[]>;
  /** As `listForRecipient`, only the rows this user has not read; paged by `offset` as well as `limit`. */
  listUnreadForRecipient(userId: string, limit: number, offset?: number): Promise<ReceivedShareLink[]>;
  markRecipientRead(linkId: string, userId: string, at: Date): Promise<void>;
  markAllRecipientRead(userId: string, at: Date): Promise<void>;
}
