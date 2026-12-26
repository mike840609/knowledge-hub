import { workspacePath } from "./hub-paths";

export function workspaceLandingHref(workspace: { id: string; type?: string }): string {
  return workspacePath(workspace.id, "/home");
}
