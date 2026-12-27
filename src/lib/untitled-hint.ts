import { plainSearchSnippet } from "@/lib/search-snippet";

/** How much of a body the lists' queries read for an untitled document: its first line, with room for markup. */
export const UNTITLED_TEXT_LENGTH = 400;
const HINT_LENGTH = 60;

/** What tells one "Untitled" row from another: the first words of its text, or, without any, when it was edited. */
export type UntitledDocument = { hint: string; editedAt: string };

/** The first line of a document that says something, as plain text. */
export function untitledHint(markdown: string): string {
  // The snippet drops an opening H1, which is the page's name elsewhere; here every line may be the one to show.
  for (const line of markdown.replace(/<!--[\s\S]*?(?:-->|$)/g, "").split(/\r?\n/)) {
    const text = plainSearchSnippet(line.replace(/^\s{0,3}#{1,6}\s+/, ""));
    if (!text) continue;
    const characters = [...text];
    return characters.length <= HINT_LENGTH ? text : `${characters.slice(0, HINT_LENGTH).join("").trimEnd()}…`;
  }
  return "";
}
