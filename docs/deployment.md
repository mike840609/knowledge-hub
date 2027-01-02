# Deployment

[English](deployment.md) · [繁體中文](deployment.zh-TW.md) · [Knowledge Hub](../README.md) / [Documentation](README.md)

Knowledge Hub runs a Next.js server with MariaDB. `compose.yaml` provides a development database, not a complete production deployment.

## Docker Compose

[Backup, restore, upgrades and diagnostics](operations/self-hosting.md)

For a single operator on a trusted machine, install Docker with Compose v2.20 or newer, Bash and Git. From a fresh checkout:

```bash
git clone https://github.com/mike840609/knowledge-hub.git
cd knowledge-hub
bash scripts/self-host.sh up --build
```

Open **http://127.0.0.1:3000**. Enter any username and the `KH_SITE_PASSWORD` value from `.env.self-hosted`. The first run creates this private file with random site and database passwords. Preserve it when updating. Avoid sharing its contents or the output of `docker compose config`.

- The app binds to loopback. All signed-in visitors share one Local identity. Keep this setup private. For remote personal use, tunnel over SSH. Use a trusted identity provider for shared deployments. Public share links and token-protected agent APIs follow the [existing access rules](operations/vercel-layerbase.md).
- MariaDB 10.11 stores data in a dedicated named volume with no published database port. The app checks the migration ledger and applies pending migrations before serving traffic. No demo documents are seeded.
- To change the port, add `KH_PORT=3100` to `.env.self-hosted` and start again. Optional `KH_REVIEW_WRITES_ENABLED=true` enables comments. Set `KH_PUBLIC_ORIGIN` only if the browser uses a different origin.
- To resume generating long links, set `KH_COMPACT_URLS_ENABLED=false` in `.env.self-hosted` and run `bash scripts/self-host.sh up --no-build --pull never`. Both link formats remain readable. Remove the setting and rerun the command to resume short links.
- Check `bash scripts/self-host.sh compose ps` and `curl -fsS http://127.0.0.1:3000/api/health`. Stop with `bash scripts/self-host.sh compose down`. Keep the volume. Never use `down -v` on a live installation.

### Prebuilt image

After main CI passes, the container workflow builds and tests on native Linux amd64 and arm64 runners. Both must pass the backup, restore and upgrade checks before the workflow publishes a multi-platform image to `ghcr.io/mike840609/knowledge-hub`. Docker selects the architecture automatically. Older tags can be amd64-only. Check a tag with `docker buildx imagetools inspect ghcr.io/mike840609/knowledge-hub:sha-<full commit SHA>` after substituting its commit.

Pull a published `sha-<full commit SHA>` tag and set `KH_IMAGE` in `.env.self-hosted` to that full image reference before running `bash scripts/self-host.sh up --no-build`. Run `bash scripts/self-host.sh init` first to generate the file. If registry access is restricted or the platform differs, leave `KH_IMAGE` unset and build locally. Do not use `--build` with a registry tag.

## Running without containers

```bash
npm ci
npm run db:migrate
npm run build
npm run start
```

> [!IMPORTANT]
> **Choose an identity setup before running in production.** The default Local provider is rejected in production unless `KM_ALLOW_LOCAL_IDENTITY_IN_PRODUCTION` is explicitly enabled. That override is for testing or the documented single-operator Vercel setup only. Never enable it on a shared deployment.

**Deployment paths**

- **Single operator on Vercel** — follow the [Vercel + Layerbase runbook](operations/vercel-layerbase.md). It uses one configured Local identity, runs migrations during production builds, and disables preview deployments. The runbook strongly recommends a site password for a public URL. This is not a multi-user login setup.
- **Hosted demo** — to run the same demo login on your own instance, follow the [Google demo login steps](operations/vercel-layerbase.md#google-demo-login) instead of enabling the Local override.

  **Explore demo** on the Google login page opens `/demo` without creating a user or an authenticated session. The sample workspace supports Markdown editing, search, links, backlinks and the knowledge graph. It keeps up to 30 documents (32 KiB of Markdown each) in the current tab’s `sessionStorage`. Changes expire after 24 hours or when you choose **Exit demo**. A suspended tab checks expiry on resume. If a save fails, the demo warns you and keeps the last successful save. Reloading loses any later changes. Pasted URLs appear as text and images are disabled. The demo has no upload, sharing or workspace API access. Signing in starts a separate workspace.

- **Company SSO** — the application provides a generic `company-sso` adapter contract. Implement a trusted [`CompanySsoSessionReader`](../src/modules/identity/ports/company-sso-session-reader.ts) and register it through [`configureCompanySsoSessionReader`](../src/server/composition.ts) before application services are created. Setting `KM_IDENTITY_PROVIDER=company-sso` alone does not provide an OAuth/OIDC login page or identity service.

<details>
<summary><b>Company SSO integration details</b></summary>

The reader must return the company account name as `account` and the optional English display name as `name_en`, alongside the subject, employee id, name, org code, and group IDs.

When `KM_PUBLIC_ORIGIN` is configured, the shared reader sends **Open in Knowledge Hub**, **Get started** and sign-in links to that origin through full browser navigation. Preserve the URL-encoded `returnTo` query through SSO, including any selected document (`d`) and discussion (`thread`). The Hub validates the shared reader or opening route and checks access again after sign-in. Without a public origin the same flow uses the local site.

</details>

**Rolling out shorter URLs**

The default personal deployment uses `/d/<code>` for private notes and `/s/<code>` for shared content. Codes are case-sensitive. Configure the proxy to pass the existing UUID form and the new 22-character Base64url form unchanged, including `-` and `_`. Keep `/d/*`, `/shares/*` and `/s/<code>/open` behind sign-in. Treat the full sharing address as a credential in access logs, analytics and support reports.

This release supports personal spaces only. Legacy team, membership and group records remain in the database and are inaccessible from the application. Confirm that those spaces are no longer needed before upgrading. Existing personal shares retain their link and recipient checks.

For a rolling update, first set `KM_COMPACT_URLS_ENABLED=false` on every instance. Once every instance can read both forms, remove the override and restart. To switch output back, set it to `false` again and restart while retaining both readers. The database schema stays unchanged. See the [URL design](superpowers/specs/2026-12-26-compact-urls-design.md).

**Production checklist**

- Separate database credentials, backups, HTTPS, and a trusted session integration. Never expose example development credentials or test settings.
- The `start` script binds to `127.0.0.1`, suitable for a reverse proxy on the same host. Container deployments need an appropriate bind address in their startup command.
- **Try with a sample wiki** fetches static files from `/sample-wiki/*` (`manifest.json` and the Markdown files), so a reverse proxy or SSO allow-list must serve that path to signed-in users. The URLs are absolute, so a Next.js `basePath` is not supported.
- Before upgrading an existing database, read the [workspace governance cutover guide](operations/phase3-workspace-governance-cutover.md); some migrations enforce data readiness gates. Use the [document link index rollout guide](operations/document-link-index-rollout.md) to backfill or repair links with `npm run db:reindex-document-links`.

### Document review deployment

Discussions are stored separately from Markdown and Folder Sync. `KM_REVIEW_WRITES_ENABLED` defaults to off; existing discussion reads and owner moderation remain available while new threads and replies are disabled. Behind a Gateway or reverse proxy, set `KM_PUBLIC_ORIGIN` to the origin browsers use (for example `https://km.example.com`); without it every discussion request is refused as cross-origin, and so may saving be when the proxy does not pass the original host on. Company SSO/Gateway and login continuation require separate corporate integration evidence before production writes are enabled. Hiding content does not physically erase stored data.

[Inline review design](superpowers/specs/2026-10-09-shared-personal-document-inline-review-design.md) · [Implementation plan](superpowers/plans/2026-10-09-shared-personal-document-inline-review.md) · [Verification](superpowers/verification/2026-10-09-shared-personal-document-inline-review.md)

---

[← Configuration](configuration.md) · [Documentation](README.md) · [Troubleshooting →](troubleshooting.md)
