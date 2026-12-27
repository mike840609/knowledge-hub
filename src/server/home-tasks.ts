import type { HomeTask } from "@/components/knowledge/personal-home";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import type { TaskResultReadService } from "@/modules/task-knowledge/application/read-task-results";

const HOME_TASKS = 3;

/** The latest task results for Home, most recently completed first. `null` when they could not be read: that never blocks Home. */
export async function latestHomeTasks(tasks: Pick<TaskResultReadService, "list">, caller: CallerContext, workspaceId: string): Promise<HomeTask[] | null> {
  try {
    const { items } = await tasks.list(caller, workspaceId, { lifecycle: "ACTIVE", limit: HOME_TASKS });
    return items.map(({ taskResultId, title, agent, completedAt }) => ({ taskResultId, title, agent, completedAt }));
  } catch {
    return null;
  }
}
