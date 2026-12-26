# Compact personal and sharing URLs

**English** | [繁體中文](2026-12-26-compact-urls-design.zh-TW.md)

The default deployment has one My Space per signed-in user. Home lives at `/`, the composer at `/new`, and workspace pages such as `/search`, `/sources`, `/inbox` and `/shares` keep their names. A private note opens at `/d/<code>` and its recovery page at `/drafts/<code>`. The visible address stays short on reload. Deployments that enable Team workspaces keep emitting their scoped private addresses. Both deployments can open the personal routes. Team settings remain subject to the existing Team-only policy.

Each code represents all 16 bytes of a UUID in canonical, case-sensitive, unpadded Base64url (22 characters). The personal shell comes from the trusted caller. A note lookup enforces membership and proves the note belongs to that caller's personal workspace. Legacy personal links under `/w/<workspace>` go to the equivalent short page only after verifying the workspace and any document's original source. Preserve meaningful queries and anchors. The workspace and source still scope permissions, requests, local preferences and caches.

A public link uses `/s/<code>` with the independently issued random UUIDv4 grant. Named links use `/s/<code>/open` and the authenticated reader. A shared folder or source can select an article with `?d=<code>`. That choice leaves the whole shared subtree accessible. To share a single note, issue a separate document grant. Existing UUID links and new codes refer to one grant with the same audience, lifetime, revocation, saved state and counters. Keep the API's UUID tokens and identifiers. Decode at URL boundaries and pass the original UUIDs to the existing services. Continue to restrict anonymous reading to the existing public surface. Preserve validated discussion targets across sign-in.

This updates the URL forms in the workspace, folder, source and named-recipient sharing designs. No schema or data migration is required. Deploy readers before distributing new URLs. An external gateway that validates share paths must admit both UUIDs and the 22-character alphabet on the same route. Rollback must retain both readers for links already distributed.

For a rolling deployment, set `KM_COMPACT_URLS_ENABLED=false` on all instances initially. Once all instances accept the new paths, remove that override and restart. To resume emitting the original URLs, restore the override and restart without reverting the readers. This leaves Team permissions unchanged. Refresh existing browser tabs to pick up the new output format.
