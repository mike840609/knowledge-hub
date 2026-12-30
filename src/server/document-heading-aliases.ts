import { createHash } from "node:crypto";
import { parseAliasHeadings, updateHeadingAliases, type AliasHeading, type HeadingAlias } from "@/shared/markdown/heading-aliases";
import type { parseMarkdown } from "@/shared/markdown/parse";

const MAX_DOCUMENTS = 32;
const MAX_HEADINGS = 1024;
const MAX_CHARS = 64 * 1024;
const recent = new Map<string, { digest: string; headings: AliasHeading[] }>();

// Hash exact JS code units, including any unpaired surrogates.
function digest(markdown: string) {
  return createHash("sha256").update(markdown, "utf16le").digest("hex");
}

// Only reuse the parse of the already authorized revision. A rejected or
// concurrent write can evict a useful entry but cannot supply stale headings.
export function updateDocumentHeadingAliases(documentId: string, before: string, after: string, aliases: HeadingAlias[], parse?: typeof parseMarkdown) {
  return updateHeadingAliases(before, after, aliases, markdown => {
    if (markdown === before) {
      const cached = recent.get(documentId);
      return cached && cached.digest === digest(before) ? cached.headings : parseAliasHeadings(before, parse);
    }

    const next = parseAliasHeadings(after, parse);
    recent.delete(documentId);
    if (next.length > MAX_HEADINGS || next.reduce((n, h) => n + h.text.length + h.slug.length, 0) > MAX_CHARS) return next;

    // Drop AST nodes and detach any substrings backed by the full Markdown.
    const headings = structuredClone(next.map(({ slug, text, depth }) => ({ slug, text, depth })));
    recent.set(documentId, { digest: digest(after), headings });
    if (recent.size > MAX_DOCUMENTS) recent.delete(recent.keys().next().value!);
    return next;
  });
}
