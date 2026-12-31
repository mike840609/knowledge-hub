import type { SourcePolicy } from "../domain/source-policy";

export interface SourcePolicyPort {
  findById(sourceId: string): Promise<SourcePolicy | null>;
  /** Many Sources in few statements; missing ids are simply absent. */
  findByIds(sourceIds: readonly string[]): Promise<SourcePolicy[]>;
  lockById(sourceId: string): Promise<SourcePolicy | null>;
  listByWorkspaceId(workspaceId: string, options?: { includeArchived?: boolean; sourceIds?: readonly string[] }): Promise<SourcePolicy[]>;
}
