import { parseGenericMarkdownText, sourceFileHash } from "@/modules/sources/adapters/generic-markdown-folder-adapter";
import { SourceImportError } from "@/modules/sources/domain/import-errors";
import { DomainError } from "@/shared/domain/errors";
import type { KnowledgeMetadata } from "@/modules/knowledge/domain/content";
import { APPEND_POSITION, MAX_FOLDER_NAME_LENGTH, normalizeFolderName } from "@/modules/knowledge/domain/tree-rules";
import { isUuid } from "@/shared/ids/uuidv7";
import { MAX_MARKDOWN_BYTES, MAX_TITLE_LENGTH, markdownBytes } from "@/lib/markdown-limits";
import { isRecoveryFilename } from "@/lib/recovered-title";
import { oneLineTitle } from "@/lib/one-line-title";

export { MAX_TITLE_LENGTH };
export { MAX_FOLDER_NAME_LENGTH };
export { MAX_MARKDOWN_BYTES };

function invalid(message: string): never {
  throw new DomainError("INVALID_REQUEST", message);
}

export function readObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) invalid("Provide a JSON object.");
  return body as Record<string, unknown>;
}

export function readString(record: Record<string, unknown>, field: string): string {
  const value = record[field];
  if (typeof value !== "string") invalid(`Provide ${field} as a string.`);
  return value;
}

function readMarkdown(record: Record<string, unknown>): string {
  const markdown = readString(record, "markdown");
  if (markdownBytes(markdown) > MAX_MARKDOWN_BYTES) invalid("Markdown is too large.");
  return markdown;
}

export function checkedTitle(raw: string): string {
  const typed = raw.trim();
  if (typed.length > MAX_TITLE_LENGTH) invalid("Title is too long.");
  const title = oneLineTitle(typed).trim();
  if (!title) invalid("Provide a non-empty title.");
  return title;
}

/**
 * A title offered in the address (`/knowledge/new?title=…`) to start a document from. It is a navigation
 * input: the create request checks the title as it does any other, so this only decides whether there is
 * something to put in the field. Anything that would be refused or changed there — empty, too long, two lines — is left out
 * rather than cut, because a title cut short is one the link it was made for no longer resolves to.
 */
export function parseSeedTitle(value: string | string[] | undefined): string | null {
  if (typeof value !== "string") return null;
  const title = value.trim();
  if (!title || title.length > MAX_TITLE_LENGTH || oneLineTitle(title) !== title) return null;
  return title;
}

/** An ID that names a row. Anything else would reach the database as a malformed UUID and come back as a 500. */
export function readId(record: Record<string, unknown>, field: string): string {
  const value = readString(record, field);
  if (!isUuid(value)) invalid(`Provide ${field} as an ID.`);
  return value;
}

/** A title a page has or had, taken as it is: it is compared with a stored one, never stored. */
export function readStoredTitle(record: Record<string, unknown>, field: string): string {
  const value = readString(record, field);
  if (!value.trim() || value.length > MAX_TITLE_LENGTH) invalid(`Provide ${field} as a document title.`);
  return value;
}

/** The body that updates the links to a renamed page: its old title, its title now, and the page the last answer ended with. */
export function parseTitleLinksInput(body: unknown): { from: string; to: string; after?: string } {
  const record = readObject(body);
  return {
    from: readStoredTitle(record, "from"),
    to: readStoredTitle(record, "to"),
    ...(record.after === undefined ? {} : { after: readId(record, "after") }),
  };
}

/** `null` and an omitted field both mean the top level; anything else must be an ID. */
function readOptionalParentId(record: Record<string, unknown>): string | null {
  const value = record.parentId;
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !isUuid(value)) invalid("Provide parentId as an ID, or null for the top level.");
  return value;
}

function checkedFolderName(raw: string): string {
  // The domain's rule: trimmed, and not empty. Its error is a ValidationError, which is a 400 like the rest.
  const name = normalizeFolderName(raw);
  if (name.length > MAX_FOLDER_NAME_LENGTH) invalid("Folder name is too long.");
  return name;
}

/** The ID in a route's path is not shaped by the caller's body, so it is checked the same way: a malformed one is a 400, not a database error. */
export function requireRouteId(value: string, what: string): string {
  if (!isUuid(value)) invalid(`Provide ${what} as an ID.`);
  return value;
}

/** The most documents the palette asks about at once: what it remembers as recent (`rememberDocument`) and no more. */
export const MAX_RECENT_DOCUMENTS = 8;

/**
 * `?ids=a,b,c` — document IDs the caller says it opened lately. A navigation input like any other: an entry
 * that is not an ID is left out (it could only reach the database as a malformed UUID), a repeat is counted
 * once, the order the caller gave is kept, and only the first few are looked at.
 */
export function parseDocumentIdList(raw: string | null, limit = MAX_RECENT_DOCUMENTS): string[] {
  if (!raw) return [];
  const ids: string[] = [];
  for (const part of raw.split(",")) {
    const id = part.trim();
    if (isUuid(id) && !ids.includes(id)) ids.push(id);
    if (ids.length === limit) break;
  }
  return ids;
}

export function parseCreateFolderInput(body: unknown): { sourceId: string | null; parentId: string | null; name: string } {
  const record = readObject(body);
  return {
    sourceId: record.sourceId === undefined || record.sourceId === null ? null : readId(record, "sourceId"),
    parentId: readOptionalParentId(record),
    name: checkedFolderName(readString(record, "name")),
  };
}

/** A place in a sibling group: an index from the start, so a whole number and never negative. */
function readPosition(record: Record<string, unknown>): number {
  const value = record.position;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) invalid("Provide position as a whole number, 0 or more.");
  return value;
}

/**
 * What a PATCH to a tree node asks for, and exactly one thing at a time (daily-driver spec §7.1):
 *
 *  - `{ name }` renames a folder;
 *  - `{ parentId, position? }` moves a node into a folder, or to the top level with `null` — and to
 *    the end of it when `position` is left out;
 *  - `{ position }` alone puts it somewhere else among its own siblings.
 *
 * A `parentId` that is `null` is a place; one that is missing is not, which is why the two are told
 * apart by the key being there rather than by its value.
 */
export type TreeNodePatch =
  | { kind: "rename"; name: string }
  | { kind: "move"; parentId: string | null; position: number }
  | { kind: "reorder"; position: number };

export function parseTreeNodePatchInput(body: unknown): TreeNodePatch {
  const record = readObject(body);
  const renames = record.name !== undefined;
  const moves = "parentId" in record;
  const places = record.position !== undefined;
  if (!renames && !moves && !places) invalid("Provide name, or parentId and position.");
  if (renames && (moves || places)) invalid("Change the name or the place, not both at once.");
  if (renames) return { kind: "rename", name: checkedFolderName(readString(record, "name")) };
  if (moves) return { kind: "move", parentId: readOptionalParentId(record), position: places ? readPosition(record) : APPEND_POSITION };
  return { kind: "reorder", position: readPosition(record) };
}

export function parseCreateDocumentInput(body: unknown): { title: string; markdown: string; metadata: KnowledgeMetadata; parentId: string | null; recoverImages?: true } {
  const record = readObject(body);
  const parentId = readOptionalParentId(record);
  const hasTitle = record.title !== undefined;
  const hasFilename = record.filename !== undefined;
  if (hasTitle === hasFilename) invalid("Provide exactly one of title or filename.");
  if (hasFilename) {
    const parsed = parseUploadedMarkdown(record);
    const recovery = isRecoveryFilename(readString(record, "filename")) && parsed.markdown.includes("![");
    return { ...parsed, parentId, ...(recovery ? { recoverImages: true } : {}) };
  }
  const markdown = readMarkdown(record);
  return { title: checkedTitle(readString(record, "title")), markdown, metadata: {}, parentId };
}

/**
 * Upload path: the same frontmatter → H1 → filename precedence folder import uses,
 * and the same frontmatter-stripped body / frontmatter-as-metadata storage
 * (spec §6.2) — matching finalize-folder-import.ts so the same .md file
 * produces the same stored content whether it arrives by import or upload.
 */
function parseUploadedMarkdown(record: Record<string, unknown>): { title: string; markdown: string; metadata: KnowledgeMetadata } {
  const filename = readString(record, "filename");
  const recovery = isRecoveryFilename(filename);
  const markdown = recovery ? readString(record, "markdown") : readMarkdown(record);
  // Recovery files include frontmatter and a title marker in addition to the saved body.
  if (recovery && markdownBytes(markdown) > MAX_MARKDOWN_BYTES * 8) invalid("Markdown is too large.");
  try {
    const hash = sourceFileHash(new TextEncoder().encode(markdown));
    const parsed = parseGenericMarkdownText({
      sourcePath: filename,
      text: markdown,
      sourceFileHash: hash,
    });
    if (recovery && markdownBytes(parsed.markdown) > MAX_MARKDOWN_BYTES) invalid("Markdown is too large.");
    const title = checkedTitle(parsed.resolvedTitle);
    // The page is named from this property, so it is one line as the title is.
    const named = parsed.metadata.title;
    const metadata = typeof named === "string" ? { ...parsed.metadata, title: oneLineTitle(named).trim() } : parsed.metadata;
    return { title, markdown: parsed.markdown, metadata };
  } catch (error) {
    if (error instanceof SourceImportError) {
      invalid(error.message);
    }
    throw error;
  }
}

/** A PATCH that names a file fills an empty document with it (`2026-12-22-import-markdown-into-new-note-design.md`). */
export function isImportDocumentBody(body: unknown): boolean {
  return !!body && typeof body === "object" && !Array.isArray(body) && (body as { filename?: unknown }).filename !== undefined;
}

export function parseImportDocumentInput(body: unknown): { title: string; markdown: string; metadata: KnowledgeMetadata; expectedCurrentRevisionId: string } {
  const record = readObject(body);
  for (const field of ["autosave", "updateMetadataTitle", "parentId"]) {
    if (record[field] !== undefined) invalid(`Leave out ${field} when importing a file.`);
  }
  const file = parseUploadedMarkdown(record);
  const expectedCurrentRevisionId = readString(record, "expectedCurrentRevisionId");
  if (record.title === undefined) return { ...file, expectedCurrentRevisionId };
  // The page has a name of its own: it stays, over the file's, and over the property that would name the page instead.
  const title = checkedTitle(readString(record, "title"));
  const metadata = file.metadata.title === undefined ? file.metadata : { ...file.metadata, title };
  return { ...file, title, metadata, expectedCurrentRevisionId };
}

export function parseUpdateDocumentInput(body: unknown): {
  autosave?: boolean;
  updateMetadataTitle?: boolean;
  title: string;
  markdown: string;
  expectedCurrentRevisionId: string;
} {
  const record = readObject(body);
  if (record.autosave !== undefined && typeof record.autosave !== "boolean") invalid("Provide autosave as a boolean.");
  if (record.updateMetadataTitle !== undefined && typeof record.updateMetadataTitle !== "boolean") invalid("Provide updateMetadataTitle as a boolean.");
  return {
    ...(record.autosave === true ? { autosave: true } : {}),
    ...(record.updateMetadataTitle === true ? { updateMetadataTitle: true } : {}),
    title: checkedTitle(readString(record, "title")),
    markdown: readMarkdown(record),
    expectedCurrentRevisionId: readString(record, "expectedCurrentRevisionId"),
  };
}

/** The page lock route's body: `{ "locked": true | false }` and nothing else (page lock design). */
export function parseLockInput(body: unknown): boolean {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new DomainError("INVALID_REQUEST", "Provide a JSON object.");
  const locked = (body as { locked?: unknown }).locked;
  if (Object.keys(body).length !== 1 || typeof locked !== "boolean") throw new DomainError("INVALID_REQUEST", "Provide locked as true or false.");
  return locked;
}
