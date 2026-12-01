import { MAX_DOCUMENT_FILE_JSON_BYTES, markdownBytes } from "@/lib/markdown-limits";
import { isRecoveryFilename } from "@/lib/recovered-title";
import { AGENT_NAME } from "@/modules/knowledge/domain/agent-document";
import type { KnowledgeMetadata } from "@/modules/knowledge/domain/content";
import { parseGenericMarkdownText, sourceFileHash } from "@/modules/sources/adapters/generic-markdown-folder-adapter";
import { SourceImportError } from "@/modules/sources/domain/import-errors";
import { ContentTooLargeError, DomainError } from "@/shared/domain/errors";
import { MAX_MARKDOWN_BYTES, checkedTitle, readId, readObject, readString } from "./authoring-input";

export type AgentDocumentCreateBody = { title: string; markdown: string; metadata: KnowledgeMetadata; newDocument: boolean; agent?: string };
export type AgentDocumentUpdateBody = {
  documentId: string;
  expectedCurrentRevisionId: string;
  title?: string;
  frontmatterTitle?: string;
  markdown: string;
  metadata: KnowledgeMetadata;
  agent?: string;
};
export type AgentDocumentGet = { kind: "feedback"; documentId: string } | { kind: "file"; documentId: string } | { kind: "list" };

/** The file is already measured JSON-encoded, so no escaping multiplier; stays under Vercel's 4.5 MB. */
const MAX_BODY_BYTES = MAX_DOCUMENT_FILE_JSON_BYTES + 64 * 1024;

const invalid = (message: string): never => {
  throw new DomainError("INVALID_REQUEST", message);
};

/** Counts the bytes actually read and stops past the cap; `Content-Length` is never trusted. */
export async function readAgentDocumentBody(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new ContentTooLargeError("The request body is over the transfer limit. Nothing was saved; shorten the document and try again.");
    }
    chunks.push(value);
  }
  let text: string;
  try {
    // Fatal: a lenient decode would store U+FFFD in place of the bytes the caller sent.
    text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
  } catch {
    return invalid("The body is not valid UTF-8.");
  }
  try {
    return JSON.parse(text);
  } catch {
    return invalid("The body is not valid JSON.");
  }
}

function checkKeys(record: Record<string, unknown>, allowed: readonly string[]): void {
  for (const key of Object.keys(record)) if (!allowed.includes(key)) invalid(`Unknown field ${key}.`);
}

function readFilename(record: Record<string, unknown>): string {
  const filename = readString(record, "filename");
  if (isRecoveryFilename(filename)) invalid("Provide the document's own file; a recovery copy (.kh-recovery.md) is not a document.");
  if (!filename.toLowerCase().endsWith(".md") || filename.length <= 3 || /[/\\]/.test(filename)) invalid("Provide filename as a base name ending in .md.");
  return filename;
}

function readAgent(record: Record<string, unknown>): string | undefined {
  if (record.agent === undefined) return undefined;
  const agent = readString(record, "agent");
  if (!AGENT_NAME.test(agent)) invalid("Provide agent as 1-32 characters of a-z, 0-9 and -.");
  return agent;
}

/** The frontmatter / H1 / file name precedence folder import uses; the body is stored without its frontmatter. */
function parseFile(filename: string, markdown: string) {
  try {
    const parsed = parseGenericMarkdownText({ sourcePath: filename, text: markdown, sourceFileHash: sourceFileHash(new TextEncoder().encode(markdown)) });
    if (markdownBytes(parsed.markdown) > MAX_MARKDOWN_BYTES) throw new ContentTooLargeError("The document Markdown is over the size limit. Nothing was saved; shorten the document and try again.");
    return parsed;
  } catch (error) {
    if (error instanceof SourceImportError) return invalid(error.message);
    throw error;
  }
}

export function parseAgentDocumentCreate(body: unknown): AgentDocumentCreateBody {
  const record = readObject(body);
  checkKeys(record, ["filename", "title", "markdown", "agent", "newDocument"]);
  const filename = readFilename(record);
  const markdown = readString(record, "markdown");
  const title = record.title === undefined ? undefined : readString(record, "title");
  const agent = readAgent(record);
  if (record.newDocument !== undefined && typeof record.newDocument !== "boolean") invalid("Provide newDocument as a boolean.");
  const parsed = parseFile(filename, markdown);
  return {
    title: checkedTitle(title ?? parsed.resolvedTitle),
    markdown: parsed.markdown,
    metadata: parsed.metadata,
    newDocument: record.newDocument === true,
    ...(agent !== undefined ? { agent } : {}),
  };
}

export function parseAgentDocumentUpdate(body: unknown): AgentDocumentUpdateBody {
  const record = readObject(body);
  checkKeys(record, ["documentId", "expectedCurrentRevisionId", "filename", "title", "markdown", "agent"]);
  // The base is compared as a string, so the same UUID in upper case must not read as a conflict.
  const documentId = readId(record, "documentId").toLowerCase();
  const expectedCurrentRevisionId = readId(record, "expectedCurrentRevisionId").toLowerCase();
  const filename = readFilename(record);
  const markdown = readString(record, "markdown");
  const title = record.title === undefined ? undefined : readString(record, "title");
  const agent = readAgent(record);
  const parsed = parseFile(filename, markdown);
  const fromFrontmatter = parsed.metadata.title;
  return {
    documentId,
    expectedCurrentRevisionId,
    ...(title !== undefined ? { title: checkedTitle(title) } : {}),
    ...(title === undefined && typeof fromFrontmatter === "string" ? { frontmatterTitle: checkedTitle(fromFrontmatter) } : {}),
    markdown: parsed.markdown,
    metadata: parsed.metadata,
    ...(agent !== undefined ? { agent } : {}),
  };
}

export function parseAgentDocumentGet(id: string | null, list: string | null, file: string | null): AgentDocumentGet {
  if (file !== null && file !== "1") invalid("Provide file as 1.");
  if (list !== null) {
    if (list !== "1" || id !== null || file !== null) invalid("Provide either id or list=1.");
    return { kind: "list" };
  }
  if (id === null) return invalid("Provide id or list=1.");
  const documentId = readId({ id }, "id");
  return { kind: file === "1" ? "file" : "feedback", documentId };
}
