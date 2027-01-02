# Security

**English** | [繁體中文](SECURITY.zh-TW.md)

Knowledge Hub is under active development and does not currently promise a separate long-term support release. Security fixes prioritize the latest development version. Deployers should track updates and review security advisories for dependencies.

## Reporting vulnerabilities privately

Keep vulnerability details, credentials and private notes out of public issues and pull requests.

1. Check whether GitHub offers [Report a vulnerability](https://github.com/mike840609/knowledge-hub/security/advisories/new) for this repository. If available, use that private form.
2. If the form is unavailable, [request a private contact](https://github.com/mike840609/knowledge-hub/issues/new?title=Private%20security%20contact%20request&body=Please%20provide%20a%20private%20reporting%20channel.) in a public issue. Leave the prefilled text unchanged. Wait for a private channel before sharing any details.

Include the affected version or commit, reproduction steps, expected and actual behavior, impact, and a case that can be verified using synthetic data. The project does not currently guarantee a response or remediation deadline.

## Deployment considerations

- **Keep Local private.** Outside development and tests, the Local production override is limited to [single-operator Compose](docs/deployment.md#docker-compose) and a [private, access-controlled single-operator Vercel site](docs/operations/vercel-layerbase.md). The site password ignores the username. Every person with that password gets the same identity and owner access. Keep Compose on loopback and use an SSH tunnel for personal remote access.
- **Verify each user on a shared service.** Use Google sign-in or a trusted company SSO session reader. Remove the Local override and site password. Use HTTPS, dedicated database credentials, encrypted backups and a tested recovery procedure. Keep example credentials and test settings out of production.
- **Protect My Space.** The app supports personal spaces only. The server must check access and capabilities for each request, regardless of organization or knowledge of a document ID. Legacy Team spaces are inaccessible.
- **Check the audience of every share.** Anyone with an active public link can read its saved content and referenced images. A folder or source link includes more than the selected note. Use named recipients for restricted access and revoke obsolete links. The site password exempts share routes, health checks, sample files, the CLI download and specified agent APIs. Share and agent credentials have their [own access checks](docs/operations/vercel-layerbase.md).
- Remove tokens, identity information, and private Markdown content from logs, screenshots, and reports before sharing them.
