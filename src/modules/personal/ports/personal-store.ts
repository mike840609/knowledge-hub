export type PersonalItem = { key: string; value: Record<string, unknown> | null; version: number; updatedAt: string };
export interface PersonalStore {
  get(userId: string, workspaceId: string, key: string): Promise<PersonalItem | null>;
  /** Include cleared keys. A deleted preference retains its version for the next write. */
  getMany(userId: string, workspaceId: string, keys: readonly string[]): Promise<PersonalItem[]>;
  /** Non-preference items with a value. */
  list(userId: string, workspaceId: string): Promise<PersonalItem[]>;
  listFavorites(userId: string, workspaceId: string): Promise<PersonalItem[]>;
  put(userId: string, workspaceId: string, key: string, value: Record<string, unknown> | null, expected: number): Promise<boolean>;
}
