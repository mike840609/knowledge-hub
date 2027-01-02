/**
 * Phase 4 spec §6.1 / §6.4: query parsing, LIKE escaping and snippet
 * highlighting are pure functions and never touch the database.
 */
export const SEARCH_MAX_QUERY_LENGTH = 200;
export const SEARCH_MAX_TERMS = 5;
export const SEARCH_MAX_TERM_LENGTH = 64;

/** Above every partial-title rank. Keep the database's own case, width and accent comparison. */
export const exactTitleRank = (terms: readonly string[]): number => terms.length + 5;

export type ParsedSearchQuery = { terms: string[]; tooLong: boolean };

/**
 * One term: words between quotation marks, straight or curly, that stand on their own; else what is between blanks.
 * A mark that opens no such phrase (`5" pipe`, `name="a b"`) is part of what was typed.
 */
const TERM = /(?<!\S)(?:"([^"]*[^"\s][^"]*)"|“([^“”]*[^“”\s][^“”]*)”)(?!\S)|\S+/g;

/** The terms as typed, without the marks around a phrase; any blanks inside one read as a space. */
const pieces = (raw: string) => Array.from(raw.matchAll(TERM), ([piece, quoted, curly]) => (quoted ?? curly ?? piece).trim().replace(/\s+/g, " "));

/** What a title is compared with as a whole. */
export const searchPhrase = (raw: string): string => pieces(raw).join(" ");

/** Terms are ANDed by the caller; JavaScript's `\s` already covers U+3000. */
export function parseSearchQuery(raw: string): ParsedSearchQuery {
  if (raw.length > SEARCH_MAX_QUERY_LENGTH) return { terms: [], tooLong: true };
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const piece of pieces(raw)) {
    const term = piece.slice(0, SEARCH_MAX_TERM_LENGTH);
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    terms.push(term);
    if (terms.length === SEARCH_MAX_TERMS) break;
  }
  return { terms, tooLong: false };
}

/**
 * `!` is the SQL ESCAPE character (spec §6.1), so a literal `!` must be
 * escaped too. A single pass over the character class keeps that ordering
 * correct — escaping `%`/`_` first would double-escape the markers.
 */
export function toLikePattern(term: string): string {
  return `%${term.replace(/[!%_]/g, (character) => `!${character}`)}%`;
}

const escaped = (text: string) => text.replace(/[^\p{L}\p{N}\s]/gu, (sign) => (sign.codePointAt(0)! < 128 ? `\\${sign}` : sign));

// The blanks written as themselves: JavaScript and MariaDB name them in different ways.
const BLANK = "[ \\t\u00a0\u3000]";

/**
 * A phrase as a pattern for the source it may stand in otherwise than on the page: blanks between its words, or one line
 * break and the indent after it. Not an empty line, which the page shows as another paragraph.
 */
export function toPhrasePattern(phrase: string): string {
  return phrase.split(" ").map(escaped).join(`(?:${BLANK}+|${BLANK}*\\r?\\n${BLANK}*)`);
}

export type SnippetSegment = { text: string; match: boolean };

/**
 * Case-insensitive highlight. Full-width forms are deliberately NOT folded
 * here: MariaDB's utf8mb4_unicode_ci matches them, JavaScript does not, so a
 * full-width hit can stay unmarked (spec §6.4 known limitation).
 */
export function highlightSnippet(snippet: string, terms: readonly string[]): SnippetSegment[] {
  // The longest first: where two begin at one place, that one is marked.
  const patterns = terms.filter((term) => term.length > 0).sort((a, b) => b.length - a.length).map(toPhrasePattern);
  if (patterns.length === 0) return [{ text: snippet, match: false }];
  const segments: SnippetSegment[] = [];
  let index = 0;
  for (const { 0: text, index: at } of snippet.matchAll(new RegExp(patterns.join("|"), "gi"))) {
    segments.push({ text: snippet.slice(index, at), match: false }, { text, match: true });
    index = at + text.length;
  }
  segments.push({ text: snippet.slice(index), match: false });
  return segments.filter((segment) => segment.text.length > 0);
}
