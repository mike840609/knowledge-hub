import { vi } from "vitest";

/** A repository's reads by id, one and many, over rows the test may still change. Each read is a spy. */
export function rowsById<Row>(find: (id: string) => Row | null | undefined) {
  return {
    findById: vi.fn(async (id: string) => find(id) ?? null),
    findByIds: vi.fn(async (ids: readonly string[]) => ids.flatMap(id => find(id) ?? [])),
  };
}
