import type { Migration } from "./types";

// The nil UUID is not a valid Hub user id. Reserve it for shared history that
// needs an actor after the account is gone. No actor or account is created on upgrade.
const nil = "00000000-0000-0000-0000-000000000000";

export const accountDeletionMigration: Migration = {
  version: 43,
  name: "account-deletion",
  beforeApply: async connection => {
    const rows = await connection.query<unknown[]>("SELECT id FROM users WHERE id = ? OR emp_id = ? LIMIT 1", [nil, nil]);
    if (rows.length) throw new Error("Migration 043 requires the nil UUID to be unused as a user or employee id.");
  },
  statements: [
    `ALTER TABLE users ADD CONSTRAINT ck_users_history_actor CHECK (
       (id <> '${nil}' AND emp_id <> '${nil}') OR
       (id = '${nil}' AND emp_id = '${nil}' AND name = 'Deleted account' AND org_code = '-' AND account IS NULL AND name_en IS NULL)
     )`,
    `ALTER TABLE external_identity_links ADD CONSTRAINT ck_links_live_user CHECK (hub_user_id <> '${nil}')`,
    `ALTER TABLE workspaces ADD CONSTRAINT ck_workspaces_live_owner CHECK (personal_owner_user_id <> '${nil}')`,
    `ALTER TABLE workspace_memberships ADD CONSTRAINT ck_memberships_live_user CHECK (user_id <> '${nil}')`,
  ],
};
