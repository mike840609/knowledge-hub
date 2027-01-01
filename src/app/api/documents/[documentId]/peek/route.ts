import { documentPath, workspacePath } from "@/lib/hub-paths";
import { normalizeLinkKey } from "@/modules/knowledge/domain/link-resolution";
import { isWritableAsWikiLink } from "@/modules/knowledge/domain/wiki-link-title";
import type { DocumentOutgoingView } from "@/modules/knowledge/application/knowledge-link-service";
import type { DocumentBreadcrumbSegment } from "@/components/knowledge/document-breadcrumb";
import { documentLocation } from "@/server/document-location";
import { getKnowledgeExplorerModel, getWorkspaceShellModel } from "@/server/knowledge-read";
import { workspaceHttp } from "@/server/workspace-http";

/** Named by its frontmatter: what a reader needs to know whether the text shows the title (`contentOwnsTitle`). */
function metadataTitle(metadata: Record<string, unknown> | undefined): { metadataTitle?: string } {
  return typeof metadata?.title === "string" && metadata.title.trim() ? { metadataTitle: metadata.title } : {};
}

export async function GET(request: Request, context: { params: Promise<{ documentId: string }> }) {
  return workspaceHttp(async (services, caller) => {
    const { documentId } = await context.params;
    // Scope is derived server-side: the document's own Source/Workspace decide
    // what the caller may see. Client workspace/source inputs are never trusted.
    // Both reads enforce membership and exclude archived documents/sources, so
    // unauthorized or archived access fails exactly like the preview route.
    // `?brief`: the document and what reading it needs, without the header's facts (the Inbox pane). An
    // archived document is still read there, read-only, so its discussions can be seen and settled.
    const query = new URL(request.url).searchParams;
    // Search only shows active notes. getDocument checks membership and
    // visibility of both the document and its source in the same read.
    if (query.has("preview") && !query.has("paste")) {
      const { currentRevision: { id, title, markdown, metadata } } = await services.queries.getDocument(caller, documentId);
      return { title, ...metadataTitle(metadata), markdown, revisionId: id };
    }
    const brief = query.has("brief") && !query.has("paste");
    const view = brief ? await services.queries.getDocument(caller, documentId, { includeArchived: true })
      : query.has("paste") ? await services.queries.getDocument(caller, documentId)
      : await services.queries.getDocument(caller, documentId, { imageSizes: true });
    const source = brief ? await services.queries.getSource(caller, view.sourceId, { includeArchived: true }) : await services.queries.getSource(caller, view.sourceId);
    if (query.has("paste")) {
      // Keep the URL when a title alone cannot safely identify this document.
      const { workspaceId, sourceId, pageIcon } = view;
      const title = view.currentRevision.title;
      const { targets, truncated } = await services.links.listLinkTargets(caller, workspaceId);
      const key = normalizeLinkKey(title);
      const matches = targets.filter(target => normalizeLinkKey(target.title) === key);
      const mention = !truncated && matches.length === 1 && matches[0].documentId === documentId && isWritableAsWikiLink(title);
      return { workspaceId, sourceId, documentId, title, pageIcon, mention };
    }
    // What this document links to and what links to it, for the side-peek
    // pane's clickable wikilinks. Like the full page's getDocumentLinkModel
    // null path, any failure becomes null and the pane renders plain text.
    const links = async (): Promise<DocumentOutgoingView | null> => {
      try {
        // Only the Inbox omits the backlinks footer. Existing ?brief clients
        // and the ordinary side peek still receive the full link view.
        const resolved = brief && query.get("links") === "outgoing"
          ? await services.links.getDocumentOutgoing(caller, documentId)
          : await services.links.getDocumentLinks(caller, documentId);
        return resolved.workspaceId === view.workspaceId ? resolved : null;
      } catch {
        return null;
      }
    };
    if (brief) return { title: view.currentRevision.title, ...metadataTitle(view.currentRevision.metadata), markdown: view.currentRevision.markdown, revisionId: view.currentRevision.id, status: view.status, sourceStatus: source.status, linkView: await links() };
    // Header facts under the same conditions as the full page (page.tsx): the
    // explorer and the shell are authorized reads of their own, so either one
    // failing closes the facts it feeds instead of failing the peek.
    const [linkView, explorer, shell] = await Promise.all([
      links(),
      getKnowledgeExplorerModel(view.workspaceId, view.sourceId, { includeArchived: true, pathToDocumentId: view.documentId, caller }).catch(() => null),
      getWorkspaceShellModel(view.workspaceId, caller).catch(() => null),
    ]);
    const title = view.currentRevision.title;
    const breadcrumb: DocumentBreadcrumbSegment[] = explorer
      ? [...documentLocation(view.workspaceId, view.sourceId, explorer.source.name, explorer.tree, view.documentId), { label: title }]
      : [{ label: title }];
    const sourceManaged = explorer?.source.ownership !== "HUB_MANAGED";
    const canEdit =
      shell?.access.actions.canWrite === true &&
      explorer?.source.ownership === "HUB_MANAGED" &&
      view.status === "ACTIVE";
    return {
      title,
      ...metadataTitle(view.currentRevision.metadata),
      markdown: view.currentRevision.markdown,
      imageSizes: view.currentRevision.imageSizes,
      revisionId: view.currentRevision.id,
      ownership: source.ownership,
      workspaceId: view.workspaceId,
      sourceId: view.sourceId,
      documentId: view.documentId,
      linkView,
      breadcrumb,
      updatedAt: new Date(view.currentRevision.createdAt).toISOString(),
      status: view.status,
      sourceStatus: explorer?.source.status ?? "ARCHIVED",
      readOnly: sourceManaged,
      // One editing surface: the document page is the editor for a writer (Notion has one page,
      // not a reading page and a separate form). `/edit` redirects here.
      editHref: canEdit ? documentPath(view.workspaceId, view.sourceId, view.documentId) : null,
      syncHref:
        explorer?.source.sourceType === "FOLDER_SYNC" && explorer.source.status === "ACTIVE"
          ? workspacePath(view.workspaceId, `/sources/${view.sourceId}/update`)
          : null,
      canShare:
        shell?.workspace.type === "PERSONAL" && view.status === "ACTIVE" && explorer?.source.status === "ACTIVE",
    };
  });
}
