"use client";

import { readerReturnTarget, sharedPagePath } from "@/lib/share-paths";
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
  const token = pathname ? SHARE_PATH.exec(pathname)?.[1] : undefined;
  // The open route's own not-found would link to itself: there is nowhere further to go.
  if (!token) return null;
  const open = `${sharedPagePath(token)}/open`;
  // Keep the neutral hint identical on every error page. An empty selector
  // stays invalid on /open without echoing arbitrary input or picking a note.
  const href = readerReturnTarget(open, query) ?? `${open}?d=`;
  return (
    <a href={href} className="rounded-md text-body text-kh-link underline underline-offset-4 kh-focus-ring">
      If this was shared with you, open it in the Hub
    </a>
  );
}
