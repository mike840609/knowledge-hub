import { decodeUrlId, urlId } from "@/shared/ids/url-id";
import { isUuid } from "@/shared/ids/uuid";

/**
 * The same build can serve either deployment. The root layout carries the
 * server's URL preference to hydrated links. This is never an access check.
 */
export function personalUrls(): boolean {
  return typeof document === "undefined"
    ? process.env.KM_TEAM_WORKSPACES_ENABLED !== "true"
    : document.documentElement.dataset.workspaceUrls === "personal";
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

export function draftPath(workspaceId: string, sourceId: string, documentId: string): string {
  return !workspaceBase(workspaceId) && isUuid(documentId)
    ? `/drafts/${urlId(documentId)}`
    : `/w/${workspaceId}/knowledge/drafts/${sourceId}/${documentId}`;
}

export function shortDocumentId(pathname: string): string | undefined {
  return pathname.startsWith("/d/") ? decodeUrlId(pathname.slice(3)) ?? undefined : undefined;
}

const PERSONAL_PAGES = new Set([
  "/", "/knowledge", "/new", "/inbox", "/search", "/graph", "/updates", "/link-check",
  "/agent-context", "/agents", "/tasks", "/tasks/setup", "/profile", "/profile/articles",
  "/profile/sync", "/sources", "/sources/health", "/sources/import", "/sources/import/guide",
  "/shares", "/settings",
]);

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
