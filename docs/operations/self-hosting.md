# Back up, recover and upgrade a single-operator installation

[English](self-hosting.md) · [繁體中文](self-hosting.zh-TW.md) · [Docker setup](../deployment.md#docker-compose)

Run these commands from the checkout used for [the self-hosted Compose stack](../../compose.self-hosted.yaml). They target its database only. Use the same Compose project name and configuration throughout. With no Make installed, run `bash scripts/self-host-ops.sh doctor`, `backup`, `restore DIRECTORY`, `reindex-links` or `upgrade` directly.

## Check the installation

```bash
make doctor
bash scripts/self-host.sh compose ps
```

The check reads the migration ledger, tests database health and verifies both the password challenge and authenticated workspace access inside the app. Also open the site from the host to verify the port and any SSH tunnel. If startup fails, inspect `bash scripts/self-host.sh compose logs --tail 60 app` locally. Redact personal data and credentials before sharing logs.

## Back up

```bash
make backup
```

Copy the entire printed directory to encrypted storage outside the Docker host. It includes a compressed transaction-consistent MariaDB dump, its SHA-256 checksum and the highest applied schema version. Keep multiple generations and test recovery regularly. Do not run schema changes during a dump. A missing schema file marks an incomplete backup.

- The database includes private notes, saved revisions, access records and discussions. A Markdown ZIP omits database history and cannot restore the instance.
- Separately preserve the exact app commit or image reference, `.env.self-hosted` and original synced folders and attachments. Browser-only drafts are outside this backup. Secure the configuration separately from the dump.
- The checksum detects accidental damage. Only restore trusted backups. Anyone able to replace both the dump and checksum can change the SQL.

## Restore or rehearse disaster recovery

Use a fresh checkout of the backed-up version. Restore the private configuration with mode 600, or run `bash scripts/self-host.sh init` to create new credentials for a fresh database. Never start the app before importing the snapshot. Choose a **new** project name and a free loopback port. Copy the backup directory into `backups/` and use its actual name below.

```bash
export COMPOSE_PROJECT_NAME=kh-recovery-01
export KH_PORT=3100
export KH_PUBLIC_ORIGIN=http://127.0.0.1:3100
make restore BACKUP=backups/REPLACE_WITH_DIRECTORY
bash scripts/self-host.sh up --build
make doctor
```

For a prebuilt image, pull the matching tag first and use `up --no-build`. Keep the exported settings for all commands on this project. The restore checks the checksum and gzip stream before starting MariaDB. It refuses existing app containers and non-empty databases. If an import fails midway, keep that volume for diagnosis and retry in a fresh project.

Check several notes, their revision history and a search. Keep the original volume until recovery is confirmed. Revoke any access links or tokens whose revocations occurred after the snapshot. Before switching traffic, stop writes to the old instance and account for changes since the snapshot. Retain the recovered project name and settings on subsequent starts.

## Repair the link index

```bash
make reindex-links
```

The link index is derived data, and extraction-rule updates make older rows stale. This command runs `node /app/reindex.mjs` inside the running app container against that container's configured private database; no database port is opened on the host. Do not use the development-only `make db-reindex-links` target for a Compose installation. The repair is idempotent, keeps completed documents if interrupted, and can be rerun safely while the app serves traffic. A failed run exits non-zero, prints the failure, and leaves unrepaired documents stale until you rerun it.

`make upgrade` runs this repair after the new app is healthy. If you start an update directly with `bash scripts/self-host.sh up --build` or `bash scripts/self-host.sh up --no-build --pull never` instead of `make upgrade`, wait for the new app to be healthy and then run `make reindex-links` manually before treating the upgrade as complete. If the repair fails, the upgraded app remains running: fix the reported error and rerun `make reindex-links`; do not roll the app back or downgrade the migrated database.

## Make smaller copies of older images

```bash
make image-copies
```

An uploaded image is stored with smaller copies, and a page loads the one that fits. Images uploaded before migration 043 have none and load at full size until you run this command once. It runs `node /app/image-copies.mjs` inside the running app container, one image at a time, while the app serves traffic. You can stop it and run it again. To see first how many images it would read and how much the copies would add, use `bash scripts/self-host-ops.sh image-copies --dry-run`.

The copies took about 45% more space for photos and 63% for screenshots when we measured them. They are part of the database and of its backups.

## Upgrade and rollback

1. Record the running image or commit. Run `make doctor` and `make backup` and keep an off-host copy. Review the [release notes](../../CHANGELOG.md) for migration prerequisites.
2. Check out the desired version. For a registry install, update `KH_IMAGE` to the published commit tag. Keep database credentials unchanged.
3. Run `make upgrade`. It verifies the running installation, builds or pulls the app, stops the old app, snapshots the database again, starts the selected app with migrations, waits for health, repairs stale link index rows, and runs diagnostics. Schedule downtime for the final steps. The database engine stays on its installed version.
4. If startup, a migration, or the link index repair fails, inspect the logs. A failed repair leaves the upgraded app running; rerun `make reindex-links` after fixing the cause. Do not clear migration records, roll back, or point an older app at a partially migrated database. Restore the pre-upgrade snapshot into a new project with the previous application version as above. Check it before switching back.

Never run `make db-reset` or `docker compose down -v` as a recovery step.
