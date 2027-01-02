import { decodeUrlId, urlId } from "@/shared/ids/url-id";
import { isUuid } from "@/shared/ids/uuid";

/**
 * The same build can serve either deployment. The root layout carries the
 * server's URL preference to hydrated links. This is never an access check.
 */
export function urlMode(): "personal" | "scoped" | "legacy" {
  if (typeof document !== "undefined") {
    const mode = document.documentElement.dataset.workspaceUrls;
    return mode === "personal" || mode === "legacy" ? mode : "scoped";
  }
  if (process.env.KM_COMPACT_URLS_ENABLED === "false") return "legacy";
  return process.env.KM_COMPACT_URLS_ENABLED === "shares" ? "scoped" : "personal";
}

export function personalUrls(): boolean {
  return urlMode() === "personal";
}

/** An unresolved scope must not accidentally become a link into the signed-in person's space. */
export function workspaceBase(workspaceId: string): string {
  return personalUrls() && isUuid(workspaceId) ? "" : `/w/${workspaceId}`;
}

export function workspacePath(workspaceId: string, path: string): string {
  const base = workspaceBase(workspaceId);
  if (base) return base + path;
  if (path === "/home") return "/";
  if (path === "/knowledge/new") return "/new";
  return path;
}

export function documentPath(workspaceId: string, sourceId: string, documentId: string): string {
  return !workspaceBase(workspaceId) && isUuid(documentId)
    ? `/d/${urlId(documentId)}`
    : `/w/${workspaceId}/knowledge/${sourceId}/${documentId}`;
}

/** An existing personal bookmark can be open while the server emits scoped links: compare it with the short form. */
export function hrefBeside(pathname: string, href: string): string {
  return pathname.startsWith("/w/") ? href : href.replace(/^\/w\/[^/]+(?=\/)/, "");
}

export function isOpenPage(pathname: string, href: string): boolean {
  return pathname === hrefBeside(pathname, href);
}

function documentViewQuery(includeArchived: boolean, revisionNo?: number): URLSearchParams {
  const query = new URLSearchParams();
  if (includeArchived) query.set("includeArchived", "true");
  if (revisionNo && Number.isSafeInteger(revisionNo) && revisionNo > 0) query.set("revision", String(revisionNo));
  return query;
}

export function documentViewPath(input: {
  workspaceId: string;
  sourceId: string;
  documentId: string;
  includeArchived: boolean;
  revisionNo?: number;
}): string {
  const path = documentPath(input.workspaceId, input.sourceId, input.documentId);
  const query = documentViewQuery(input.includeArchived, input.revisionNo);
  return query.size ? `${path}?${query}` : path;
}

/** An owner's notification or Inbox entry always reopens the private document. */
export function ownerDiscussionPath(workspaceId: string, sourceId: string, documentId: string, threadId: string, includeArchived = false): string {
  const query = documentViewQuery(includeArchived);
  query.set("thread", threadId);
  return `${documentPath(workspaceId, sourceId, documentId)}?${query}`;
}

/** An owner may copy a discussion in the Inbox or while reading an archived document. */
export function ownerDiscussionUrl(page: URL, threadId: string): string {
  const url = new URL(page.pathname, page.origin);
  const revision = page.searchParams.get("revision");
  const query = documentViewQuery(page.searchParams.get("includeArchived") === "true",
    revision && /^[1-9]\d*$/.test(revision) ? Number(revision) : undefined);
  query.set("thread", threadId);
  url.search = query.toString();
  return url.href;
}

export function draftPath(workspaceId: string, sourceId: string, documentId: string): string {
  return !workspaceBase(workspaceId) && isUuid(documentId)
    ? `/drafts/${urlId(documentId)}`
    : `/w/${workspaceId}/knowledge/drafts/${sourceId}/${documentId}`;
}

export function shortDocumentId(pathname: string): string | undefined {
  return pathname.startsWith("/d/") ? decodeUrlId(pathname.slice(3)) ?? undefined : undefined;
}

const PERSONAL_PAGES = new Set([
  "/", "/knowledge", "/new", "/inbox", "/search", "/graph", "/updates",
  "/agent-context", "/agents", "/tasks", "/profile", "/profile/articles",
  "/profile/images",
  "/sources", "/sources/import", "/shares",
]);

/**
 * What `prefetch` a link to a Hub page takes. All that a prefetch brings back of a page made per request is its loading
 * screen; a page without one answers with only its address, so its link waits for the click. A list of documents has a
 * rule of its own (`DocumentRowLink`).
 */
export function pagePrefetch(href: string): false | undefined {
  return /^(\/w\/[^/]+)?\/(d\/|knowledge\/(?!new\b|drafts\/)|(graph|profile)(?![^/?#]))/.test(href) ? undefined : false;
}

/** Pages that moved: they answer under `/w/<ws>` only, each with one redirect to where it went. */
const MOVED_PAGES = new Set(["/link-check", "/profile/sync", "/sources/health", "/sources/import/guide", "/tasks/setup"]);
export const isMovedPage = (path: string) => MOVED_PAGES.has(path);

/** Navigation destinations accepted by both old bookmarks and sign-in callbacks. */
export function isPersonalPage(path: string): boolean {
  if (PERSONAL_PAGES.has(path)) return true;
  if (!path.startsWith("/")) return false;
  const [page, id, action, runId, extra] = path.slice(1).split("/");
  if (extra !== undefined) return false;
  if (page === "sources" && id === "imports") return isUuid(action) && runId === undefined;
  if (!isUuid(id)) return false;
  if (page === "tasks" || page === "knowledge") return action === undefined;
  if (page !== "sources") return false;
  if (action === "runs") return isUuid(runId);
  return runId === undefined && (action === undefined || action === "health" || action === "update");
}

/** Both starters buffer early keystrokes. The full composer owns its own input. */
export function isNewNotePath(path: string) {
  return path === "/new" || /^\/w\/[a-z0-9-]+\/knowledge\/new$/i.test(path);
}
