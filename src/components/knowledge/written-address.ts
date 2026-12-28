/**
 * A web address written out as a link's own text, rather than a label on one. In a table a word is kept whole and
 * decides its column's width; an address is no word, and kept whole one of them would make the table as wide as itself.
 * So it carries this class, in the reader (`markdown-base.tsx`) and in the editor (`editor/reader-hints.ts`) alike, and
 * may break anywhere (`globals.css`).
 */
export const WRITTEN_ADDRESS_CLASS = "kh-written-address";

export const isWrittenAddress = (text: unknown): boolean => typeof text === "string" && /^(?:https?:\/\/|www\.)\S+$/i.test(text);
