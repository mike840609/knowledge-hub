import { shortDocumentId } from "@/lib/hub-paths";

/** The shell supplies the scope omitted by personal URLs. API calls still authorize it. */
export function editorWorkspaceId() {
  return typeof document === "undefined" ? undefined : document.getElementById("kh-workspace-main")?.dataset.workspaceId;
}

export function blockOrigin(path?: string) {
  const documentId = shortDocumentId(path ?? "");
  if (documentId) {
    const workspaceId = editorWorkspaceId();
    return workspaceId ? { workspaceId, documentId } : null;
  }
  const match = path?.match(/^\/w\/([a-z0-9-]+)\/knowledge\/[a-z0-9-]+\/([a-z0-9-]+)\/?$/i);
  return match ? { workspaceId: match[1], documentId: match[2] } : null;
}
