import type { Migration } from "./types";

/**
 * Marks at most one Source per Workspace as the Agent Documents Source. NULLs repeat
 * under a unique key, so no existing Source collides.
 */
export const agentDocumentsSourceRoleMigration: Migration = {
  version: 37,
  name: "agent-documents-source-role",
  statements: [
    `ALTER TABLE knowledge_sources
  ADD COLUMN source_role VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER ownership,
  ADD CONSTRAINT ck_sources_role CHECK (source_role IS NULL OR source_role = 'AGENT_DOCUMENTS'),
  ADD UNIQUE KEY uq_sources_workspace_role (workspace_id, source_role)`,
  ],
};
