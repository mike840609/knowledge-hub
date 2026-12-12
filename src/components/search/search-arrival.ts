// Carry the search across a client navigation without putting private search terms in a shared URL.
let pending: { id: string; terms: readonly string[]; expires: number } | undefined;
export const MATCH_REQUEST = "kh:search-arrival";

export function requestMatch(id: string, terms: readonly string[]) {
  pending = terms.length ? { id, terms, expires: Date.now() + 30_000 } : undefined;
  if (pending) window.dispatchEvent(new Event(MATCH_REQUEST));
}

export function takeMatch(id: string) {
  if (pending?.id !== id) return;
  const match = pending;
  pending = undefined;
  if (match.expires > Date.now()) return match.terms;
}
