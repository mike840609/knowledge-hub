import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { documentPath } from "@/lib/hub-paths";
import { REQUEST_PATH_HEADER } from "@/lib/share-paths";
import { findRouteDocument } from "./knowledge-read";

export type DocumentScope = { workspaceId: string; sourceId: string };

/** The same address with archived documents shown; the rest of its query stays as the reader wrote it. */
function showingArchived(address: string): string {
  const [path, search] = address.split(/\?(.*)/s);
  const query = new URLSearchParams(search);
  query.delete("_rsc");
  query.set("includeArchived", "true");
  return `${path}?${query}`;
}

/**
 * For an address that found no document. One that was archived since, or whose source was, still opens among archived ones
 * for whoever may read it, so that is where they are sent. For any other document this does nothing and the caller answers
 * as it always has: what a reader may not open is not told apart from what is not there.
 */
export async function redirectToArchived(documentId: string, inScope: (view: DocumentScope) => boolean): Promise<void> {
  // Found without looking among archived ones, it was something else that the address asked for and did not get: a revision.
  if (await findRouteDocument(documentId, false)) return;
  const view = await findRouteDocument(documentId, true);
  if (!view || !inScope(view)) return;
  redirect(showingArchived((await headers()).get(REQUEST_PATH_HEADER) ?? documentPath(view.workspaceId, view.sourceId, documentId)));
}
