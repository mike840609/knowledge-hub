import type { SourceRole } from "@/modules/knowledge/domain/source-policy";
import type { KnowledgeSource } from "../domain/source";

export interface SourceRepository {
  findById(sourceId: string): Promise<KnowledgeSource | null>;
  /** Many Sources in few statements; missing ids are simply absent. */
  findByIds(sourceIds: readonly string[]): Promise<KnowledgeSource[]>;
  /** Workspace-scoped listing. ACTIVE-only unless `{ includeArchived: true }`. */
  findByWorkspaceId(workspaceId: string, options?: { includeArchived?: boolean; sourceIds?: readonly string[] }): Promise<KnowledgeSource[]>;
  findActiveByWorkspaceId(workspaceId: string): Promise<KnowledgeSource[]>;
  lockById(sourceId: string): Promise<KnowledgeSource | null>;
  insert(source: KnowledgeSource): Promise<void>;
  updateStatus(sourceId: string, status: "ACTIVE" | "ARCHIVED", actorId: string): Promise<void>;
  /** At most one Source of a Workspace holds a role; taking one from another is the caller's to do first. */
  updateRole(sourceId: string, role: SourceRole | null, actorId: string): Promise<void>;
  updateName(sourceId: string, name: string, actorId: string): Promise<void>;
  guardAndAdvanceVersion(sourceId: string, basedOnVersion: number, actorId: string, excludedPaths?: readonly string[]): Promise<number | null>;
}
