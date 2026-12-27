export const SOURCE_TYPES = ["FOLDER_SYNC", "FILE_UPLOAD", "HUB"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

export const SOURCE_OWNERSHIPS = ["SOURCE_MANAGED", "HUB_MANAGED"] as const;
export type SourceOwnership = (typeof SOURCE_OWNERSHIPS)[number];

export const SOURCE_ROLES = ["AGENT_DOCUMENTS", "NOTES"] as const;
export type SourceRole = (typeof SOURCE_ROLES)[number];

export type SourcePolicy = {
  id: string;
  workspaceId: string;
  name: string;
  sourceType: SourceType;
  ownership: SourceOwnership;
  sourceRole?: SourceRole | null;
  status: "ACTIVE" | "ARCHIVED";
  syncVersion: number;
};

export function isHubManaged(policy: SourcePolicy): boolean {
  return policy.ownership === "HUB_MANAGED";
}

export function isFolderSyncable(policy: SourcePolicy): boolean {
  return policy.status === "ACTIVE" && policy.sourceType === "FOLDER_SYNC" && policy.ownership === "SOURCE_MANAGED";
}
