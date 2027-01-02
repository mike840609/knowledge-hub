import { cache } from "react";
import { imageWidth } from "@/lib/image-sizes";
import { sharedDocumentParam, shareTokenParam } from "@/lib/share-paths";
import type { SharedTargetView, SharedView } from "@/modules/knowledge/application/document-share-service";
import { ShareLinkNotFoundError } from "@/modules/knowledge/domain/document-share-link";
import { noConnection } from "@/infrastructure/database/mariadb/no-connection";
import { shareReadService } from "./composition";

/**
 * Read projection for `/s/:token` (share-link spec §6.1). No caller, no
 * identity provider: see shareReadService(). A failure is null so the page
 * shows one state for every unusable link (§6.3), except that no database
 * connection could be had: that is `SharedUnavailableError`, the same for every token. `documentId` is the
 * folder page's `?d=`: navigation, judged again by the service on every read.
 * A viewer id, where a function takes one, is handed in by a route that already
 * established its trusted caller; this module never resolves identity itself.
 *
 * Cached per request because the page and its metadata both ask, and each
 * read counts a view.
 */
export const getShared = cache((token: string, documentId?: string) => read(token, documentId, true, null));

/**
 * The same read for a signed-in reader, which a NAMED link needs: it opens only for a listed
 * recipient or its owner (named-recipient share spec). `viewerId` must be the trusted caller's
 * id, never a request parameter; a LINK reads as it does for anyone.
 */
export const getSharedForViewer = cache((token: string, viewerId: string, documentId?: string) => read(token, documentId, true, viewerId));

/** Check each image afresh. Only the signed-in Hub route may supply a viewer id. */
export async function getSharedImage(token: string, assetId: string, query: URLSearchParams, viewerId?: string) {
  const values = query.getAll("d");
  const documentId = sharedDocumentParam(values.length > 1 ? values : values[0]);
  if (documentId === null) return null;
  try {
    return await shareReadService().readSharedImage(shareTokenParam(token), assetId, documentId, viewerId ?? null, imageWidth(query));
  } catch (error) {
    if (!(error instanceof ShareLinkNotFoundError)) {
      console.error("Shared image could not be read.", error instanceof Error ? error.name : "UnknownError");
    }
    return null;
  }
}

/** Whether the link opens now, without counting a view. */
export const isSharedAvailable = async (token: string, documentId?: string): Promise<boolean> => (await read(token, documentId, false, null)) !== null;

export type SharedOpenTarget = SharedTargetView;

/**
 * No link could be judged, because the database could not be reached. Thrown before any token is looked
 * up, so it says nothing about this one (`2026-12-28-ui-review-third-round-design.md` §1). Next logs
 * what a page throws, and a driver's error may quote its parameters: this one carries neither.
 */
export class SharedUnavailableError extends Error {
  constructor() {
    super("Shared content is temporarily unavailable.");
    this.name = "SharedUnavailableError";
  }
}

/**
 * How long one finding of "no connection" stands. Next renders a page that threw a second time, to show
 * its error, and finding none takes the pool's whole acquire timeout (35 s): the second time answers at once.
 */
const UNAVAILABLE_MS = 2_000;
let unavailableUntil = 0;
function requireDatabase(): void {
  if (Date.now() < unavailableUntil) throw new SharedUnavailableError();
}
function throwIfUnavailable(error: unknown): void {
  if (!noConnection(error)) return;
  unavailableUntil = Date.now() + UNAVAILABLE_MS;
  throw new SharedUnavailableError();
}

/**
 * What `/s/:token/open` needs, in one judgment: whether the link opens and which document to hand
 * to the Hub. A document link opens its own document and refuses `?d=`; a folder link opens the
 * requested document when it is still reachable, else the landing document, and `null` when the
 * folder is empty. No view is counted: the reader is only passing through. `viewerId`, the trusted
 * caller's id when there is one, is what a NAMED link is judged against.
 */
export async function sharedOpenTarget(token: string, requested?: string, viewerId?: string): Promise<SharedOpenTarget | null> {
  requireDatabase();
  try {
    return await shareReadService().readSharedTarget(token, { documentId: requested, viewerId: viewerId ?? null });
  } catch (error) {
    // The route shows one not-available state; an operator still needs to see a database failure.
    if (!(error instanceof ShareLinkNotFoundError)) {
      console.error("Shared document could not be opened.", error instanceof Error ? error.name : "UnknownError");
    }
    throwIfUnavailable(error);
    return null;
  }
}

async function read(token: string, documentId: string | undefined, recordView: boolean, viewerId: string | null): Promise<SharedView | null> {
  requireDatabase();
  try {
    return await shareReadService().readShared(token, { documentId, recordView, viewerId });
  } catch (error) {
    // The reader sees one state for every failure of the link (spec §6.3), but a
    // document without a current revision is not "link not available"
    // to an operator. Never log the token.
    if (!(error instanceof ShareLinkNotFoundError)) {
      console.error("Shared document could not be read.", error instanceof Error ? error.name : "UnknownError");
    }
    throwIfUnavailable(error);
    return null;
  }
}
