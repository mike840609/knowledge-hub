# Configuration

[English](configuration.md) · [繁體中文](configuration.zh-TW.md) · [Knowledge Hub](../README.md) / [Documentation](README.md)

## Single-operator Docker Compose

The [self-hosting script](../scripts/self-host.sh) creates `.env.self-hosted` with three random secrets. Only the settings mapped in [`compose.self-hosted.yaml`](../compose.self-hosted.yaml) reach the containers. Adding a `KM_*` line to this file alone has no effect. Exported shell values can override file values.

| Setting in `.env.self-hosted` | Purpose and default |
| --- | --- |
| `KH_SITE_PASSWORD` | Site password for one operator. Every username opens the same Local identity and My Space. Keep it private. |
| `KH_ROOT_PASSWORD` / `KH_DB_PASSWORD` | Database root and application passwords. Preserve these on upgrade. Editing the file alone cannot rotate passwords in an existing volume. |
| `KH_LOCAL_ID` / `KH_LOCAL_EMP_ID` | Local user UUID and employee identifier. The Compose defaults are stable. Preserve both for the same workspace across upgrades and restores. Rotate both when retiring that identity. |
| `KH_PORT` | Host port, default `3000` on `127.0.0.1`. MariaDB is reachable inside Compose at `db:3306` and has no published host port. |
| `KH_PUBLIC_ORIGIN` | Defaults to `http://127.0.0.1:<KH_PORT>`. Set the exact browser origin if it differs, including a tunnel's port. |
| `KH_REVIEW_WRITES_ENABLED` | `false`. Set `true` to allow new discussion threads and replies. |
| `KH_COMPACT_URLS_ENABLED` | `true`. Use `shares` for compact share links only or `false` for legacy output. Both formats stay readable. |
| `KH_IMAGE` | Leave unset for a local build or set the full [published image reference](deployment.md#prebuilt-image). |

To apply settings with the selected app and database images already present, run these commands from the same checkout and Compose project. Use the [upgrade procedure](operations/self-hosting.md#upgrade-and-rollback) when changing versions.

```bash
bash scripts/self-host.sh up --no-build --pull never
bash scripts/self-host-ops.sh doctor
```

## Local development and direct servers

Use [`.env.example`](../.env.example) for local development. Set production values in the server environment or host's secret store. Restart the process or redeploy after changes. See [deployment](deployment.md) for provider setup and [Vercel and Layerbase](operations/vercel-layerbase.md) for build variables.

| Server setting | Purpose and default |
| --- | --- |
| `KM_DB_HOST` / `KM_DB_PORT` / `KM_DB_USER` / `KM_DB_PASSWORD` / `KM_DB_NAME` | MariaDB address, credentials and database name. The development database listens on `127.0.0.1:3307`. |
| `KM_DB_URL` / `KM_DB_SSL` | A `mysql://` or `mariadb://` URL overrides the individual connection fields. TLS defaults to `verify` with a URL and `off` with individual fields. Require `verify` for remote databases. |
| `KM_DB_POOL_SIZE` | Connection limit per application pool. Defaults to 2 on Vercel and 10 elsewhere. [Check the total budget](operations/vercel-layerbase.md#connection-pool-sizing) before scaling. |
| `KM_IDENTITY_PROVIDER` | Defaults to `local`. Use `google` or `company-sso` with a trusted session reader for individual sign-in. Every user has a personal My Space. |
| `KM_LOCAL_IDENTITY_ENABLED` / `KM_LOCAL_ID` / `KM_LOCAL_EMP_ID` / `KM_LOCAL_NAME` / `KM_LOCAL_ORG_CODE` | The development example enables one server-configured identity. Production rejects Local by default. Only tests and the documented private single-operator deployments use `KM_ALLOW_LOCAL_IDENTITY_IN_PRODUCTION=true`. |
| `KM_SITE_PASSWORD` | Single-operator password gate. The username is ignored. Remove this setting for Google sign-in. |
| `KM_PUBLIC_ORIGIN` | Browser origin such as `https://km.example.com`, without a path. Set it behind a proxy for discussion, upload and save requests. Match `AUTH_URL` for Google. |
| `KM_REVIEW_WRITES_ENABLED` | `false`. Set `true` for new discussion threads and replies. Existing reads and owner moderation remain available when off. |
| `KM_COMPACT_URLS_ENABLED` | `true`, `shares` or `false`, with the same behavior as Compose. |
| `KM_TEST_DB_*` / `KM_E2E_DB_*` | Isolated tests only. E2E can override `HOST`, `PORT`, `USER` and `PASSWORD`. Allow creation and deletion of temporary databases under the fixed prefixes `hcm_km_test_` and `hcm_km_e2e_`. |

## Folder import limits

The `KM_IMPORT_*` defaults allow 20,000 manifest entries, 3.5 MiB per Markdown file, 256 MiB of Markdown per import and up to 20 files or 10 MiB per upload batch, whichever comes first. The browser limits each batch to 4 MiB of file contents. Database packet and hosting limits can lower these values further.

Each user can have up to three `BUILDING` and ten `READY` snapshots. Snapshots become eligible for cleanup after two hours for `BUILDING`, 30 minutes for `READY` and 24 hours for `STALE` or `APPLIED`. Starting an import can trigger background cleanup once every ten minutes per process. A serverless instance may stop before cleanup completes. To remove expired staging data on demand while preserving document history, verify the target database and run this in a source checkout with dependencies installed.

```bash
npx tsx scripts/db/cleanup-import-snapshots.ts
```

The command processes up to 200 candidates by default. Repeat as needed until it reports zero deletions.

---

[← Features](features.md) · [Documentation](README.md) · [Deployment →](deployment.md)
