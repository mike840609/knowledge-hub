import { readAsCaller, syncCallerIdentity } from "@/modules/identity/application/sync-caller-identity";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import type { WorkspaceAccessPolicy } from "../ports/workspace-access-policy";
import type { WorkspaceRepository } from "../ports/workspace-repository";
import type { WorkspaceMembershipRepository } from "../ports/workspace-membership-repository";
import type { WorkspaceUnitOfWork } from "../ports/unit-of-work";
import type { WorkspaceCapability } from "../domain/workspace-capability";
import { WorkspaceAccessDeniedError, WorkspaceNotFoundError } from "../domain/errors";
import { evaluatePersonalCapabilities, evaluateWorkspaceCapabilities, requireWorkspaceRead } from "./workspace-authorization";

export type WorkspaceView = {
  id: string;
  name: string;
  type: "PERSONAL";
  lifecycleState: "ACTIVE" | "ARCHIVED";
};

export class WorkspaceQueryService {
  constructor(private readonly unitOfWork: WorkspaceUnitOfWork) {}

  async listWorkspaces(caller: CallerContext): Promise<WorkspaceView[]> {
    return readAsCaller(this.unitOfWork, caller, async (repositories) => {
      await syncCallerIdentity(repositories.users, caller);
      const workspace = await repositories.workspaces.findPersonalByOwnerUserId(caller.identity.id);
      if (!workspace) return [];
      const capabilities = await evaluatePersonalCapabilities(repositories.workspaceMemberships, caller, workspace);
      if (!capabilities.has("workspace.discover")) return [];
      return [{ id: workspace.id, name: workspace.name, type: "PERSONAL" as const, lifecycleState: workspace.lifecycleState ?? "ACTIVE" }];
    });
  }
}

export class WorkspaceMembershipPolicy implements WorkspaceAccessPolicy {
  constructor(
    private readonly memberships: WorkspaceMembershipRepository,
    private readonly workspaces: WorkspaceRepository,
  ) {}

  async evaluateCapabilities(caller: CallerContext, workspaceId: string): Promise<Set<WorkspaceCapability>> {
    return evaluateWorkspaceCapabilities(
      { workspaceMemberships: this.memberships, workspaces: this.workspaces }, caller, workspaceId,
    );
  }

  async requireMembership(caller: CallerContext, workspaceId: string): Promise<void> {
    const capabilities = await this.evaluateCapabilities(caller, workspaceId);
    if (!capabilities.has("workspace.discover")) throw new WorkspaceAccessDeniedError();
  }

  async requireWorkspaceRead(caller: CallerContext, workspaceId: string): Promise<void> {
    const capabilities = await this.evaluateCapabilities(caller, workspaceId);
    if (!capabilities.has("workspace.discover")) throw new WorkspaceNotFoundError();
    requireWorkspaceRead(capabilities);
  }
}
