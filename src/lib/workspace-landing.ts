import { workspacePath } from "./hub-paths";

/** Where a workspace's name in a page header leads: My Space has a Home; a team opens on its knowledge. */
export function workspaceLandingHref(workspace: { id: string; type?: string }): string {
  return workspace.type === "PERSONAL" ? workspacePath(workspace.id, "/home") : `/w/${workspace.id}/knowledge`;
}
