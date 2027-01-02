import { documentPath, workspacePath } from "@/lib/hub-paths";
import { TabTitle } from "@/components/shell/tab-title";
import { editorOpening } from "@/server/editor-opening";
import { EditableDocument } from "@/components/knowledge/editable-document";
import { OwnerReviewPanel } from "@/components/knowledge/owner-review-panel";
import { ReadRevisionMarker } from "@/components/knowledge/read-revision-marker";
import { RevisionRestore } from "@/components/knowledge/revision-restore";
import { getKnowledgeDocumentModel, getKnowledgeExplorerModel, getWorkspaceShellModel } from "@/server/knowledge-read";
import { redirectToArchived } from "@/server/archived-address";
import { documentLocation } from "@/server/document-location";
import { getDocumentLinkModel } from "@/server/link-graph-read";
import { getReviewArrival } from "@/server/review-arrival";
import { DocumentDetailClient } from "@/components/knowledge/document-inspector";
import { documentInspectorData } from "@/server/document-inspector-data";
import { DocumentPosition } from "@/components/knowledge/document-position";
import { DocumentViewer } from "@/components/knowledge/document-viewer";
import { DocumentSkeleton } from "@/components/knowledge/knowledge-skeletons";
import { BacklinksFooter } from "@/components/knowledge/backlinks-footer";
import { renderedLinksFrom } from "@/components/knowledge/rendered-links";
import { NotFoundMessage } from "@/components/shell/not-found-message";
import { PageArrival } from "@/components/shell/page-arrival";
import { contentOwnsTitle as ownsTitle } from "@/lib/authored-title";
import { mentionsUpload } from "@/lib/image-sizes";
import { readHeadingAliases } from "@/shared/markdown/heading-aliases";
import { readerOutline, remarkReaderParse } from "@/server/reader-markdown";

type DocumentPageProps = {
  params: Promise<{ workspaceId: string; sourceId: string; documentId: string }>;
  searchParams?: Promise<{ includeArchived?: string; revision?: string; graph?: string; thread?: string | string[] }>;
};

/** Not async: what it reads is read behind its loading screen, by the document (`PageArrival`). */
export default function KnowledgeDocumentPage(props: DocumentPageProps) {
  return <PageArrival loading={<DocumentSkeleton />}><KnowledgeDocument {...props} /></PageArrival>;
}

async function KnowledgeDocument({ params, searchParams }: DocumentPageProps) {
  const { workspaceId, sourceId, documentId } = await params;
  const query = await searchParams;
  const includeArchived = query?.includeArchived === "true";

  let revisionNo: number | undefined;
  if (query?.revision !== undefined) {
    if (!/^[0-9]+$/.test(query.revision)) {
      return <NotFoundMessage />;
    }
    const parsed = Number(query.revision);
    if (!Number.isSafeInteger(parsed) || parsed < 1) {
      return <NotFoundMessage />;
    }
    revisionNo = parsed;
  }

  // What this document links to and what links to it, for the revision on
  // screen. Absent, the page still renders: links are then just their text.
  const graphDepth: 1 | 2 = query?.graph === "2" ? 2 : 1;
  // Independent reads, each authorized on its own, so none waits for another.
  const [model, linkView, explorer, shell, reviewArrival] = await Promise.all([
    getKnowledgeDocumentModel(workspaceId, sourceId, documentId, { includeArchived, revisionNo }),
    getDocumentLinkModel(workspaceId, documentId, { includeArchived, revisionNo, localGraphDepth: graphDepth }),
    getKnowledgeExplorerModel(workspaceId, sourceId, { includeArchived: true, pathToDocumentId: documentId }),
    getWorkspaceShellModel(workspaceId),
    getReviewArrival(documentId, typeof query?.thread === "string" ? query.thread : undefined),
  ]);
  if (!model) {
    if (!includeArchived) await redirectToArchived(documentId, (found) => found.workspaceId === workspaceId && found.sourceId === sourceId);
    return <NotFoundMessage />;
  }

  const { view, selectedRevision } = model;
  const contentOwnsTitle = ownsTitle({ title: selectedRevision.title, markdown: selectedRevision.markdown, metadataTitle: selectedRevision.metadata.title });
  const isHistorical = selectedRevision.id !== view.currentRevision.id;
  const archivedSuffix = includeArchived ? "?includeArchived=true" : "";
  // Badge visibility is ownership, not editability (spec §8.3): a HUB_MANAGED
  // document is never "Read only" even when this particular view (e.g. a
  // historical revision, or a viewer without canWrite) cannot be edited right
  // now — that is communicated separately (the revision banner, or simply the
  // absence of an Edit link), not by mislabeling the document itself.
  const sourceManaged = explorer?.source.ownership !== "HUB_MANAGED";
  const canEdit =
    shell?.access.actions.canWrite === true &&
    explorer?.source.ownership === "HUB_MANAGED" &&
    view.status === "ACTIVE" &&
    // A locked page renders through the read-only path until it is unlocked (page lock design).
    !view.lock &&
    !isHistorical && revisionNo === undefined && explorer.source.status === "ACTIVE" &&
    shell.access.workspace.lifecycleState !== "ARCHIVED";
  // A new document goes to the workspace's own Notes whatever this one is (a synced source's document
  // included), so what decides whether a broken link offers to make it is the capability to write here.
  const canCreate = shell?.access.actions.canWrite === true;
  const breadcrumb = explorer
    ? [...documentLocation(workspaceId, sourceId, explorer.source.name, explorer.tree, documentId), { label: selectedRevision.title }]
    : [{ label: selectedRevision.title }];

  // The current address with one parameter changed, for the depth toggle.
  const documentHrefBase = documentPath(workspaceId, sourceId, documentId);
  const withParams = (change: { graph: string | undefined }) => {
    const next = new URLSearchParams();
    if (includeArchived) next.set("includeArchived", "true");
    if (query?.revision !== undefined) next.set("revision", query.revision);
    if (change.graph !== undefined) next.set("graph", change.graph);
    const text = next.toString();
    return text === "" ? "" : `?${text}`;
  };

  const inspectorData = documentInspectorData({
    workspaceId,
    sourceId,
    sourceName: explorer?.source.name,
    sourcePath: model.sourcePath,
    tree: explorer?.tree ?? [],
    documentId,
    status: view.status,
    revisions: model.revisions,
    selectedRevisionNo: selectedRevision.revisionNo,
    includeArchived,
    linkView,
    canCreate,
    graphDepth,
    depthHrefs: {
      1: `${documentHrefBase}${withParams({ graph: undefined })}`,
      2: `${documentHrefBase}${withParams({ graph: "2" })}`,
    },
    // Mirrors `document.agent-context` in the action registry.
    agentContext: shell?.workspace.type === "PERSONAL" && shell.access.actions.canSearch === true &&
      view.status === "ACTIVE" && explorer?.source.status === "ACTIVE" && !isHistorical,
  });

  inspectorData.headingAliases = readHeadingAliases(selectedRevision.metadata.khHeadingAliasesV1);
  inspectorData.showsImages = mentionsUpload(selectedRevision.markdown);
  const initialNow = Date.now();
  const viewer = (revision = selectedRevision) => <DocumentViewer readerParser={remarkReaderParse} metaAfterTitle={contentOwnsTitle} view={view} selectedRevision={revision} links={linkView ? renderedLinksFrom(linkView, inspectorData.createLinks ?? {}) : undefined} />;
  if (canEdit && shell && explorer) {
    const { outline, standIn } = await editorOpening(selectedRevision.markdown);
    return <EditableDocument key={documentId} markdown={selectedRevision.markdown} metadata={selectedRevision.metadata}
      revisionId={selectedRevision.id} userId={shell.identityId} personal={shell.workspace.type === "PERSONAL"} reviewArrival={reviewArrival}
      // The editor loads the originals. A smaller size drawn before it would be one more download.
      standIn={viewer({ ...selectedRevision, markdown: standIn, imageSizes: undefined })} partialStandIn={standIn !== selectedRevision.markdown} links={linkView ? renderedLinksFrom(linkView, inspectorData.createLinks ?? {}) : undefined} backlinks={linkView ? <BacklinksFooter view={linkView} /> : null}
      detail={{ initialNow, breadcrumb, title: selectedRevision.title, status: view.status, pageIcon: view.pageIcon, updatedAt: selectedRevision.createdAt,
        revisionBanner: null, inspectorData, sourceStatus: explorer.source.status, readOnly: false,
        syncHref: null, ownership: explorer.source.ownership, contentOwnsTitle, outline }} />;
  }
  // An archived document says so above its title, which is the reason; this is for the others.
  const archived = view.status === "ARCHIVED" || explorer?.source.status === "ARCHIVED";
  const readOnlyReason = sourceManaged || canEdit ? undefined
    : revisionNo !== undefined ? <span>Read only · revision snapshot</span>
    : archived ? undefined
    : <span>Read only{shell?.access.workspace.lifecycleState === "ARCHIVED" ? " · archived" : " · no edit permission"}</span>;
  return (
    <DocumentDetailClient
      breadcrumb={breadcrumb}
      title={selectedRevision.title}
      status={view.status}
      initialNow={initialNow}
      updatedAt={selectedRevision.createdAt}
      revisionBanner={
        revisionNo !== undefined
          ? {
              viewingNo: selectedRevision.revisionNo,
              backHref: `${documentHrefBase}${archivedSuffix}`,
            }
          : null
      }
      inspectorData={inspectorData}
      readOnlyReason={readOnlyReason}
      sourceStatus={explorer?.source.status ?? "ARCHIVED"}
      readOnly={sourceManaged}
      syncHref={explorer?.source.sourceType === "FOLDER_SYNC" && explorer.source.status === "ACTIVE" ? workspacePath(workspaceId, `/sources/${sourceId}/update`) : null}
      ownership={explorer?.source.ownership ?? "SOURCE_MANAGED"}
      contentOwnsTitle={contentOwnsTitle}
      pageIcon={view.pageIcon}
      lock={view.lock}
      outline={readerOutline(selectedRevision.markdown)}
    >
      <div className="kh-reading-column py-6">
        <TabTitle name={selectedRevision.title} />
        {shell && !isHistorical && <DocumentPosition userId={shell.identityId} documentId={documentId} />}
        {isHistorical && <RevisionRestore documentId={documentId} href={documentHrefBase} historical={selectedRevision} current={view.currentRevision} editable={!sourceManaged && view.status === "ACTIVE" && !view.lock && explorer?.source.status === "ACTIVE"} />}
        {shell?.workspace.type === "PERSONAL" ? <ReadRevisionMarker workspaceId={workspaceId} documentId={documentId} revisionId={selectedRevision.id} opened={selectedRevision.markdown.trim() ? selectedRevision.id : null}/> : null}
        {/* The owner's discussions go beside the article they are about, so the panel holds it. */}
        {shell?.workspace.type === "PERSONAL" && !isHistorical
          ? <OwnerReviewPanel key={documentId} arrival={reviewArrival} readOnly={view.status !== "ACTIVE" || explorer?.source.status !== "ACTIVE"} documentId={documentId} revisionId={view.currentRevision.id} markdown={view.currentRevision.markdown}>{viewer()}</OwnerReviewPanel>
          : viewer()}
        {linkView ? <BacklinksFooter view={linkView} /> : null}
      </div>
    </DocumentDetailClient>
  );
}
