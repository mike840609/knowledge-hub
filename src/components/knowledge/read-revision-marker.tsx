"use client";
import { useEffect, useState } from "react";
/** How long a version saved while writing stands before it is marked. The next one is usually a second away. */
const SETTLED_MS = 10_000;
export function ReadRevisionMarker({
  workspaceId,
  documentId,
  revisionId,
  opened,
  writing = false,
}: {
  workspaceId: string;
  documentId: string;
  revisionId: string;
  /** The revision the page opened with, if there was text to read in it: only that counts as reading a document. */
  opened: string | null;
  /** The page saves what is written on it, so a later revision is one of its own and need not be marked at once. */
  writing?: boolean;
}) {
  const [first] = useState(revisionId);
  const wait = writing && revisionId !== first ? SETTLED_MS : 0;
  useEffect(() => {
    const controller = new AbortController();
    const mark = () => {
      void fetch(`/api/workspaces/${workspaceId}/documents/${documentId}/read`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revisionId, ...(opened === revisionId ? { opened: "yes" } : {}) }),
        signal: controller.signal,
      }).catch(() => {});
    };
    const timer = wait ? setTimeout(mark, wait) : undefined;
    if (!wait) mark();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [workspaceId, documentId, revisionId, opened, wait]);
  return null;
}
