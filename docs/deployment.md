# Deployment

[English](deployment.md) · [繁體中文](deployment.zh-TW.md) · [Knowledge Hub](../README.md) / [Documentation](README.md)

Knowledge Hub runs a Next.js server with MariaDB. For **one person on a trusted machine**, use [Docker Compose](#docker-compose). For **separate accounts**, choose [Google or company SSO](#individual-sign-in). For [development](development/local-setup.md), `compose.yaml` starts just the database.

> [!IMPORTANT]
> The app supports personal My Space workspaces only. Legacy Team, membership and group records remain in the database, inaccessible through the app. Before upgrading, retrieve any needed Team content with the old version, back up and test a restore in isolation. Existing personal shares keep their link and recipient checks.

## Docker Compose

Install Docker with Compose v2.20 or newer, Bash and Git. For an existing installation, follow [backup, recovery and upgrades](operations/self-hosting.md). For a **fresh** installation, clone the repository, then choose one of the two paths below.

```bash
git clone https://github.com/mike840609/knowledge-hub.git
cd knowledge-hub
```

### Prebuilt image

Choose a commit with a published `sha-<full commit SHA>` tag. Use `git switch --detach <full commit SHA>` with that hash if needed. These commands match the image to your checkout. The subshell stops on failure so a failed pull leaves `KH_IMAGE` unset in a fresh configuration.

```bash
(
  set -e
  bash scripts/self-host.sh init
  image="ghcr.io/mike840609/knowledge-hub:sha-$(git rev-parse HEAD)"
  docker pull "$image"
  printf 'KH_IMAGE=%s\n' "$image" >> .env.self-hosted
  bash scripts/self-host.sh up --no-build
  bash scripts/self-host-ops.sh doctor
)
```

After main CI passes, the container workflow builds and tests on native Linux amd64 and arm64 runners. Both must pass the backup, restore and upgrade checks before publication. Docker selects the architecture automatically. Older tags can be amd64-only. With Buildx, inspect a tag using `docker buildx imagetools inspect ghcr.io/mike840609/knowledge-hub:sha-<full commit SHA>`. If the tag or platform is unavailable, use a local build.

### Local build

Leave `KH_IMAGE` unset. Never run `--build` with a registry tag.

```bash
bash scripts/self-host.sh up --build
bash scripts/self-host-ops.sh doctor
```

### Sign in and operate

Open **http://127.0.0.1:3000** and use any username with `KH_SITE_PASSWORD` from `.env.self-hosted`. The script generates random site and database passwords the first time. Keep this file private and preserve it on upgrade. Never share its contents or the output of `docker compose config`.

- **One operator only.** The username is ignored. Everyone with the password gets the same Local identity and owner access. The app binds to loopback. Keep it private and use an SSH tunnel for personal remote access. Public shares and agent APIs have [separate access checks](operations/vercel-layerbase.md#single-operator-access).
- MariaDB 10.11 uses a dedicated named volume and publishes no database port. The app runs pending migrations before serving requests. A fresh installation starts without demo documents.
- Edit [`.env.self-hosted` settings](configuration.md#single-operator-docker-compose) such as `KH_PORT`, `KH_PUBLIC_ORIGIN`, `KH_REVIEW_WRITES_ENABLED` and `KH_COMPACT_URLS_ENABLED`. With the same images, apply changes using `bash scripts/self-host.sh up --no-build --pull never`.
- Check `bash scripts/self-host.sh compose ps` and `curl -fsS http://127.0.0.1:3000/api/health`. Stop with `bash scripts/self-host.sh compose down`. Keep the volume. Never add `-v` on a live installation.

## Running without containers

Configure [database access and the browser origin](configuration.md#local-development-and-direct-servers) and choose an identity provider **before** starting the server. Production rejects Local by default. The `KM_ALLOW_LOCAL_IDENTITY_IN_PRODUCTION=true` exception covers isolated tests, the private single-operator Compose stack above and the [access-controlled single-operator Vercel setup](operations/vercel-layerbase.md#single-operator-access). Keep it off on shared deployments.

For a directly managed server, confirm the intended database and any migration prerequisites before running these commands. The [Vercel and Layerbase guide](operations/vercel-layerbase.md) uses a separate production build procedure.

```bash
npm ci
npm run db:migrate
npm run build
npm run start
```

## Individual sign-in

- **Google** — Follow the [Google login steps](operations/vercel-layerbase.md#google-demo-login). Each account gets its own My Space. Only signed-out visitors on Google deployments can use `/demo`. Signing in opens a separate workspace. Local deployments redirect `/demo` to the home page.
- **Company SSO** — Set `KM_IDENTITY_PROVIDER=company-sso`, implement a trusted [`CompanySsoSessionReader`](../src/modules/identity/ports/company-sso-session-reader.ts) and register it through [`configureCompanySsoSessionReader`](../src/server/composition.ts) before application services are created. The provider setting alone supplies no OAuth/OIDC login page or identity service.

The company reader validates the session and returns the subject, employee ID, account name (`account`), name, optional English display name (`name_en`), organization code and any external group IDs. When `KM_PUBLIC_ORIGIN` is configured, the shared reader sends sign-in links to that origin. Preserve the URL-encoded `returnTo` query through SSO, including any selected document (`d`) and discussion (`thread`). The Hub validates the destination and checks access again after sign-in.

For an existing database, run the [trusted identity-link bootstrap](../scripts/db/bootstrap-phase3-identity-links.ts) with independently verified company subjects before the cutover. Production readiness requires a company identity link for every existing Hub user by default. For a staged rollout, set `KM_COMPANY_SSO_ROLLOUT_USER_IDS` to the comma-separated Hub user UUIDs in scope. The reader cannot claim a legacy identity by employee number.

## Production checklist

- Use dedicated database credentials, HTTPS, a trusted session integration and tested backups. Before opening registration, [check connection, storage and recovery capacity](operations/vercel-layerbase.md#before-opening-registration). Keep development credentials and test settings private.
- `npm run start` binds to `127.0.0.1`, suitable for a reverse proxy on the same host. Custom containers need an appropriate bind address.
- **Try with a sample wiki** fetches files from `/sample-wiki/*`. Allow that path through the proxy. Absolute paths require the app to run at the site root.
- Check [release notes](../CHANGELOG.md) before upgrading. For databases predating migrations 008 and 009, review the prerequisites in the [historical workspace cutover guide](operations/phase3-workspace-governance-cutover.md). Its Team rollout steps describe an older product. To repair links on a directly managed server, verify the database target, then follow the [document link index rollout](operations/document-link-index-rollout.md).

### Rolling out shorter URLs

Private notes use `/d/<code>` and shares use `/s/<code>`. Proxies must pass UUIDs and case-sensitive 22-character Base64url codes unchanged, including `-` and `_`. Keep `/d/*`, `/shares/*` and `/s/<code>/open` behind sign-in. Redact full share addresses from access logs, analytics and reports.

For a rolling update, set `KM_COMPACT_URLS_ENABLED=false` on every instance. Once all instances read both forms, remove the override and restart. To resume generating long links, set `false` and restart. Both readers remain active and the database schema stays unchanged. See the [URL design](superpowers/specs/2026-12-26-compact-urls-design.md).

### Document review deployment

The server stores discussions separately from Markdown and Folder Sync. `KM_REVIEW_WRITES_ENABLED` defaults to `false`. Existing discussion reads and owner moderation remain available. Behind a proxy, set `KM_PUBLIC_ORIGIN` to the exact browser origin, such as `https://km.example.com`, for discussions, uploads and saves. Test the gateway and login continuation on the actual deployment before enabling new threads and replies. Hiding a comment leaves its stored data in place.

[Inline review design](superpowers/specs/2026-10-09-shared-personal-document-inline-review-design.md) · [Implementation plan](superpowers/plans/2026-10-09-shared-personal-document-inline-review.md) · [Verification](superpowers/verification/2026-10-09-shared-personal-document-inline-review.md)

---

[← Configuration](configuration.md) · [Documentation](README.md) · [Troubleshooting →](troubleshooting.md)
