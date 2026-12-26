import type { WorkspaceMembership, WorkspaceMembershipInsert } from "../domain/workspace-membership";

export interface WorkspaceMembershipRepository {
  find(workspaceId: string, userId: string): Promise<WorkspaceMembership | null>;
  insert(membership: WorkspaceMembershipInsert): Promise<void>;
}
