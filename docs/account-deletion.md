# Delete a Knowledge Hub account

**English** · [繁體中文](account-deletion.zh-TW.md)

## Delete your account with Google sign-in

**This is permanent.** Save a copy of anything you want to keep first. Anyone using your share links will lose access. Your Google account and the files in folders you imported from stay intact.

1. Open **My Space**. On a phone, open the menu first.
2. Select your name at the bottom of the sidebar, then **Delete account…**. Check the displayed name and read the warning. Choose **Cancel** or press Escape to leave without deleting.
3. Type `DELETE` exactly and select **Delete account**. After deletion you return to the sign-in page. A later Google sign-in creates a new, empty Hub account.

![The signed-in account menu with Delete account above Sign out](images/2027-01-02-account/after-desktop-menu.png)

![Confirmation with the account name, retention warning and typed phrase](images/2027-01-02-account/after-desktop-confirmation.png)

[Phone menu](images/2027-01-02-account/after-mobile-menu.png) · [Phone confirmation](images/2027-01-02-account/after-mobile-confirmation.png)

If the account changed in another tab, reload and check who is signed in. If the connection fails during deletion, the server may already have finished. Check the session or ask the operator to verify the previous Hub ID before trying again. Signing in again can create a new account.

## What disappears

The Hub removes the following from its live database in one transaction.

- Your profile, sign-in links, memberships, personal settings, feedback, reading activity and saved shares.
- My Space, including archived items, notes, draft data, revisions, imported files and previews, image bytes, indexes, share links, grants, discussions and saved references to those shares.
- Task results and their history, search data, export connections and API credentials. Remove local copies of those credentials too.
- Your review text, follows, mentions, proposals and named access on other people’s shares. Existing sessions lose access, including on other devices.

## What can remain

- Other people keep their workspaces, notes, replies and shared history. Your removed comments leave placeholders so replies still make sense. Required historical attribution becomes a shared **Deleted account** marker. Team content, including images saved into surviving revisions, stays with its workspace.
- Quotations, exported or downloaded copies, files on your computer and copies in other systems remain under their holders’ control.
- The deleting browser tries to clear this account’s drafts, searches, templates, folder handles and diagram cache. Other open tabs for that account are told to leave. The server cannot wipe offline devices, browser history, blocked storage or all older caches. Older unsent reviews without an account identifier stay in the tab until its session ends. Signed-in editors ignore those drafts. Close old tabs and clear site data in other browser profiles as needed. Clearing all site data affects everyone using that profile.
- Backup copies and operational logs follow the operator’s retention policy. Ask the operator for the applicable period. A deletion does not immediately rewrite existing backups.

## Operator procedure for self-hosted and company accounts

Local and company SSO installations disable the web action. A shared site password may represent several people. Only a trusted operator with database access should run this procedure. It also works when a Google account can no longer sign in. Accounts linked to multiple sign-in providers require operator verification and deletion.

1. Verify the request and the exact **Hub user UUID** privately. Confirm which database and environment hold the account. For a shared Local identity, deletion removes the whole shared My Space. Resolve ownership with all affected people first. Give each Team another direct owner before deleting its last owner.
2. Disable the target’s sign-in and reprovisioning. Revoke SSO sessions with the identity provider. Stop app instances, workers and sending agents. For Google deployments, pause incoming requests during operator maintenance. Keep MariaDB running. Use application code and a database upgraded through migration `043`. This migration reserves the all-zero UUID for shared history. If an existing user or employee ID uses it, resolve the conflict before upgrading.
3. Run a preview. Verify the database, UUID, employee ID, display name and personal workspace ID. The preview contains personal information. Keep it out of shared logs. A missing workspace is possible for an account that never opened My Space.
4. Run with `--apply` in a trusted interactive terminal. Recheck the target and enter `DELETE <Hub UUID> FROM <database>` exactly as shown. Piped input is refused. A mistyped phrase makes no changes.
5. Run the preview again. **No account has that Hub ID** is the expected result and exits with a nonzero status. A database error does not establish deletion. Investigate any unexpected result before restarting. Keep foreign keys enabled. A conflicting reference or last-owner check rolls back the transaction.

### Standard Docker Compose installation

From the installation directory, use the original deployment configuration and the upgraded app image. The database stays on its private network. This example uses the default Local UUID. Replace it if you have configured a different one.

```bash
bash scripts/self-host.sh compose stop app
hub_id=0199f000-0000-7000-8000-000000000001
bash scripts/self-host.sh compose run --rm --no-deps app node /app/delete-account.mjs --database knowledge_hub --user-id "$hub_id"
bash scripts/self-host.sh compose run --rm --no-deps app node /app/delete-account.mjs --database knowledge_hub --user-id "$hub_id" --apply
bash scripts/self-host.sh compose run --rm --no-deps app node /app/delete-account.mjs --database knowledge_hub --user-id "$hub_id"
```

Leave the app stopped if you are retiring the installation. To start a new Local account, first replace `KH_SITE_PASSWORD` in the protected `.env.self-hosted` file. Set `KH_LOCAL_ID` to a fresh UUID and `KH_LOCAL_EMP_ID` to a new unique identifier in that file. Check for shell overrides. Reusing the old settings would provision the same identity again. Restart with `bash scripts/self-host.sh up --no-build --pull never`. See [self-hosting](operations/self-hosting.md).

### Source installation

Use the deployed revision with dependencies installed and the intended private database configuration. The helper uses `KM_DB_URL` if set, otherwise the normal `KM_DB_*` settings. Verify the host as well as the database name. For a managed database, use the direct connection with certificate verification. Keep credentials out of the command line.

```bash
node_modules/.bin/tsx scripts/db/delete-account.ts --database "$database" --user-id "$hub_id"
node_modules/.bin/tsx scripts/db/delete-account.ts --database "$database" --user-id "$hub_id" --apply
```

Keep the old identity disabled. Before restarting company SSO, remove the deleted UUID from any explicit `KM_COMPANY_SSO_ROLLOUT_USER_IDS` list. A missing user fails the readiness check. Leaving the list empty selects every current Hub user, so confirm that scope if removing its last entry. If continuing with Local sign-in, rotate `KM_SITE_PASSWORD`, `KM_LOCAL_ID` and `KM_LOCAL_EMP_ID` before restarting.

### Backups and restores

Restrict access to backup sets and expire them on the published schedule. Keep only the minimum protected record needed to honor deletions while older backups exist. For self-service requests, capture committed removals from the `users` table in a protected deletion register outside the backup set. Keep only the Hub ID and deletion time, excluding the all-zero history marker. The app does not retain a personal deletion log. If the current live database is available, compare its Hub user IDs against the candidate backup offline to identify missing accounts. Verify the differences against the deployment’s records. If the deletion history cannot be established, keep the restored copy offline.

Before allowing access to a restored database, apply current migrations, replay subsequent deletions by the original Hub IDs offline, verify the results and invalidate any restored credentials. Remove obsolete records when the last affected backup expires.
