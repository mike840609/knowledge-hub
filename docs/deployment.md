# Deployment

[English](deployment.md) · [繁體中文](deployment.zh-TW.md) · [Knowledge Hub](../README.md) / [Documentation](README.md)

Knowledge Hub runs a Next.js server with MariaDB. `compose.yaml` provides a development database, not a complete production deployment.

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
- **Hosted demo** — the online demo requires sign-in. To run the same demo login on your own instance, follow the [Google demo login steps](operations/vercel-layerbase.md#google-demo-login) instead of enabling the Local override.
- **Company SSO** — the application provides a generic `company-sso` adapter contract. Implement a trusted [`CompanySsoSessionReader`](../src/modules/identity/ports/company-sso-session-reader.ts) and register it through [`configureCompanySsoSessionReader`](../src/server/composition.ts) before application services are created. Setting `KM_IDENTITY_PROVIDER=company-sso` alone does not provide an OAuth/OIDC login page or identity service.

<details>
<summary><b>Company SSO integration details</b></summary>

The reader must return the company account name as `account` and the optional English display name as `name_en`, alongside the subject, employee id, name, org code, and group IDs.

Shared-page **Open in Knowledge Hub** and **Get started** links navigate to `KM_PUBLIC_ORIGIN` with a full browser navigation when it is configured, so the company Gateway at that origin can challenge anonymous users for SSO. The entry URL carries `returnTo=/s/:token/open`; the Gateway must preserve this query string through SSO. After authentication, the Hub accepts only a share-opening path and resumes the existing link-validity and document-access checks. Invalid or absent continuation parameters fall back to the ordinary home destination. Without `KM_PUBLIC_ORIGIN`, these links keep the local `/s/:token/open` flow.

</details>

**Production checklist**

- Separate database credentials, backups, HTTPS, and a trusted session integration. Never expose example development credentials or test settings.
- The `start` script binds to `127.0.0.1`, suitable for a reverse proxy on the same host. Container deployments need an appropriate bind address in their startup command.
- **Try with a sample wiki** fetches static files from `/sample-wiki/*` (`manifest.json` and the Markdown files), so a reverse proxy or SSO allow-list must serve that path to signed-in users. The URLs are absolute, so a Next.js `basePath` is not supported.
- Before upgrading an existing database, read the [workspace governance cutover guide](operations/phase3-workspace-governance-cutover.md); some migrations enforce data readiness gates. Use the [document link index rollout guide](operations/document-link-index-rollout.md) to backfill or repair links with `npm run db:reindex-document-links`, and [Team workspace availability](operations/team-workspaces-availability.md) for feature flag operations.

### Document review deployment

Discussions are stored separately from Markdown and Folder Sync. `KM_REVIEW_WRITES_ENABLED` defaults to off; existing discussion reads and owner moderation remain available while new threads and replies are disabled. Behind a Gateway or reverse proxy, set `KM_PUBLIC_ORIGIN` to the origin browsers use (for example `https://km.example.com`); without it every discussion request is refused as cross-origin. Company SSO/Gateway and login continuation require separate corporate integration evidence before production writes are enabled. Hiding content does not physically erase stored data.

[Inline review design](superpowers/specs/2026-10-09-shared-personal-document-inline-review-design.md) · [Implementation plan](superpowers/plans/2026-10-09-shared-personal-document-inline-review.md) · [Verification](superpowers/verification/2026-10-09-shared-personal-document-inline-review.md)

---

[← Configuration](configuration.md) · [Documentation](README.md) · [Troubleshooting →](troubleshooting.md)
