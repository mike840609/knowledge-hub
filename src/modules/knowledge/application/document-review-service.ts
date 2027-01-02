import { evaluatePersonalCapabilities } from "@/modules/workspaces/application/workspace-authorization";
import { ownerDiscussionPath } from "@/lib/hub-paths";
import { createHash } from "node:crypto";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { HISTORY_ACTOR_ID } from "@/modules/identity/domain/user-identity";
import { DomainError } from "@/shared/domain/errors";
import { isUuid, uuidv7 } from "@/shared/ids/uuidv7";
import { isActiveShareLink, isShareToken, MAX_NAMED_SHARE_RECIPIENTS, ShareLinkNotFoundError } from "../domain/document-share-link";
import { DocumentNotFoundError } from "../domain/errors";
import { CONTEXT_MAX_BYTES, ContextTooLargeError } from "../domain/agent-context";
import { documentMarkdownFile } from "@/lib/markdown-export";
import type { KnowledgeDocument } from "../domain/document";
import type { KnowledgeRevision } from "../domain/revision";
import type { SourcePolicy } from "../domain/source-policy";
import { REVIEW_LIMITS, awaitingOwner, isRetractedThread, projectAgentFeedbackThreads, projectOwnerThread, projectReviewerThread, projectReviewComment, commentsByThread, validateReviewBody, validateReviewIdempotencyKey, type ReviewArrival, type ReviewThread, type ReviewComment, type ReviewCommentView, type ReviewAnchor, type ReviewStatus, type ReviewVisibility, type ReviewThreadView, type OwnerReviewThreadView, type CreateReviewThreadInput, type CreateOwnerReviewThreadInput, type ReplyReviewInput, type ReplyOwnerReviewInput } from "../domain/document-review";
import { MENTION_LIMIT, MENTION_PREFIX, normalizeMentions, splitMentions, type MentionedPerson, type ReviewMention } from "../domain/review-mention";
import { followForMention } from "./follow-for-mention";
import { addNamedRecipients } from "./named-recipients";
import { createReviewAnchorRelocator, validateReviewAnchor } from "../domain/review-anchor";
import { projectShareCommentNotification, EXCERPT_LIMIT, PROPOSAL_PREFIX, SHARED_PREFIX, type ShareCommentNotificationView } from "../domain/share-comment-event";
import type { ProposalParty, ShareProposal } from "../domain/share-proposal";
import { orderFollowedDiscussions, summarizeFollowedThread, type FollowedDiscussionView } from "../domain/review-follow";
import type { DocumentShareLink } from "../domain/document-share-link";
import { filterInboxDiscussions, mergeInboxDiscussions, sortInboxDiscussions, type InboxCursor, type InboxDiscussionView, type InboxKindFilter, type InboxPage, type InboxStatusFilter } from "../domain/inbox-discussion";
import type { InboxOwnerSummary } from "../ports/share-comment-event-repository";
import type { KnowledgeRepositories, KnowledgeUnitOfWork } from "../ports/unit-of-work";
import { ListReads } from "./internal/list-reads";
import { judgeNamedShares, judgeUnreadNamedShares, namedShareTitles, openNamedTarget, MAX_UNREAD_PAGES, type JudgedShare, type NamedShareTarget } from "./internal/named-share-judgement";
import { audienceAdmits, linkOpensFor, reachableChain, reachableChainForSource } from "./internal/folder-link-reach";
import { hubSharePath, shareDiscussionHref } from "@/lib/share-paths";

function fail(code:string, message:string):never { throw new DomainError(code,message); }
function canonicalAnchor(a:ReviewAnchor) { if(!a || typeof a!=="object") fail("INVALID_REQUEST","Provide an anchor."); return {schemaVersion:a.schemaVersion,blockPath:a.blockPath,blockKind:a.blockKind,startUtf16:a.startUtf16,endUtf16:a.endUtf16,exact:a.exact,prefix:a.prefix,suffix:a.suffix}; }
const hash = (payload:unknown) => createHash("sha256").update(JSON.stringify(payload)).digest("hex");
const FOLLOW_PREFIX = "follow:";
const FOLLOW_LIMIT = 100;
/** The Inbox index's owner page. Follows and mentions stay the bounded first-page set (`FOLLOW_LIMIT`). */
const INBOX_PAGE_SIZE = 50;
/** The row's muted quote line (spec 2026-11-04 § The list). */
const QUOTE_LIMIT = 120;
const excerpt = (body: string) => [...body].slice(0, EXCERPT_LIMIT).join("");
const quoteOf = (exact: string) => [...exact].slice(0, QUOTE_LIMIT).join("");
/** The mentions a write carries: validated ids and, for the owner, the link they hand over. `hashed` joins the request hash only when someone is named. */
type MentionRequest = { ids: string[]; linkId: string | null; hashed: Record<string, unknown> };
/** What a checked mention writes once its comment is in: the link handed over, and on a NAMED link the people the owner adds or a recipient proposes. */
type MentionPlan = { link: DocumentShareLink; add: string[]; propose: string[] };
/** A followed discussion on a folder link names its document, which that link's page needs (`?d=`); a document link's needs none. */
const ownsLink = (link: DocumentShareLink, caller: CallerContext) => link.createdBy.toLowerCase() === caller.identity.id.toLowerCase();
// Non-document targets need the document id to open a discussion.
const folderDocument = (link: DocumentShareLink, documentId: string) => link.target.kind !== "DOCUMENT" ? { documentId } : {};
const PROPOSAL_PARTIES: readonly string[] = ["OWNER", "PROPOSED", "PROPOSER"] satisfies ProposalParty[];
/** One party's view of one proposal, judged now: `target` is null when the link no longer opens for that party. */
type JudgedProposal = { party: ProposalParty; proposal: ShareProposal; link: DocumentShareLink | undefined; target: NamedShareTarget | null; createdAt: Date; readAt: Date | null };
/** A mention whose link opens now, on a comment and discussion that stand visible. */
type LiveMention = { mention: ReviewMention; thread: ReviewThread; comment: ReviewComment; link: DocumentShareLink; comments: ReviewComment[] };
/** Any other mention, and whether anything can bring it back. */
type DeadMention = { mention: ReviewMention; permanentDead: boolean };
/** The unread rows a list met that are dead for good, by comment and by link. */
type DeadUnread = { mentions: string[]; shares: string[] };
/** A discussion's standing comments, and the one its row quotes: the newest by someone else, or the first. */
function discussionLine(comments: readonly ReviewComment[], userId: string) {
  const standing = comments.filter(comment => !comment.deletedAt && comment.visibility === "VISIBLE");
  return { standing, latest: [...standing].reverse().find(comment => comment.authorUserId !== userId) ?? standing[0] };
}
const newestFirst = (views: ShareCommentNotificationView[]) => views.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
export class DocumentReviewService {
  constructor(private readonly uow:KnowledgeUnitOfWork, private readonly clock:()=>Date=()=>new Date(), private readonly writesEnabled:()=>boolean=()=>false) {}
  /**
   * The one entry that answers without a caller: a live share token reads the visible discussion.
   * It takes no locks. A reader must never queue the owner's edits or a folder sync behind a page
   * load, and it writes nothing a lock would protect; `readShared` reads the same way.
   * `documentId` is the document a folder link's page is reading (folder share spec §6).
   */
  async queryForLink(caller:CallerContext | null,token:string,documentId?:string) {
    return this.uow.read(async r => { const s=await this.linkScope(r,token,false,documentId,caller?.identity.id ?? null); return {threads:await this.withFollowing(r,s,caller,await this.views(r,s.document.id,false,caller?.identity.id)),revisionId:s.document.currentRevisionId,writesEnabled:!!caller && this.writesEnabled(),callerUserId:caller?.identity.id ?? null}; });
  }
  /** The `AGENT_DOCUMENTS` document the credential's owner may read: the Source role, pinned My Space and ACTIVE checks (spec §4.3, §4.4). */
  private async agentDocumentScope(r:KnowledgeRepositories,caller:CallerContext,documentId:string) {
    const s=await this.ownerScope(r,caller,documentId,false).catch(error => {
      if (error instanceof ShareLinkNotFoundError) throw new DocumentNotFoundError();
      throw error;
    });
    if(s.source.sourceRole!=="AGENT_DOCUMENTS" || !caller.personalWorkspaceOnly || s.source.workspaceId!==caller.personalWorkspaceOnly
      || s.source.status!=="ACTIVE" || s.document.status!=="ACTIVE") throw new DocumentNotFoundError();
    const revision=await r.revisions.findCurrent(documentId);
    if(!revision) throw new DocumentNotFoundError();
    return revision;
  }
  /**
   * The visible discussion of one Agent Documents document, for the agent (spec §4.3). READ COMMITTED, so the current revision
   * is read once and handed to `views`: `revisionId` is the revision the anchors were relocated against.
   */
  async queryForAgent(caller:CallerContext,documentId:string,{all}:{all:boolean}):Promise<{documentId:string;revisionId:string;threads:ReviewThreadView[]}> {
    return this.uow.read(async r=>{
      const revision=await this.agentDocumentScope(r,caller,documentId);
      const threads=await this.views(r,documentId,false,caller.identity.id,revision);
      // Open only unless asked: resolving a thread must shrink the answer.
      const shown=projectAgentFeedbackThreads(threads).filter(t=>all||t.status==="OPEN");
      // The complete response body, which the route sends unchanged. Refuse rather than truncate.
      const result={documentId,revisionId:revision.id,threads:shown};
      if(new TextEncoder().encode(JSON.stringify(result)).byteLength>CONTEXT_MAX_BYTES) throw new ContextTooLargeError("Discussion exceeds 256 KiB. Resolve threads that are done; nothing was truncated.");
      return result;
    });
  }
  /** The current revision as the file the agent would upload (spec §4.4). One `findCurrent`; no size cap, the CLI writes it to disk. */
  async fileForAgent(caller:CallerContext,documentId:string):Promise<{documentId:string;revisionId:string;revisionNo:number;file:string}> {
    return this.uow.read(async r=>{
      const revision=await this.agentDocumentScope(r,caller,documentId);
      return {documentId,revisionId:revision.id,revisionNo:revision.revisionNo,file:documentMarkdownFile(revision)};
    });
  }
  async queryForOwner(caller:CallerContext,documentId:string) {
    return this.uow.read(async r => { const s=await this.ownerScope(r,caller,documentId,false); return {threads:await this.views(r,documentId,true,caller.identity.id),revisionId:s.document.currentRevisionId,writesEnabled:this.writesEnabled(),callerUserId:caller.identity.id}; });
  }
  /** Read with the owner's page, so the page can make room for its discussions before they load: no anchor is located and no name looked up. */
  async arrivalForOwner(caller:CallerContext,documentId:string,threadId?:string):Promise<ReviewArrival> {
    return this.uow.read(async r=>{
      await this.ownerScope(r,caller,documentId,false);
      const threads=await r.reviewThreads.listByDocument(documentId);
      const said=commentsByThread(await r.reviewComments.listByThreads(threads.map(thread=>thread.id)));
      const listed=threads.map(thread=>({...thread,comments:(said.get(thread.id) ?? []).map(comment=>({...comment,deleted:!!comment.deletedAt}))}))
        .filter(thread=>!isRetractedThread(thread.comments));
      const asked=!!threadId&&listed.some(thread=>thread.id===threadId);
      return {awaiting:awaitingOwner(listed,caller.identity.id),asked,marked:asked||listed.some(thread=>thread.status==="OPEN")};
    });
  }
  /**
   * One of the caller's lists, read without a transaction. The unread rows it meets that are dead for good are marked read
   * after it, in a transaction that a reader without any never opens.
   */
  private async listing<T>(caller: CallerContext, read: (reads: ListReads, dead: DeadUnread) => Promise<T>): Promise<T> {
    const userId = caller.identity.id, dead: DeadUnread = { mentions: [], shares: [] };
    const answer = await this.uow.read(r => read(new ListReads(r, userId), dead));
    if (dead.mentions.length || dead.shares.length) await this.uow.run(async r => {
      for (const commentId of dead.mentions) await r.reviewMentions.markRead(userId, commentId, this.clock());
      for (const linkId of dead.shares) await r.shareLinks.markRecipientRead(linkId, userId, this.clock());
    });
    return answer;
  }
  /** Only events owned by the caller are selected at the repository boundary. */
  private async notificationViews(reads: ListReads, caller: CallerContext, events: Awaited<ReturnType<KnowledgeRepositories["shareCommentEvents"]["listUnreadByRecipient"]>>) {
    const threads = await reads.threads(events.map(e => e.threadId)), said = await reads.comments(events.map(e => e.threadId));
    const documents = await reads.titles(caller, events.map(e => e.documentId)), names = await reads.names(events.map(e => e.createdByUserId));
    const views = [];
    for (const e of events) {
      const thread = threads.get(e.threadId), document = documents.get(e.documentId);
      const comments = said.get(e.threadId) ?? [], comment = comments.find(c => c.id === e.commentId);
      if (!thread || thread.visibility === "HIDDEN" || isRetractedThread(comments)) continue;
      if (!document || !comment || comment.deletedAt || comment.visibility === "HIDDEN") continue;
      views.push({ ...projectShareCommentNotification({
        id: e.id, workspaceId: e.workspaceId, documentId: e.documentId,
        sourceId: document.sourceId, documentTitle: document.title,
        threadId: e.threadId, commentId: e.commentId,
        authorName: names.get(e.createdByUserId), body: comment.body, createdAt: e.createdAt,
        readAt: e.readAt, threadStatus: thread.status,
      }), kind: "OWNER" as const, ...(e.includeArchived ? { includeArchived: true } : {}) });
    }
    return views;
  }
  /** The caller's unread: comments on their shared documents, replies in discussions they follow, and comments naming them. */
  async listUnreadForOwner(caller: CallerContext) {
    return this.listing(caller, async (reads, dead) => ({
      notifications: newestFirst([
        ...await this.notificationViews(reads, caller, await reads.r.shareCommentEvents.listUnreadByRecipient(caller.identity.id)),
        ...(await this.followViews(reads, caller)).filter(view => view.readAt === null),
        ...await this.mentionViews(reads, caller, await this.unreadMentions(reads, caller.identity.id, dead)),
        ...await this.sharedViews(reads, caller, await this.unreadShares(reads, caller.identity.id, dead)),
        ...(await this.proposalViews(reads, caller, true)),
      ]),
    }));
  }
  /** The Inbox badge: as many as `listUnreadForOwner` lists, without loading a title or author. */
  async countUnreadForOwner(caller: CallerContext): Promise<{ count: number }> {
    return this.listing(caller, async (reads, dead) => {
      const userId = caller.identity.id;
      const owner = (await reads.r.shareCommentEvents.listUnreadCountsByRecipient(userId)).reduce((sum, row) => sum + row.unreadCount, 0);
      const follows = (await this.followedThreads(reads, userId)).filter(({ summary }) => !("unavailable" in summary) && !!summary.latestReply && summary.unread > 0).length;
      const mentions = (await this.unreadMentions(reads, userId, dead)).length;
      const named = (await this.unreadShares(reads, userId, dead)).length;
      const proposals = (await this.judgedProposals(reads, userId)).filter(judged => judged.readAt === null).length;
      return { count: owner + follows + mentions + named + proposals };
    });
  }
  /** The comments on the caller's documents that `listUnreadForOwner` lists, by their ids alone: all a document's badges need. */
  async listUnreadThreadsForOwner(caller: CallerContext) {
    return this.uow.read(async r => ({ threads: await r.shareCommentEvents.listUnreadThreadsByRecipient(caller.identity.id) }));
  }
  /** Lightweight counts for My shares. No comment bodies or full revisions are loaded. */
  async listUnreadShareCountsForOwner(caller: CallerContext) {
    return this.uow.read(r => r.shareCommentEvents.listUnreadCountsByRecipient(caller.identity.id));
  }
  /** Retained as an internal/test read only; the product's activity route is retired in favor of `listInbox`. */
  async listActivityForOwner(caller: CallerContext, before?: { createdAt: Date; id: string }) {
    return this.listing(caller, async reads => {
      const { r } = reads, userId = caller.identity.id, size = 50;
      const events = await r.shareCommentEvents.listRecentByRecipient(userId, before, size + 1);
      const page = events.slice(0, size);
      // Follows, mentions, named shares and proposals are not paged: at most FOLLOW_LIMIT each, all on the first page (specs 2026-10-22, 2026-10-29, deviation).
      const follows = before ? [] : await this.followViews(reads, caller);
      const mentions = before ? [] : await this.mentionViews(reads, caller, await this.judgedMentions(reads, await r.reviewMentions.listRecentByRecipient(userId, FOLLOW_LIMIT), userId));
      const named = before ? [] : await this.sharedViews(reads, caller, await judgeNamedShares(reads, userId, FOLLOW_LIMIT, this.clock()));
      const proposals = before ? [] : await this.proposalViews(reads, caller, false);
      return {
        notifications: newestFirst([...await this.notificationViews(reads, caller, page), ...follows, ...mentions, ...named, ...proposals]),
        nextCursor: events.length > size && page.length
          ? { createdAt: page[page.length - 1].createdAt.toISOString(), id: page[page.length - 1].id }
          : null,
      };
    });
  }
  /**
   * The Inbox index: one row per discussion, from the caller's owner notices, follows and mentions.
   * Owner rows page by `(latestAt, threadId)`; follows and mentions are the bounded first-page set.
   * A `threadId` narrows every source to that one discussion, for a deep link off the loaded page.
   */
  async listInbox(caller: CallerContext, input: { kind: InboxKindFilter; status: InboxStatusFilter; unread: boolean; before?: InboxCursor; threadId?: string }): Promise<InboxPage> {
    // thread_id is a MariaDB UUID column: a malformed id would fail the query rather than match nothing.
    if (input.threadId !== undefined && !isUuid(input.threadId)) return { discussions: [], shared: [], nextCursor: null };
    return this.listing(caller, async (reads, dead) => {
      const ownerRows = input.kind === "follow" ? [] : await reads.r.shareCommentEvents.listDiscussionSummaries({
        recipientUserId: caller.identity.id,
        status: input.status === "all" ? undefined : input.status === "open" ? "OPEN" : "RESOLVED",
        unreadOnly: input.unread,
        mentionedOnly: input.kind === "mention",
        ...(input.threadId ? { threadIds: [input.threadId] } : {}),
        // A deep-link lookup is not a page: the cursor must not hide the discussion it names.
        ...(input.before && !input.threadId ? { before: input.before } : {}),
        limit: INBOX_PAGE_SIZE + 1,
      });
      const views = await this.ownerDiscussionViews(reads, ownerRows.slice(0, INBOX_PAGE_SIZE), caller.identity.id);
      // Follows and mentions are not paged; a later page is owner rows only.
      if (input.kind !== "owner" && (!input.before || input.threadId !== undefined)) {
        views.push(...await this.followDiscussionViews(reads, caller, input.threadId));
        views.push(...await this.mentionDiscussionViews(reads, caller, input.threadId));
      }
      const discussions = filterInboxDiscussions(sortInboxDiscussions(mergeInboxDiscussions(views)), input);
      const shared = !input.threadId && !input.before && input.kind === "all" && input.status === "all" && !input.unread
        ? await this.sharedViews(reads, caller, await this.unreadShares(reads, caller.identity.id, dead))
        : [];
      // Proposals are notices, not discussions: they are not filtered by the discussion tabs and
      // sit on the first page only. The page keeps the unread or owner-decidable ones.
      const proposals = !input.threadId && !input.before ? await this.proposalViews(reads, caller, false) : [];
      const lastOwner = ownerRows[INBOX_PAGE_SIZE - 1];
      const nextCursor = ownerRows.length > INBOX_PAGE_SIZE && lastOwner
        ? { latestAt: lastOwner.latestAt.toISOString(), threadId: lastOwner.threadId }
        : null;
      return { discussions, shared, proposals, nextCursor };
    });
  }
  /** The owner's discussions as index rows: the summary names the thread, the visible comments name its line. */
  private async ownerDiscussionViews(reads: ListReads, rows: readonly InboxOwnerSummary[], userId: string): Promise<InboxDiscussionView[]> {
    if (rows.length === 0) return [];
    const said = await reads.comments(rows.map(row => row.threadId));
    const lines = rows.map(row => ({ row, ...discussionLine(said.get(row.threadId) ?? [], userId) }));
    const names = await reads.names(lines.flatMap(({ latest }) => latest ? [latest.authorUserId] : []));
    const personal = await reads.personalWorkspace();
    return lines.map(({ row, standing, latest }) => ({
      threadId: row.threadId, kind: "OWNER" as const, documentId: row.documentId, sourceId: row.sourceId,
      documentTitle: row.documentTitle, quote: quoteOf(row.quote),
      href: personal ? ownerDiscussionPath(personal.id, row.sourceId, row.documentId, row.threadId, row.includeArchived) : "",
      latest: latest
        ? { authorName: names.get(latest.authorUserId), excerpt: excerpt(latest.body), createdAt: latest.createdAt }
        : { excerpt: "", createdAt: row.latestAt },
      latestAt: row.latestAt, commentCount: standing.length, unreadCount: row.unreadCount,
      status: row.status, following: false, mentioned: row.mentioned,
    }));
  }
  /** Live followed discussions as index rows; a dead follow is not listed here (Shares > Discussions keeps it). */
  private async followDiscussionViews(reads: ListReads, caller: CallerContext, threadId?: string): Promise<InboxDiscussionView[]> {
    const userId = caller.identity.id, rows = [];
    for (const { thread, link, summary } of await this.followedThreads(reads, userId)) {
      if (threadId !== undefined && thread.id !== threadId) continue;
      if ("unavailable" in summary || !link) continue;
      const href = await this.discussionHref(reads, link, thread);
      // A named link read by someone with no personal Workspace has nowhere to open: it is not an index row.
      if (!href) continue;
      rows.push({ thread, link, href, summary, line: summary.latest.authorUserId === userId ? summary.latestReply ?? summary.latest : summary.latest });
    }
    const documents = await reads.titles(caller, rows.map(({ thread }) => thread.documentId));
    const names = await reads.names(rows.map(({ line }) => line.authorUserId));
    return rows.map(({ thread, link, href, summary, line }) => ({
      threadId: thread.id, kind: "FOLLOW" as const, documentId: thread.documentId, sourceId: documents.get(thread.documentId)?.sourceId ?? "",
      documentTitle: documents.get(thread.documentId)?.title ?? "", quote: quoteOf(thread.anchor.exact), href, token: link.token,
      latest: { authorName: names.get(line.authorUserId), excerpt: excerpt(line.body), createdAt: line.createdAt },
      latestAt: summary.latest.createdAt, commentCount: summary.commentCount, unreadCount: summary.unread,
      status: thread.status, following: true, mentioned: false,
    }));
  }
  /** Live mentions grouped by discussion: the newest live mention is the relationship, its thread's comments are the row. */
  private async mentionDiscussionViews(reads: ListReads, caller: CallerContext, threadId?: string): Promise<InboxDiscussionView[]> {
    const userId = caller.identity.id;
    const groups = new Map<string, { thread: ReviewThread; link: DocumentShareLink; comments: ReviewComment[]; mentionAt: Date; unread: number }>();
    for (const judged of await this.judgedMentions(reads, await reads.r.reviewMentions.listRecentByRecipient(userId, FOLLOW_LIMIT), userId)) {
      if (!("comment" in judged)) continue;
      if (threadId !== undefined && judged.thread.id !== threadId) continue;
      const group = groups.get(judged.thread.id);
      const unread = judged.mention.readAt === null ? 1 : 0;
      if (!group) {
        groups.set(judged.thread.id, { thread: judged.thread, link: judged.link, comments: judged.comments, mentionAt: judged.mention.createdAt, unread });
        continue;
      }
      group.unread += unread;
      // The newest live mention hands over the row's link and token.
      if (judged.mention.createdAt > group.mentionAt) {
        group.mentionAt = judged.mention.createdAt; group.link = judged.link;
      }
    }
    const rows = [];
    for (const group of groups.values()) {
      const href = await this.discussionHref(reads, group.link, group.thread);
      if (href) rows.push({ ...group, href, ...discussionLine(group.comments, userId) });
    }
    const documents = await reads.titles(caller, rows.map(({ thread }) => thread.documentId));
    const names = await reads.names(rows.flatMap(({ latest }) => latest ? [latest.authorUserId] : []));
    return rows.map(({ thread, link, href, standing, latest, unread }) => ({
      threadId: thread.id, kind: "MENTION" as const, documentId: thread.documentId, sourceId: documents.get(thread.documentId)?.sourceId ?? "",
      documentTitle: documents.get(thread.documentId)?.title ?? "", quote: quoteOf(thread.anchor.exact), href, token: link.token,
      latest: latest
        ? { authorName: names.get(latest.authorUserId), excerpt: excerpt(latest.body), createdAt: latest.createdAt }
        : { excerpt: "", createdAt: thread.updatedAt },
      latestAt: standing.at(-1)?.createdAt ?? thread.updatedAt, commentCount: standing.length, unreadCount: unread,
      status: thread.status, following: false, mentioned: true,
    }));
  }
  /**
   * An owner event by its id, a followed discussion by `follow:<threadId>`, a mention by `mention:<commentId>`, a named share
   * by `shared:<linkId>`, or one party's proposal entry by `proposal:<party>:<proposalId>`; only the caller's own rows change.
   */
  async markEventRead(caller: CallerContext, eventId: string) {
    if (eventId.startsWith(PROPOSAL_PREFIX)) {
      const [party, proposalId] = eventId.slice(PROPOSAL_PREFIX.length).split(":");
      if (!PROPOSAL_PARTIES.includes(party) || !isUuid(proposalId ?? "")) return;
      await this.uow.run(async r => {
        const proposal = await r.shareProposals.findById(proposalId);
        if (proposal && await this.isProposalParty(r, proposal, party as ProposalParty, caller.identity.id)) await r.shareProposals.markRead(proposal.id, party as ProposalParty, this.clock());
      });
      return;
    }
    if (eventId.startsWith(SHARED_PREFIX)) {
      const linkId = eventId.slice(SHARED_PREFIX.length);
      // The row is the caller's own by (link, user); anyone else's id matches nothing. A malformed id would fail the UUID column.
      if (isUuid(linkId)) await this.uow.run(r => r.shareLinks.markRecipientRead(linkId, caller.identity.id, this.clock()));
      return;
    }
    if (eventId.startsWith(MENTION_PREFIX)) {
      const commentId = eventId.slice(MENTION_PREFIX.length);
      // comment_id is a MariaDB UUID column: a malformed id would fail the query rather than match nothing.
      if (isUuid(commentId)) await this.uow.run(r => r.reviewMentions.markRead(caller.identity.id, commentId, this.clock()));
      return;
    }
    await this.uow.run(r => eventId.startsWith(FOLLOW_PREFIX)
      ? r.reviewFollows.markSeen(eventId.slice(FOLLOW_PREFIX.length), caller.identity.id, this.clock())
      : r.shareCommentEvents.markEventRead(caller.identity.id, eventId, this.clock()));
  }
  async markAllActivityRead(caller: CallerContext) {
    await this.uow.run(async r => {
      await r.shareCommentEvents.markAllRead(caller.identity.id, this.clock());
      await r.reviewFollows.markAllSeen(caller.identity.id, this.clock());
      await r.reviewMentions.markAllRead(caller.identity.id, this.clock());
      await r.shareLinks.markAllRecipientRead(caller.identity.id, this.clock());
      await r.shareProposals.markAllRead(caller.identity.id, this.clock());
    });
  }
  /** The owner has looked at one discussion: its notices are read, the rest of the document's are not. */
  async markThreadRead(caller: CallerContext, documentId: string, threadId: string) {
    await this.uow.run(async r => {
      await this.ownerScope(r, caller, documentId, false);
      await r.shareCommentEvents.markThreadRead(caller.identity.id, documentId, threadId, this.clock());
    });
  }
  /**
   * The reader has opened one discussion in the Inbox: their owner notices, follow and mentions for
   * that thread are read, in whatever relationship they hold it. An unknown thread, a malformed id
   * or someone with no relationship is a no-op, not an error that reveals whether it exists.
   */
  async markDiscussionRead(caller: CallerContext, threadId: string): Promise<void> {
    if (!isUuid(threadId)) return;
    const now = this.clock();
    await this.uow.run(async r => {
      const thread = await r.reviewThreads.findById(threadId);
      if (!thread) return;
      try {
        await this.ownerScope(r, caller, thread.documentId, false);
        await r.shareCommentEvents.markThreadRead(caller.identity.id, thread.documentId, threadId, now);
      } catch (error) {
        if (!(error instanceof ShareLinkNotFoundError)) throw error;
      }
      await r.reviewFollows.markSeen(threadId, caller.identity.id, now);
      await r.reviewMentions.markThreadRead(caller.identity.id, threadId, now);
    });
  }
  /** A signed-in reader on a live link follows, or stops following, one of its discussions. Adds no words, so writes need not be enabled. */
  async followForLink(caller: CallerContext, input: { token: string; documentId?: string; threadId: string; following: boolean }) {
    return this.uow.run(async r => {
      const s = await this.linkThread(r, input.token, input.threadId, input.documentId, caller.identity.id);
      if (s.workspace.personalOwnerUserId === caller.identity.id) return { following: false };
      if (input.following) await r.reviewFollows.follow({ threadId: input.threadId, userId: caller.identity.id, shareLinkId: s.link.id, at: this.clock() });
      else await r.reviewFollows.unfollow(input.threadId, caller.identity.id, this.clock());
      return { following: input.following };
    });
  }
  /** People to @-mention, for a caller who could write a comment on this document now: a live link, or the owner. Reads only. */
  async searchMentionCandidates(caller: CallerContext, input: { query: string; token?: string; documentId?: string }) {
    if (input.token === undefined && input.documentId === undefined) fail("INVALID_REQUEST", "Provide a share link or a document.");
    // A malformed id would make MariaDB's UUID column raise rather than match nothing.
    if (input.token === undefined && !isUuid(input.documentId!)) throw new ShareLinkNotFoundError();
    return this.uow.read(async r => {
      const s: Awaited<ReturnType<DocumentReviewService["scope"]>> & { link?: DocumentShareLink } = input.token !== undefined ? await this.linkScope(r, input.token, false, input.documentId, caller.identity.id) : await this.ownerScope(r, caller, input.documentId!, false);
      this.enabled(); this.active(s);
      const query = input.query.trim().slice(0, 200);
      if (!query) return { candidates: [] };
      // The writer and the Workspace owner are never recorded as mentioned (`normalizeMentions`), so they are not offered.
      const skip = new Set([caller.identity.id, s.workspace.personalOwnerUserId]);
      // On a NAMED link its recipients come first; anyone else a recipient names becomes a proposal the owner decides.
      const named = s.link?.audience === "NAMED" ? await this.recipientsMatching(r, s.link, query) : [];
      const recipientIds = new Set(named.map(u => u.id));
      const others = (await r.users.searchExisting(query, MENTION_LIMIT + skip.size)).filter(u => !recipientIds.has(u.id));
      const found = [...named, ...others].filter(u => !skip.has(u.id)).slice(0, MENTION_LIMIT);
      // A recipient's mention of a non-recipient proposes them; the owner's adds them to the link (mention proposals spec, "Write path").
      const isOwner = s.workspace.personalOwnerUserId === caller.identity.id;
      const proposes = s.link?.audience === "NAMED" && !isOwner;
      const adds = s.link?.audience === "NAMED" && isOwner;
      const candidates = found.map(u => ({ id: u.id, name: u.name, nameEn: u.nameEn, empId: u.emp_id, needsApproval: proposes && !recipientIds.has(u.id), addsRecipient: adds && !recipientIds.has(u.id) }));
      // Through a link, what it opens: an owner's mention adding someone to a folder link opens them the whole folder.
      return s.link ? { candidates, targetKind: s.link.target.kind } : { candidates };
    });
  }
  /**
   * A NAMED link's recipients matching the query as `searchExisting` matches (name, emp_id or name_en, ignoring
   * case), in its order.
   */
  private async recipientsMatching(r: KnowledgeRepositories, link: DocumentShareLink, query: string) {
    const recipients = await r.shareLinks.listRecipients(link.id);
    const needle = query.toLowerCase();
    return (await r.users.findByIds(recipients.map(recipient => recipient.userId)))
      .filter(u => [u.name, u.emp_id, u.nameEn ?? ""].some(text => text.toLowerCase().includes(needle)))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }
  /**
   * The links an owner may hand over when mentioning on their document: those that open it now, a link of the
   * document itself or of a folder above it. Reads only. A NAMED link is listed whoever is mentioned: handing it
   * over adds the people it does not name yet (mention proposals spec, "Write path"), so its audience goes with it.
   */
  async mentionLinksForOwner(caller: CallerContext, input: { documentId: string }) {
    if (!isUuid(input.documentId)) throw new ShareLinkNotFoundError();
    return this.uow.read(async read => {
      const reads = new ListReads(read, caller.identity.id), { r } = reads;
      const s = await this.ownerScope(r, caller, input.documentId, false);
      this.enabled(); this.active(s);
      const chain = (await r.tree.listDocumentChains([{ documentId: s.document.id, sourceId: s.document.sourceId }])).get(s.document.id) ?? [];
      const folderIds = chain.slice(1).filter(node => node.nodeType === "FOLDER").map(node => node.id);
      const onFolders = await r.shareLinks.listByFolders(folderIds);
      const candidates = [
        ...await r.shareLinks.listByDocument(s.document.id), ...await r.shareLinks.listBySource(s.document.sourceId),
        // The nearest folder's first.
        ...folderIds.flatMap(folderId => onFolders.filter(({ target }) => target.kind === "FOLDER" && target.folderNodeId === folderId)),
      ];
      await reads.load(candidates.map(link => ({ link, documentId: s.document.id })));
      const links: Array<{ id: string; label: string | null; audience: DocumentShareLink["audience"]; targetKind: DocumentShareLink["target"]["kind"] }> = [];
      for (const link of candidates) {
        if (await this.linkValid(r, link, s.document.id, caller.identity.id)) links.push({ id: link.id, label: link.label, audience: link.audience, targetKind: link.target.kind });
      }
      return { links };
    });
  }
  /** The reader has looked at a discussion: its follow, if any, is seen and their mentions in it are read. */
  async markSeenForLink(caller: CallerContext, input: { token: string; documentId?: string; threadId: string }) {
    await this.uow.run(async r => {
      await this.linkThread(r, input.token, input.threadId, input.documentId, caller.identity.id);
      await r.reviewFollows.markSeen(input.threadId, caller.identity.id, this.clock());
      await r.reviewMentions.markThreadRead(caller.identity.id, input.threadId, this.clock());
    });
  }
  /** Shares → Discussions: every discussion the caller follows, including ones no one has answered. */
  async listFollowedDiscussions(caller: CallerContext): Promise<{ items: FollowedDiscussionView[] }> {
    return this.listing(caller, async reads => {
      const rows = [];
      for (const { thread, link, summary } of await this.followedThreads(reads, caller.identity.id)) {
        // A NAMED link read by someone without a personal Workspace has nowhere to open: it is shown as one that no longer opens.
        const href = "unavailable" in summary ? null : await this.discussionHref(reads, link!, thread);
        rows.push({ thread, open: href && !("unavailable" in summary) ? { link: link!, summary, href } : null });
      }
      const documents = await reads.titles(caller, rows.flatMap(({ thread, open }) => open ? [thread.documentId] : []));
      const names = await reads.names(rows.flatMap(({ open }) => open ? [open.summary.latest.authorUserId] : []));
      return { items: orderFollowedDiscussions(rows.map(({ thread, open }): FollowedDiscussionView => {
        if (!open) return { threadId: thread.id, linkAvailable: false };
        const { link, summary, href } = open;
        return {
          threadId: thread.id, linkAvailable: true, token: link.token, ...folderDocument(link, thread.documentId), href, documentTitle: documents.get(thread.documentId)?.title ?? "", threadStatus: thread.status,
          authorName: names.get(summary.latest.authorUserId), excerpt: excerpt(summary.latest.body), latestAt: summary.latest.createdAt, unread: summary.unread,
        };
      })) };
    });
  }
  /** The caller gives up their own follow. It reads nothing, so it needs no live link and answers alike for any id. */
  async unfollowOwn(caller: CallerContext, threadId: string): Promise<{ following: false }> {
    // thread_id is a MariaDB UUID column: a malformed id would fail the query rather than match nothing.
    if (isUuid(threadId)) await this.uow.run(r => r.reviewFollows.unfollow(threadId, caller.identity.id, this.clock()));
    return { following: false };
  }
  /** A visible, standing discussion on a live link's document; any other is not found. */
  private async linkThread(r: KnowledgeRepositories, token: string, threadId: string, documentId: string | undefined, viewerId: string) {
    const s = await this.linkScope(r, token, false, documentId, viewerId);
    const thread = typeof threadId === "string" ? await r.reviewThreads.findById(threadId) : null;
    if (!thread || thread.documentId !== s.document.id || thread.visibility === "HIDDEN" || isRetractedThread(await r.reviewComments.listByThread(thread.id))) throw new ShareLinkNotFoundError();
    return s;
  }
  /** Where a discussion read through a link opens for the reader (`shareDiscussionHref`). Only a NAMED link asks for their personal Workspace. */
  private async discussionHref(reads: ListReads, link: DocumentShareLink, thread: Pick<ReviewThread, "id" | "documentId">) {
    const workspaceId = link.audience === "NAMED" ? (await reads.personalWorkspace())?.id ?? null : null;
    return shareDiscussionHref(link, workspaceId, thread.id, link.target.kind !== "DOCUMENT" ? thread.documentId : undefined);
  }
  private async withFollowing(r: KnowledgeRepositories, s: Awaited<ReturnType<DocumentReviewService["scope"]>>, caller: CallerContext | null, threads: ReviewThreadView[]): Promise<ReviewThreadView[]> {
    if (!caller || s.workspace.personalOwnerUserId === caller.identity.id) return threads;
    const followed = await r.reviewFollows.followingThreadIds(caller.identity.id, threads.map(thread => thread.id));
    return threads.map(thread => ({ ...thread, following: followed.has(thread.id) }));
  }
  /** Reads what judging these links takes, each on its discussion's document. A link or discussion that is gone needs nothing. */
  private async loadLinks(reads: ListReads, uses: ReadonlyArray<{ shareLinkId: string; threadId: string }>) {
    const links = await reads.links(uses.map(use => use.shareLinkId)), threads = await reads.threads(uses.map(use => use.threadId));
    await reads.load(uses.flatMap(use => {
      const link = links.get(use.shareLinkId), thread = threads.get(use.threadId);
      return link && thread ? [{ link, documentId: thread.documentId }] : [];
    }));
    return { links, threads };
  }
  /** The caller's followed discussions with their link's state, judged now from rows read together (`ListReads`). */
  private async followedThreads(reads: ListReads, userId: string) {
    const follows = await reads.r.reviewFollows.listFollowing(userId, FOLLOW_LIMIT);
    const said = await reads.comments(follows.map(follow => follow.threadId));
    // A comment naming the caller is its own Inbox entry; it is not counted again as a follow reply.
    // Only a live mention is that entry: a dead one shows nothing, so its comment still counts here if the follow's link opens.
    const named = await reads.r.reviewMentions.findByThreads(userId, [...said.keys()]);
    const threadOf = await reads.threadsOf(named.map(mention => mention.commentId));
    const { links, threads } = await this.loadLinks(reads, [...follows, ...named.map(mention => ({ shareLinkId: mention.shareLinkId, threadId: threadOf.get(mention.commentId)! }))]);
    const excludeCommentIds = new Set((await this.judgedMentions(reads, named, userId)).filter(judged => "comment" in judged).map(judged => judged.mention.commentId));
    const found = [];
    for (const follow of follows) {
      const thread = threads.get(follow.threadId);
      if (!thread) continue;
      const link = links.get(follow.shareLinkId) ?? null;
      const linkValid = !!link && await this.linkValid(reads.r, link, thread.documentId, userId);
      const summary = summarizeFollowedThread({ thread, comments: said.get(thread.id) ?? [], userId, seenAt: follow.seenAt, linkValid, excludeCommentIds });
      if (summary) found.push({ follow, thread, link, summary });
    }
    return found;
  }
  /**
   * The caller's followed discussions as Inbox entries, one per discussion. A link that no longer
   * opens yields an entry naming nothing: no title, author, words or token.
   */
  private async followViews(reads: ListReads, caller: CallerContext): Promise<ShareCommentNotificationView[]> {
    const followed = await this.followedThreads(reads, caller.identity.id);
    const answered = followed.flatMap(({ thread, summary }) => "unavailable" in summary || !summary.latestReply ? [] : [{ thread, reply: summary.latestReply }]);
    const documents = await reads.titles(caller, answered.map(({ thread }) => thread.documentId));
    const names = await reads.names(answered.map(({ reply }) => reply.authorUserId));
    const views: ShareCommentNotificationView[] = [];
    for (const { follow, thread, link, summary } of followed) {
      const base = { id: `${FOLLOW_PREFIX}${thread.id}`, workspaceId: "", documentId: "", sourceId: "", threadId: thread.id };
      if ("unavailable" in summary) { views.push({ ...base, kind: "FOLLOW", documentTitle: "", commentId: "", authorName: undefined, excerpt: "", createdAt: follow.seenAt, readAt: follow.seenAt, threadStatus: "OPEN", linkAvailable: false }); continue; }
      const reply = summary.latestReply;
      if (!reply) continue;
      const href = await this.discussionHref(reads, link!, thread);
      views.push({
        ...projectShareCommentNotification({ ...base, documentTitle: documents.get(thread.documentId)?.title ?? "", commentId: reply.id, authorName: names.get(reply.authorUserId), body: reply.body, createdAt: reply.createdAt, readAt: summary.unread > 0 ? null : follow.seenAt, threadStatus: thread.status }),
        ...folderDocument(link!, thread.documentId), kind: "FOLLOW", token: link!.token, replyCount: summary.unread, linkAvailable: true, ...(href ? { href } : {}),
      });
    }
    return views;
  }
  /**
   * The given mentions (newest first, at most FOLLOW_LIMIT), each judged now: live only while its carried link opens and the
   * comment and its discussion stand visible (`projectReviewerThread`'s rules). Anything else is dead, and says whether
   * that death is permanent (missing comment, thread, link or document; deleted comment; retracted thread; revoked or
   * expired link) or only temporary (hidden comment/thread, archived target, moved out of reach, viewer not named).
   */
  private async judgedMentions(reads: ListReads, mentions: readonly ReviewMention[], userId: string): Promise<Array<LiveMention | DeadMention>> {
    const threadOf = await reads.threadsOf(mentions.map(mention => mention.commentId));
    const { links, threads } = await this.loadLinks(reads, mentions.flatMap(mention => { const threadId = threadOf.get(mention.commentId); return threadId ? [{ shareLinkId: mention.shareLinkId, threadId }] : []; }));
    const said = await reads.comments([...threads.keys()]);
    const now = this.clock();
    const judged: Array<LiveMention | DeadMention> = [];
    for (const mention of mentions) {
      const threadId = threadOf.get(mention.commentId) ?? "", thread = threads.get(threadId), link = links.get(mention.shareLinkId);
      const comments = said.get(threadId) ?? [], comment = comments.find(candidate => candidate.id === mention.commentId);
      // Written since its discussion was read for this list. It keeps its unread mark, and the next poll judges it.
      if (thread && !comment) { judged.push({ mention, permanentDead: false }); continue; }
      // Irreversible: a row or its history is gone for good, or the link can never open again.
      if (!thread || !comment || isRetractedThread(comments) || !!comment.deletedAt || !link || !isActiveShareLink(link, now)) {
        judged.push({ mention, permanentDead: true });
        continue;
      }
      const visible = thread.visibility === "VISIBLE" && comment.visibility === "VISIBLE";
      if (visible && await this.linkValid(reads.r, link, thread.documentId, userId)) { judged.push({ mention, thread, comment, link, comments }); continue; }
      // Reversible: the owner can restore visibility, and an archived target, a move out of the folder or a removed
      // recipient can all be undone. A document row that is gone is the one irreversible case left.
      judged.push({ mention, permanentDead: !await reads.r.documents.findById(thread.documentId) });
    }
    return judged;
  }
  /**
   * The caller's newest unread mentions that are live: the unread list and the badge read the same rows. A permanently
   * dead one (its link is revoked or expired, its comment deleted, or a row is gone) goes to `dead`, for `listing` to mark
   * read, so it cannot fill the window and hide an older live mention. A temporarily unreachable one (its comment or
   * thread is hidden, its document archived, or it was moved out of a shared folder) keeps its unread mark and is paged
   * past instead, so it returns unread once restored. The scan is bounded to `MAX_UNREAD_PAGES` pages (500 rows) so a
   * reader whose unread rows are all temporarily unreachable cannot turn every Inbox poll into an unbounded walk.
   */
  private async unreadMentions(reads: ListReads, userId: string, dead: DeadUnread): Promise<LiveMention[]> {
    const live: LiveMention[] = [];
    for (let page = 0; page < MAX_UNREAD_PAGES && live.length < FOLLOW_LIMIT; page += 1) {
      const unread = await reads.r.reviewMentions.listUnreadByRecipient(userId, FOLLOW_LIMIT, page * FOLLOW_LIMIT);
      for (const judged of await this.judgedMentions(reads, unread, userId)) {
        if ("comment" in judged) live.push(judged); else if (judged.permanentDead) dead.mentions.push(judged.mention.commentId);
      }
      if (unread.length < FOLLOW_LIMIT) break;
    }
    return live.slice(0, FOLLOW_LIMIT);
  }
  /** The caller's newest unread named shares that open now; those that never will again go to `dead` (`judgeUnreadNamedShares`). */
  private async unreadShares(reads: ListReads, userId: string, dead: DeadUnread) {
    const unread = await judgeUnreadNamedShares(reads, userId, FOLLOW_LIMIT, this.clock());
    dead.shares.push(...unread.dead);
    return unread.live;
  }
  /**
   * Judged mentions as Inbox entries, one per comment. A dead one names nothing and is never unread. A dead one through a
   * link with a PENDING or DECLINED proposal of this user is not listed: that proposal's entry stands for it.
   */
  private async mentionViews(reads: ListReads, caller: CallerContext, judgedMentions: ReadonlyArray<LiveMention | DeadMention>): Promise<ShareCommentNotificationView[]> {
    const proposed = judgedMentions.some(judged => !("comment" in judged))
      ? new Set((await reads.r.shareProposals.listForProposed(caller.identity.id, FOLLOW_LIMIT)).filter(proposal => proposal.status !== "APPROVED").map(proposal => proposal.shareLinkId.toLowerCase()))
      : new Set<string>();
    const live = judgedMentions.filter(judged => "comment" in judged);
    const documents = await reads.titles(caller, live.map(({ thread }) => thread.documentId));
    const names = await reads.names(live.map(({ comment }) => comment.authorUserId));
    const views: ShareCommentNotificationView[] = [];
    for (const judged of judgedMentions) {
      const { mention } = judged;
      const base = { id: `${MENTION_PREFIX}${mention.commentId}`, workspaceId: "", documentId: "", sourceId: "", commentId: mention.commentId, createdAt: mention.createdAt };
      if (!("comment" in judged) && proposed.has(mention.shareLinkId.toLowerCase())) continue;
      if (!("comment" in judged)) { views.push({ ...base, kind: "MENTION", commentId: "", threadId: "", documentTitle: "", authorName: undefined, excerpt: "", readAt: mention.createdAt, threadStatus: "OPEN", linkAvailable: false }); continue; }
      const { thread, comment, link } = judged;
      const href = await this.discussionHref(reads, link, thread);
      views.push({
        ...projectShareCommentNotification({ ...base, threadId: thread.id, documentTitle: documents.get(thread.documentId)?.title ?? "", authorName: names.get(comment.authorUserId), body: comment.body, readAt: mention.readAt, threadStatus: thread.status }),
        ...folderDocument(link, thread.documentId), kind: "MENTION", token: link.token, linkAvailable: true, ...(href ? { href } : {}),
      });
    }
    return views;
  }
  /** Judged named shares as Inbox entries. One that no longer opens names nothing and is never unread. A removed recipient has no row. */
  private async sharedViews(reads: ListReads, caller: CallerContext, shares: readonly JudgedShare[]): Promise<ShareCommentNotificationView[]> {
    const open = shares.filter(share => share.target);
    const titleOf = await namedShareTitles(reads, caller, open.map(share => share.target)), names = await reads.names(open.map(share => share.link.createdBy));
    const personal = open.length ? await reads.personalWorkspace() : null;
    return shares.map(({ link, addedAt, readAt, target }) => {
      const base = { id: `${SHARED_PREFIX}${link.id}`, workspaceId: "", documentId: "", sourceId: "", threadId: "", commentId: "", excerpt: "", createdAt: addedAt, threadStatus: "OPEN" as const, kind: "SHARED_WITH_YOU" as const };
      if (!target) return { ...base, documentTitle: "", authorName: undefined, readAt: addedAt, linkAvailable: false };
      return { ...base, documentTitle: titleOf(target), authorName: names.get(link.createdBy), readAt, linkAvailable: true, ...(personal ? { href: hubSharePath(personal.id, link.token) } : {}) };
    });
  }
  /**
   * The caller's proposal entries, each judged now: the owner's on every proposal of their links, the proposed person's
   * while PENDING or once DECLINED (an approved one is their `SHARED_WITH_YOU`), the proposer's once decided. The link is
   * judged for the owner and the proposer as themselves, and for the proposed person, whom it does not name, as its owner
   * sees it: does it open at all. A link that no longer opens names nothing and is never unread. The owner's request is
   * unread until read or decided; a decision is news again for the other two (the repository clears their read on deciding).
   * ponytail: at most FOLLOW_LIMIT rows per party; paging once proposals are many.
   */
  private async judgedProposals(reads: ListReads, userId: string): Promise<JudgedProposal[]> {
    const { r } = reads;
    // Most readers are party to none: one indexed existence read replaces the three list reads (and their links) below.
    if (!await r.shareProposals.hasAnyInvolving(userId)) return [];
    const rows: Array<{ party: ProposalParty; proposal: ShareProposal }> = [
      ...(await r.shareProposals.listForOwner(userId, FOLLOW_LIMIT)).map(proposal => ({ party: "OWNER" as const, proposal })),
      ...(await r.shareProposals.listForProposed(userId, FOLLOW_LIMIT)).filter(proposal => proposal.status !== "APPROVED").map(proposal => ({ party: "PROPOSED" as const, proposal })),
      ...(await r.shareProposals.listForProposer(userId, FOLLOW_LIMIT)).map(proposal => ({ party: "PROPOSER" as const, proposal })),
    ];
    const links = await reads.links(rows.map(({ proposal }) => proposal.shareLinkId));
    await reads.load([...links.values()].map(link => ({ link })));
    const now = this.clock();
    const judged: JudgedProposal[] = [];
    for (const { party, proposal } of rows) {
      const link = links.get(proposal.shareLinkId);
      const viewer = party === "PROPOSER" ? proposal.proposedBy : link?.createdBy;
      const target = link && viewer ? await openNamedTarget(r, link, viewer, now) : null;
      const createdAt = party === "OWNER" || proposal.status === "PENDING" ? proposal.createdAt : proposal.decidedAt ?? proposal.createdAt;
      const read = party === "OWNER" ? proposal.ownerReadAt ?? (proposal.status === "PENDING" ? null : proposal.decidedAt)
        : party === "PROPOSED" ? proposal.proposedReadAt : proposal.proposerReadAt;
      judged.push({ party, proposal, link, target, createdAt, readAt: target ? read : read ?? createdAt });
    }
    return judged;
  }
  /** Proposals as Inbox entries, one per party (see `judgedProposals`); `unreadOnly` leaves out read ones. Never the comment. */
  private async proposalViews(reads: ListReads, caller: CallerContext, unreadOnly: boolean): Promise<ShareCommentNotificationView[]> {
    const listed = (await this.judgedProposals(reads, caller.identity.id)).filter(({ readAt }) => !unreadOnly || readAt === null);
    const open = listed.filter(({ target }) => target);
    const titleOf = await namedShareTitles(reads, caller, open.map(({ target }) => target));
    const names = await reads.names(open.flatMap(({ proposal }) => [proposal.proposedBy, proposal.userId]));
    return listed.map(({ party, proposal, link, target, createdAt, readAt }) => {
      const kind = party === "OWNER" ? "PROPOSAL_REQUEST" as const : proposal.status === "PENDING" ? "PROPOSAL_PENDING" as const : "PROPOSAL_DECIDED" as const;
      const base = {
        id: `${PROPOSAL_PREFIX}${party}:${proposal.id}`, workspaceId: "", documentId: "", sourceId: "", threadId: "", commentId: "", excerpt: "",
        createdAt, readAt, threadStatus: "OPEN" as const, kind, proposalId: proposal.id,
      };
      // A dead entry names nothing, its status included (spec, "Inbox"); its kind still says which party's it is.
      if (!target || !link) return { ...base, documentTitle: "", authorName: undefined, linkAvailable: false };
      return {
        ...base, proposalStatus: proposal.status, documentTitle: titleOf(target), targetKind: link.target.kind, linkAvailable: true,
        authorName: kind === "PROPOSAL_DECIDED" ? undefined : names.get(proposal.proposedBy),
        ...(party === "PROPOSED" ? {} : { personName: names.get(proposal.userId) }),
        ...(party === "OWNER" ? { shareLinkId: link.id } : {}),
      };
    });
  }
  /** Whether `userId` is this party of the proposal: the link's owner, the proposed person, or the proposer. */
  private async isProposalParty(r: KnowledgeRepositories, proposal: ShareProposal, party: ProposalParty, userId: string): Promise<boolean> {
    const partyId = party === "OWNER" ? (await r.shareLinks.findById(proposal.shareLinkId))?.createdBy : party === "PROPOSED" ? proposal.userId : proposal.proposedBy;
    return partyId?.toLowerCase() === userId.toLowerCase();
  }
  /** Whether the link opens now on this document for this viewer: the same judgement `linkScope` makes, without refusing. */
  private async linkValid(r: KnowledgeRepositories, link: DocumentShareLink, documentId: string, viewerId: string | null): Promise<boolean> {
    if (link.target.kind === "DOCUMENT" && link.target.documentId !== documentId) return false;
    try {
      await this.targetScope(r, link, link.target.kind !== "DOCUMENT" ? documentId : undefined, false, viewerId);
      return true;
    } catch (error) {
      if (error instanceof ShareLinkNotFoundError) return false;
      throw error;
    }
  }
  /**
   * `targetStatus` is the link's target's: its document's, or its folder node's (folder share spec §2).
   * `viewerId` is whose access is at stake (null: no one signed in); outside a NAMED link's audience it never opens.
   */
  private async opens(r: KnowledgeRepositories, scope: Awaited<ReturnType<DocumentReviewService["scope"]>>, link: DocumentShareLink, targetStatus: "ACTIVE" | "ARCHIVED", viewerId: string | null): Promise<boolean> {
    return linkOpensFor(r, link, targetStatus, scope.source, scope.workspace, this.clock(), viewerId);
  }
  /** Marks this document's events read. Owner scope first: a non-owner reaches nothing. */
  async markDocumentRead(caller:CallerContext,documentId:string) {
    await this.uow.run(async r => {
      await this.ownerScope(r,caller,documentId,false);
      await r.shareCommentEvents.markDocumentRead(caller.identity.id,documentId,this.clock());
    });
  }
  /**
   * Who wrote each comment, and the people a standing one mentions, as they are now, kept only where the body still
   * names them (`splitMentions`). One read of the mention rows and one of the users for the whole discussion.
   */
  private async attachPeople(r:KnowledgeRepositories,shown:readonly {view:ReviewCommentView;comment:ReviewComment}[],callerUserId?:string) {
    const standing=shown.filter(({comment})=>!comment.deletedAt);
    const rows=await r.reviewMentions.listMentionedUsersByComments(standing.map(({view})=>view.id));
    const users=new Map((await r.users.findByIds([...new Set([...shown.map(({comment})=>comment.authorUserId),...rows.map(row=>row.mentionedUserId)])])).map(u=>[u.id,u]));
    for(const {view,comment} of shown) view.authorName=users.get(comment.authorUserId)?.name;
    if(rows.length===0) return;
    const people=new Map<string,MentionedPerson>();
    const byComment=new Map<string,MentionedPerson[]>();
    for(const {commentId,mentionedUserId} of rows) {
      const user=users.get(mentionedUserId);
      if(!user) continue;
      const person=people.get(user.id) ?? {name:user.name,nameEn:user.nameEn,empId:user.emp_id};
      people.set(user.id,person);
      const named=byComment.get(commentId);
      if(named) named.push(person); else byComment.set(commentId,[person]);
    }
    // The caller's own entry, by identity: `mentionsMe` is a fact about the caller, as `own` is, and names no one.
    const me=callerUserId ? people.get(callerUserId) : undefined;
    for(const {view} of standing) {
      const named=byComment.get(view.id) ?? [];
      const occurring=new Set(splitMentions(view.body,named).flatMap(part=>part.people ?? [])); // the projected body: it alone decides what is shown
      const mentions=named.filter(person=>occurring.has(person));
      if(mentions.length) view.mentions=mentions;
      if(me && occurring.has(me)) view.mentionsMe=true;
    }
  }
  private views(r:KnowledgeRepositories,documentId:string,owner:true,callerUserId?:string,preloaded?:KnowledgeRevision):Promise<OwnerReviewThreadView[]>;
  private views(r:KnowledgeRepositories,documentId:string,owner:false,callerUserId?:string,preloaded?:KnowledgeRevision):Promise<ReviewThreadView[]>;
  private async views(r:KnowledgeRepositories,documentId:string,owner:boolean,callerUserId?:string,preloaded?:KnowledgeRevision):Promise<ReviewThreadView[]|OwnerReviewThreadView[]> {
    const revision=preloaded ?? await r.revisions.findCurrent(documentId);
    if(!revision) fail("REVIEW_NOT_FOUND","Document discussion was not found.");
    const relocateAnchor=createReviewAnchorRelocator(revision.markdown);
    const results=[];
    const shown:{view:ReviewCommentView;comment:ReviewComment}[]=[];
    const threads=(await r.reviewThreads.listByDocument(documentId)).filter(thread=>owner || thread.visibility!=="HIDDEN");
    const said=commentsByThread(await r.reviewComments.listByThreads(threads.map(thread=>thread.id)));
    for(const thread of threads) {
      const comments=said.get(thread.id) ?? [];
      if(isRetractedThread(comments)) continue;
      const anchor=relocateAnchor(thread.anchor,thread.createdRevisionId===revision.id);
      const view=owner?projectOwnerThread(thread,comments,anchor,callerUserId):projectReviewerThread(thread,comments,anchor,callerUserId);
      if(view) {
        // A projection keeps every comment, in order.
        for(const [index,comment] of comments.entries()) shown.push({view:view.comments[index],comment});
        results.push(view);
      }
    }
    await this.attachPeople(r,shown,callerUserId);
    return results.sort((a,b)=>{
      const left=a.currentAnchor.anchor,right=b.currentAnchor.anchor;
      if(!left || !right) { if(left) return -1; if(right) return 1; }
      else {
        const length=Math.min(left.blockPath.length,right.blockPath.length);
        for(let i=0;i<length;i++) { const difference=left.blockPath[i]-right.blockPath[i]; if(difference) return difference; }
        const position=left.blockPath.length-right.blockPath.length || left.startUtf16-right.startUtf16;
        if(position) return position;
      }
      return a.createdAt.getTime()-b.createdAt.getTime() || a.id.localeCompare(b.id);
    });
  }
  /** `lock` is for writes (spec §7 lock order: link, source, workspace). Reads pass false and wait on nobody. */
  private async scope(r:KnowledgeRepositories,documentId:string,lock=true) {
    const initial=await r.documents.findById(documentId);
    if(!initial) throw new ShareLinkNotFoundError();
    const source=lock?await r.sourcePolicy.lockById(initial.sourceId):await r.sourcePolicy.findById(initial.sourceId);
    if(!source) throw new ShareLinkNotFoundError();
    const workspace=lock?await r.workspaces.lockSharedById(source.workspaceId):await r.workspaces.findById(source.workspaceId);
    // Read again under the locks a write waited for; a read waited on nobody.
    const document=lock?await r.documents.findById(documentId):initial;
    if(!workspace || !document || document.sourceId!==source.id || workspace.workspaceType!=="PERSONAL" || workspace.lifecycleState!=="ACTIVE") throw new ShareLinkNotFoundError();
    return {document,source,workspace};
  }
  /**
   * The document a live link lets this request discuss. A document link reaches its own document and
   * takes no `documentId`; a folder link takes the one its page is reading and reaches it only while
   * it stays inside the folder (folder share spec §2, §6). Every failure is the same not-found.
   */
  private async linkScope(r:KnowledgeRepositories,token:string,lock:boolean,documentId:string|undefined,viewerId:string|null) {
    if(typeof token!=="string" || !isShareToken(token)) throw new ShareLinkNotFoundError();
    // A malformed id would make MariaDB's UUID column raise rather than match nothing.
    if(documentId!==undefined && (typeof documentId!=="string" || !isUuid(documentId))) throw new ShareLinkNotFoundError();
    const found=await r.shareLinks.findByToken(token);
    const link=found&&lock?await r.shareLinks.lockById(found.id):found;
    // The UUID column matches and returns lower case whatever case the URL carried, as readShared accepts it.
    if(!link || link.token!==token.toLowerCase()) throw new ShareLinkNotFoundError();
    return {...await this.targetScope(r,link,documentId,lock,viewerId),link};
  }
  /** Lock order as every link write: the link (taken by the caller), then the document's Source, then its Workspace. */
  private async targetScope(r:KnowledgeRepositories,link:DocumentShareLink,documentId:string|undefined,lock:boolean,viewerId:string|null) {
    if(link.target.kind==="DOCUMENT") {
      if(documentId!==undefined) throw new ShareLinkNotFoundError();
      const scope=await this.scope(r,link.target.documentId,lock);
      if(!await this.opens(r,scope,link,scope.document.status,viewerId)) throw new ShareLinkNotFoundError();
      return scope;
    }
    if(documentId===undefined) throw new ShareLinkNotFoundError();
    // Judged before any lock: a document the link does not reach is refused as missing, and nothing of it is locked. The
    // locked judgement below stays, so a move committed while this write waited is still caught. A read makes only that one.
    if(lock) {
      const named=await r.documents.findById(documentId);
      if(!named || !await this.reachedThrough(r,link.target,named)) throw new ShareLinkNotFoundError();
    }
    const scope=await this.scope(r,documentId,lock);
    // Read under the Source lock a move takes, so the chain judged is the one a write lands on.
    const container=await this.reachedThrough(r,link.target,scope.document,scope.source);
    if(!container || !await this.opens(r,scope,link,container.status,viewerId)) throw new ShareLinkNotFoundError();
    return scope;
  }
  /** The folder or Source a link is on, while the document is reachable through it; `held` is the document's Source, when it is already read. */
  private async reachedThrough(r:KnowledgeRepositories,target:Exclude<DocumentShareLink["target"],{kind:"DOCUMENT"}>,document:KnowledgeDocument,held?:SourcePolicy) {
    if(target.kind==="FOLDER") {
      const folder=await r.tree.findById(target.folderNodeId);
      return folder && await reachableChain(r,folder,document) ? folder : null;
    }
    // A document in another Source is not reached; the check that says so needs no read of this one.
    if(document.sourceId!==target.sourceId) return null;
    const source=held ?? await r.sourcePolicy.findById(target.sourceId);
    return source && await reachableChainForSource(r,source,document) ? source : null;
  }
  private async ownerScope(r:KnowledgeRepositories,caller:CallerContext,documentId:string,lock=true) {
    const s=await this.scope(r,documentId,lock);
    const capabilities = await evaluatePersonalCapabilities(r.workspaceMemberships, caller, s.workspace);
    if (!capabilities.has("document.read")) throw new ShareLinkNotFoundError();
    return s;
  }
  private active(s:Awaited<ReturnType<DocumentReviewService["scope"]>>) {
    if(s.document.status!=="ACTIVE" || s.source.status!=="ACTIVE") fail("REVIEW_CONFLICT","Archived documents cannot receive discussion writes.");
  }
  private enabled() { if(!this.writesEnabled()) fail("REVIEW_WRITES_DISABLED","New document comments are disabled."); }
  private async quota(r:KnowledgeRepositories,userId:string,documentId:string) {
    if(await r.reviewWriteLedger.countSince(userId,documentId,new Date(this.clock().getTime()-3600000))>=REVIEW_LIMITS.hourlyWrites) fail("REVIEW_RATE_LIMIT","The hourly discussion write limit was reached.");
  }
  private async charge(r:KnowledgeRepositories,userId:string,documentId:string) { await r.reviewWriteLedger.record({id:uuidv7(),userId,documentId,createdAt:this.clock()}); }
  private async creatorAtCapacity(r: KnowledgeRepositories, documentId: string, creatorId: string) {
    // Several former reviewers share this history marker. Their surviving threads
    // count against the document limit, but they have no single writer's quota.
    return creatorId !== HISTORY_ACTOR_ID &&
      await r.reviewThreads.countVisibleOpenByCreator(documentId, creatorId) >= REVIEW_LIMITS.visibleOpenPerCreator;
  }
  private async capacity(r:KnowledgeRepositories,documentId:string,creatorId:string,open=true) {
    if(await r.reviewThreads.countVisibleByDocument(documentId)>=REVIEW_LIMITS.visibleThreads || (open && await this.creatorAtCapacity(r,documentId,creatorId))) fail("CAPACITY_EXCEEDED","The visible discussion limit was reached.");
  }
  async createForLink(caller:CallerContext,input:CreateReviewThreadInput) {
    const request=this.creation(input);
    return this.uow.run(async r => { const s=await this.linkScope(r,input.token,true,input.documentId,caller.identity.id); return this.create(r,caller,s,s.link.id,request,input,async()=>(await this.views(r,s.document.id,false,caller.identity.id))); });
  }
  /** The owner's own discussion, on a passage of their own document. No link is involved, so none is recorded. */
  async createForOwner(caller:CallerContext,input:CreateOwnerReviewThreadInput) {
    const request=this.creation(input);
    return this.uow.run(async r => { await this.lockHandedLink(r,caller,input); const s=await this.ownerScope(r,caller,input.documentId); return this.create(r,caller,s,null,request,input,async()=>(await this.views(r,s.document.id,true,caller.identity.id))); });
  }
  private creation(input:Pick<CreateReviewThreadInput,"expectedRevisionId"|"anchor"|"body"|"idempotencyKey">) {
    const body=validateReviewBody(input.body),key=validateReviewIdempotencyKey(input.idempotencyKey);
    return {body,key,expectedRevisionId:input.expectedRevisionId,anchor:input.anchor,hashed:{expectedRevisionId:input.expectedRevisionId,anchor:canonicalAnchor(input.anchor),body}};
  }
  /** One way to start a discussion, whoever starts it: the scope is what the caller was let in by. */
  private async create<V extends ReviewThreadView>(r:KnowledgeRepositories,caller:CallerContext,s:Awaited<ReturnType<DocumentReviewService["scope"]>>&{link?:DocumentShareLink},originShareLinkId:string|null,request:ReturnType<DocumentReviewService["creation"]>,input:{mentions?:unknown;mentionLinkId?:unknown},views:()=>Promise<V[]>):Promise<V> {
    const {body,key}=request,mentions=this.mentionRequest(caller,s,originShareLinkId,input),requestHash=hash({...request.hashed,...mentions.hashed});
    const existing=await r.reviewThreads.findByCreationKey(s.document.id,caller.identity.id,key);
    if(existing) { if(existing.creationRequestHash!==requestHash) fail("IDEMPOTENCY_KEY_REUSED","The idempotency key was already used for a different request."); const view=(await views()).find(t=>t.id===existing.id); if(!view) throw new ShareLinkNotFoundError(); return view; }
    this.enabled(); this.active(s);
    const revision=await r.revisions.findCurrent(s.document.id);
    if(!revision || revision.id!==request.expectedRevisionId) fail("STALE_DOCUMENT_REVISION","Refresh the document before selecting a passage.");
    const anchor=validateReviewAnchor(revision.markdown,request.anchor);
    await this.capacity(r,s.document.id,caller.identity.id); await this.quota(r,caller.identity.id,s.document.id);
    const plan=await this.mentionLink(r,caller,s,originShareLinkId,mentions);
    const now=this.clock(); const thread:ReviewThread={id:uuidv7(),documentId:s.document.id,createdRevisionId:revision.id,createdBy:caller.identity.id,creationIdempotencyKey:key,creationRequestHash:requestHash,originShareLinkId,anchor,status:"OPEN",visibility:"VISIBLE",hiddenBy:null,hiddenAt:null,hiddenReason:null,resolvedBy:null,resolvedAt:null,createdAt:now,updatedAt:now};
    const firstComment=this.comment(thread.id,caller.identity.id,body,key,requestHash);
    if (revision.history?.state === "WORKING") await r.revisions.markCheckpoint(revision.id,"COMMENT");
    await r.reviewThreads.insert(thread);
    await r.reviewComments.insert(firstComment); await this.charge(r,caller.identity.id,s.document.id);
    await this.notifyOwner(r,caller,s,originShareLinkId,firstComment);
    await this.followOnWrite(r,caller,s,originShareLinkId,thread.id);
    await this.mentionOnWrite(r,caller,s,plan,firstComment,mentions.ids);
    return (await views()).find(t=>t.id===thread.id)!;
  }
  async replyForLink(caller:CallerContext,input:ReplyReviewInput) { return this.uow.run(async r=> {const s=await this.linkScope(r,input.token,true,input.documentId,caller.identity.id); return this.reply(r,caller,s,s.link.id,input);}); }
  async replyForOwner(caller:CallerContext,input:ReplyOwnerReviewInput) {return this.uow.run(async r=>{await this.lockHandedLink(r,caller,input);const s=await this.ownerScope(r,caller,input.documentId);return this.reply(r,caller,s,null,input);});}
  /**
   * An owner write handing over a link locks it before the Source and Workspace, in the order every link write
   * takes them, so it cannot deadlock against a recipient writing through that link. `mentionLink` judges it.
   * Only the caller's own link is locked: anyone else's is read, never locked, and refused as before.
   */
  private async lockHandedLink(r:KnowledgeRepositories,caller:CallerContext,input:{mentionLinkId?:unknown}) {
    if(typeof input.mentionLinkId!=="string" || !isUuid(input.mentionLinkId)) return;
    const id=input.mentionLinkId.toLowerCase(),link=(await r.shareLinks.findByIds([id]))[0];
    if(link && ownsLink(link,caller)) await r.shareLinks.lockById(id);
  }
  private comment(threadId:string,userId:string,body:string,key:string,requestHash:string):ReviewComment {return {id:uuidv7(),threadId,authorUserId:userId,body,idempotencyKey:key,requestHash,createdAt:this.clock(),editedAt:null,deletedAt:null,visibility:"VISIBLE",hiddenBy:null,hiddenAt:null,hiddenReason:null};}
  /** A comment written through a link is news to the owner, unless the owner wrote it (share-comment-notify spec). */
  private async notifyOwner(r:KnowledgeRepositories,caller:CallerContext,s:Awaited<ReturnType<DocumentReviewService["scope"]>>,originShareLinkId:string|null,comment:ReviewComment) {
    if(originShareLinkId===null || s.workspace.personalOwnerUserId===caller.identity.id) return;
    await r.shareCommentEvents.insert({id:uuidv7(),workspaceId:s.workspace.id,documentId:s.document.id,threadId:comment.threadId,commentId:comment.id,originShareLinkId,createdByUserId:caller.identity.id,mentionedUserId:null,createdAt:comment.createdAt,readAt:null});
  }
  /** Writing in a discussion through a link follows it, or follows it again (spec 2026-10-22 § Following). The owner is told by their own events. */
  private async followOnWrite(r:KnowledgeRepositories,caller:CallerContext,s:Awaited<ReturnType<DocumentReviewService["scope"]>>,originShareLinkId:string|null,threadId:string) {
    if(originShareLinkId!==null && s.workspace.personalOwnerUserId!==caller.identity.id) await r.reviewFollows.follow({threadId,userId:caller.identity.id,shareLinkId:originShareLinkId,at:this.clock()});
  }
  /**
   * Who a comment names, read before the replay check so the request hash covers it. A link write hands
   * over its own link; only an owner write names one (`mentionLinkId`), and only it hashes that choice.
   */
  private mentionRequest(caller:CallerContext,s:Awaited<ReturnType<DocumentReviewService["scope"]>>,originShareLinkId:string|null,input:{mentions?:unknown;mentionLinkId?:unknown}):MentionRequest {
    const ids=normalizeMentions(input.mentions,{writerId:caller.identity.id,ownerId:s.workspace.personalOwnerUserId ?? null});
    const owner=originShareLinkId===null;
    const linkId=owner && typeof input.mentionLinkId==="string"?input.mentionLinkId.toLowerCase():null;
    const hashed=ids.length?{mentions:[...ids].sort(),...(owner?{mentionLinkId:linkId}:{})}:{};
    return {ids,linkId,hashed};
  }
  /**
   * Every check a mention needs, before anything is written: each person exists, and the link handed to them
   * belongs to this document and opens now. On a NAMED link the people it does not name are added when the
   * Workspace owner writes, and proposed to the owner when a recipient writes; either way the link stays within
   * its limit, or the write is refused (mention proposals spec, "Write path"). The link is locked, as approve and
   * decline lock it, before anyone on it is counted. Returns the plan, or null when nobody is named.
   */
  private async mentionLink(r:KnowledgeRepositories,caller:CallerContext,s:Awaited<ReturnType<DocumentReviewService["scope"]>>&{link?:DocumentShareLink},originShareLinkId:string|null,mentions:MentionRequest):Promise<MentionPlan|null> {
    if(!mentions.ids.length) return null;
    if((await r.users.findByIds(mentions.ids)).length!==mentions.ids.length) fail("INVALID_REQUEST","Mention only people who have signed in here.");
    // A link write's own link is locked by its scope; an owner's own handed link by `lockHandedLink`, re-read here.
    const link=originShareLinkId!==null?s.link:await this.handedLink(r,caller,mentions.linkId);
    if(!link || (originShareLinkId===null && !await this.linkValid(r,link,s.document.id,caller.identity.id))) fail("INVALID_REQUEST","Mention someone through a live share link of this document.");
    const plan:MentionPlan={link,add:[],propose:[]};
    if(link.audience!=="NAMED") return plan;
    const named=new Set((await r.shareLinks.listRecipients(link.id)).map(recipient=>recipient.userId));
    const outsiders=mentions.ids.filter(id=>!named.has(id) && id!==link.createdBy.toLowerCase());
    const full=()=>fail("INVALID_REQUEST",`A link can name at most ${MAX_NAMED_SHARE_RECIPIENTS} recipients.`);
    if(s.workspace.personalOwnerUserId===caller.identity.id) {
      if(named.size+outsiders.length>MAX_NAMED_SHARE_RECIPIENTS) full();
      return {...plan,add:outsiders};
    }
    // A person with a row of any status is not proposed again: a decline is final for proposals.
    const proposed=new Set((await r.shareProposals.listByLink(link.id)).map(proposal=>proposal.userId));
    const propose=outsiders.filter(id=>!proposed.has(id));
    // Only a new proposal is counted: Manage adds may already have taken recipients and pending past the limit.
    if(propose.length && named.size+await r.shareProposals.countPending(link.id)+propose.length>MAX_NAMED_SHARE_RECIPIENTS) full();
    return {...plan,propose};
  }
  /** The link an owner write hands over: re-read under the lock `lockHandedLink` took when it is the caller's, else read unlocked. */
  private async handedLink(r:KnowledgeRepositories,caller:CallerContext,linkId:string|null) {
    if(linkId===null || !isUuid(linkId)) return undefined;
    const link=(await r.shareLinks.findByIds([linkId]))[0];
    return link && ownsLink(link,caller)?(await r.shareLinks.lockById(linkId)) ?? undefined:link;
  }
  /**
   * The people a comment names get a mention carrying the link (spec 2026-10-29 § Writing a mention). On a NAMED
   * link the owner's mention first adds whom it names; a recipient's proposes them. Only someone the link admits
   * follows the discussion: a proposed person's mention stays dead until the owner adds them.
   */
  private async mentionOnWrite(r:KnowledgeRepositories,caller:CallerContext,s:Awaited<ReturnType<DocumentReviewService["scope"]>>,plan:MentionPlan|null,comment:ReviewComment,mentions:string[]) {
    if(plan===null) return;
    if(plan.add.length) await addNamedRecipients(r,caller,plan.link,s.workspace.id,plan.add,this.clock());
    await r.reviewMentions.insertMany(mentions.map(mentionedUserId=>({commentId:comment.id,mentionedUserId,shareLinkId:plan.link.id,createdAt:comment.createdAt,readAt:null})));
    for(const userId of plan.propose) await r.shareProposals.insertIfAbsent({id:uuidv7(),shareLinkId:plan.link.id,userId,proposedBy:caller.identity.id,commentId:comment.id,createdAt:comment.createdAt});
    // Judged for the person followed: their current follow may sit on a NAMED link they were removed from.
    const currentLinkValid=(userId:string)=>async(linkId:string)=>{
      const link=(await r.shareLinks.findByIds([linkId]))[0];
      return !!link && this.linkValid(r,link,s.document.id,userId);
    };
    for(const userId of mentions) {
      if(!await audienceAdmits(r,plan.link,userId)) continue;
      await followForMention(r.reviewFollows,{threadId:comment.threadId,userId,shareLinkId:plan.link.id,at:this.clock(),currentLinkValid:currentLinkValid(userId)});
    }
  }
  private async reply(r:KnowledgeRepositories,caller:CallerContext,s:Awaited<ReturnType<DocumentReviewService["scope"]>>&{link?:DocumentShareLink},originShareLinkId:string|null,input:{threadId:string;body:string;idempotencyKey:string;mentions?:unknown;mentionLinkId?:unknown}) {
    const body=validateReviewBody(input.body),key=validateReviewIdempotencyKey(input.idempotencyKey),mentions=this.mentionRequest(caller,s,originShareLinkId,input),requestHash=hash({threadId:input.threadId,body,...mentions.hashed});
    const thread=await r.reviewThreads.lockById(input.threadId);
    if(!thread || thread.documentId!==s.document.id || thread.visibility==="HIDDEN" || isRetractedThread(await r.reviewComments.listByThread(thread.id))) throw new ShareLinkNotFoundError();
    const existing=await r.reviewComments.findByIdempotencyKey(thread.id,caller.identity.id,key);
    if(existing) {if(existing.requestHash!==requestHash) fail("IDEMPOTENCY_KEY_REUSED","The idempotency key was already used for a different request."); return projectReviewComment(existing,caller.identity.id);}
    this.enabled();this.active(s);
    if(thread.status!=="OPEN") fail("REVIEW_THREAD_CLOSED","Reopen the discussion before replying.");
    if(await r.reviewComments.countByThread(thread.id)>REVIEW_LIMITS.replies) fail("CAPACITY_EXCEEDED","The discussion reply limit was reached.");
    await this.quota(r,caller.identity.id,s.document.id);
    const plan=await this.mentionLink(r,caller,s,originShareLinkId,mentions);
    const comment=this.comment(thread.id,caller.identity.id,body,key,requestHash);await r.reviewComments.insert(comment);await this.charge(r,caller.identity.id,s.document.id);
    await this.notifyOwner(r,caller,s,originShareLinkId,comment);
    await this.followOnWrite(r,caller,s,originShareLinkId,thread.id);
    await this.mentionOnWrite(r,caller,s,plan,comment,mentions.ids);
    return projectReviewComment(comment,caller.identity.id);
  }
  async editForLink(caller:CallerContext,input:{token:string;documentId?:string;threadId:string;commentId:string;body:string}) { return this.uow.run(async r=>this.edit(r,caller,await this.linkScope(r,input.token,true,input.documentId,caller.identity.id),input)); }
  async editForOwner(caller:CallerContext,input:{documentId:string;threadId:string;commentId:string;body:string}) { return this.uow.run(async r=>this.edit(r,caller,await this.ownerScope(r,caller,input.documentId),input)); }
  async deleteForLink(caller:CallerContext,input:{token:string;documentId?:string;threadId:string;commentId:string}) { await this.uow.run(async r=>this.retract(r,caller,await this.linkScope(r,input.token,true,input.documentId,caller.identity.id),input)); }
  async deleteForOwner(caller:CallerContext,input:{documentId:string;threadId:string;commentId:string}) { await this.uow.run(async r=>this.retract(r,caller,await this.ownerScope(r,caller,input.documentId),input)); }
  /** A comment as its author reaches it. To anyone else — the document's owner included — it is not there. */
  private async authored(r:KnowledgeRepositories,caller:CallerContext,s:Awaited<ReturnType<DocumentReviewService["scope"]>>,input:{threadId:string;commentId:string}) {
    const thread=await r.reviewThreads.lockById(input.threadId);
    if(!thread || thread.documentId!==s.document.id || thread.visibility==="HIDDEN") throw new ShareLinkNotFoundError();
    const comment=await r.reviewComments.findById(input.commentId);
    if(!comment || comment.threadId!==thread.id || comment.authorUserId!==caller.identity.id) throw new ShareLinkNotFoundError();
    return {thread,comment};
  }
  /** An edit is a write like a reply: the switch, an open thread, the hourly limit. No earlier body is kept. */
  private async edit(r:KnowledgeRepositories,caller:CallerContext,s:Awaited<ReturnType<DocumentReviewService["scope"]>>,input:{threadId:string;commentId:string;body:string}) {
    const body=validateReviewBody(input.body);
    const {thread,comment}=await this.authored(r,caller,s,input);
    if(comment.deletedAt || comment.visibility==="HIDDEN") throw new ShareLinkNotFoundError();
    if(comment.body===body) return projectReviewComment(comment,caller.identity.id);
    this.enabled();this.active(s);
    if(thread.status!=="OPEN") fail("REVIEW_THREAD_CLOSED","Reopen the discussion before editing a comment.");
    await this.quota(r,caller.identity.id,s.document.id);
    const editedAt=this.clock();await r.reviewComments.setBody(comment.id,body,editedAt);await this.charge(r,caller.identity.id,s.document.id);
    return projectReviewComment({...comment,body,editedAt},caller.identity.id);
  }
  /** A retraction adds nothing, so it is held to none of what a write is: not the switch, the status or the limit. */
  private async retract(r:KnowledgeRepositories,caller:CallerContext,s:Awaited<ReturnType<DocumentReviewService["scope"]>>,input:{threadId:string;commentId:string}) {
    const {comment}=await this.authored(r,caller,s,input);
    if(!comment.deletedAt) await r.reviewComments.markDeleted(comment.id,this.clock());
  }
  async setResolution(caller:CallerContext,input:{documentId:string;threadId:string;status:ReviewStatus}) {
    if(!["OPEN","RESOLVED"].includes(input.status)) fail("INVALID_REQUEST","Invalid discussion status.");
    await this.uow.run(async r=>{const s=await this.ownerScope(r,caller,input.documentId);this.active(s);const t=await r.reviewThreads.lockById(input.threadId);if(!t||t.documentId!==s.document.id) throw new ShareLinkNotFoundError();if(t.status===input.status)return;
      if(input.status==="OPEN"&&t.visibility==="VISIBLE"&&await this.creatorAtCapacity(r,s.document.id,t.createdBy)) fail("CAPACITY_EXCEEDED","The visible discussion limit was reached.");
      await r.reviewThreads.setResolution(t.id,input.status,caller.identity.id,this.clock());await this.audit(r,caller,s.workspace.id,s.document.id,t.id,"DOCUMENT_REVIEW_RESOLUTION_CHANGED",undefined,input.status);});
  }
  async setVisibility(caller:CallerContext,input:{documentId:string;threadId:string;commentId?:string;visibility:ReviewVisibility;reason?:string}) {
    if(!["VISIBLE","HIDDEN"].includes(input.visibility)) fail("INVALID_REQUEST","Invalid discussion visibility.");
    if(input.reason!==undefined&&(typeof input.reason!=="string"||[...input.reason].length>200)) fail("INVALID_REQUEST","Moderation reason is too long.");
    await this.uow.run(async r=>{const s=await this.ownerScope(r,caller,input.documentId);const t=await r.reviewThreads.lockById(input.threadId);if(!t||t.documentId!==s.document.id)throw new ShareLinkNotFoundError();
      const comments=await r.reviewComments.listByThread(t.id);const c=input.commentId?comments.find(c=>c.id===input.commentId):undefined;if(input.commentId&&!c)throw new ShareLinkNotFoundError();
      const target=c&&comments[0]?.id!==c.id?c:t;if(target.visibility===input.visibility)return;
      if(target===t&&input.visibility==="VISIBLE")await this.capacity(r,s.document.id,t.createdBy,t.status==="OPEN");
      await (target===t?r.reviewThreads:r.reviewComments).setVisibility(target.id,input.visibility,caller.identity.id,this.clock(),input.reason??null);
      await this.audit(r,caller,s.workspace.id,s.document.id,t.id,"DOCUMENT_REVIEW_VISIBILITY_CHANGED",target===t?undefined:target.id,input.visibility);
    });
  }
  private async audit(r:KnowledgeRepositories,caller:CallerContext,workspaceId:string,documentId:string,threadId:string,eventType:string,commentId?:string,action?:string) {await r.auditEvents.append({id:uuidv7(),workspaceId,actorUserId:caller.identity.id,actorKind:"USER",eventType,targetType:"DOCUMENT_REVIEW_THREAD",targetId:threadId,payload:{documentId,threadId,action,...(commentId?{commentId}:{})},correlationId:null,createdAt:this.clock()});}
}
