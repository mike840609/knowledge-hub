/**
 * Fetches nearly all that a document's page draws with and no other page does, for a page the reader is likely to open
 * a document from. Without it the first visit waits for these after the document has arrived. Where one is refused, so
 * is the page's own later, and that is where it is said.
 */
export function fetchDocumentScripts() {
  void Promise.all([import("./editable-document"), import("./owner-review-panel")]).catch(() => {});
}

/** The same, and the editor: for a document that is certain to open in it. */
export function fetchDocumentEditor() {
  fetchDocumentScripts();
  void import("./editor/rendered-editor").catch(() => {});
}
