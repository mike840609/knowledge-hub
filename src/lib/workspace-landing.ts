/** Where a workspace's name in a page header leads: My Space has a Home; a team opens on its knowledge. */
export function workspaceLandingHref(workspace: { id: string; type?: string }): string {
  return `/w/${workspace.id}/${workspace.type === "PERSONAL" ? "home" : "knowledge"}`;
}
