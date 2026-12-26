import { decodeUrlId, urlId } from "@/shared/ids/url-id";
import { urlMode, workspacePath } from "./hub-paths";

/** A rollback changes only output. Both forms always resolve to the same UUID. */
function shareCode(id: string): string {
  return urlMode() === "legacy" ? decodeUrlId(id) ?? id : urlId(id);
}

/**
 * The lowercase UUID form of a shared folder document id or discussion id
 * (folder share spec §4). The id is navigation only; the service judges it on every read.
 */
export const SHARED_DOCUMENT_ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const DOCUMENT_ID = new RegExp(`^${SHARED_DOCUMENT_ID}$`);

/**
 * `?d=` as a route receives it: absent means the landing document, one well-formed id names a
 * document, and anything else — a malformed id, an empty one, the parameter twice — is `null`,
 * which the page shows as not available rather than guessing. The service validates again at its
 * own boundary; this check is what keeps a malformed id out of routing before any read.
 */
export function sharedDocumentParam(value: string | string[] | undefined): string | undefined | null {
  if (value === undefined) return undefined;
  if (typeof value !== "string") return null;
  return DOCUMENT_ID.test(value) ? value : decodeUrlId(value);
}

/** APIs and storage continue to use UUIDs. Services still check the grant is a UUIDv4. */
export function shareTokenParam(value: string): string {
  return decodeUrlId(value) ?? value;
}

export function sharedThreadParam(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" && DOCUMENT_ID.test(value) ? value : undefined;
}

/** Return to the document actually read and only carry a single valid discussion id through sign-in. */
export function sharedSignInTarget(pagePath: string, documentId: string | undefined, thread: string | string[] | undefined): string {
  const query = new URLSearchParams();
  if (documentId) query.set("d", shareCode(documentId));
  const threadId = sharedThreadParam(thread);
  if (threadId) query.set("thread", threadId);
  return query.size ? `${pagePath}?${query}` : pagePath;
}

/** Keep only a single valid selection and discussion when re-entering a reader. */
export function readerReturnTarget(path: string, query: Pick<URLSearchParams, "getAll"> | null): string | null {
  const documents = query?.getAll("d") ?? [];
  const threads = query?.getAll("thread") ?? [];
  const id = sharedDocumentParam(documents.length > 1 ? documents : documents[0]);
  return id === null ? null : sharedSignInTarget(path, id, threads.length === 1 ? threads[0] : undefined);
}

/** Reader responses carry a grant and require a fresh document security policy. */
export function isShareReaderPath(pathname: string) {
  return pathname.startsWith("/s/") || /^\/(?:w\/[^/]+\/)?shares\/[^/]+\/?$/.test(pathname);
}

/** The anonymous page a share link opens. */
export function sharedPagePath(token: string): string {
  return `/s/${encodeURIComponent(shareCode(token))}`;
}

/** The API path remains a source of full UUID tokens for existing clients. */
export function shareAddress(path: string, audience?: "LINK" | "NAMED"): string {
  if (!path.startsWith("/s/")) return path;
  return sharedPagePath(path.slice(3)) + (audience === "NAMED" ? "/open" : "");
}

/** The Hub's own reader of a share, in the caller's personal Workspace shell (named-recipient share spec). */
export function hubSharePath(workspaceId: string, token: string): string {
  return workspacePath(workspaceId, `/shares/${encodeURIComponent(shareCode(token))}`);
}

/** The page request's path and query, which the middleware passes on because Next gives a layout neither. */
export const REQUEST_PATH_HEADER = "x-hub-path";

const FOREIGN_HUB_SHARE = /^\/w\/[^/?#]+\/shares\/([^/?#]+)(\?.*)?$/;
const SHARE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * Where a Hub reader URL on a Workspace outside the caller's reach goes instead: the same share and query in the
 * caller's own personal Workspace (a recipient sent the owner's address bar). Any other path is `null`, and stays a
 * 404. Judges nothing about the share; the page does that after the redirect, so a reader it does not admit still
 * ends at the dead link's 404.
 */
export function foreignHubShareRedirect(requestPath: string | null, personalWorkspaceId: string): string | null {
  const match = requestPath === null ? null : FOREIGN_HUB_SHARE.exec(requestPath);
  return match && SHARE_UUID.test(shareTokenParam(match[1])) ? `${hubSharePath(personalWorkspaceId, match[1])}${match[2] ?? ""}` : null;
}

/**
 * Where a discussion read through a share opens, at `?thread=` (and a folder link's document, `?d=`). A LINK
 * share's is its anonymous page, written as it always was; a NAMED share's is the Hub reader in the reader's
 * own personal Workspace, since `/s/<token>` answers it as a dead link. No such Workspace: nowhere (`null`).
 * Built by the server, so the client never chooses which path a share is read on.
 */
export function shareDiscussionHref(link: { audience: "LINK" | "NAMED"; token: string }, readerWorkspaceId: string | null, threadId: string, documentId?: string): string | null {
  const page = link.audience === "NAMED" ? readerWorkspaceId && hubSharePath(readerWorkspaceId, link.token) : sharedPagePath(link.token);
  return page ? discussionPath(page, threadId, documentId) : null;
}

/**
 * A discussion read through a share, as a link a reader may pass on ("Copy link to discussion"): a LINK
 * share's anonymous page, or for a NAMED share read in the Hub its `/open` form, which sends each
 * recipient to their own Hub reader (a Hub path names the copier's own Workspace). Navigation only: it
 * opens nothing the link itself does not, for no one the link does not admit.
 */
export function shareDiscussionLink(token: string, threadId: string, options: { documentId?: string; named?: boolean } = {}): string {
  return discussionPath(sharedPagePath(token) + (options.named ? "/open" : ""), threadId, options.documentId);
}

function discussionPath(page: string, threadId: string, documentId?: string) {
  return `${page}?${documentId ? `d=${shareCode(documentId)}&` : ""}thread=${encodeURIComponent(threadId)}`;
}

/** A document of a shared folder, read through the folder's link on `pagePath`: the anonymous page, or the Hub's reader. */
export function sharedFolderHref(token: string, documentId: string, pagePath = sharedPagePath(token)): string {
  return `${pagePath}?d=${shareCode(documentId)}`;
}
