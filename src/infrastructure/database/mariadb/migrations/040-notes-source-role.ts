import type { Migration } from "./types";

/**
 * Marks each Workspace's default Hub Source (`2026-12-27-new-document-titles-and-places-design.md` §2),
 * which was found by its name until now. First the oldest active one named "Notes"; then, where there is
 * none, the only active Hub Source without a role: Notes, renamed. Two or more of those are left alone.
 */
export const notesSourceRoleMigration: Migration = {
  version: 40,
  name: "notes-source-role",
  statements: [
    "ALTER TABLE knowledge_sources DROP CONSTRAINT ck_sources_role",
    `ALTER TABLE knowledge_sources
  ADD CONSTRAINT ck_sources_role CHECK (source_role IS NULL OR source_role IN ('AGENT_DOCUMENTS', 'NOTES'))`,
    `UPDATE knowledge_sources s
JOIN (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY workspace_id ORDER BY created_at, id) AS place
  FROM knowledge_sources
  WHERE source_type = 'HUB' AND status = 'ACTIVE' AND source_role IS NULL AND name = 'Notes'
) named ON named.id = s.id AND named.place = 1
SET s.source_role = 'NOTES'`,
    `UPDATE knowledge_sources s
JOIN (
  SELECT workspace_id, MIN(id) AS id
  FROM knowledge_sources
  WHERE source_type = 'HUB' AND status = 'ACTIVE' AND (source_role IS NULL OR source_role = 'NOTES')
  GROUP BY workspace_id
  HAVING COUNT(*) = 1
) only_one ON only_one.id = s.id
SET s.source_role = 'NOTES'
WHERE s.source_role IS NULL`,
  ],
};
