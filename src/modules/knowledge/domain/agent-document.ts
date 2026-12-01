import { MAX_MARKDOWN_BYTES, markdownBytes, MAX_DOCUMENT_FILE_JSON_BYTES } from "@/lib/markdown-limits";
import { documentMarkdownFile } from "@/lib/markdown-export";
import { ContentTooLargeError } from "@/shared/domain/errors";
import { normalizeRevisionContent, type RevisionContentInput } from "./content";

/** Audit-only and open: nothing stores or filters it (spec §4.1). */
export const AGENT_NAME = /^[a-z0-9-]{1,32}$/;

/**
 * The rules every write to an `AGENT_DOCUMENTS` Source obeys, whoever writes (spec §4.5):
 * `metadata.title` equals the revision title, the body fits `MAX_MARKDOWN_BYTES` (the upload parser's
 * limit, so a pulled file uploads again), and the document file a pull would return fits `MAX_DOCUMENT_FILE_JSON_BYTES` as JSON. Pure; the revision writers call it right after locking the Source.
 */
export function applyAgentDocumentsRules(input: RevisionContentInput): RevisionContentInput {
  // Measured on what the Hub stores and serializes back: trimmed title, "\n" newlines (spec §4.1).
  const normalized = normalizeRevisionContent(input);
  const result = { ...normalized, metadata: { ...normalized.metadata, title: normalized.title } };
  // Writers that build the body themselves (Duplicate adds " copy" to the H1) never passed an input check.
  if (markdownBytes(result.markdown) > MAX_MARKDOWN_BYTES) throw new ContentTooLargeError("The document Markdown is over the size limit. Nothing was saved; shorten the document and try again.");
  if (markdownBytes(JSON.stringify(documentMarkdownFile(result))) > MAX_DOCUMENT_FILE_JSON_BYTES) throw new ContentTooLargeError("The document file is over the 4 MiB limit once encoded as JSON. Nothing was saved; shorten the document and try again.");
  return result;
}
