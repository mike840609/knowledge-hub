import { isPrivateDocumentPath, isPrivateReturn, readingQuery } from "./private-return";
import { decodeUrlId } from "@/shared/ids/url-id";
import { isShareReaderPath, readerReturnTarget, SHARED_DOCUMENT_ID, sharedDocumentParam } from "./share-paths";

const SHARED_READ = /^\/s\/[A-Za-z0-9_-]{1,128}$/;
const SHARED_IMAGE = new RegExp(`^/s/[A-Za-z0-9_-]{1,128}/assets/${SHARED_DOCUMENT_ID}$`);
const FOLDER_QUERY = `d=(?:${SHARED_DOCUMENT_ID}|[A-Za-z0-9_-]{22})(?:&thread=${SHARED_DOCUMENT_ID})?`;
const SHARED_RETURN = new RegExp(
  `^/s/[A-Za-z0-9_-]{1,128}(?:/open)?(?:\\?(?:${FOLDER_QUERY}|thread=${SHARED_DOCUMENT_ID}))?$`,
);
// Only the Hub's share reader uses ?d= inside a workspace. It still requires a session.
const WORKSPACE_FOLDER_RETURN = new RegExp(
  `^/(?:w/[A-Za-z0-9-]+/)?shares/[A-Za-z0-9_-]{1,128}\\?${FOLDER_QUERY}$`,
);
const WORKSPACE_RETURN = new RegExp(
  `^/w/[A-Za-z0-9-]+(?:/[A-Za-z0-9._~/-]*)?(?:\\?thread=${SHARED_DOCUMENT_ID})?$`,
);
/** The agent read routes, exempt by these exact pathnames only (agent read access design §4). */
const AGENT_READ_PATHS = new Set(["/api/agent/search", "/api/agent/documents", "/api/agent/tasks", "/api/agent/agent-documents"]);

export function isGooglePublicPath(pathname: string): boolean {
  if (pathname === "/login" || pathname === "/privacy" || pathname === "/demo" || pathname === "/api/health" || pathname === "/s") return true;
  // Exact pathname only: the route authenticates by its export credential (task knowledge export design §7).
  if (pathname === "/api/task-results/ingest") return true;
  // Exact pathname only: the agent read routes authenticate by the same credential (agent read access design §4).
  if (AGENT_READ_PATHS.has(pathname)) return true;
  // Exact pathname only: npm downloads the CLI without a session; it holds no data (design, Amendment 2).
  if (pathname === "/cli/knowledge-hub.tgz") return true;
  if (pathname.startsWith("/api/auth/")) return true;
  if (pathname.startsWith("/api/share-review/")) return true;
  if (pathname.startsWith("/sample-wiki/")) return true;
  return SHARED_READ.test(pathname) || SHARED_IMAGE.test(pathname);
}

/** Whether a sign-in may continue to this shared page or its opening route. */
export function isSharedReturn(value: string): boolean {
  return SHARED_RETURN.test(value) && validSharedDocument(value);
}

function validSharedDocument(value: string): boolean {
  const d = /[?&]d=([^&]*)/.exec(value)?.[1];
  return sharedDocumentParam(d) !== null;
}

const PRIVATE_READER = new RegExp(`^/shares/[A-Za-z0-9_-]{1,128}(?:\\?thread=${SHARED_DOCUMENT_ID})?$`);

/**
 * Only same-origin paths the app knows how to restore are accepted. Absolute
 * URLs, protocol-relative paths, and traversal segments all fall back to `/`.
 */
export function safeReturnTo(value: string | null | undefined): string {
  if (!value || value === "/") return "/";
  if (value.startsWith("//") || value.split("?", 1)[0].includes("..") || value.includes("\\")) return "/";
  if (WORKSPACE_RETURN.test(value) || isSharedReturn(value) || PRIVATE_READER.test(value)) return value;
  if (WORKSPACE_FOLDER_RETURN.test(value) && validSharedDocument(value)) return value;
  if (isPrivateReturn(value)) return value;
  if (value.startsWith("/drafts/") && decodeUrlId(value.slice(8))) return value;
  return "/";
}

export type GoogleGateDecision =
  | { kind: "allow" }
  | { kind: "unauthorized" }
  | { kind: "redirect"; location: string };

export function googleGate(input: {
  pathname: string;
  search: string;
  hasSession: boolean;
}): GoogleGateDecision {
  if (isGooglePublicPath(input.pathname)) return { kind: "allow" };
  if (input.hasSession) return { kind: "allow" };
  if (input.pathname.startsWith("/api/")) return { kind: "unauthorized" };

  // Drop an unsupported query without losing an otherwise valid destination.
  const withQuery = `${input.pathname}${input.search}`;
  let requested: string | null = withQuery;
  if (input.pathname === "/") {
    requested = new URLSearchParams(input.search).get("returnTo") ?? withQuery;
  } else if (safeReturnTo(withQuery) !== withQuery) {
    // A malformed or repeated selector must never become a request for the landing note.
    const query = new URLSearchParams(input.search);
    if (isShareReaderPath(input.pathname)) requested = readerReturnTarget(input.pathname, query);
    else if (isPrivateDocumentPath(input.pathname)) requested = input.pathname + readingQuery(query);
    else requested = input.pathname;
  }
  const target = safeReturnTo(requested);
  return { kind: "redirect", location: `/login?returnTo=${encodeURIComponent(target)}` };
}
