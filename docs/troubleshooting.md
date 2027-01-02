# Troubleshooting

[English](troubleshooting.md) · [繁體中文](troubleshooting.zh-TW.md) · [Knowledge Hub](../README.md) / [Documentation](README.md)

## Check which installation you are using

Run commands from the checkout that started the service. [Single-operator Compose](operations/self-hosting.md) uses `compose.self-hosted.yaml` and `.env.self-hosted`. [Local development](development/local-setup.md) uses `compose.yaml` for MariaDB and `.env` for the app. Both can serve the app on port 3000.

| Symptom or task | Single-operator Docker Compose | Local development or a directly run server |
| --- | --- | --- |
| Database connection fails | Run `make doctor` or `bash scripts/self-host-ops.sh doctor`. Check `bash scripts/self-host.sh compose ps`. The database has no published host port. | In development, run `make db-logs` and check `.env`. MariaDB defaults to port 3307, the dev server to 3000 and E2E to 3101. On a direct server, check the configured database and credentials. |
| Links or graph entries are missing | After migrations, run `make reindex-links` or `bash scripts/self-host-ops.sh reindex-links`. | After migrations, use `make db-reindex-links` in development. On a direct server, verify the target database before running `npm run db:reindex-document-links`. |
| Enable new comments and replies | Set `KH_REVIEW_WRITES_ENABLED=true` in `.env.self-hosted`. | Set `KM_REVIEW_WRITES_ENABLED=true` in the server environment. |
| Saving returns `403 CROSS_SITE_REQUEST`, or discussions or image uploads fail behind a proxy | Set `KH_PUBLIC_ORIGIN` in `.env.self-hosted` to the browser origin, including any custom port. | Set `KM_PUBLIC_ORIGIN` to the browser origin. For Google, match `AUTH_URL`. |
| Apply changed settings | With the selected image already present, run `bash scripts/self-host.sh up --no-build --pull never` to recreate changed containers. A container restart keeps the old settings. | Restart the process that reads the settings or redeploy the hosted app. |

Use the exact origin shown in the address bar, such as `https://km.example.com`. `localhost` and `127.0.0.1` are different hosts. A bare `docker compose` command here selects the development stack. Check [configuration](configuration.md) if an environment variable seems to have no effect.

## Sign-in and access

- **Different usernames open the same notes.** Single-operator Compose checks only the site password. Keep it private. For multiple users, configure [Google or a trusted company SSO reader](deployment.md) so each person gets a separate My Space. The Local production override is limited to tests and the documented private single-operator setups.
- **`/demo` goes home.** Only signed-out visitors on Google deployments can enter the guest demo. Local installations open the regular workspace after the site password check, if enabled.
- **An older Team space is missing.** The application now exposes personal spaces only. For legacy data, consult your pre-upgrade backup and the matching app version in isolation. Keep older binaries away from a migrated database.

## Import and recovery

- Resolve blockers in Preview before applying a folder import. After a `409` version conflict, create a new preview. There is no Force Apply.
- Fix incorrect wikilinks in synced documents at the original source, then preview and apply the changes again. Reindexing rebuilds links from the saved text.
- `make db-reset` deletes the development database volume and its contents. Back up first. For a self-hosted installation, use the [restore procedure](operations/self-hosting.md#restore-or-rehearse-disaster-recovery).

---

[← Deployment](deployment.md) · [Documentation](README.md) · [Architecture →](architecture.md)
