import { documentPath } from "@/lib/hub-paths";
import { cache } from "react";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { sortSourcesByName } from "@/lib/knowledge-navigation";
import { isHiddenReadFailure } from "./read-errors";
import type { KnowledgeTreeItem, SourceView } from "@/modules/knowledge/application/knowledge-query-service";
import type { KnowledgeRevisionSummary } from "@/modules/knowledge/domain/revision";
import type { WorkspaceAccessView, WorkspaceNavigationModel, WorkspaceNavigationItem } from "@/server/workspace-access";
import { applicationServices } from "@/server/composition";
import { identityProviderKind } from "@/server/config";

export type KnowledgeDocumentModel = {
  view: {
    documentId: string;
    sourceId: string;
    workspaceId: string;
    status: "ACTIVE" | "ARCHIVED";
    pageIcon: string | null;
    lock: import("@/modules/knowledge/application/knowledge-query-service").DocumentLockView | null;
    currentRevision: import("@/modules/knowledge/application/knowledge-query-service").KnowledgeRevisionView;
  };
  revisions: RevisionSummary[];
  selectedRevision: import("@/modules/knowledge/application/knowledge-query-service").KnowledgeRevisionView;
  /** Where a synced document lives in its folder; `null` for one written in the Hub. */
  sourcePath: string | null;
};

/**
 * One row of a document's history. The page hands the whole history to the
 * browser, so it carries what the list shows and no revision's body.
 */
export type RevisionSummary = KnowledgeRevisionSummary;

/** Share the authorization and current-revision read within one server render only. */
export const getRouteDocument = cache(async (documentId: string, includeArchived: boolean | undefined) => {
  const services = applicationServices();
  const { caller } = await services.establishTrustedCaller();
  return services.queries.getDocument(caller, documentId, { includeArchived, imageSizes: true });
});

/** The same read for an address to be settled by: null for a document that is not there, or that this reader may not see. */
export async function findRouteDocument(documentId: string, includeArchived: boolean) {
  try {
    return await getRouteDocument(documentId, includeArchived);
  } catch (error) {
    if (isHiddenReadFailure(error)) return null;
    throw error;
  }
}

/**
 * Task 5 read model: Workspace/Source-scoped Document load. Trusted caller
 * identity comes from the provider and the query service re-enforces
 * membership; route IDs are navigation scope only, never authorization proof.
 * After loading, the Document's owning Workspace/Source must match the route —
 * a mismatch (or any access failure) resolves to null, never to another
 * scope's content. `revisionNo` selects a historical revision (?revision=N).
 */
export async function getKnowledgeDocumentModel(
  workspaceId: string,
  sourceId: string,
  documentId: string,
  input: { includeArchived?: boolean; revisionNo?: number } = {},
): Promise<KnowledgeDocumentModel | null> {
  try {
    const services = applicationServices();
    const { caller } = await services.establishTrustedCaller();
    const view = await getRouteDocument(documentId, input.includeArchived);
    if (view.workspaceId !== workspaceId || view.sourceId !== sourceId) return null;
    const [revisions, selectedRevision, sourcePath] = await Promise.all([
      services.queries.listRevisionSummaries(caller, documentId, { includeArchived: input.includeArchived }),
      input.revisionNo === undefined
        ? view.currentRevision
        : services.queries.getRevision(caller, documentId, input.revisionNo, { includeArchived: input.includeArchived, imageSizes: true }),
      // Read by id only here, after getDocument has let this caller see the
      // document. A path is a caption: failing to read it must not fail the page.
      services.unitOfWork
        .read(async (repositories) => (await repositories.entries.findByDocumentId(documentId))?.sourcePath ?? null)
        .catch(() => null),
    ]);
    return {
      view,
      revisions: revisions.filter(revision => revision.history?.state !== "WORKING" || revision.id === view.currentRevision.id),
      selectedRevision,
      sourcePath,
    };
  } catch (error) {
    // A missing document and a hidden document are the same answer to the reader.
    // Everything else (a dropped connection, a broken revision pointer) must reach
    // the route error boundary so the reader is offered Retry, not a false 404.
    if (isHiddenReadFailure(error)) return null;
    throw error;
  }
}

export type WorkspaceShellModel = {
  identityId: string;
  identityName: string;
  identityEmpId: string;
  /** The Hub holds the session itself (Google sign-in), so the account menu can end it. */
  canSignOut: boolean;
  workspaces: readonly WorkspaceNavigationItem[];
  workspace: WorkspaceNavigationItem;
  navigation: WorkspaceNavigationModel;
  access: WorkspaceAccessView;
};

export type KnowledgeExplorerModel = {
  sources: SourceView[];
  source: SourceView;
  tree: KnowledgeTreeItem[];
  collections: { source: SourceView; tree: KnowledgeTreeItem[] }[];
  includeArchived: boolean;
};

// Share the layout's reads within one React render. Key both by the trusted
// caller so a page can still check visibility before requesting capabilities.
// The application services that read content authorize each query separately.
//
// Only a render shares anything: in a route handler `cache` calls straight
// through. A handler that needs several of these passes the caller it
// established, instead of having each of them establish it again.
export const loadWorkspaceNavigation = cache((caller: CallerContext) =>
  applicationServices().workspaceAccess.navigation(caller));

export const loadWorkspaceState = cache((caller: CallerContext, workspaceId: string) =>
  applicationServices().workspaceAccess.workspaceState(caller, workspaceId));

/**
 * Task 2 read models: Workspace-scoped resolvers. Trusted caller identity
 * comes from the provider; route IDs are navigation scope only. Inaccessible
 * IDs return null and must not silently fall back to another Workspace/Source.
 *
 * Cached per request: the workspace layout and the pages under it both ask.
 */
export const getWorkspaceShellModel = cache(async (
  workspaceId: string,
  given?: CallerContext,
): Promise<WorkspaceShellModel | null> => {
  const caller = given ?? (await applicationServices().establishTrustedCaller()).caller;
  const { identity } = caller;
  // Both reads authorize this caller themselves; the access read is discarded if
  // the navigation list shows no such workspace.
  const [navigation, accessResult] = await Promise.all([
    loadWorkspaceNavigation(caller),
    loadWorkspaceState(caller, workspaceId)
      .then((access) => ({ access }))
      .catch((error: unknown) => ({ error })),
  ]);
  const workspaces = navigation.items;
  const workspace = workspaces.find((candidate) => candidate.id === workspaceId);
  if (!workspace) return null;
  if ("error" in accessResult) throw accessResult.error;
  return {
    navigation,
    access: accessResult.access,
    identityId: identity.id,
    identityName: identity.name,
    identityEmpId: identity.emp_id,
    canSignOut: identityProviderKind() === "google",
    workspaces,
    workspace,
  };
});

export const loadWorkspaceSourceHeaders = cache(async (caller: CallerContext, workspaceId: string, includeArchived: boolean): Promise<SourceView[]> =>
  sortSourcesByName(await applicationServices().queries.listSources(caller, workspaceId, { includeArchived })));

/** The workspace sidebar needs authorized source headers. Each source's tree is loaded on demand. */
export async function getWorkspaceKnowledgeSources(workspaceId: string): Promise<SourceView[] | null> {
  try {
    const { caller } = await applicationServices().establishTrustedCaller();
    return await loadWorkspaceSourceHeaders(caller, workspaceId, true);
  } catch {
    // Keep other workspace surfaces usable while the sidebar offers to retry.
    return null;
  }
}

type SourceScope = Pick<KnowledgeExplorerModel, "sources" | "source">;

// Keyed on single values (an options object would never match): a source layout
// and the document page under it both ask.
const loadSourceScope = cache(async (
  caller: CallerContext,
  workspaceId: string,
  sourceId: string,
  includeArchived: boolean,
): Promise<SourceScope | null> => {
  try {
    // Each call authorizes the caller on its own and needs only the route ids, so
    // none waits for another; the checks below still run in their original order.
    const [navigation, source, sources] = await Promise.all([
      loadWorkspaceNavigation(caller),
      applicationServices().queries.getSource(caller, sourceId, { includeArchived }),
      loadWorkspaceSourceHeaders(caller, workspaceId, includeArchived),
    ]);
    if (!navigation.items.some((workspace) => workspace.id === workspaceId)) return null;
    if (source.workspaceId !== workspaceId) return null;
    if (!sources.some((candidate) => candidate.id === sourceId)) return null;
    return { sources, source };
  } catch (error) {
    if (isHiddenReadFailure(error)) return null;
    throw error;
  }
});

/**
 * The source at this address, for a reader who may see it: its header, and its workspace's. All that
 * a layout has to settle; the page under it reads as much of the tree as it shows.
 */
export async function getSourceScope(workspaceId: string, sourceId: string, includeArchived: boolean): Promise<SourceScope | null> {
  const { caller } = await applicationServices().establishTrustedCaller();
  return loadSourceScope(caller, workspaceId, sourceId, includeArchived);
}

/** `pathToDocumentId` reads only that document and the folders above it, in place of the whole tree. */
export async function getKnowledgeExplorerModel(
  workspaceId: string,
  sourceId: string,
  input: { includeArchived?: boolean; includeCollections?: boolean; pathToDocumentId?: string; caller?: CallerContext } = {},
): Promise<KnowledgeExplorerModel | null> {
  const { includeArchived = false, pathToDocumentId } = input;
  const services = applicationServices();
  const caller = input.caller ?? (await services.establishTrustedCaller()).caller;
  try {
    const [scope, tree] = await Promise.all([
      loadSourceScope(caller, workspaceId, sourceId, includeArchived),
      services.queries.listTree(caller, sourceId, { includeArchived, pathToDocumentId }),
    ]);
    if (!scope) return null;
    // Source headers are cheap; only the current source's tree enters the initial payload.
    return { ...scope, tree, collections: [{ source: scope.source, tree }], includeArchived };
  } catch (error) {
    if (isHiddenReadFailure(error)) return null;
    throw error;
  }
}

/**
 * The name of an active folder in one of this workspace's Hub sources, for the new-document page to
 * say where the document will go. Only ever a caption: the folder ID in the URL is a navigation input
 * and this decides nothing — the create request is authorized, and refused if the folder is not there
 * or not active, by the service. `null` for anything it cannot find, which is not an error here.
 */
export async function findHubFolderLabel(workspaceId: string, folderId: string): Promise<string | null> {
  const services = applicationServices();
  const { caller } = await services.establishTrustedCaller();
  try {
    for (const source of await services.queries.listSources(caller, workspaceId)) {
      if (source.ownership !== "HUB_MANAGED") continue;
      const found = (await services.queries.listTree(caller, source.id)).find((item) => item.type === "folder" && item.id === folderId);
      if (found) return found.label;
    }
  } catch {
    /* A caption is not worth a failed page. */
  }
  return null;
}

/**
 * Where a document of this workspace is read, for the new-document page to send Cancel back to it
 * (`?from=`). A navigation input like the folder: what it names has to be a document this caller can
 * read, in this workspace, or it is ignored — an address that leads somewhere the caller could not have
 * gone is not to be followed just because it was in the URL.
 */
export async function findReadableDocumentHref(workspaceId: string, documentId: string): Promise<string | null> {
  try {
    const services = applicationServices();
    const { caller } = await services.establishTrustedCaller();
    const view = await services.queries.getDocument(caller, documentId, {});
    return view.workspaceId === workspaceId ? documentPath(workspaceId, view.sourceId, view.documentId) : null;
  } catch {
    return null;
  }
}
