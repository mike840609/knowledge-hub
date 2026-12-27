"use client";
import { useEffect } from "react";
export function ReadRevisionMarker({
  workspaceId,
  documentId,
  revisionId,
  opened,
}: {
  workspaceId: string;
  documentId: string;
  revisionId: string;
  /** The revision the page opened with, if there was text to read in it: only that counts as reading a document. */
  opened: string | null;
}) {
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/workspaces/${workspaceId}/documents/${documentId}/read`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revisionId, ...(opened === revisionId ? { opened: "yes" } : {}) }),
      signal: controller.signal,
    }).catch(() => {});
    return () => controller.abort();
  }, [workspaceId, documentId, revisionId, opened]);
  return null;
}
