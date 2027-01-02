# Back up, recover and upgrade a single-operator installation

[English](self-hosting.md) · [繁體中文](self-hosting.zh-TW.md) · [Docker setup](../deployment.md#docker-compose)

Run these commands from the checkout used for [the self-hosted Compose stack](../../compose.self-hosted.yaml). They target its database only. Use the same Compose project name and configuration throughout. With no Make installed, run `bash scripts/self-host-ops.sh doctor`, `backup`, `restore DIRECTORY`, `reindex-links` or `upgrade` directly.

## Check the installation

```bash
make doctor
bash scripts/self-host.sh compose ps
```

The check reads the migration ledger, tests database health and verifies both the password challenge and authenticated workspace access inside the app. Also open the site from the host to verify the port and any SSH tunnel. If startup fails, inspect `bash scripts/self-host.sh compose logs --tail 60 app` locally. Redact personal data and credentials before sharing logs.

This installation uses one Local identity. Changing the username leaves the same owner signed in. Keep the app on loopback and never distribute the site password. To apply [`.env.self-hosted` changes](../configuration.md#single-operator-docker-compose) using the installed images, run `bash scripts/self-host.sh up --no-build --pull never` and check again.

## Check capacity

Check the filesystem for local backups and the one containing MariaDB's volume. After migration 042, run these read-only checks from the host. The database client runs inside Compose. The last query scans stored uploads, so schedule it outside busy hours on a large database.

```bash
df -h .
bash scripts/self-host.sh compose exec -T db df -h /var/lib/mysql
bash scripts/self-host.sh compose exec -T db sh -ec '
  export MYSQL_PWD="$MARIADB_PASSWORD"
  exec mariadb --batch --user="$MARIADB_USER" "$MARIADB_DATABASE"
' <<'SQL'
SELECT DATABASE(), @@max_connections, @@max_user_connections, @@max_allowed_packet;
SHOW GLOBAL STATUS LIKE 'Threads_connected';
SHOW GLOBAL STATUS LIKE 'Max_used_connections';
SELECT COALESCE(SUM(DATA_LENGTH + INDEX_LENGTH), 0) AS estimated_database_bytes
FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE();
SELECT COUNT(*) AS image_count, COALESCE(SUM(OCTET_LENGTH(data)), 0) AS image_bytes
FROM knowledge_asset_blobs;
SQL
```

- **Connections.** The stock app pool allows up to 10 connections per process. Compare the current and peak server counts with the server and account limits. Leave capacity for a second process during maintenance, monitoring and backups. A user limit of zero leaves other limits in force.
- **Storage.** The database estimate already includes the image table. `image_bytes` measures its stored payload alone. Track growth over time and check Docker volume or VM quotas as well as free disk. Allow room for revisions, temporary import data, backup generations and a second volume for recovery. Removing an image link can leave the bytes in use by older versions.
- **Recovery.** Set a backup interval and retention period based on how much work you can lose. Alert on missed backups or low headroom. Record the date and elapsed time of the last successful restore to a fresh project.

## Back up

```bash
make backup
```

Copy the entire printed directory to encrypted storage outside the Docker host. It includes a compressed transaction-consistent MariaDB dump, its SHA-256 checksum and the highest applied schema version. Keep multiple generations and test recovery regularly. Do not run schema changes during a dump. A missing schema file marks an incomplete backup.

- The database includes private notes, saved revisions, uploaded images, access records and discussions. A Markdown ZIP omits database history and cannot restore the instance.
- Separately preserve the exact app commit or image reference, `.env.self-hosted` and original synced folders and attachments. Browser-only drafts are outside this backup. Secure the configuration separately from the dump.
- The checksum detects accidental damage. Only restore trusted backups. Anyone able to replace both the dump and checksum can change the SQL.

## Restore or rehearse disaster recovery

Use a fresh checkout of the backed-up version in a separate terminal. Restore the private configuration with mode 600, or run `bash scripts/self-host.sh init` to create new credentials for a fresh database. A different checkout still defaults to the same Compose project name. Choose a **new** project name and a free loopback port. Copy the backup directory into `backups/` and use its actual name below.

```bash
export COMPOSE_PROJECT_NAME=kh-recovery-01
export KH_PORT=3100
export KH_PUBLIC_ORIGIN=http://127.0.0.1:3100
make restore BACKUP=backups/REPLACE_WITH_DIRECTORY
```

Keep the exported settings for all commands on this project. The restore checks the checksum and gzip stream before starting MariaDB. It refuses existing app containers and non-empty databases. If an import fails midway, leave the app stopped, keep that volume for diagnosis and retry in a fresh project.

Before the first app start, verify `KH_LOCAL_ID` and `KH_LOCAL_EMP_ID` against the operator’s current records. `init` generates passwords only. If you changed the Local identity, restore both values in `.env.self-hosted` and check shell overrides. Using the defaults could open an empty workspace or provision a retired identity. Keep access isolated until you have reapplied account deletions and identity rotations made since the backup.

**Only start the app after the restore succeeds.** For a prebuilt image, set `KH_IMAGE` in `.env.self-hosted` to the matching full image reference, pull it and run `bash scripts/self-host.sh up --no-build`. For a local build, leave `KH_IMAGE` unset and run `bash scripts/self-host.sh up --build`. Then run `make doctor`.

Check several notes, revision history, an uploaded image, search and both active and revoked shares. Use a synthetic note to test saving and reopening in the rehearsal project. Keep the original volume until recovery is confirmed. Before switching traffic, stop writes to the old instance, reconcile changes since the snapshot and reapply later revocations of links and tokens. Retain the recovered project name and settings on subsequent starts.

## Repair the link index

```bash
make reindex-links
```

Updates to link extraction rules can leave older index rows stale. This command runs `node /app/reindex.mjs` in the running app container against its configured private database. The database port stays private. Reserve `make db-reindex-links` for development. The repair keeps completed documents if interrupted and can safely resume while the app serves traffic. A failed run exits non-zero, prints the error and leaves unrepaired documents stale until you rerun it.

`make upgrade` runs the repair after the new app is healthy. For a manual update using `bash scripts/self-host.sh up --build` or `bash scripts/self-host.sh up --no-build --pull never`, wait for the new app to be healthy and run `make reindex-links` before treating the upgrade as complete.

## Upgrade and rollback

1. Record the running image or commit. Run `make doctor` and `make backup` and keep an off-host copy. Test a restore and review [release notes](../../CHANGELOG.md) for migration prerequisites. Retrieve any needed legacy Team content with the old version first. The current app only opens personal spaces.
2. Check out the desired version. For a registry install, update `KH_IMAGE` to the published commit tag. Keep database credentials unchanged.
3. Run `make upgrade`. It verifies the running installation, builds or pulls the app, stops the old app, snapshots the database again, starts the selected app with migrations, waits for health, repairs stale link index rows, and runs diagnostics. Schedule downtime for the final steps. The database engine stays on its installed version.
4. If only the link index repair fails, leave the upgraded app running. Fix the reported error and rerun `make reindex-links`.
5. If startup or a migration fails, inspect the logs. Preserve migration records and keep older binaries away from the migrated database. For rollback, restore the pre-upgrade snapshot into a new project with the previous application version. Verify it and reconcile later changes before switching back.

Never run `make db-reset` or `docker compose down -v` as a recovery step.
