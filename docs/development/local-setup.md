# Local setup and verification

**English** | [繁體中文](local-setup.zh-TW.md)

Knowledge Hub runs on Node.js `>=20.19.0 <25`, npm, Docker, and the MariaDB 10.11 Compose service. The repository pins Node.js `24.19.0` in [`.node-version`](../../.node-version).

## Start the local stack

The shortest path is:

```sh
make bootstrap
make dev
```

`make bootstrap` installs dependencies, creates `.env` from `.env.example` when needed, starts MariaDB, runs migrations, and loads development fixtures. `make dev` starts the app at `http://127.0.0.1:3000/`.

Without `make`:

```sh
cp .env.example .env
npm ci
docker compose up -d --wait mariadb
npm run db:migrate
npm run db:seed
npm run dev
```

The Compose service is published only on `127.0.0.1:3307`. The development database is `hcm_km_dev`; the example credentials are local development values and must not be reused as production credentials.

### Troubleshooting a local MariaDB port conflict

If `docker compose up -d --wait mariadb` (or `make bootstrap` / `make db-up`) fails with a port-binding error such as:

```text
Error response from daemon: Ports are not available: exposing port TCP 127.0.0.1:3307 -> 127.0.0.1:0: Bind for 127.0.0.1:3307 failed: port is already allocated
```

Another local container or process is already listening on host port `3307`. First run a read-only check to see which Docker container is publishing that port:

```sh
docker ps --filter "publish=3307"
```

Keep the three port settings distinct when resolving the conflict:

- **Host port (`127.0.0.1:3307` in `compose.yaml`)**: the loopback port exposed on your machine (`ports: ["127.0.0.1:3307:3306"]`). This is the port that conflicts on the host.
- **Container port (`3306` in `compose.yaml`)**: MariaDB's internal port inside the container. Leave this as `3306`.
- **Local `.env` database ports (`KM_DB_PORT` and `KM_TEST_DB_PORT`)**: the ports that the app and test scripts connect to on `127.0.0.1` (both default to `3307` in `.env.example`).

To resolve the conflict without resetting or losing local database data:

1. **Preferred**: stop the unrelated container or local process using `127.0.0.1:3307`, then re-run `make db-up` (or `docker compose up -d --wait mariadb`).
2. **Alternative (if `3307` must stay in use)**: change only the host side of the mapping in `compose.yaml` to an unused loopback port (for example, `127.0.0.1:3308:3306`), set `KM_DB_PORT=3308` and `KM_TEST_DB_PORT=3308` in your local `.env`, and run `docker compose up -d --wait mariadb`.

`make db-down` and `docker compose down` preserve the named `hcm_km_mariadb_data` volume; do not pass `-v` / `--volumes` unless you intentionally want to wipe local data. Keep any machine-specific port override local and avoid committing private environment settings.

## Local identity and fixtures

Local identity is enabled only when `KM_LOCAL_IDENTITY_ENABLED=true` and is read from the four `KM_LOCAL_*` variables. It is server configuration, not a login form, so the browser cannot choose a different person.

On the first request, the local user receives a personal workspace, **My Space**, with its default **Notes** source. The seed also creates a separate **Local Knowledge** workspace with a `Local Hub` HUB_MANAGED source and a `Getting Started` folder. Knowledge access is checked through workspace membership; `org_code` is an identity attribute and does not grant access by itself.

To try a second person locally, run `make dev-reviewer` in another terminal. It starts the same application as **Local Reviewer** on port 3001 against the same database. See [Trying two-person flows locally](two-person-demo.md) for the sharing and discussion walkthrough.

The import page's **Try with a sample wiki** imports the bundled English or Traditional Chinese sample through the normal Preview → Apply flow. It is the quickest way to populate a fresh workspace with linked documents.

## Checks

```sh
make verify
make test-integration
make browsers
npm run test:e2e:smoke
npm run test:e2e:smoke:personal
```

`make verify` runs unit tests, TypeScript, lint, and a production build. `make test-integration` provisions a database named `hcm_km_test_*`, runs migrations, runs the real MariaDB integration suites, and drops only the database it created. `make test-e2e` does the same with `hcm_km_e2e_*`, builds a production server, starts it on the isolated local port, runs Chromium, and removes its database. Neither command reuses the development database.

The full E2E suite enables Team mode by default. Run the personal rollout separately:

```sh
npm run test:e2e
KM_E2E_PERSONAL_ONLY=true npm run test:e2e -- personal-workspace.spec.ts
```

Additional maintenance checks:

```sh
make guide-screenshots
make test-mermaid-assumptions
```

`make guide-screenshots` regenerates the in-app user guide's committed images from a fresh account and the sample wiki. `make test-mermaid-assumptions` checks what the reader assumes of Mermaid in Chromium; run it before and after changing the Mermaid version.

The migration runner is forward-only. A failed or unknown ledger row is a hard error; rebuild the disposable database or repair the migration explicitly after investigating the recorded diagnostic.

The test runner manages its own mode and required servers rather than inheriting the Team default from `.env`. Reports are written to `playwright-report/e2e-runs/<suite>/<UUID>/` and `test-results/`, and are excluded from Git. Specs that take comparison screenshots also write them to `test-results/ui-comparisons/`; the tracked before/after evidence under `docs/ui-comparisons/` is rewritten only with `KM_UPDATE_UI_COMPARISONS=1`. See the [E2E coverage matrix](../../docs/superpowers/verification/2026-10-02-e2e-coverage-matrix.md).

## Make commands

| Command | Purpose |
| --- | --- |
| `make dev` | Start the local development server |
| `make dev-reviewer` | Start a second server as another local user on port 3001, for [two-person flows](two-person-demo.md) |
| `make build` / `make start` | Build / serve a production build (requires identity integration) |
| `make db-up` / `make db-down` / `make db-logs` | Start, stop, or inspect the database; `db-down` preserves the volume |
| `make db-migrate` / `make db-seed` | Update the schema / load development fixtures |
| `make db-reindex-links` | Backfill or repair the derived document link index |
| `make test-unit` | Unit tests without a database |
| `make test-integration` | Database integration tests; the runner creates and removes isolated databases |
| `make browsers` | Install Chromium for E2E tests on first use |
| `make test-e2e` | Provision an isolated database, build production assets, and run browser tests |
| `make guide-screenshots` | Regenerate the in-app user guide screenshots from the sample wiki |
| `make test-mermaid-assumptions` | Check in Chromium what the reader assumes of Mermaid; run before changing its version |
| `make verify` | Unit tests, TypeScript, lint, and build |
| `make help` | List all make commands |
| `make check-env` | Check local prerequisites and Compose without starting services |
| `make check-project` | Check local documentation links, Node pin and lockfiles after setup |

## Current scope

The application currently provides the personal workspace (Home, Inbox with the selected discussion beside the list at wide widths, drafts, favorites, recent documents), folder import and sync, search and the command palette, wikilinks and backlinks, the knowledge graph, rendered and Markdown-source editing, revision history, sharing and discussions, saved shares, export, Copy for Agent, and the opt-in Team workspace surface.

Known limits are listed in the [Features](../features.md#current-limitations-and-future-direction). In particular, attachments are metadata-only, search is keyword-based, Team workspaces remain opt-in, and discussion writes are separately gated by `KM_REVIEW_WRITES_ENABLED`.
