export const PERSONAL_CAPABILITIES = [
  "workspace.discover",
  "source.discover",
  "document.discover",
  "document.read",
  "document.write",
  "source.manage",
] as const;

export type WorkspaceCapability = (typeof PERSONAL_CAPABILITIES)[number];
