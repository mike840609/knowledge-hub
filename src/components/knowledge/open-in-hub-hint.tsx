"use client";

import { sharedDocumentParam, sharedPagePath, sharedSignInTarget } from "@/lib/share-paths";
import { usePathname, useSearchParams } from "next/navigation";

const SHARE_PATH = /^\/s\/([A-Za-z0-9_-]{1,128})\/?$/;

/**
 * The share not-found page's one line into the Hub (named-recipient share spec, "Where a NAMED share
 * is read"). Shown for every token, dead or named alike, so it says nothing about the link. The not-found
 * page gets no params, so the token comes from the path; a folder page's `?d=` goes along.
 * A plain anchor: the open route is protected, and a full navigation lets the Gateway sign the reader in.
 */
export function OpenInHubHint() {
  const pathname = usePathname();
  const query = useSearchParams();
  const documents = query?.getAll("d") ?? [];
  const threads = query?.getAll("thread") ?? [];
  const documentId = sharedDocumentParam(documents.length > 1 ? documents : documents[0]);
  const token = pathname ? SHARE_PATH.exec(pathname)?.[1] : undefined;
  // The open route's own not-found would link to itself: there is nowhere further to go.
  if (!token || documentId === null) return null;
  const href = sharedSignInTarget(`${sharedPagePath(token)}/open`, documentId, threads.length === 1 ? threads[0] : undefined);
  return (
    <a href={href} className="rounded-md text-body text-kh-link underline underline-offset-4 kh-focus-ring">
      If this was shared with you, open it in the Hub
    </a>
  );
}
