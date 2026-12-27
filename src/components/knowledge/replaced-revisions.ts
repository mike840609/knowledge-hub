/**
 * A write does not invalidate the client router cache. This remembers only the immutable revision IDs replaced from this
 * tab, never what the documents say, so a cached page of one of them is refreshed when it is opened (`EditableDocument`).
 */
const replaced = new Set<string>();

export function rememberReplacement(previous: string, next: string) {
  if (previous === next) return;
  replaced.add(previous);
  if (replaced.size > 256) replaced.delete(replaced.values().next().value!);
}

export function wasReplaced(revisionId: string): boolean {
  return replaced.has(revisionId);
}
