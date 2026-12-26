import { isPersonalPage } from "./hub-paths";
import { decodeUrlId } from "@/shared/ids/url-id";
import { SHARED_DOCUMENT_ID, sharedDocumentParam } from "./share-paths";

const SHARED_READ = /^\/s\/[A-Za-z0-9_-]{1,128}$/;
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
  return SHARED_RETURN.test(value) && validSharedDocument(value);
}

function validSharedDocument(value: string): boolean {
  const d = /[?&]d=([^&]*)/.exec(value)?.[1];
  return sharedDocumentParam(d) !== null;
}

const PRIVATE_READER = new RegExp(`^/shares/[A-Za-z0-9_-]{1,128}(?:\\?thread=${SHARED_DOCUMENT_ID})?$`);
const LEGACY_DOCUMENT = /^\/w\/[a-z0-9-]+\/knowledge\/[a-z0-9-]+\/[a-z0-9-]+(?:\/edit)?$/i;
const THREAD = new RegExp(`^thread=${SHARED_DOCUMENT_ID}$`);

const NEW_NOTE_FIELD = new RegExp(`^(?:folder|from)=${SHARED_DOCUMENT_ID}$`);
const SEARCH_FIELD = /^(?:q|scope|source|archived|page|path|from|to|offset|sort)=(?:[a-zA-Z0-9_.~*+-]|%[A-Fa-f0-9]{2})*$/;

/** Preserve only controls understood by the destination, once each. */
function isPrivateReturn(value: string): boolean {
  const [path, query, extra] = value.split("?");
  if (extra !== undefined) return false;
  const note = LEGACY_DOCUMENT.test(path) || (path.startsWith("/d/") && !!decodeUrlId(path.slice(3)));
  if (!note && !isPersonalPage(path)) return false;
  if (query === undefined) return true;
  const seen = new Set<string>();
  return query.split("&").every(pair => {
    const key = pair.split("=")[0];
    if (seen.has(key)) return false;
    seen.add(key);
    if (note) return THREAD.test(pair) || /^(?:revision=[1-9]\d*|graph=[12]|includeArchived=true)$/.test(pair);
    if (path === "/new") return /^compose=?$/.test(pair) || NEW_NOTE_FIELD.test(pair);
    if (path === "/search") return SEARCH_FIELD.test(pair);
    return path.startsWith("/knowledge/") && pair === "includeArchived=true";
  });
}

/**
 * Only same-origin paths the app knows how to restore are accepted. Absolute
 * URLs, protocol-relative paths, and traversal segments all fall back to `/`.
 */
export function safeReturnTo(value: string | null | undefined): string {
  if (!value || value === "/") return "/";
  if (value.startsWith("//") || value.includes("..") || value.includes("\\")) return "/";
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
  const requested = input.pathname === "/"
    ? new URLSearchParams(input.search).get("returnTo")
    : safeReturnTo(withQuery) === withQuery
      ? withQuery
      : input.pathname;
  const target = safeReturnTo(requested);
  return { kind: "redirect", location: `/login?returnTo=${encodeURIComponent(target)}` };
}
