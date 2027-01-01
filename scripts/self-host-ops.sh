#!/usr/bin/env bash
# Operate only on the single-operator Compose project. Do not source credentials.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."

compose() {
  bash scripts/self-host.sh compose "$@"
}

fail() {
  echo "$*" >&2
  exit 1
}

# Use the database-scoped account inside the database container. Keep the
# password out of process arguments, shell interpolation and backup files.
sql() {
  compose exec -T db sh -ec '
    export MYSQL_PWD="$MARIADB_PASSWORD"
    exec mariadb --binary-mode --batch --skip-column-names --user="$MARIADB_USER" "$MARIADB_DATABASE"
  '
}

schema() {
  local version
  version=$(sql <<< "SELECT IF(COUNT(*) > 0 AND SUM(state <> 'APPLIED') = 0, MAX(version), 0) FROM schema_migrations;")
  [[ "$version" =~ ^[1-9][0-9]*$ ]] || fail "The migration ledger is empty or has unfinished migrations."
  echo "$version"
}

digest() {
  if command -v sha256sum >/dev/null; then
    sha256sum < "$1" | cut -d ' ' -f 1
  else
    shasum -a 256 < "$1" | cut -d ' ' -f 1
  fi
}

backup() {
  local version snapshot
  version=$(schema)
  mkdir -p backups
  snapshot=$(mktemp -d "backups/$(date -u +%Y%m%dT%H%M%SZ)-XXXXXXXX")
  # Never advertise an incomplete snapshot. A failed pipeline leaves no manifest.
  compose exec -T db sh -ec '
    export MYSQL_PWD="$MARIADB_PASSWORD"
    exec mariadb-dump --user="$MARIADB_USER" --single-transaction --quick --hex-blob \
      --skip-add-drop-table --skip-add-locks --skip-lock-tables --no-tablespaces "$MARIADB_DATABASE"
  ' | gzip -c > "$snapshot/database.sql.gz"
  gzip -t "$snapshot/database.sql.gz"
  [[ "$(schema)" == "$version" ]] || fail "Schema changed during backup. Retry without concurrent upgrades."
  digest "$snapshot/database.sql.gz" > "$snapshot/SHA256"
  echo "$version" > "$snapshot/schema"
  printf '%s\n' "$snapshot"
}

restore() {
  local dir=${1:-} version expected count app
  [[ -n "$dir" && -f "$dir/schema" && -f "$dir/SHA256" && -f "$dir/database.sql.gz" ]] ||
    fail "Supply a complete backup directory with BACKUP=backups/..."
  version=$(cat "$dir/schema")
  expected=$(cat "$dir/SHA256")
  [[ "$version" =~ ^[1-9][0-9]*$ && "$expected" =~ ^[0-9a-f]{64}$ ]] || fail "Invalid backup metadata."
  [[ "$(digest "$dir/database.sql.gz")" == "$expected" ]] || fail "Backup checksum mismatch."
  gzip -t "$dir/database.sql.gz"
  app=$(compose ps --all -q app)
  [[ -z "$app" ]] || fail "Restore requires a fresh Compose project with no app container."
  compose up -d --no-recreate --wait --wait-timeout 180 db
  count=$(sql <<< "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE();")
  [[ "$count" == 0 ]] || fail "Refusing to restore over a non-empty database."
  gzip -dc "$dir/database.sql.gz" | sql
  [[ "$(schema)" == "$version" ]] || fail "Restored migration ledger differs from backup."
  echo "Restored schema $version. Start the matching app version and run make doctor."
}

doctor() {
  local version
  compose config --quiet
  version=$(schema)
  compose exec -T app node -e '
    (async () => {
      const base = "http://127.0.0.1:3000";
      const health = await fetch(base + "/api/health");
      if (!health.ok || !(await health.json()).ok) throw Error("Database health check failed");
      const endpoint = base + "/api/workspaces";
      if ((await fetch(endpoint)).status !== 401) throw Error("Expected a private workspace");
      const authorization = "Basic " + Buffer.from("owner:" + process.env.KM_SITE_PASSWORD).toString("base64");
      if (!(await fetch(endpoint, { headers: { authorization } })).ok) throw Error("Workspace access failed");
    })().catch(error => { console.error(error.message); process.exitCode = 1; });
  '
  echo "Schema $version applied. Database, site password and workspace access verified."
}

reindex_links() {
  # The bundled CLI runs inside the app container against its private database
  # configuration; no database port is published to the host.
  compose exec -T app node reindex.mjs
}

make_image_copies() {
  # As above: bundled, and run where the private database can be reached.
  compose exec -T app node image-copies.mjs "$@"
}

upgrade() {
  local images
  doctor
  images=$(compose config --images)
  if grep -Fxq knowledge-hub:local <<< "$images"; then
    compose build --pull app
  else
    compose pull --policy always app
  fi
  # Keep the old container until the backup succeeds. Never roll an old binary
  # back onto a database that may already have run newer migrations.
  compose stop app
  if ! bash scripts/self-host-ops.sh backup; then
    compose start app
    fail "Backup failed. Aborted before migrating."
  fi
  compose up -d --wait --wait-timeout 180 --no-build --pull never
  # Extraction-rule bumps make every older index row stale. Repair after the new
  # runtime is healthy; a failure leaves the upgraded app running and is rerunnable.
  if ! reindex_links; then
    fail "Link index repair failed. The upgraded app is running; do not roll back or downgrade it. Fix the error above, then rerun 'make reindex-links' (or 'bash scripts/self-host-ops.sh reindex-links'). Repaired documents are kept; the rest stay stale."
  fi
  doctor
}

case "${1:-}" in
  backup) backup ;;
  restore) restore "${2:-}" ;;
  reindex-links)
    reindex_links ||
      fail "Link index repair failed. The app stays running; fix the error above and rerun 'make reindex-links' (or 'bash scripts/self-host-ops.sh reindex-links'). Repaired documents are kept; the rest stay stale."
    ;;
  image-copies)
    shift
    make_image_copies "$@" ||
      fail "Some images have no smaller copies yet. They load at full size. Fix the error above and rerun 'make image-copies'."
    ;;
  doctor) doctor ;;
  upgrade) upgrade ;;
  *) fail "Usage: bash scripts/self-host-ops.sh backup | restore DIRECTORY | reindex-links | image-copies [--dry-run] | doctor | upgrade" ;;
esac
