import { updateDocumentHeadingAliases } from "@/server/document-heading-aliases";
import { readHeadingAliases } from "@/shared/markdown/heading-aliases";
import { isImportDocumentBody, parseImportDocumentInput, parseUpdateDocumentInput } from "@/server/authoring-input";
import { DomainError } from "@/shared/domain/errors";
import { canonicalizeJsonObject } from "@/modules/knowledge/domain/content";
import { workspaceHttp } from "@/server/workspace-http";

type DocumentRouteContext = { params: Promise<{ documentId: string }> };

/** The page's own properties stay unless the file has them too. The aliases of headings that are gone do not. */
function importedMetadata(own: Record<string, unknown>, file: { title: string; metadata: Record<string, unknown> }) {
  const metadata = { ...own, ...file.metadata };
  if (file.metadata.khHeadingAliasesV1 === undefined) delete metadata.khHeadingAliasesV1;
  // The property names the page, so one the page had follows the title it is saved with.
  if (file.metadata.title === undefined && metadata.title !== undefined) metadata.title = file.title;
  return canonicalizeJsonObject(metadata);
}

export async function PATCH(request: Request, context: DocumentRouteContext) {
  return workspaceHttp(async (services, caller) => {
    const { documentId } = await context.params;
    const body: unknown = await request.json().catch(() => null);
    if (isImportDocumentBody(body)) {
      const file = parseImportDocumentInput(body);
      const empty = await services.queries.getCurrentRevision(caller, documentId, { includeArchived: true });
      // An import fills a document, never overwrites one. When current is not the expected revision,
      // createRevision decides: the same file again is its no-op, anything else its conflict.
      if (empty.id === file.expectedCurrentRevisionId && empty.markdown) {
        throw new DomainError("INVALID_REQUEST", "This document already has content. Create a new document to import the file.");
      }
      // No saveMode: the text as imported is a version of its own, not part of an autosave window.
      const filled = { ...file, metadata: importedMetadata(empty.metadata, file) };
      const saved = await services.hub.createRevision(caller, { documentId, ...filled });
      // The page takes these over, so it is told what was stored, not what was sent.
      const stored = await services.queries.getCurrentRevision(caller, documentId, { includeArchived: true });
      const { title, markdown, metadata } = stored.id === saved.revisionId ? stored : filled;
      return { ...saved, title, markdown, metadata };
    }
    const input = parseUpdateDocumentInput(body);
    // Carry metadata forward, updating its existing title only for an explicit rename.
    // Reading it outside
    // the write transaction is safe: if current has moved on, createRevision
    // rejects with REVISION_CONFLICT before any mismatched metadata is written.
    // includeArchived: this read only carries metadata forward — lifecycle is the
    // authoritative job of createRevision, which returns SOURCE_ARCHIVED /
    // DOCUMENT_ARCHIVED (409). Without it an archived source/document would
    // short-circuit here to a 404, contradicting spec §7.2 (archived write → 409).
    const current = await services.queries.getCurrentRevision(caller, documentId, { includeArchived: true });
    const metadata = { ...current.metadata };
    if (input.updateMetadataTitle && typeof metadata.title === "string" && metadata.title.trim()) metadata.title = input.title;
    const prior = readHeadingAliases(metadata.khHeadingAliasesV1);
    const aliases = prior || metadata.khHeadingAliasesV1 === undefined
      ? updateDocumentHeadingAliases(documentId, current.markdown, input.markdown, prior ?? [])
      : undefined;
    if (aliases?.length) metadata.khHeadingAliasesV1 = aliases;
    else if (prior?.length) delete metadata.khHeadingAliasesV1;
    const saved = await services.hub.createRevision(caller, {
      documentId,
      ...(input.autosave ? { saveMode: "AUTOSAVE" as const } : {}),
      expectedCurrentRevisionId: input.expectedCurrentRevisionId,
      title: input.title,
      markdown: input.markdown,
      metadata: canonicalizeJsonObject(metadata),
    });
    return aliases?.length || prior?.length ? { ...saved, headingAliases: aliases } : saved;
  });
}
