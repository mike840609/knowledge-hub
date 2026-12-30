import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { isActiveShareLink, type DocumentShareLink } from "../../domain/document-share-link";
import type { ReceivedShareLink } from "../../ports/document-share-link-repository";
import type { KnowledgeRepositories } from "../../ports/unit-of-work";
import { openShareLinkTarget } from "./folder-link-reach";
import type { ListReads } from "./list-reads";

/** What a named link opens for its viewer: a document, or a folder (by name). */
export type NamedShareTarget = { documentId: string } | { folderName: string } | { sourceName: string };

/** How many unread pages one Inbox poll may scan past rows that do not open (5 x `FOLLOW_LIMIT` rows). */
export const MAX_UNREAD_PAGES = 5;

/**
 * What this link opens for `userId` now, and whether a refusal is permanent. Permanently dead means the
 * link is revoked or expired, or its target row (document, folder node, or Source) is gone: nothing the
 * owner does can bring it back. A target that exists but does not open now (archived, moved out of reach,
 * viewer no longer named) is only temporarily unreachable, so its unread mark must survive.
 */
async function judgeNamedTarget(r: KnowledgeRepositories, link: DocumentShareLink, userId: string, now: Date): Promise<{ target: NamedShareTarget | null; permanentDead: boolean }> {
  if (!isActiveShareLink(link, now)) return { target: null, permanentDead: true };
  if (link.target.kind === "DOCUMENT") {
    const document = await r.documents.findById(link.target.documentId);
    if (!document) return { target: null, permanentDead: true };
    return { target: await openShareLinkTarget(r, link, document, now, userId) ? { documentId: document.id } : null, permanentDead: false };
  }
  if (link.target.kind === "SOURCE") {
    const source = await r.sourcePolicy.findById(link.target.sourceId);
    if (!source) return { target: null, permanentDead: true };
    return { target: await openShareLinkTarget(r, link, { sourceId: source.id, status: source.status }, now, userId) ? { sourceName: source.name } : null, permanentDead: false };
  }
  const folder = await r.tree.findById(link.target.folderNodeId);
  if (!folder || folder.nodeType !== "FOLDER") return { target: null, permanentDead: true };
  return { target: await openShareLinkTarget(r, link, folder, now, userId) ? { folderName: folder.name ?? "" } : null, permanentDead: false };
}

/** What a named link opens for this viewer now: its document, or its folder's name; null for every refusal. Proposal entries judge through it too. */
export async function openNamedTarget(r: KnowledgeRepositories, link: DocumentShareLink, userId: string, now: Date): Promise<NamedShareTarget | null> {
  return (await judgeNamedTarget(r, link, userId, now)).target;
}

/** A share that names its reader, judged now: `target` is what it opens for them, or null for every refusal. */
export type JudgedShare = ReceivedShareLink & { target: NamedShareTarget | null };

async function judgeRows(reads: ListReads, userId: string, now: Date, rows: readonly ReceivedShareLink[]): Promise<Array<JudgedShare & { permanentDead: boolean }>> {
  await reads.load(rows);
  const judged = [];
  for (const { link, addedAt, readAt } of rows) judged.push({ link, addedAt, readAt, ...await judgeNamedTarget(reads.r, link, userId, now) });
  return judged;
}

/**
 * The shares that name `userId` (at most `limit`, newest first), each judged now: `target` is what the link
 * opens for this viewer, or null for every refusal (revoked, archived, moved out of reach, not named).
 * The Inbox and the Shares page both judge through `judgeRows`, so the two lists cannot disagree.
 */
export async function judgeNamedShares(reads: ListReads, userId: string, limit: number, now: Date): Promise<JudgedShare[]> {
  return judgeRows(reads, userId, now, await reads.r.shareLinks.listForRecipient(userId, limit));
}

/**
 * For the Inbox's unread list and badge: the unread shares that open now (`live`, at most `limit`, newest first), and
 * the links of the unread rows met on the way that never will again (`dead`). The caller marks those read, as it does a
 * dead mention, so they cannot fill the window and hide an older live share. A temporarily unreachable one is in
 * neither: it keeps its unread mark and is paged past. Nothing is marked while the scan runs, so each page starts after
 * the last. The scan is bounded to `MAX_UNREAD_PAGES` pages so a reader whose unread rows are all temporarily
 * unreachable cannot turn every Inbox poll into an unbounded walk.
 */
export async function judgeUnreadNamedShares(reads: ListReads, userId: string, limit: number, now: Date): Promise<{ live: JudgedShare[]; dead: string[] }> {
  const live: JudgedShare[] = [], dead: string[] = [];
  for (let page = 0; page < MAX_UNREAD_PAGES && live.length < limit; page += 1) {
    const rows = await reads.r.shareLinks.listUnreadForRecipient(userId, limit, page * limit);
    for (const { permanentDead, ...share } of await judgeRows(reads, userId, now, rows)) {
      if (share.target !== null) live.push(share); else if (permanentDead) dead.push(share.link.id);
    }
    if (rows.length < limit) break;
  }
  return { live: live.slice(0, limit), dead };
}

/**
 * What named shares are titled for their recipient: a document's current title, or the folder's or Source's name. `targets`
 * are what the links opened for `caller`; their titles are read together. A title is content, so this requires a caller,
 * as every knowledge entry that reads content must (`tests/unit/share-link-single-exception.test.ts`).
 */
export async function namedShareTitles(reads: ListReads, caller: CallerContext, targets: ReadonlyArray<NamedShareTarget | null>): Promise<(target: NamedShareTarget) => string> {
  const titles = await reads.titles(caller, targets.flatMap(target => target && "documentId" in target ? [target.documentId] : []));
  return target => "documentId" in target ? titles.get(target.documentId)?.title ?? "" : "sourceName" in target ? target.sourceName : target.folderName;
}
