import type { WorkspaceMembership, WorkspaceMembershipInsert } from "../domain/workspace-membership";

export interface WorkspaceMembershipRepository {
  find(workspaceId: string, userId: string): Promise<WorkspaceMembership | null>;
  /** The memberships of exactly these pairs, in few statements; a pair that has none is simply absent. */
  findMany(pairs: readonly { workspaceId: string; userId: string }[]): Promise<WorkspaceMembership[]>;
  insert(membership: WorkspaceMembershipInsert): Promise<void>;
}
