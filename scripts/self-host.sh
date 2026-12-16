#!/usr/bin/env bash
# Single-operator Compose installation. Keep the development .env out of Compose.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
config=.env.self-hosted

secret() {
  od -An -N32 -tx1 /dev/urandom | tr -d ' \n'
}

initialize() {
  if [[ ! -e "$config" ]]; then
    # Install atomically so concurrent starts never replace existing passwords.
    tmp=$(mktemp "$config.XXXXXX")
    trap 'rm -f "$tmp"' EXIT
    for key in KH_ROOT_PASSWORD KH_DB_PASSWORD KH_SITE_PASSWORD; do
      printf '%s=%s\n' "$key" "$(secret)" >> "$tmp"
    done
    ln "$tmp" "$config"
    rm "$tmp"
    trap - EXIT
    echo "Created $config. Save it securely. Use any username and KH_SITE_PASSWORD to sign in."
  fi
}

compose() {
  docker compose --env-file "$config" -f compose.self-hosted.yaml "$@"
}

case "${1:-}" in
  init) initialize; compose config --quiet ;;
  up)
    initialize
    shift
    compose up -d --wait --wait-timeout 180 "$@"
    echo "Ready on $(compose port app 3000). Find KH_SITE_PASSWORD in $config."
    ;;
  compose) shift; compose "$@" ;;
  *) echo "Usage: bash scripts/self-host.sh init | up [Compose options] | compose COMMAND" >&2; exit 2 ;;
esac
