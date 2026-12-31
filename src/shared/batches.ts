/** Splits items into runs of at most `maxItems` whose sizes add up to at most `maxSize`. An item larger than that goes alone. */
export function batchesOf<T>(items: readonly T[], maxItems: number, sizeOf: (item: T) => number, maxSize: number): T[][] {
  const batches: T[][] = [];
  let current: T[] = [];
  let total = 0;
  for (const item of items) {
    const size = sizeOf(item);
    if (current.length > 0 && (current.length >= maxItems || total + size > maxSize)) {
      batches.push(current);
      current = [];
      total = 0;
    }
    current.push(item);
    total += size;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}
