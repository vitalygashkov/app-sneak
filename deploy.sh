#!/bin/bash
# Updates the bot on a Linux server to a commit from main and restarts its service. See "Deploy on push" in README.md.
# GitHub Actions runs it over SSH. authorized_keys limits its key to this script, so the commit arrives in
# SSH_ORIGINAL_COMMAND. To run it by hand: ./deploy.sh <full commit SHA>
set -euo pipefail

# A function is read whole before it runs, so git can safely update this file meanwhile
main() {
  local sha=${SSH_ORIGINAL_COMMAND:-${1:-}}
  [[ $sha =~ ^[0-9a-f]{40}$ ]] || { echo "Expected a full commit SHA" >&2; exit 1; }

  # systemctl --user needs it, and SSH doesn't always set it
  export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
  cd "$(dirname "${BASH_SOURCE[0]}")"
  exec 9> .git/deploy.lock
  flock -w 120 9

  git fetch -q origin main
  git merge-base --is-ancestor "$sha" origin/main || { echo "$sha is not on main" >&2; exit 1; }
  git merge -q --ff-only "$sha"
  npm ci --omit=dev --no-fund --no-audit
  npm run service:install

  # A crashed bot waits 30 seconds before restarting, so it isn't active here
  sleep 10
  systemctl --user is-active app-sneak || { journalctl --user -u app-sneak -n 20 --no-pager -o cat >&2 || true; exit 1; }
  echo "Deployed $(git log -1 --format='%h %s')"
}

main "$@"; exit
