import { headingSlug } from "@/shared/markdown/heading-slug";
import { MAX_TITLE_LENGTH } from "./markdown-limits";
import { isUuid } from "@/shared/ids/uuid";
import { isMovedPage, isNewNotePath, isPersonalPage, shortDocumentId } from "./hub-paths";

const MAX_ENCODED_ANCHOR = 1536;
const LEGACY_DOCUMENT = /^\/w\/[a-z0-9-]+\/knowledge\/[a-z0-9-]+\/[a-z0-9-]+(?:\/edit)?$/i;
const POSITIVE = /^[1-9]\d*$/;
const SYNC_FILTER = /^(?:folders|successful|failed|pending)$/;

export function isPrivateDocumentPath(path: string): boolean {
  return LEGACY_DOCUMENT.test(path) || !!shortDocumentId(path);
}

/** Keep only generated heading and kh-block IDs. Bound their encoded size for the Auth.js callback cookie. */
export function documentAnchor(hash: unknown): string {
  if (typeof hash !== "string" || !hash.startsWith("#") || hash.length > MAX_ENCODED_ANCHOR + 1) return "";
  try {
    const id = decodeURIComponent(hash.slice(1));
    if (headingSlug(id) !== id) return "";
    const encoded = encodeURIComponent(id);
    return encoded.length <= MAX_ENCODED_ANCHOR ? "#" + encoded : "";
  } catch {
    return "";
  }
}

/** Only parameters consumed by the requested page can survive an authentication round trip. */
function accepts(page: string, key: string, value: string): boolean {
  if (key === "includeArchived") return value === "true";
  switch (page) {
    case "/d":
      return (key === "revision" && POSITIVE.test(value))
        || (key === "graph" && /^[12]$/.test(value)) || (key === "thread" && value === value.toLowerCase() && isUuid(value));
    case "/new":
      if (key === "compose") return value === "";
      if (key === "title") return value.trim().length > 0 && value.length <= MAX_TITLE_LENGTH;
      return ["folder", "from", "recovery"].includes(key) && isUuid(value);
    case "/search":
      return ["q", "scope", "source", "archived", "page", "path", "from", "to", "offset", "sort"].includes(key);
    case "/graph":
      if (key === "view") return value === "graph" || value === "list";
      if (key === "orphans" || key === "unresolved") return /^[01]$/.test(value);
      return (key === "focus" || key === "source") && isUuid(value);
    case "/agent-context":
      if (key === "depth") return /^[12]$/.test(value);
      return (key === "document" || key === "around") && isUuid(value);
    case "/inbox":
      if (key === "kind") return /^(?:all|owner|follow|mention)$/.test(value);
      if (key === "status") return /^(?:all|open|resolved)$/.test(value);
      return (key === "item" && isUuid(value)) || (key === "unread" && value === "1");
    case "/shares":
      if (key === "tab") return ["mine", "saved", "discussions"].includes(value);
      if (key === "status") return /^(?:all|active|expired|revoked|available|unavailable|open|resolved|unread)$/.test(value);
      return key === "q" || (key === "page" && POSITIVE.test(value));
    case "/tasks":
      return ["q", "agent", "verification", "from", "to", "offset", "archived", "cursor"].includes(key);
    case "/sources":
      return (key === "sync" && SYNC_FILTER.test(value)) || (key === "attention" && value === "1");
    case "/sources/import/guide":
      return key === "lang" && (value === "en" || value === "zh-TW");
    case "/profile/sync":
      return key === "filter" && SYNC_FILTER.test(value);
    case "/profile":
    case "/profile/articles":
      return (key === "days" && POSITIVE.test(value)) || (page === "/profile/articles" && key === "filter" && /^[a-z-]+$/.test(value));
    case "/updates":
      return ((key === "source" || key === "run") && isUuid(value))
        || (key === "unread" && value === "true") || (key === "time" && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(value));
    default:
      if (page.startsWith("/tasks/")) return key === "revision" && POSITIVE.test(value);
      if (page.startsWith("/sources/")) return (key === "after" && /^\d+$/.test(value)) || (key === "import" && value === "success");
      return false;
  }
}

/** Rebuild a reader query for old edit bookmarks and filtered sign-in destinations. */
export function readingQuery(query: Record<string, string | string[] | undefined> | URLSearchParams): string {
  const search = new URLSearchParams();
  for (const key of ["includeArchived", "revision", "graph", "thread"]) {
    const values = query instanceof URLSearchParams ? query.getAll(key) : query[key];
    const value = Array.isArray(values) && values.length === 1 ? values[0] : values;
    if (typeof value === "string" && accepts("/d", key, value)) search.set(key, value);
  }
  return search.size ? "?" + search.toString() : "";
}

export function isPrivateReturn(destination: string): boolean {
  const [path, query, extra] = destination.split("?");
  if (extra !== undefined) return false;
  // Classify the original destination without rewriting it or removing its authorization scope.
  const document = isPrivateDocumentPath(path);
  const page = document ? "/d"
    : isNewNotePath(path) ? "/new"
    : /^\/w\/[a-z0-9-]+\/home$/i.test(path) ? "/"
    : path.replace(/^\/w\/[a-z0-9-]+(?=\/)/i, "");
  if (!document && !isPersonalPage(page) && !(path !== page && isMovedPage(page))) return false;
  if (query === undefined) return true;
  const seen = new Set<string>();
  for (const pair of query.split("&")) {
    // Accept the URLSearchParams spelling and the existing bare ?compose flag.
    if (pair !== "compose" && !/^[a-zA-Z]+=[a-zA-Z0-9_.~*+%-]*$/.test(pair)) return false;
    const [key, encoded = ""] = pair.split("=");
    if (seen.has(key)) return false;
    seen.add(key);
    let value: string;
    try {
      value = decodeURIComponent(encoded.replaceAll("+", " "));
    } catch {
      return false;
    }
    if (/[\r\n]/.test(value) || value.includes("\0") || !accepts(page, key, value)) return false;
  }
  return true;
}
