import type { LinkTargetView } from "@/modules/knowledge/application/knowledge-link-service";
import { documentWikiTarget, normalizeLinkKey } from "@/modules/knowledge/domain/link-resolution";
import { isWritableAsWikiLink } from "@/modules/knowledge/domain/wiki-link-title";

/**
 * What the `[[` list offers and how it is put in order (daily-driver spec §6.1). Pure: the editor
 * plugin asks it two questions — is the caret in the middle of writing a link (`findWikiLinkTrigger`),
 * and which documents fit what was typed (`rankSuggestions`) — and does the editing itself.
 */

/** A query longer than this is a paragraph that happens to follow a `[[`, not a name someone is looking for. */
export const MAX_QUERY_LENGTH = 100;

/** How many suggestions the list shows. */
export const SUGGESTION_LIMIT = 8;

export type WikiLinkTrigger = {
  /** Where the `[[` starts, as an offset into the text given. */
  from: number;
  /** What was typed after it. */
  query: string;
};

/**
 * What opens the list, and what no query after it holds: `[[`, and the full-width brackets a Chinese keyboard types on
 * the same keys (operation gaps design, part 4). Those open the list only. A pick writes a wikilink over them; left
 * alone they stay the quotation marks or brackets they also are. In this order, since a title typed after `[[` may hold
 * the others.
 */
const OPENERS = [["[[", /[\]\[|#\n\r]/], ["【【", /[】【|#\n\r]/], ["「「", /[」「|#\n\r]/]] as const;

/**
 * The link being written at the end of `textBefore` (the text of the caret's block, up to the caret),
 * or `null` when there is none: an opener and then a query with none of its brackets, `|`, `#` or line break in it.
 *
 * `|` and `#` end it because they say the name is chosen and what follows is an alias or a heading,
 * which no document list can complete. A backslash before the brackets is an escape, and a `!` is
 * an embed — neither is a link (`findWikiLinks`), so neither offers to complete one.
 */
export function findWikiLinkTrigger(textBefore: string): WikiLinkTrigger | null {
  for (const [mark, ends] of OPENERS) {
    const open = textBefore.lastIndexOf(mark);
    if (open === -1) continue;
    const before = textBefore[open - 1];
    if (before === "\\" || before === "!") continue;
    const query = textBefore.slice(open + 2);
    if (query.length <= MAX_QUERY_LENGTH && !ends.test(query)) return { from: open, query };
  }
  return null;
}

const KEYS = new WeakMap<LinkTargetView, { match: string; resolves: string }>();

/**
 * How a title is compared with what was typed. The resolver's own `normalizeLinkKey`, after a
 * compatibility fold so that full-width letters and digits, which a Chinese input method produces
 * without anyone asking, find the ordinary ones. That is looser than resolution — `[[Ｋube]]` does
 * not resolve to `Kube` — and safe, because a suggestion writes its own title, never what was typed.
 */
function matchKey(value: string): string {
  return normalizeLinkKey(value.normalize("NFKC"));
}

/** Both keys of a target, worked out once: the list is the same array between one keystroke and the next. */
function keysOf(target: LinkTargetView): { match: string; resolves: string } {
  let keys = KEYS.get(target);
  if (keys === undefined) {
    keys = { match: matchKey(target.title), resolves: normalizeLinkKey(target.title) };
    KEYS.set(target, keys);
  }
  return keys;
}

export type Suggestion = {
  target: LinkTargetView;
  /** The link as it is written into the document. */
  link: string;
  /** How many other documents in the list, the one being written included, have a title the resolver takes for the same. */
  sameTitle: number;
};

export type SuggestionOptions = {
  /** How many suggestions at most; `SUGGESTION_LIMIT` unless said. */
  limit?: number;
  /** The document being written: never offered, but the resolver sees it, under its listed title. */
  exclude?: string;
  /** The title the document being written saves with, which the list may not hold yet (a draft, a rename). */
  writtenTitle?: string;
  /** Title keys two or more documents of the Workspace have (`LinkTargetsView.sharedTitles`), the ones a cut list leaves out included. */
  sharedTitles?: ReadonlySet<string>;
};

/** Newest edit first; the key and the id only so that the same list always comes out in the same order. */
function byRecency(left: LinkTargetView, right: LinkTargetView): number {
  if (left.editedAt !== right.editedAt) return left.editedAt < right.editedAt ? 1 : -1;
  const leftKey = keysOf(left).match;
  const rightKey = keysOf(right).match;
  if (leftKey !== rightKey) return leftKey < rightKey ? -1 : 1;
  return left.documentId < right.documentId ? -1 : left.documentId > right.documentId ? 1 : 0;
}

/**
 * The documents that fit `query`, best first: a title that is the query, then one that starts with
 * it, then one that contains it; within each, the most recently edited. An empty query is every
 * document, newest first. A document whose title cannot be written as a link is not offered
 * (`isWritableAsWikiLink`), so what is picked is what the link resolves to.
 *
 * A pick writes `[[Title]]` when that resolves to it, and `[[kh:doc:<id>|Title]]` when it might not: another
 * document has the title — in the list, in the Workspace, or the one being written (same-title page picks spec).
 */
export function rankSuggestions(targets: readonly LinkTargetView[], query: string, options: SuggestionOptions = {}): Suggestion[] {
  const { limit = SUGGESTION_LIMIT, exclude, writtenTitle, sharedTitles } = options;
  const wanted = matchKey(query);
  const tiers: LinkTargetView[][] = [[], [], []];
  const titles = new Map<string, number>();
  // The document being written counts once under each title it has or is about to have.
  const own = new Set<string>();
  if (writtenTitle !== undefined && writtenTitle.trim() !== "") own.add(normalizeLinkKey(writtenTitle));
  for (const target of targets) {
    const { match: key, resolves } = keysOf(target);
    if (target.documentId === exclude) {
      own.add(resolves);
      continue;
    }
    titles.set(resolves, (titles.get(resolves) ?? 0) + 1);
    if (wanted === "") tiers[2].push(target);
    else if (key === wanted) tiers[0].push(target);
    else if (key.startsWith(wanted)) tiers[1].push(target);
    else if (key.includes(wanted)) tiers[2].push(target);
  }
  for (const key of own) titles.set(key, (titles.get(key) ?? 0) + 1);
  const suggestions: Suggestion[] = [];
  for (const tier of tiers) {
    tier.sort(byRecency);
    for (const target of tier) {
      if (suggestions.length >= limit) return suggestions;
      if (!isWritableAsWikiLink(target.title)) continue;
      const title = target.title.trim();
      const { resolves } = keysOf(target);
      const sameTitle = (titles.get(resolves) ?? 1) - 1;
      const bound = sameTitle > 0 || sharedTitles?.has(resolves) === true;
      suggestions.push({ target, link: bound ? `[[${documentWikiTarget(target.documentId)}|${title}]]` : `[[${title}]]`, sameTitle });
    }
  }
  return suggestions;
}

/**
 * The title the `[[` list offers to create a page with, or null. Only when the list is whole (a cut list may hold the
 * very page the query names, and a second one with the same title would be a duplicate), the query can be written as a
 * link, and no document, nor a page made a moment ago that the list does not hold yet, already answers to it, as the list matches titles and as the resolver does.
 */
export function createOffer(targets: readonly LinkTargetView[], truncated: boolean, query: string, made: ReadonlySet<string> = new Set()): string | null {
  const title = query.trim();
  if (truncated || title === "" || !isWritableAsWikiLink(title)) return null;
  const wanted = matchKey(title);
  const resolves = normalizeLinkKey(title);
  // A page this editor just made may not be in the list yet: it is not offered a second time.
  if (made.has(resolves) || made.has(wanted)) return null;
  return targets.some((target) => { const keys = keysOf(target); return keys.match === wanted || keys.resolves === resolves; }) ? null : title;
}
