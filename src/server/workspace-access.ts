import type { CallerContext } from "@/modules/identity/domain/caller-context";
import type { Workspace } from "@/modules/workspaces/domain/workspace";
import type { WorkspaceCapability } from "@/modules/workspaces/domain/workspace-capability";
import type { WorkspaceUnitOfWork } from "@/modules/workspaces/ports/unit-of-work";
import { type WorkspaceView, WorkspaceQueryService } from "@/modules/workspaces/application/workspace-query-service";
import { evaluateWorkspaceCapabilities } from "@/modules/workspaces/application/workspace-authorization";
import { WorkspaceNotFoundError } from "@/modules/workspaces/domain/errors";

export type WorkspaceActions = {
  canImport: boolean;
  canInspectSources: boolean;
  canSearch: boolean;
  canWrite: boolean;
};

export type WorkspaceNavigationItem = WorkspaceView;
export type WorkspaceNavigationModel = { items: readonly WorkspaceNavigationItem[] };
export type WorkspaceAccessView = {
  workspace: WorkspaceNavigationItem;
  isPersonalOwner: boolean;
  effectiveCapabilities: readonly WorkspaceCapability[];
  actions: WorkspaceActions;
};

export function deriveWorkspaceActions(workspace: Workspace, capabilities: ReadonlySet<WorkspaceCapability>): WorkspaceActions {
  const active = workspace.lifecycleState !== "ARCHIVED";
  const has = (capability: WorkspaceCapability) => capabilities.has(capability);
  return {
    canInspectSources: has("source.manage"), canImport: active && has("source.manage"),
    canSearch: has("document.read"),
    canWrite: active && has("document.write"),
  };
}

export class WorkspaceAccessService {
  constructor(private readonly unitOfWork: WorkspaceUnitOfWork) {}

  async navigation(caller: CallerContext): Promise<WorkspaceNavigationModel> {
    return { items: await new WorkspaceQueryService(this.unitOfWork).listWorkspaces(caller) };
  }

  async workspaceState(caller: CallerContext, workspaceId: string): Promise<WorkspaceAccessView> {
    return this.unitOfWork.read(async repositories => {
      const capabilities = await evaluateWorkspaceCapabilities(repositories, caller, workspaceId);
      if (!capabilities.has("workspace.discover")) throw new WorkspaceNotFoundError();
      const workspace = await repositories.workspaces.findById(workspaceId);
      if (!workspace) throw new WorkspaceNotFoundError();
      return {
        workspace: { id: workspace.id, name: workspace.name, type: "PERSONAL", lifecycleState: workspace.lifecycleState ?? "ACTIVE" },
        isPersonalOwner: true,
        effectiveCapabilities: [...capabilities],
        actions: deriveWorkspaceActions(workspace, capabilities),
      };
    });
  }
}
