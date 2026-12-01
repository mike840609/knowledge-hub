import type { SourceOwnership, SourceRole, SourceType } from "@/modules/knowledge/domain/source-policy";

export type KnowledgeSource = {
  id: string;
  name: string;
  workspaceId: string;
  sourceType: SourceType;
  ownership: SourceOwnership;
  sourceRole?: SourceRole | null;
  status: "ACTIVE" | "ARCHIVED";
  syncVersion: number;
  /** Null/undefined means no source-level settings have been applied yet. */
  excludedPaths?: string[] | null;
  createdBy: string;
  updatedBy: string;
  archivedBy: string | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};
