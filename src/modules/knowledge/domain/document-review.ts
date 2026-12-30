import { ValidationError } from "./errors";
import type { MentionedPerson } from "./review-mention";
export const REVIEW_LIMITS = Object.freeze({ body:3000, quote:512, context:64, visibleThreads:200, visibleOpenPerCreator:20, replies:100, hourlyWrites:30 });
export type ReviewStatus = "OPEN" | "RESOLVED";
export type ReviewVisibility = "VISIBLE" | "HIDDEN";
export type ReviewAnchor = { schemaVersion:1; blockPath:number[]; blockKind:"heading"|"paragraph"|"listItem"|"blockquote"|"tableCell"|"code"; startUtf16:number; endUtf16:number; exact:string; prefix:string; suffix:string };
export type CurrentAnchorProjection = { match:"MATCHED"|"MOVED"|"OUTDATED"; anchor?:ReviewAnchor };
type HiddenMetadata = { visibility:ReviewVisibility; hiddenBy:string|null; hiddenAt:Date|null; hiddenReason:string|null };
export type ReviewThread = HiddenMetadata & { id:string; documentId:string; createdRevisionId:string; createdBy:string; creationIdempotencyKey:string; creationRequestHash:string; originShareLinkId:string|null; anchor:ReviewAnchor; status:ReviewStatus; resolvedBy:string|null; resolvedAt:Date|null; createdAt:Date; updatedAt:Date };
/** `deletedAt` is the author's own retraction: the row and its body stay, and no projection shows the body again. */
export type ReviewComment = HiddenMetadata & { id:string; threadId:string; authorUserId:string; body:string; createdAt:Date; editedAt:Date|null; deletedAt:Date|null; idempotencyKey:string; requestHash:string };
/**
 * What a share link reads. It names people by display name only and carries no user or document
 * ID: a link holder is outside the Workspace, and the public page adds no identifier that reaches
 * past its one document (share-link spec §6.1). The thread and comment IDs are the review's own.
 */
export type ReviewCommentView = { id:string; threadId:string; authorName?:string; body:string; visibility:ReviewVisibility; createdAt:Date; editedAt:Date|null; deleted:boolean; /** The caller wrote it. Said as a fact about the caller, so no author ID is handed out. */ own:boolean; /** Present only on a comment whose body is shown, and only for people its body names now; no user ID. */ mentions?:MentionedPerson[]; /** Present (true) only where `mentions` names the caller themself: what "Mentions me" lists. Tells no one anything about anyone else. */ mentionsMe?:true };
export type ReviewThreadView = { id:string; status:ReviewStatus; createdAt:Date; updatedAt:Date; currentAnchor:CurrentAnchorProjection; comments:ReviewCommentView[]; /** A signed-in reader, not the owner, follows it. Absent for anyone else. */ following?:boolean };
/** What the document's owner reads in My Space: the same threads, with who and what moderation needs. */
export type OwnerReviewThreadView = ReviewThreadView & { documentId:string; createdBy:string; visibility:ReviewVisibility; hiddenBy:string|null; hiddenAt:Date|null; hiddenReason:string|null; originalAnchor:ReviewAnchor; resolvedBy:string|null; resolvedAt:Date|null; comments:(ReviewCommentView & { authorUserId:string; hiddenBy:string|null; hiddenAt:Date|null; hiddenReason:string|null })[] };
/** `documentId`: the document a folder link's page is reading; required there, refused on a document link (folder share spec §6). `mentions` is unvalidated client input (`normalizeMentions`); `undefined` means none. */
export type CreateReviewThreadInput = { token:string; documentId?:string; expectedRevisionId:string; anchor:ReviewAnchor; body:string; idempotencyKey:string; mentions?:unknown };
/** The owner starts a discussion on their own document: no link stands between them and it. A mention names the link it hands over (`mentionLinkId`). */
export type CreateOwnerReviewThreadInput = Omit<CreateReviewThreadInput,"token"|"documentId"> & { documentId:string; mentionLinkId?:unknown };
export type ReplyReviewInput = { token:string; documentId?:string; threadId:string; body:string; idempotencyKey:string; mentions?:unknown };
export type ReplyOwnerReviewInput = Omit<ReplyReviewInput,"token"|"documentId"> & { documentId:string; mentionLinkId?:unknown };
export function validateReviewBody(body:unknown):string {
  if(typeof body!=="string" || !body.trim() || [...body].length>REVIEW_LIMITS.body) throw new ValidationError("Comment body must contain 1–3,000 characters.");
  return body;
}
export function validateReviewIdempotencyKey(key:unknown):string {
  if(typeof key!=="string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)) throw new ValidationError("An unpredictable UUIDv4 idempotency key is required.");
  return key.toLowerCase();
}
/** Explicit allowlist: persisted/client JSON must never carry extra fields into DTOs. */
export function copyReviewAnchor(anchor:ReviewAnchor):ReviewAnchor {
 return {schemaVersion:1,blockPath:[...anchor.blockPath],blockKind:anchor.blockKind,startUtf16:anchor.startUtf16,endUtf16:anchor.endUtf16,exact:anchor.exact,prefix:anchor.prefix,suffix:anchor.suffix};
}
export function projectReviewComment(comment:ReviewComment,callerUserId?:string|null):ReviewCommentView {
  const deleted=!!comment.deletedAt;
  return { id:comment.id, threadId:comment.threadId, createdAt:comment.createdAt, visibility:comment.visibility, editedAt:deleted?null:comment.editedAt??null, deleted, own:!!callerUserId&&comment.authorUserId===callerUserId, body:deleted?"":comment.visibility==="HIDDEN"?"Comment hidden by document owner":comment.body };
}
/** Each discussion's comments, in the order they were read. */
export function commentsByThread(comments:readonly ReviewComment[]):Map<string,ReviewComment[]> {
  const byThread=new Map<string,ReviewComment[]>();
  for(const comment of comments) { const said=byThread.get(comment.threadId); if(said) said.push(comment); else byThread.set(comment.threadId,[comment]); }
  return byThread;
}
/** Every comment in it was deleted by its author: there is nothing left to discuss, and it is listed for no one. */
export function isRetractedThread(comments:ReviewComment[]):boolean { return comments.length>0 && comments.every(comment=>!!comment.deletedAt); }
type WaitingThread = { id:string; status:ReviewStatus; visibility:ReviewVisibility; comments:readonly { authorUserId:string; visibility:ReviewVisibility; deleted?:boolean }[] };
/**
 * The discussions that want the owner: open, not ones the owner has hidden, and where the last
 * word that stands is someone else's. One the owner started, or answered, waits for a reader.
 */
export function awaitingOwner(threads:readonly WaitingThread[],ownerId:string|null):string[] {
  const last=(thread:WaitingThread)=>thread.comments.filter(comment=>comment.visibility==="VISIBLE"&&!comment.deleted).at(-1);
  return threads.filter(thread=>thread.status==="OPEN"&&thread.visibility==="VISIBLE"&&last(thread)?.authorUserId!==ownerId).map(thread=>thread.id);
}
/** What an owner's page knows of its discussions before they load: which await them, whether `?thread=` names one of the document's, and whether passages will be marked in the text. */
export type ReviewArrival = { awaiting:string[]; asked:boolean; marked:boolean };
function baseThread(thread:ReviewThread, currentAnchor:CurrentAnchorProjection):Omit<ReviewThreadView,"comments"> {
  return {id:thread.id, status:thread.status, createdAt:thread.createdAt, updatedAt:thread.updatedAt, currentAnchor:currentAnchor.match==="OUTDATED"?{match:"OUTDATED"}:{match:currentAnchor.match,...(currentAnchor.anchor?{anchor:copyReviewAnchor(currentAnchor.anchor)}:{})}};
}
export function projectReviewerThread(thread:ReviewThread,comments:ReviewComment[],currentAnchor:CurrentAnchorProjection,callerUserId?:string|null):ReviewThreadView|null {
  if(thread.visibility==="HIDDEN") return null;
  return {...baseThread(thread,currentAnchor),comments:comments.map(c=>projectReviewComment(c,callerUserId))};
}
export function projectOwnerThread(thread:ReviewThread,comments:ReviewComment[],currentAnchor:CurrentAnchorProjection,callerUserId?:string|null):OwnerReviewThreadView {
  return {...baseThread(thread,currentAnchor),documentId:thread.documentId,createdBy:thread.createdBy,visibility:thread.visibility,hiddenBy:thread.hiddenBy,hiddenAt:thread.hiddenAt,hiddenReason:thread.hiddenReason, originalAnchor:copyReviewAnchor(thread.anchor),resolvedBy:thread.resolvedBy,resolvedAt:thread.resolvedAt,comments:comments.map(c=>({...projectReviewComment(c,callerUserId),authorUserId:c.authorUserId,body:c.deletedAt?"":c.body,hiddenBy:c.hiddenBy,hiddenAt:c.hiddenAt,hiddenReason:c.hiddenReason}))};
}
/**
 * What the agent reads of a reviewer view (agent documents spec §4.3): visible, non-deleted comments only, and no
 * mention fields (they carry employee IDs). A thread left with no comment is dropped. `own` and `status` stay.
 */
export function projectAgentFeedbackThreads(threads:ReviewThreadView[]):ReviewThreadView[] {
  const shown:ReviewThreadView[]=[];
  for(const thread of threads) {
    const comments=thread.comments.filter(c=>c.visibility==="VISIBLE"&&!c.deleted).map(c=>{const copy={...c};delete copy.mentions;delete copy.mentionsMe;return copy;});
    if(comments.length) shown.push({...thread,comments});
  }
  return shown;
}
