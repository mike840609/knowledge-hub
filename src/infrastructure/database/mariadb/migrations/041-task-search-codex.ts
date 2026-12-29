import type { Migration } from "./types";

/** Widen the existing projection constraint without rewriting saved artifacts. */
export const taskSearchCodexMigration: Migration = {
  version: 41,
  name: "task-search-codex",
  statements: [
    `ALTER TABLE task_result_search
      DROP CONSTRAINT ck_task_search_agent,
      ADD CONSTRAINT ck_task_search_agent CHECK (agent IN ('claude-code', 'opencode', 'codex'))`,
  ],
};
