import { shortDocumentId } from "@/lib/hub-paths";

/** A tab-local editor has no shareable page URLs or persistent editing preferences. */
export function inLocalEditor(element: Element): boolean {
  return Boolean(element.closest("[data-local-editor]"));
}

/** The shell supplies the scope omitted by personal URLs. API calls still authorize it. */
export function editorWorkspaceId() {
  return typeof document === "undefined" ? undefined : document.getElementById("kh-workspace-main")?.dataset.workspaceId;
}

/** Resolve aliases only inside a confirmed personal workspace. */
export function inPersonalEditor(): boolean {
  return typeof document !== "undefined" && document.getElementById("kh-workspace-main")?.dataset.workspaceType === "PERSONAL";
}

/** An old bookmark can be open when a different output format is active. */
export function readerDocumentPath(element: Element | null): string {
  return element?.closest<HTMLElement>(".kh-document-pane")?.dataset.documentHref ?? window.location.pathname;
}

export function blockOrigin(path?: string) {
  const pathname = path?.split(/[?#]/, 1)[0];
  const documentId = shortDocumentId(pathname ?? "");
  if (documentId) {
    const workspaceId = editorWorkspaceId();
    return workspaceId ? { workspaceId, documentId } : null;
  }
  const match = pathname?.match(/^\/w\/([a-z0-9-]+)\/knowledge\/[a-z0-9-]+\/([a-z0-9-]+)\/?$/i);
  return match ? { workspaceId: match[1], documentId: match[2] } : null;
}
