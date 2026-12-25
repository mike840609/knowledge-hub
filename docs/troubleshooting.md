# Troubleshooting

[English](troubleshooting.md) · [繁體中文](troubleshooting.zh-TW.md) · [Knowledge Hub](../README.md) / [Documentation](README.md)

| Symptom | Fix |
| --- | --- |
| Database connection fails | Check Docker, `make db-logs`, and the credentials in `.env`. The local database uses port 3307, the dev server 3000, and E2E 3101 by default. |
| Team navigation is unavailable | Personal-only mode hides the workspace switcher. Set `KM_TEAM_WORKSPACES_ENABLED=true` and restart to enable Team navigation. |
| Production identity error | Local identity does not provide production login. Integrate an SSO session reader or use the documented Google demo provider. |
| Import cannot be applied | Resolve blockers in Preview. A 409 version conflict requires a new preview; there is no Force Apply. |
| Links or graph entries are missing | Ensure migrations are complete, then run `make db-reindex-links`. Fix wikilinks in synced documents at the original source. |
| Comments cannot be added | Set `KM_REVIEW_WRITES_ENABLED=true` and restart. Behind a Gateway, also set `KM_PUBLIC_ORIGIN`. |
| Saving answers `403 CROSS_SITE_REQUEST` | Behind a Gateway or reverse proxy, set `KM_PUBLIC_ORIGIN` to the origin the browser uses and restart. |
| Resetting development data | `make db-reset` deletes the development database volume and all its contents. Back up anything you need first. |

---

[← Deployment](deployment.md) · [Documentation](README.md) · [Architecture →](architecture.md)
