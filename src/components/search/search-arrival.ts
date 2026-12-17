// Carry the search across a client navigation without putting private search terms in a shared URL.
export type SearchHitAnchor = { text: string; offset: number; occurrence?: number };
let pending: { id: string; terms: readonly string[]; hit?: SearchHitAnchor; expires: number } | undefined;
export const MATCH_REQUEST = "kh:search-arrival";

export function requestMatch(id: string, terms: readonly string[], hit?: SearchHitAnchor) {
  pending = terms.length ? { id, terms, hit, expires: Date.now() + 30_000 } : undefined;
  if (pending) window.dispatchEvent(new Event(MATCH_REQUEST));
}

export function hasMatch(id: string) {
  return pending?.id === id && pending.expires > Date.now();
}

export function takeMatch(id: string) {
  if (pending?.id !== id) return;
  const match = pending;
  pending = undefined;
  if (match.expires > Date.now()) return match;
}

// A preview may cover only part of the note. Find the chosen text again rather
// than carrying a node or a global range index across unrelated DOM trees.
export function arrivalRanges(ranges: Range[], hit?: SearchHitAnchor) {
  if (!hit) return ranges;
  let remaining = hit.occurrence ?? 0;
  const index = ranges.findIndex(range => range.startOffset === hit.offset &&
    range.startContainer.textContent === hit.text && remaining-- === 0);
  if (index <= 0) return ranges;
  return [ranges[index], ...ranges.slice(0, index), ...ranges.slice(index + 1)];
}
