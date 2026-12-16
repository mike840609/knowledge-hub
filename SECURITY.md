# Security

**English** | [繁體中文](SECURITY.zh-TW.md)

Knowledge Hub is under active development and does not currently promise a separate long-term support release. Security fixes prioritize the latest development version. Deployers should track updates and review security advisories for dependencies.

## Reporting vulnerabilities privately

Keep vulnerability details, credentials and private notes out of public issues and pull requests.

1. Check whether GitHub offers [Report a vulnerability](https://github.com/mike840609/knowledge-hub/security/advisories/new) for this repository. If available, use that private form.
2. If the form is unavailable, [request a private contact](https://github.com/mike840609/knowledge-hub/issues/new?title=Private%20security%20contact%20request&body=Please%20provide%20a%20private%20reporting%20channel.) in a public issue. Leave the prefilled text unchanged. Wait for a private channel before sharing any details.

Include the affected version or commit, reproduction steps, expected and actual behavior, impact, and a case that can be verified using synthetic data. The project does not currently guarantee a response or remediation deadline.

## Deployment considerations

- Local identity, example database credentials, and the production Local identity override are for development or testing only.
- Production deployments require a trusted SSO session reader, HTTPS, separate database credentials, and backups.
- The server must verify Workspace membership and capabilities. Organizational attributes and possession of a document ID do not directly grant access.
- Anonymous read-only share links let their holders read a document's saved version. Treat the link as a sharing credential and revoke it when needed.
- Remove tokens, identity information, and private Markdown content from logs, screenshots, and reports before sharing them.
