# Vercel + Layerbase deployment

**English** | [繁體中文](vercel-layerbase.zh-TW.md) · [Deployment](../deployment.md)

This guide covers a **private single-operator site** and a **Google sign-in site** on Vercel with a [Layerbase](https://layerbase.com) MariaDB database. Choose one identity setup before the first deployment. For private Docker Compose, use the [self-hosting guide](self-hosting.md) instead.

## Prepare the project

1. Provision MariaDB 10.11. Record the actual region, connection and storage quotas, current usage, idle behavior, backup coverage and costs in the provider dashboard. Obtain the **direct** connection URL and, if available, a **pooled** URL. Keep credentials in a secret store.
2. Import the repository in Vercel or run `vercel login` and `vercel link` in a trusted checkout. Use the repository root, Next.js, the production branch `main` and a supported Node.js version such as 22.x or 24.x.
3. [`vercel.json`](../../vercel.json) selects `npm ci`, the production build script and region `iad1`. Check latency and data location against your actual database region. The configured [ignore command](../../scripts/vercel-ignore.mjs) skips non-production builds on the Git integration. Keep production secrets out of previews.
4. Protect the deployment from general access during setup. Check service terms, request and response size limits, function duration and spending limits for the plans in use.

## Production environment

Set values in the Vercel dashboard or through `vercel env add <NAME> production`. Use **Production** scope. Redeploy after changes.

| Setting | Value |
| --- | --- |
| `KM_DB_URL` | Pooled URL only after the [session probe](#verify-the-database-connection) passes, otherwise the tested direct URL. |
| `KM_DB_SSL` | `verify`. Require a valid certificate for both endpoints. |
| `KM_DB_POOL_SIZE` | Defaults to `2` per application pool on Vercel. [Check the budget](#connection-pool-sizing) before choosing a value. |
| `KM_DB_CONNECT_TIMEOUT_MS` / `KM_DB_ACQUIRE_TIMEOUT_MS` | Defaults of `30000` and `35000`. Allow for connection setup and any cold wake within the function duration. |
| `KM_DB_MIGRATE_URL` | Direct URL to the same database. The build uses it for migrations and index repair. |
| `KM_MIGRATE_ON_BUILD` / `KM_REINDEX_ON_BUILD` | Enabled by default in production. `0` on the first skips both steps. `0` on the second skips only the repair. |
| `KM_REINDEX_TIMEOUT_MS` | Repair time limit. Defaults to `900000` (15 minutes). |
| `KM_IMPORT_MAX_UPLOAD_BATCH_BYTES` / `KM_IMPORT_MAX_MARKDOWN_FILE_BYTES` | Suggested starting values `4194304` and `3670016`. Verify the complete request including metadata fits your host's limits. |
| `KM_PUBLIC_ORIGIN` | Exact HTTPS browser origin, for example `https://hub.example.com`, without a path. |
| `KM_REVIEW_WRITES_ENABLED` | Defaults to `false`. Enable new discussion threads and replies only after testing sign-in and origin checks. |

### Single-operator access

Keep this site private. Set `KM_IDENTITY_PROVIDER=local`, `KM_LOCAL_IDENTITY_ENABLED=true` and `KM_ALLOW_LOCAL_IDENTITY_IN_PRODUCTION=true`. Configure a stable UUID in `KM_LOCAL_ID` and supply `KM_LOCAL_EMP_ID`, `KM_LOCAL_NAME` and `KM_LOCAL_ORG_CODE`. For an existing Local workspace, preserve the original identity values.

Set a long, unique `KM_SITE_PASSWORD` before exposing the site. HTTP Basic ignores the username. **Everyone with this password gets the same owner's My Space.** Keep it to yourself. For separate accounts use [Google](#google-demo-login) or a [trusted company integration](../deployment.md#individual-sign-in).

The [site password gate](../../src/lib/site-password.ts) allows the following routes through. These exceptions also apply to single-operator Compose.

- `/s`, `/s/*`, `/api/share-review` and `/api/share-review/*` have their own sharing, recipient and write checks. A public link grants anonymous read access to the saved content in its scope.
- `/api/health`, `/sample-wiki/*` and `/cli/knowledge-hub.tgz` can be fetched without the site password.
- `/api/task-results/ingest` and the four `/api/agent/` endpoints `search`, `documents`, `tasks` and `agent-documents` require their own [agent credential](../task-export-setup.md).

## Google demo login

1. In Google Cloud, create a Web application OAuth client with redirect URI `https://hub.example.com/api/auth/callback/google`, substituting your production origin. Use `openid email profile`. Start with approved test users.
2. Set `KM_IDENTITY_PROVIDER=google`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` and a random `AUTH_SECRET` generated privately with `openssl rand -base64 32`. Set `AUTH_URL` equal to `KM_PUBLIC_ORIGIN`. Remove `KM_SITE_PASSWORD`, `KM_ALLOW_LOCAL_IDENTITY_IN_PRODUCTION` and the `KM_LOCAL_*` values.
3. The [build script](../../scripts/vercel-build.mjs) checks the Google settings and matching HTTPS origins. Signed-out visitors can open `/demo` without an account. Local installations redirect that path home. Signing in creates a separate Hub user and My Space on first use. Guest changes stay separate.

## Verify the database connection

In a trusted checkout with dependencies installed, supply the candidate runtime URL as `KM_DB_URL` and set `KM_DB_SSL=verify` through a protected environment. Check the target before running the probe. The script opens two connections and briefly takes a named lock.

```bash
npm run db:probe
```

Require `PASS` for server version, `READ-COMMITTED`, UTC, transaction checks, lock acquisition, ownership and release, fresh connection state and concurrent reads. If the pooler fails, test the direct URL and use it at runtime only if it passes. Keep `KM_DB_MIGRATE_URL` direct in either case. Migrations rely on session locks. The build falls back to the runtime URL if the direct setting is missing.

### Connection pool sizing

Budget for **simultaneously live application pools × `KM_DB_POOL_SIZE`**, plus overlapping deployments, migrations, monitoring, backups and other clients. Include warm instances and leave spare capacity. Compare client connections against the provider's pooler cap and database sessions against the applicable account, plan and server caps. The non-Vercel default is 10 per pool. A larger pool lets one instance use more connections and leaves fewer for others.

After migration 042, run these read-only queries on the target database using an authorized SQL client. The last query can scan many images. Schedule it outside busy hours.

```sql
SELECT DATABASE(), @@max_connections, @@max_user_connections, @@max_allowed_packet;
SHOW GLOBAL STATUS LIKE 'Threads_connected';
SHOW GLOBAL STATUS LIKE 'Max_used_connections';
SELECT COALESCE(SUM(DATA_LENGTH + INDEX_LENGTH), 0) AS estimated_database_bytes
FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE();
SELECT COUNT(*) AS image_count, COALESCE(SUM(OCTET_LENGTH(data)), 0) AS image_bytes
FROM knowledge_asset_blobs;
```

`Threads_connected` and `Max_used_connections` show current and peak server connections since the relevant counters were reset. They can include other clients. A zero user limit leaves other constraints in force. Compare with provider metrics under representative load. A low server peak cannot rule out a smaller pooler limit.

### Note images

Migration 042 stores uploaded images in MariaDB. Include `knowledge_assets`, `knowledge_asset_blobs` and `knowledge_revision_assets` in full backups. Each request carries one still PNG, JPEG or WebP up to 4 MiB and 24 megapixels. Allow room for SQL encoding overhead in `max_allowed_packet`. Test with a representative upload and restore, for example with a 16 MiB packet setting.

`image_bytes` measures the stored image payload. It is already part of the database estimate. Use the provider's storage meter for billing and quota decisions. Track growth over time, including revisions and staging. Removing an image link may leave earlier versions using its bytes.

## Deploy and recover

- **Fresh database.** Let the production build apply migrations. The first authenticated workspace request provisions My Space. Keep `db:seed` development fixtures out of production.
- **Existing data.** Back up before deploying. Rehearse with a transaction-consistent, binary-safe MariaDB dump or a managed snapshot. Restore into a fresh, isolated database with the matching app version. Preserve `schema_migrations` and verify notes, images, search and identities. Read the [upgrade caveats](../deployment.md) before migrating older workspaces.
- **Deploy.** Use `vercel --prod` or the configured production branch. Expect build, migrations, then link index repair in the log. A failed migration blocks promotion and may leave partial database changes while the previous deployment serves traffic. Plan maintenance for incompatible changes. Pause writes on failure, inspect the ledger and restore a known good snapshot to a fresh database if needed. Never point older code at a partially migrated database.
- **Repair.** An incomplete index repair logs a warning without blocking deployment. The next build can resume it. To run it manually, set `KM_DB_URL` to the intended direct endpoint in a protected environment and follow the [index repair guide](document-link-index-rollout.md).

## Smoke tests

Use fictional data and a clean browser session through the real browser origin.

1. Check `/api/health` for `{"ok":true}`. This tests a database ping. Repeat after an idle interval and measure response time.
2. **Local** should challenge a request to `/` with HTTP 401 before the site password is supplied. **Google** should send a signed-out visitor to `/login`. Test `/demo` separately, then sign in with two test accounts in separate profiles and verify private notes stay separate. Sign out and check that private pages require login again.
3. Save and reopen a note with an uploaded image. Import a small folder. Open an anyone-with-the-link share in a private window, check that its image loads and that anonymous access stays read-only. If discussion writes are enabled, test an authorized reply. Revoke the link and verify a fresh request for its image returns 404.
4. On Google, test a named link with the intended recipient and an unrelated account. Verify `/s/<code>/open` requires sign-in and checks the recipient after returning.

## Before opening registration

Keep access restricted until you have checked each item against the **actual deployment**.

- Publish who operates the site, which providers hold data, what is stored, retention periods, export and deletion procedures, and a working private contact. Use fictional data for trials until those terms are clear.
- Record the current plan limits, observed peak connections, free storage, image growth and projected cost under expected sign-ups. Set alerts and assign an operator to respond before capacity runs out.
- Check the effective per-account storage quotas and request rate limits for sign-ups, uploads, imports and writes. Test enforcement with approved accounts. A single-file limit leaves cumulative use unbounded unless another control caps it. Keep sign-up restricted if protections or capacity are insufficient.
- Verify backup frequency, retention, encryption and off-host access. Record a successful isolated restore and its duration. Reconcile changes since the snapshot, including account deletions, identity changes, revoked links and credential rotations, before any restored database serves users.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| HTTP 503 or timeouts | Check `/api/health`, database availability, region latency, idle wake behavior and connection limits. Investigate persistent failures. |
| `ER_CON_COUNT_ERROR` or `DATABASE_BUSY` | Compare live pools and provider metrics with the connection budget. Reduce concurrency or per-instance pool size, or raise capacity. An empty pool can fail fast for ten seconds after a refusal. |
| `ER_SOCKET_UNEXPECTED_CLOSE` | Recheck the session probe. The app disables query pipelining. Test the direct endpoint if the pooler closes transactions. |
| TLS error | Verify the endpoint hostname and certificate chain. Keep certificate verification enabled. |
| Ledger shows `FAILED` or `RUNNING` after a failed build | Stop further migrations and inspect the database. Preserve the ledger, checksums and backup for recovery. |
| 413, 415 or a large response fails | Check file type, image dimensions, request and response limits, and the full encoded payload size. Retry with a smaller file or folder. |
| Preview says “skipped” | Expected for non-production Git builds under the configured ignore command. |
