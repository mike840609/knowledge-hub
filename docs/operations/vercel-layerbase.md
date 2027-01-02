# Vercel + Layerbase deployment

**English** | [繁體中文](vercel-layerbase.zh-TW.md)

This is the single-operator deployment path: the app runs on Vercel, the database is a
[Layerbase](https://layerbase.com) MariaDB 10.11, and the identity stays the server-configured local
user. It is not a multi-user or company-SSO deployment; see the main README for that contract.

Preview deployments are disabled by `scripts/vercel-ignore.mjs`: they have no database credentials
and would otherwise deploy successfully and then fail on every page.

## 1. Create the database

1. Sign in at <https://layerbase.com> and create a **MariaDB 10.11** database (free plan is enough
   to start). Layerbase's shared fleet has **no region choice**: those databases run in Ashburn,
   Virginia (US East). Dedicated servers can choose a region, but only the US or Brazil. The
   repository's `vercel.json` uses `iad1` so the functions run next to the database; do not change
   it to a region far from US East.
2. Open the database's **Connect** dialog and copy both connection strings:
   - **Pooled** — the runtime URL (`KM_DB_URL`).
   - **Direct** — turn the Pooled toggle off (`KM_DB_MIGRATE_URL`, and the probe fallback).
3. TLS is required. Both strings are `mysql://...`; the app verifies the certificate by default.

Free-plan facts that affect behaviour: 5 GB storage, 20 concurrent client connections, and the
database sleeps when idle. The first connection after a sleep can take up to ~30 seconds while the
engine starts. Paid plans add an always-on pool and more connections.

## 2. Create and link the Vercel project

```sh
vercel login
vercel link          # or import mike840609/knowledge-hub in the Vercel dashboard
```

- Framework preset: **Next.js**. Root directory: the repository root. Production branch: `main`.
- Package manager: keep **npm**. `vercel.json` pins `installCommand: npm ci`; the local pnpm
  workflow in the README is not used by deployments. Do not switch the Vercel project to pnpm.
  `pnpm-lock.yaml` is committed for local development, but Vercel must keep resolving from
  `package-lock.json`.
- Project → Settings → General → **Node.js Version**: choose **22.x** or **24.x**. Leave
  `package.json`'s `engines.node` at `>=20.19.0 <25`; the platform setting chooses the runtime.
- Preview deployments are skipped by `vercel.json`'s `ignoreCommand`; no preview environment
  variables are needed.

## 3. Set Production environment variables

Use the Vercel dashboard (Project → Settings → Environment Variables) or
`vercel env add <NAME> production`. Scope everything to **Production** only.

Runtime:

| Variable | Value |
| --- | --- |
| `KM_DB_URL` | Layerbase **pooled** URL (or the direct URL if step 4 says so) |
| `KM_DB_SSL` | `verify` |
| `KM_DB_POOL_SIZE` | `2` (see [Connection pool sizing](#connection-pool-sizing)) |
| `KM_DB_CONNECT_TIMEOUT_MS` | `30000` |
| `KM_DB_ACQUIRE_TIMEOUT_MS` | `35000` |
| `KM_IMPORT_MAX_UPLOAD_BATCH_BYTES` | `4194304` |
| `KM_IMPORT_MAX_MARKDOWN_FILE_BYTES` | `3670016` |
| `KM_IDENTITY_PROVIDER` | `local` |
| `KM_LOCAL_IDENTITY_ENABLED` | `true` |
| `KM_ALLOW_LOCAL_IDENTITY_IN_PRODUCTION` | `true` — single-operator only; never on a shared deployment |
| `KM_LOCAL_ID` / `KM_LOCAL_EMP_ID` / `KM_LOCAL_NAME` / `KM_LOCAL_ORG_CODE` | the same values as the local `.env` |
| `KM_REVIEW_WRITES_ENABLED` | `true` (requires `KM_PUBLIC_ORIGIN`) |
| `KM_PUBLIC_ORIGIN` | `https://<production-domain>` |
| `KM_SITE_PASSWORD` | optional; strongly recommended for a public URL. Edge middleware reads it at build time: after setting it, redeploy and verify `/` returns 401. |

Build-only:

| Variable | Value |
| --- | --- |
| `KM_DB_MIGRATE_URL` | Layerbase **direct** URL |
| `KM_MIGRATE_ON_BUILD` | optional; set `0` to skip migrations (and the link index repair after them) |
| `KM_REINDEX_ON_BUILD` | optional; set `0` to skip the link index repair after migrations |
| `KM_REINDEX_TIMEOUT_MS` | optional; time limit for that repair, default `900000` (15 minutes) |

The site password is not a sign-in system. When set, it protects every page and API route except
`/s/*`, `/api/share-review/*`, and `/api/health`, so share links keep working for recipients.

## 4. Probe the connection before trusting the pooler

```sh
KM_DB_URL="<pooled URL>" npm run db:probe
```

Every line must say `PASS`: server version, `READ-COMMITTED`, `+00:00`, `GET_LOCK` acquired, the
lock holder is the same connection, release, a fresh connection with the same session values, and
concurrent reads inside a transaction (the pooler trap that broke the source pages).

If any session check fails, the Layerbase pooler does not preserve session state. Set the runtime
`KM_DB_URL` to the **direct** URL instead (no code change) and record why in the deployment notes.
Keep `KM_DB_MIGRATE_URL` direct either way.

### Connection pool sizing

`KM_DB_POOL_SIZE` is per Vercel function instance, not per deployment:

```
total connections ≈ pool size × concurrently running instances
```

Raising the pool therefore lowers the number of instances that can run before the database refuses
connections. On a 20-connection plan, `2` leaves room for about ten instances; `10` leaves room for
two. A larger pool does not add throughput — it only lets one instance run more transactions in
parallel.

Keep `KM_DB_POOL_SIZE=2` for a demo on a 20-connection plan. Revisit it only when:

- the Layerbase plan (or its connection limit) is upgraded — then 3–5 for ~50, 5–10 for 100+;
- logs show `ER_CON_COUNT_ERROR` / `Too many connections`, or requests fail at
  `KM_DB_ACQUIRE_TIMEOUT_MS`;
- one instance genuinely queues behind long transactions, such as large folder imports.

Check the real pressure from a SQL client:

```sql
SELECT @@max_connections;
SHOW STATUS LIKE 'Max_used_connections';
SHOW STATUS LIKE 'Threads_connected';
```

`Max_used_connections` well below the plan limit means the pool is not the bottleneck. `@@max_connections`
is MariaDB's own ceiling and can be higher than the plan limit the pooler enforces, so trust the plan
first. `wait_timeout` is 8 hours on Layerbase: a frozen instance keeps its idle connections for a long
time, which is another reason to keep the pool small.

## 5. Choose the data path

### Fresh database

```sh
KM_DB_URL="<direct URL>" npm run db:migrate
KM_DB_URL="<direct URL>" npm run db:seed
```

The seed is idempotent and creates the local user, the personal workspace, the demo fixtures, and
the Getting Started tree.

### Copy the local database

Both engines are MariaDB 10.11, so a dump restores directly. Copy data only when the local database
is at the same migration level as the commit you are deploying: the dump carries
`schema_migrations`, and the migration runner rejects unknown versions or checksum mismatches.

```sh
docker compose up -d --wait
docker compose exec -T mariadb mysqldump -uroot -phcm_km_root \
  --single-transaction --routines --triggers hcm_km_dev > "${TMPDIR:-/tmp}/km-local.sql"

mysql --ssl-mode=REQUIRED -h <host> -P <port> -u <user> -p <database> < "${TMPDIR:-/tmp}/km-local.sql"
```

Keep the dump outside the repository: it contains the whole local knowledge base, and
`.vercelignore`/`.gitignore` now exclude `*.sql` as a second line of defence. Do not run
`db:seed` after a dump. Keep the same `KM_LOCAL_*` identity values in Vercel, or the stored
workspace membership will point at a different user.

### Note images

Apply migration 042 before enabling image uploads. Include `knowledge_assets`,
`knowledge_asset_blobs` and `knowledge_revision_assets` in MariaDB backups.
No S3 credentials or separate service are required. Behind a proxy, set
`KM_PUBLIC_ORIGIN` to the exact browser origin. Each request carries one file
of at most 4 MiB, below the Vercel Functions limit. Allow room for SQL encoding
overhead in MariaDB's `max_allowed_packet` (16 MiB is sufficient).

On small plans, monitor storage with
`SELECT COUNT(*), COALESCE(SUM(OCTET_LENGTH(data)), 0) FROM knowledge_asset_blobs`.
This counts just the payload bytes. Drafts and historical versions can still use
earlier uploads, so removing a link does not automatically delete its bytes.

Migration 043 adds smaller copies of each image in `knowledge_asset_copies`. Back up
that table too, and add `SUM(OCTET_LENGTH(data))` of it to the count above. Images
uploaded before the migration load at full size until you run
`KM_DB_URL="<direct URL>" npm run db:make-image-copies` once from your machine. Add
`-- --dry-run` to only count them.

People can delete images nobody uses under **Insights → Image storage**. MariaDB uses
the freed space for new data, but the files of the database do not shrink. To give the
space back, run `OPTIMIZE TABLE knowledge_asset_blobs, knowledge_asset_copies` at a
quiet time. It needs free space for a full copy of each table while it runs.

## 6. Deploy

```sh
vercel --prod
```

or push to `main` if the GitHub integration is connected. The build log must show `next build`
first, `applying database migrations` second and `repairing the link index` third (or
`link index repair skipped` with `KM_REINDEX_ON_BUILD=0`). A migration
failure fails the deployment; the previous deployment keeps serving. Migrations are expected to be
expand-only for that reason. A link index repair that fails or runs out of time only warns: the index is derived data, and
the next deploy or `npm run db:reindex-document-links` resumes it
([deploy link reindex spec](../superpowers/specs/2026-12-09-deploy-link-reindex-design.md)).

## 7. Smoke tests

```sh
curl -fsS https://<domain>/api/health      # {"ok":true}
```

Then, in a browser:

1. Open `/` and land in My Space.
2. Create a document, paste a screenshot, save and reload. Confirm the image loads.
3. Open an anyone-with-the-link share in a private window. Both the document and
   image should load without the site password. After the discussion check below,
   revoke the link and confirm a fresh request for its image returns 404.
4. Post a review reply from the share page in the window that knows the site password (requires
   `KM_PUBLIC_ORIGIN`). In the private window the page stays read-only: without the password a share
   reader is anonymous, never the operator.
5. Import a small folder (well under 4 MiB).
6. After the database has been idle, request `/api/health`; the first call may take up to ~30 s.
   A 503 followed by a success on retry is the expected cold-wake shape.

## 8. Troubleshooting

| Symptom | Cause / action |
| --- | --- |
| Every request 503 / times out | The free database is waking. Retry; upgrade to an always-on plan to remove it. |
| `no more connections allowed` | The plan's connection cap is reached. Lower `KM_DB_POOL_SIZE` (1) or upgrade. |
| `503` with `DATABASE_BUSY` ("no free connections right now") | The same cap, seen by an instance that holds no connection: after one acquire ends on `Too many connections` it answers at once for 10 s instead of waiting out `KM_DB_ACQUIRE_TIMEOUT_MS`. The first request after a quiet spell still waits. Same fix: lower `KM_DB_POOL_SIZE` or upgrade. |
| `Database operation failed.` and the log cause is `ER_SOCKET_UNEXPECTED_CLOSE` | The pooler closed a connection whose transaction sent several queries at once. Builds ship `pipelining: false`; redeploy an older build, or fall back to the direct URL. |
| TLS verification error | Confirm the host. Use `KM_DB_SSL=trust` only after verifying the endpoint cannot present a public certificate. |
| Migration ledger `FAILED` | The migration stopped mid-run. Repair the schema explicitly and clear only that ledger row; never edit checksums. |
| 413 or 415 from an image upload | The endpoint takes a still PNG, JPEG or WebP up to 4 MiB and 24 megapixels. The editor resizes and converts images to fit before it sends them, so look for another client, or a proxy in front of the Hub with a lower body limit. |
| 413 from a folder import | A request exceeded 4.5 MB. Keep each Markdown file under `KM_IMPORT_MAX_MARKDOWN_FILE_BYTES` (3,670,016 bytes in this template); the client rejects an oversized file before upload. Lower `KM_IMPORT_MAX_MANIFEST_ENTRIES` if the manifest itself is too large. |
| A huge document fails | Vercel caps buffered responses at 4.5 MB. Split the document. |
| A large export stops halfway | Exports are streamed, so the 4.5 MB cap should not apply to them, but each one has to finish within the function's time limit. This has not been tried on Vercel yet. The browser reports a failed download. Download documents one at a time with **Download with images**, or raise the function's time limit. |
| Preview deployment says “skipped” | Expected. Only production builds run. |

Vercel's Hobby plan is for non-commercial use. This deployment is personal; use a paid plan for
anything commercial.

## Google demo login

This is an additive provider for the public demo. `local` and `company-sso` are unchanged; only
`KM_IDENTITY_PROVIDER=google` selects it.

1. Google Cloud: create a **Web application** OAuth client. Authorized redirect URI:
   `https://<origin>/api/auth/callback/google`. Scopes: `openid email profile`. Publish the consent
   screen, or add test users while it is in testing mode.
2. Production environment:
   - `KM_IDENTITY_PROVIDER=google`
   - `AUTH_SECRET` (`openssl rand -base64 32`)
   - `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`
   - `AUTH_URL=https://<origin>` — must equal `KM_PUBLIC_ORIGIN`
   - remove `KM_SITE_PASSWORD` and `KM_ALLOW_LOCAL_IDENTITY_IN_PRODUCTION`
   - `KM_REVIEW_WRITES_ENABLED=true`
3. Redeploy. The build fails if a Google auth variable is missing or the two origins differ.
4. The first sign-in creates a Hub user with `emp_id = DEMO-…`, `org_code = DEMO`, and a personal
   workspace. The bottom-left shows the Google profile name (email local-part if Google returns no
   name). `emp_id` is not displayed there.
5. Sign out from the account menu at the bottom left.
6. Smoke test: `/` → `/login`; Continue with Google → My Space; a share link in a private window;
   a signed-in reply on the share page; `/api/health` stays public; `/s/<token>/open` asks to sign
   in and then opens.
7. Layerbase free plan: 20 connections; upgrade before a public demo.

Do not combine `KM_SITE_PASSWORD` with the Google demo. The local and company-SSO runbooks above
continue to apply unchanged.
