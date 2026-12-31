import { collectHeadings, mayHaveHeadings, type HeadingRecord } from "./outline";
import { parseMarkdown } from "./parse";

export type HeadingAlias = [previous: string, current: string];
const MAX_ALIASES = 200;
const isSlug = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 512 && /^[\p{L}\p{M}\p{N}\p{Pc}-]+$/u.test(value);

// Imported metadata can contain anything. An unrelated field must survive a save.
export function readHeadingAliases(value: unknown): HeadingAlias[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_ALIASES) return;
  if (value.every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(isSlug))) return value;
}

/**
 * A page's metadata with the aliases of its headings carried from `before` to `after`, for every writer that changes the
 * text of a stored page. `aliases` is what a page on screen takes over, or `undefined` when nothing is to be said.
 */
export function carryHeadingAliases(
  metadata: Readonly<Record<string, unknown>>,
  before: string,
  after: string,
  update: (before: string, after: string, aliases: HeadingAlias[]) => HeadingAlias[] = updateHeadingAliases,
): { metadata: Record<string, unknown>; aliases: HeadingAlias[] | undefined; changed: boolean } {
  const next = { ...metadata };
  const prior = readHeadingAliases(next.khHeadingAliasesV1);
  // Something else is stored under the name: it is left alone.
  if (!prior && next.khHeadingAliasesV1 !== undefined) return { metadata: next, aliases: undefined, changed: false };
  const aliases = update(before, after, prior ?? []);
  if (aliases.length) next.khHeadingAliasesV1 = aliases;
  else if (prior?.length) delete next.khHeadingAliasesV1;
  return { metadata: next, aliases, changed: aliases.length > 0 || !!prior?.length };
}

export type AliasHeading = Pick<HeadingRecord, "slug" | "text" | "depth">;

export function parseAliasHeadings(markdown: string, parse = parseMarkdown): AliasHeading[] {
  return mayHaveHeadings(markdown) ? collectHeadings(parse(markdown)) : [];
}

/**
 * Anchor unchanged headings first. Within each gap, pair replacements only
 * when the number and depth of headings agree. Never redirect a live slug
 * (including duplicate suffixes), or infer a rename from a move.
 */
export function updateHeadingAliases(
  before: string,
  after: string,
  aliases: HeadingAlias[],
  headings: (markdown: string) => AliasHeading[] = parseAliasHeadings,
): HeadingAlias[] {
  if (before === after || !before) return aliases;
  if (!aliases.length && !mayHaveHeadings(before)) return [];
  const old = headings(before);
  if (!old.length) return [];
  const next = headings(after);
  const oldSlugs = new Set(old.map(h => h.slug));
  const positions = new Map(next.map((h, index) => [h.slug, index]));
  const renamed = new Map<string, string>();
  let start = 0;
  let offset = 0;
  for (let i = 0; i <= old.length; i++) {
    const end = i === old.length ? next.length : positions.get(old[i].slug);
    if (end === undefined) continue;
    if (i > start && i - start === end - offset) {
      const gap = next.slice(offset, end);
      if (gap.every((h, j) => !oldSlugs.has(h.slug) && h.depth === old[start + j].depth)) {
        gap.forEach((h, j) => renamed.set(old[start + j].slug, h.slug));
      }
    }
    start = i + 1;
    offset = end + 1;
  }

  // Renaming the first of two equal headings can renumber the unchanged
  // second one. Its former suffixed slug is safe to redirect if now vacant.
  if (old.length === next.length) {
    old.forEach((h, i) => {
      if (!positions.has(h.slug) && h.text === next[i].text && h.depth === next[i].depth) {
        renamed.set(h.slug, next[i].slug);
      }
    });
  }
  const result = new Map<string, string>();
  for (const [from, to] of aliases) {
    const current = renamed.get(to) ?? to;
    if (!positions.has(from) && positions.has(current) && isSlug(current)) result.set(from, current);
  }
  for (const [from, to] of renamed) {
    if (isSlug(from) && isSlug(to)) result.set(from, to);
  }
  return [...result].slice(-MAX_ALIASES);
}
