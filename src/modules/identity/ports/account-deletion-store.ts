/** The signed-in identity or a separately verified maintenance target. */
export type AccountDeletionTarget = {
  userId: string;
  empId: string;
  workspaceId: string | null;
  authority: "google" | "operator";
};

/** Only the identifiers needed to forget this account's local folder handles. */
export type DeletedAccount = { sourceIds: string[]; snapshotIds: string[] };

export interface AccountDeletionStore {
  /** Lock, verify and erase the target in a single transaction. */
  erase(target: AccountDeletionTarget): Promise<DeletedAccount>;
}
