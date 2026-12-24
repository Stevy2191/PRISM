#!/usr/bin/env bash
# Restores a PRISM backup on this machine, replacing the data PRISM has here.
# On a new machine, run ./setup.sh first.
#
#   ./restore.sh path/to/prism-2026-12-24-020000.prismbackup
set -euo pipefail

die() { echo "ERROR: $*" >&2; exit 1; }

[[ $# -eq 1 ]] || die "Usage: ./restore.sh <backup file>"
[[ -f "$1" ]] || die "No such file: $1"
[[ -r "$1" ]] || die "You can't read $1. Run this with sudo."
FILE="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"

cd "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[[ -f .env ]] || die "PRISM isn't set up here. Run ./setup.sh first."
if docker compose version &>/dev/null; then
  COMPOSE="docker compose"
elif command -v docker-compose &>/dev/null; then
  COMPOSE="docker-compose"
else
  die "Docker Compose is not installed."
fi

echo "This replaces ALL data in this PRISM with $(basename "$FILE")."
read -r -p 'Type "restore" to continue: ' CONFIRM
[[ "$CONFIRM" == restore ]] || { echo "Nothing was changed."; exit 0; }
read -r -s -p "The backup's password: " BACKUP_PASSWORD
echo
export BACKUP_PASSWORD

# Nothing may use the data while it is replaced. The file goes in through
# standard input: the container's own user may not be allowed to read it here.
$COMPOSE stop frontend backend
if ! SECRETS="$($COMPOSE run --rm -T -e BACKUP_PASSWORD backend \
  sh -c 'cat >/tmp/restore.prismbackup && exec node scripts/restore.js /tmp/restore.prismbackup' <"$FILE")"; then
  $COMPOSE up -d
  die "The restore didn't finish; the reason is above. PRISM is starting again."
fi
unset BACKUP_PASSWORD

# The restored data is encrypted with the backup's secrets, so .env takes them.
umask 077 # copies of .env are private from the first byte
rm -f .env.before-restore .env.new
cp .env .env.before-restore
for KEY in SESSION_SECRET ENCRYPTION_KEY; do
  VALUE="$(sed -n "s/^${KEY}=//p" <<<"$SECRETS")"
  grep -v "^${KEY}=" .env >.env.new || true
  [[ -z "$VALUE" ]] || echo "${KEY}=${VALUE}" >>.env.new
  # Written into the same file, so its owner and permissions stay.
  cat .env.new >.env
  rm .env.new
done

$COMPOSE up -d
echo "Restored. Everyone signs in again. The old settings are in .env.before-restore; delete it once PRISM works."
