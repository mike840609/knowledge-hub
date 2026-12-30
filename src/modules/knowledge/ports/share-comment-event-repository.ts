import type { ShareCommentEvent } from "../domain/share-comment-event";
/** Read-time state for the owner's link, independent of the event's creation date. */
export type OwnerCommentEvent = ShareCommentEvent & { includeArchived?: boolean };
/** One row per share link comments came through; `documentId` is the newest unread comment's document. */
export type ShareDocumentUnreadCount = { documentId: string; shareLinkId: string; unreadCount: number; latestThreadId: string; includeArchived?: boolean };
/** One discussion (thread) on an owner's shared document, for the Inbox index. */
export type InboxOwnerSummary = {
  threadId: string; documentId: string; sourceId: string; documentTitle: string; includeArchived?: boolean;
  quote: string; latestAt: Date; commentCount: number; unreadCount: number;
  status: "OPEN" | "RESOLVED"; mentioned: boolean;
};
/** The owner page's filters and `(latestAt, threadId)` descending cursor, applied in SQL before the limit. */
export type InboxOwnerQuery = {
  recipientUserId: string;
  status?: "OPEN" | "RESOLVED";
  unreadOnly: boolean;
  mentionedOnly: boolean;
  threadIds?: readonly string[];
  before?: { latestAt: Date; threadId: string };
  limit: number;
};
export interface ShareCommentEventRepository {
  insert(event: ShareCommentEvent): Promise<void>;
  listUnreadByRecipient(recipientUserId: string): Promise<OwnerCommentEvent[]>;
  listUnreadCountsByRecipient(recipientUserId: string): Promise<ShareDocumentUnreadCount[]>;
  /** The newest unread comments the recipient can see, one entry for each, as `listUnreadByRecipient` has them. */
  listUnreadThreadsByRecipient(recipientUserId: string): Promise<Array<{ documentId: string; threadId: string }>>;
  listRecentByRecipient(recipientUserId: string, before: { createdAt: Date; id: string } | undefined, limit: number): Promise<OwnerCommentEvent[]>;
  markEventRead(recipientUserId: string, eventId: string, at: Date): Promise<void>;
  markAllRead(recipientUserId: string, at: Date): Promise<void>;
  markDocumentRead(recipientUserId: string, documentId: string, at: Date): Promise<void>;
  markThreadRead(recipientUserId: string, documentId: string, threadId: string, at: Date): Promise<void>;
  listDiscussionSummaries(query: InboxOwnerQuery): Promise<InboxOwnerSummary[]>;
}
