import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbAccountDeletionStore } from "@/infrastructure/database/mariadb/repositories/account-deletion";
import { DomainError } from "@/shared/domain/errors";
import { isUuid } from "@/shared/ids/uuid";

const help = `delete-account --database <configured name> --user-id <Hub UUID> [--apply]

Previews one Hub account. To permanently erase it, disable provisioning and stop the app first.
--apply requires a terminal and an exact typed confirmation. See docs/account-deletion.md.`;

class OperatorError extends Error {}
type IO = { log: (message: string) => void; ask?: (prompt: string) => Promise<string> };

function parseArgs(args: string[]) {
  const [dbFlag, database, idFlag, id, action] = args;
  if (dbFlag !== "--database" || !database || !/^[A-Za-z0-9_.-]+$/.test(database) ||
      idFlag !== "--user-id" || !id || !isUuid(id) || args.length > 5 || (action !== undefined && action !== "--apply")) {
    throw new OperatorError(help);
  }
  return { database, userId: id.toLowerCase(), apply: action === "--apply" };
}

/** Run offline, with a separate preview before the transaction rechecks the exact identity. */
export async function runAccountDeletion(pool: Pool, args: string[], io: IO) {
  const { database, userId, apply } = parseArgs(args);
  const [current] = await pool.query<{ name: string }[]>("SELECT DATABASE() AS name");
  if (database !== current?.name) throw new OperatorError("The connected database does not match --database.");
  const [user] = await pool.query<{ emp_id: string; name: string; workspace_id: string | null }[]>(
    `SELECT u.emp_id, u.name, w.id AS workspace_id FROM users u
     LEFT JOIN workspaces w ON w.workspace_type='PERSONAL' AND w.personal_owner_user_id=u.id WHERE u.id=?`, [userId]);
  if (!user) throw new OperatorError("No account has that Hub ID in this database.");
  io.log(JSON.stringify({ database, userId, ...user }));
  if (!apply) {
    io.log("Preview only. No changes made.");
    return;
  }
  if (!io.ask) throw new OperatorError("Deletion requires an interactive terminal.");
  const phrase = `DELETE ${userId} FROM ${database}`;
  const input = await io.ask(`This permanently deletes the account and My Space. Check the target above.\nType ${phrase} to continue\n> `);
  if (input !== phrase) throw new OperatorError("Confirmation did not match. No changes made.");
  const store = new MariaDbAccountDeletionStore(pool);
  await store.erase({ userId, empId: user.emp_id, workspaceId: user.workspace_id, authority: "operator" });
  io.log("Account deleted. Keep the previous identity disabled before restarting.");
}

async function ask(prompt: string) {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await terminal.question(prompt);
  } finally {
    terminal.close();
  }
}

async function main(args: string[]) {
  if (args.length === 1 && (args[0] === "--help" || args[0] === "-h")) {
    console.log(help);
    return;
  }
  const { database } = parseArgs(args);
  const config = databaseConfig();
  if (config.database !== database) throw new OperatorError("The configured database does not match --database.");
  const pool = createDatabasePool(config);
  try {
    await runAccountDeletion(pool, args, { log: console.log, ask: process.stdin.isTTY && process.stdout.isTTY ? ask : undefined });
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    // Driver errors can include bound values. Never print those or connection details.
    if (error instanceof OperatorError || (error instanceof DomainError && ["LAST_TEAM_OWNER", "IDENTITY_STATE_CHANGED"].includes(error.code))) {
      console.error(error.message);
    } else {
      console.error("Could not confirm deletion. Check the account with a preview and verify database connectivity and migration 043.");
    }
    process.exitCode = 1;
  });
}
