/**
 * The one spelling of a toggle list's title, shared by the editor's writer, the
 * reader's strict recognizer and the link extractor
 * (docs/superpowers/specs/2026-12-08-toggle-title-link-paste-design.md, decisions 3–5).
 *
 * A summary is text and `<a href="…">` only. The writer emits the two entities
 * below; the reader reads exactly those back and lets nothing else through.
 */

/** The text of a summary: `&`, `<` and `>` cannot be written raw. */
export function escapeSummaryText(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/** An href inside `href="…"`: the text escapes plus the double quote. */
export function escapeSummaryHref(href: string): string {
  return href.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

const TEXT_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">" };
const HREF_ENTITIES: Record<string, string> = { ...TEXT_ENTITIES, quot: '"' };

/** Decode the three text entities once, exactly as the writer wrote them. */
export function decodeSummaryText(text: string): string {
  return text.replace(/&(amp|lt|gt);/g, (_match, name: string) => TEXT_ENTITIES[name]!);
}

/** Decode the four href entities once. */
export function decodeSummaryHref(href: string): string {
  return href.replace(/&(amp|lt|gt|quot);/g, (_match, name: string) => HREF_ENTITIES[name]!);
}

/**
 * Whether the reader can draw this href, and the writer may therefore write it
 * (decision 4). The one policy, checked on the **decoded** href exactly as it is
 * held: no caller trims or lower-cases it first, so every party accepts and
 * refuses the same string.
 *
 * Empty and an href with surrounding whitespace are refused. A C0 control
 * character, DEL, a backslash, a protocol-relative `//host` and every scheme
 * other than lower-case `http`, `https` or `mailto` are refused. The scheme is
 * read by the first colon when it comes before any `/`, `?` or `#`; otherwise
 * the href is relative and allowed.
 */
export function summaryHrefAllowed(href: string): boolean {
  if (href === "") return false;
  if (href !== href.trim()) return false;
  if (/[\u0000-\u001f\u007f\\]/.test(href)) return false;
  if (href.startsWith("//")) return false;
  const colon = href.indexOf(":");
  if (colon !== -1) {
    const boundaries = [href.indexOf("/"), href.indexOf("?"), href.indexOf("#")].filter((index) => index !== -1);
    const first = boundaries.length ? Math.min(...boundaries) : -1;
    if (first === -1 || colon < first) {
      const scheme = href.slice(0, colon);
      return scheme === "http" || scheme === "https" || scheme === "mailto";
    }
  }
  return true;
}

export type SummaryTextSegment = { kind: "text"; text: string; offset: number };
export type SummaryLinkSegment = { kind: "link"; href: string; text: string; offset: number; length: number };
export type SummarySegment = SummaryTextSegment | SummaryLinkSegment;

// One token, tried where the scanner stands: an exact anchor, or a run of
// text. The inner anchor grammar is exact: lower-case a/href, double quotes.
const SUMMARY_LINK_AT = /<a href="([^"<>]*)">([^<>]+)<\/a>/y;

/**
 * In a raw href attribute `&` is allowed only as one of the four entities the
 * writer emits. A bare `&` (as in `jav&#x61;script:`) is not a fifth spelling:
 * the shape is structurally invalid, not a relative-looking string.
 */
function rawHrefEntitiesValid(raw: string): boolean {
  for (let index = raw.indexOf("&"); index !== -1; index = raw.indexOf("&", index + 1)) {
    if (!(raw.startsWith("&amp;", index) || raw.startsWith("&lt;", index) || raw.startsWith("&gt;", index) || raw.startsWith("&quot;", index))) return false;
  }
  return true;
}

/**
 * Tokenizes a summary's inner content left to right: each exact
 * `<a href="…">text</a>` becomes a link segment, a run up to the next `<`/`>`
 * becomes a text segment, and any other `<`/`>` fails the whole summary.
 * Linear in the summary's length, with no backtracking; each segment carries
 * its own offset so two identical anchors get their own lines.
 */
export function summarySegments(inner: string): SummarySegment[] | null {
  const segments: SummarySegment[] = [];
  let index = 0;
  while (index < inner.length) {
    const character = inner[index];
    if (character === "<") {
      SUMMARY_LINK_AT.lastIndex = index;
      const match = SUMMARY_LINK_AT.exec(inner);
      if (!match || !rawHrefEntitiesValid(match[1])) return null;
      segments.push({ kind: "link", href: decodeSummaryHref(match[1]), text: decodeSummaryText(match[2]), offset: index, length: match[0].length });
      index += match[0].length;
    } else if (character === ">") {
      return null;
    } else {
      let next = index + 1;
      while (next < inner.length && inner[next] !== "<" && inner[next] !== ">") next += 1;
      segments.push({ kind: "text", text: decodeSummaryText(inner.slice(index, next)), offset: index });
      index = next;
    }
  }
  return segments;
}

/**
 * The inner content of a summary, and its offset in `html`, for (a) a
 * whole-line summary and (b) a summary embedded in a `<details …><summary>…`
 * opening line. The outer shell is case-insensitive, as `DETAILS_OPEN` and
 * `SUMMARY_ALONE` have always been. Null when `html` is not one of the two
 * shapes; `summarySegments` decides whether the inner is ours (a summary
 * holding any other tag is structurally its shell, but not its content).
 */
export function summaryInner(html: string): { inner: string; index: number } | null {
  const started = html.trimStart();
  const lead = html.length - started.length;
  const text = started.trimEnd();
  const lower = text.toLowerCase();
  if (lower.startsWith("<summary>") && lower.endsWith("</summary>") && text.length >= 19) {
    return { inner: text.slice(9, -10), index: lead + 9 };
  }
  let after = 0;
  if (lower.startsWith("<details>")) after = 9;
  else if (lower.startsWith("<details open>")) after = 14;
  else return null;
  while (after < text.length && /\s/.test(text[after])) after += 1;
  const rest = text.slice(after);
  const restLower = rest.toLowerCase();
  if (!restLower.startsWith("<summary>") || !restLower.endsWith("</summary>") || rest.length < 19) return null;
  return { inner: rest.slice(9, -10), index: lead + after + 9 };
}
