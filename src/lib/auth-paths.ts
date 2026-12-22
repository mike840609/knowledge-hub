import { SHARED_DOCUMENT_ID } from "./share-paths";

const SHARED_READ = /^\/s\/[A-Za-z0-9_-]{1,128}$/;
const FOLDER_QUERY = `d=${SHARED_DOCUMENT_ID}(?:&thread=${SHARED_DOCUMENT_ID})?`;
const SHARED_RETURN = new RegExp(
  `^/s/[A-Za-z0-9_-]{1,128}(?:/open)?(?:\\?(?:${FOLDER_QUERY}|thread=${SHARED_DOCUMENT_ID}))?$`,
);
// Only the Hub's share reader uses ?d= inside a workspace. It still requires a session.
const WORKSPACE_FOLDER_RETURN = new RegExp(
  `^/w/[A-Za-z0-9-]+/shares/[A-Za-z0-9_-]{1,128}\\?${FOLDER_QUERY}$`,
);
const WORKSPACE_RETURN = new RegExp(
  `^/w/[A-Za-z0-9-]+(?:/[A-Za-z0-9._~/-]*)?(?:\\?thread=${SHARED_DOCUMENT_ID})?$`,
);
/** The agent read routes, exempt by these exact pathnames only (agent read access design §4). */
const AGENT_READ_PATHS = new Set(["/api/agent/search", "/api/agent/documents", "/api/agent/tasks", "/api/agent/agent-documents"]);

export function isGooglePublicPath(pathname: string): boolean {
  if (pathname === "/login" || pathname === "/demo" || pathname === "/api/health" || pathname === "/s") return true;
  // Exact pathname only: the route authenticates by its export credential (task knowledge export design §7).
  if (pathname === "/api/task-results/ingest") return true;
  // Exact pathname only: the agent read routes authenticate by the same credential (agent read access design §4).
  if (AGENT_READ_PATHS.has(pathname)) return true;
  // Exact pathname only: npm downloads the CLI without a session; it holds no data (design, Amendment 2).
  if (pathname === "/cli/knowledge-hub.tgz") return true;
  if (pathname.startsWith("/api/auth/")) return true;
  if (pathname.startsWith("/api/share-review/")) return true;
  if (pathname.startsWith("/sample-wiki/")) return true;
  return SHARED_READ.test(pathname);
}

/** Whether a sign-in may continue to this shared page or its opening route. */
export function isSharedReturn(value: string): boolean {
  return SHARED_RETURN.test(value);
}

/**
 * Only same-origin paths the app knows how to restore are accepted. Absolute
 * URLs, protocol-relative paths, and traversal segments all fall back to `/`.
 */
export function safeReturnTo(value: string | null | undefined): string {
  if (!value || value === "/") return "/";
  if (value.startsWith("//") || value.includes("..") || value.includes("\\")) return "/";
  if (WORKSPACE_RETURN.test(value) || WORKSPACE_FOLDER_RETURN.test(value) || isSharedReturn(value)) return value;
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
  const requested = input.pathname === "/"
    ? new URLSearchParams(input.search).get("returnTo")
    : safeReturnTo(withQuery) === withQuery
      ? withQuery
      : input.pathname;
  const target = safeReturnTo(requested);
  return { kind: "redirect", location: `/login?returnTo=${encodeURIComponent(target)}` };
}
