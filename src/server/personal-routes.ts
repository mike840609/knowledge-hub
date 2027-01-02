import { redirectExpiredSession } from "@/server/private-page";
import { notFound, redirect } from "next/navigation";
import { decodeUrlId } from "@/shared/ids/url-id";
import { isUuid } from "@/shared/ids/uuid";
import { documentPath, draftPath, isPersonalPage, personalUrls, workspacePath } from "@/lib/hub-paths";
import { hubSharePath } from "@/lib/share-paths";
import { redirectToArchived, type DocumentScope } from "./archived-address";
import { applicationServices } from "./composition";
import { findRouteDocument } from "./knowledge-read";

type Scope = { workspaceId: string };
type Query = Record<string, string | string[] | undefined>;

export async function personalWorkspaceId() {
  const { personalWorkspace } = await applicationServices().establishTrustedCaller().catch(redirectExpiredSession);
  return personalWorkspace.id;
}

/** Bind a workspace page (or its metadata) to the authenticated user's My Space. */
export function personalPage<P extends Scope, Q extends Query, R>(
  page: (props: { params: Promise<P>; searchParams: Promise<Q> }) => Promise<R>,
) {
  return async function PersonalPage({ params, searchParams }: { params: Promise<Omit<P, "workspaceId">>; searchParams: Promise<Q> }) {
    const [workspaceId, rest] = await Promise.all([personalWorkspaceId(), params]);
    const scoped: Scope & Omit<P, keyof Scope> = { ...rest, workspaceId };
    return page({ params: Promise.resolve(scoped as P), searchParams });
  };
}

/** What the address found has to be in the scope the address names. A document archived since is opened among archived ones. */
async function settleDocument(documentId: string, found: DocumentScope | null, includeArchived: boolean, inScope: (view: DocumentScope) => boolean) {
  if (found && inScope(found)) return found;
  if (!found && !includeArchived) await redirectToArchived(documentId, inScope);
  notFound();
}

/** An authorized lookup supplies the missing source. */
export async function personalDocumentParams(code: string, includeArchived: boolean) {
  const documentId = decodeUrlId(code);
  if (!documentId) notFound();
  const [workspaceId, found] = await Promise.all([personalWorkspaceId(), findRouteDocument(documentId, includeArchived)]);
  const { sourceId } = await settleDocument(documentId, found, includeArchived, (view) => view.workspaceId === workspaceId);
  return { workspaceId, sourceId, documentId };
}

const NOTE = /^\/knowledge\/(drafts\/)?([^/]+)\/([^/]+)(?:\/edit)?$/;

/**
 * Only the authorized legacy shell calls this. Never strip an arbitrary prefix:
 * the original workspace and source must still agree with the document. Keep
 * the query spelling (including bare ?compose) and leave fragments to the browser.
 */
export async function redirectPersonalBookmark(workspaceId: string, requestPath: string | null) {
  const prefix = `/w/${workspaceId}`;
  if (!personalUrls() || !isUuid(workspaceId) || !requestPath?.startsWith(prefix + "/")) return;
  const [path, search] = requestPath.slice(prefix.length).split(/\?(.*)/s);
  const query = search?.split("&").filter(item => !item.startsWith("_rsc=")).join("&");
  const note = NOTE.exec(path);
  const share = /^\/shares\/([A-Za-z0-9_-]+)$/.exec(path);
  let destination: string;
  if (note) {
    const [, draft, sourceId, documentId] = note;
    if (!isUuid(sourceId) || !isUuid(documentId)) notFound();
    const includeArchived = !!draft || new URLSearchParams(query).get("includeArchived") === "true";
    await settleDocument(documentId, await findRouteDocument(documentId, includeArchived), includeArchived,
      (view) => view.workspaceId === workspaceId && view.sourceId === sourceId.toLowerCase());
    destination = (draft ? draftPath : documentPath)(workspaceId, sourceId, documentId);
  } else if (share) {
    destination = hubSharePath(workspaceId, share[1]);
  } else {
    destination = workspacePath(workspaceId, path);
    if (!isPersonalPage(destination)) return;
  }
  if (destination === "/") {
    // Home also handles sign-in callbacks. Forward sidebar state only.
    const archived = new URLSearchParams(query).getAll("includeArchived");
    redirect(archived.length === 1 && archived[0] === "true" ? "/?includeArchived=true" : "/");
  }
  redirect(query ? `${destination}?${query}` : destination);
}
