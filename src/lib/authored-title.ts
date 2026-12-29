import { fromMarkdown } from "mdast-util-from-markdown";
import { headingLabel } from "@/shared/markdown/bound-link-labels";
import { markdownOpensWithHeading } from "@/lib/markdown-title";
import { oneLineTitle } from "@/lib/one-line-title";

export type AuthoredTitleSource = "METADATA" | "H1" | "TYPED";
export type AuthoredTitle = { title: string; source: AuthoredTitleSource };

/** What a page nobody has named is stored as. The title field shows it as its placeholder, never as text. */
export const UNTITLED = "Untitled";

/**
 * The title a document written in the Hub is saved under (`2026-12-27-new-document-titles-and-places-design.md` §4).
 * Metadata first, so a revision never disagrees with the frontmatter title it carries; then what somebody typed
 * into the title field; then, while nobody has, the H1 the document opens with. A typed title that says the same
 * as the H1 is the H1: the reader shows it once.
 */
export function resolveAuthoredTitle(input: { metadataTitle: unknown; markdown: string; typedTitle: string }): AuthoredTitle {
  const metadataTitle = metadataTitleOf(input.metadataTitle);
  if (metadataTitle) return { title: metadataTitle, source: "METADATA" };
  const typed = input.typedTitle.trim();
  const heading = openingHeadingText(input.markdown);
  if (heading && (!typed || sameTitle(typed, heading))) return { title: heading, source: "H1" };
  return { title: typed, source: "TYPED" };
}

/** What the title field holds for a stored title: nothing when nobody typed it, so its H1 goes on naming the page. */
export function titleFieldValue({ title, markdown, metadataTitle }: { title: string; markdown: string; metadataTitle: unknown }): string {
  const value = oneLineTitle(title).trim();
  if (metadataTitleOf(metadataTitle)) return value;
  return value === UNTITLED || contentOwnsTitle({ title, markdown, metadataTitle }) ? "" : value;
}

/**
 * Whether the text shows the title itself, so a reader draws none above it: its opening H1 is the title, or the page
 * is named by its frontmatter. Any other title is drawn above the H1, or a reader would never learn it.
 */
export function contentOwnsTitle({ title, markdown, metadataTitle }: { title: string; markdown: string; metadataTitle?: unknown }): boolean {
  if (!markdownOpensWithHeading(markdown)) return false;
  if (metadataTitleOf(metadataTitle)) return true;
  const heading = openingHeadingText(markdown);
  // A reference link in the H1 (`# [Guide][1]`) is read with its definition, as folder import reads it.
  return sameTitle(heading, title) || (heading.includes("[") && sameTitle(headingIn(markdown), title));
}

function metadataTitleOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function sameTitle(a: string, b: string): boolean {
  const plain = (value: string) => value.replace(/\s+/g, " ").trim();
  return plain(a) === plain(b);
}

/**
 * "Opens with" is the reader's test (`markdownOpensWithHeading`), so the editor
 * names the document by the heading the reader shows as its title. The text is
 * read the way folder import reads an H1, so one file yields one title.
 */
function openingHeadingText(markdown: string): string {
  if (!markdownOpensWithHeading(markdown)) return "";
  // The opener test guarantees the first # follows only a BOM and blank
  // lines. Stop at its line ending without splitting the body on every edit.
  const start = markdown.indexOf("#");
  const end = markdown.indexOf("\n", start);
  return headingIn(end < 0 ? markdown.slice(start) : markdown.slice(start, markdown[end - 1] === "\r" ? end - 1 : end));
}

function headingIn(markdown: string): string {
  const first = fromMarkdown(markdown).children[0];
  if (first?.type !== "heading" || first.depth !== 1) return "";
  return headingLabel(first).trim();
}

/**
 * The title field after the text changed. Deleting the opening H1 reveals the field, holding the title the H1 was
 * giving. Nobody typed that one (`carried`), so a new H1 takes over from it again.
 */
export function moveTitle(before: { title: string; markdown: string }, markdown: string, carried: string | null): { title: string; carried: string | null } {
  if (!before.title.trim()) {
    const lost = openingHeadingText(before.markdown);
    if (lost && !openingHeadingText(markdown)) return { title: lost, carried: lost };
  } else if (before.title === carried) {
    return openingHeadingText(markdown) ? { title: "", carried: null } : { title: carried, carried };
  }
  return { title: before.title, carried: null };
}
