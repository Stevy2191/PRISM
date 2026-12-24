#!/usr/bin/env bash
# Backs up one PRISM and restores it into another, the way someone would: two
# installs with their own secrets, and restore.sh. GitHub runs this on every
# pull request. Needs Docker and a backend image:
#
#   scripts/test-restore.sh prism-backend-test
set -euo pipefail

IMAGE="${1:?Usage: scripts/test-restore.sh <backend image>}"
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="$(mktemp -d)"
OLD="$WORK/prism-restore-old"
NEW="$WORK/prism-restore-new"

cleanup() {
  for dir in "$OLD" "$NEW"; do
    (cd "$dir" 2>/dev/null && docker compose down --volumes --timeout 1) >/dev/null 2>&1 || true
  done
  rm -rf "$WORK" 2>/dev/null || sudo -n rm -rf "$WORK" || true # backups belong to the container's user
}
trap cleanup EXIT
fail() { echo "FAILED: $*" >&2; docker compose logs --tail=40 backend >&2 || true; exit 1; }

install() { # folder, backup password
  mkdir -p "$1"
  cp "$REPO/docker-compose.yml" "$REPO/restore.sh" "$1"
  cd "$1"
  cat >docker-compose.override.yml <<YML
services:
  backend: { image: "$IMAGE", pull_policy: never }
  frontend: { profiles: [unused] }
  clamav: { profiles: [unused] }
YML
  cat >.env <<ENV
DB_PASSWORD=$(openssl rand -hex 16)
DB_ROOT_PASSWORD=$(openssl rand -hex 16)
SESSION_SECRET=$(openssl rand -hex 32)
ENCRYPTION_KEY=$(openssl rand -hex 32)
BACKUP_PASSWORD=$2
UPLOAD_DIR=/uploads
CLAMAV_ENABLED=false
ENV
  docker compose up -d --quiet-pull
}
healthy() {
  for _ in $(seq 1 90); do
    [[ "$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q backend)" 2>/dev/null)" == healthy ]] && return 0
    sleep 2
  done
  fail "PRISM didn't start in $PWD"
}
sql() { docker compose exec -T mariadb sh -c 'exec mariadb -N -uroot -p"$MARIADB_ROOT_PASSWORD" "$MARIADB_DATABASE"' <<<"$1"; }
setting() { grep "^$1=" .env; }

echo "== Two installs"
install "$OLD" old-backup-password
install "$NEW" new-backup-password
healthy
cd "$OLD"; healthy

echo "== Back up the first"
sql "INSERT INTO SystemSettings (\`key\`, value) VALUES ('test.restore', 'Zoë 🖨️')"
docker compose exec -T -u node backend sh -c 'mkdir -p /uploads/1 && echo "an attachment" >/uploads/1/file.txt'
docker compose exec -T -u node backend npm run --silent backup || fail "no backup made"
cp "$(ls backups/*.prismbackup)" "$WORK/moved.prismbackup" 2>/dev/null || sudo -n cp backups/*.prismbackup "$WORK/moved.prismbackup"
chmod a+r "$WORK/moved.prismbackup" 2>/dev/null || sudo -n chmod a+r "$WORK/moved.prismbackup"
SECRETS="$(setting SESSION_SECRET; setting ENCRYPTION_KEY)"
docker compose down --volumes --timeout 1 # the first machine is gone

echo "== A wrong password changes nothing"
cd "$NEW"
sql "INSERT INTO SystemSettings (\`key\`, value) VALUES ('test.kept', 'yes')"
printf 'restore\nnot-the-password\n' | ./restore.sh "$WORK/moved.prismbackup" 2>"$WORK/wrong.log" && fail "a wrong password was accepted"
grep -i "Not restored:.*password" "$WORK/wrong.log" || { cat "$WORK/wrong.log"; fail "it failed for another reason"; }
[[ "$(sql "SELECT value FROM SystemSettings WHERE \`key\` = 'test.kept'")" == yes ]] || fail "data changed after a wrong password"

echo "== Restore onto the second"
printf 'restore\nold-backup-password\n' | ./restore.sh "$WORK/moved.prismbackup" || fail "the restore failed"
healthy
[[ "$(sql "SELECT value FROM SystemSettings WHERE \`key\` = 'test.restore'")" == 'Zoë 🖨️' ]] || fail "the data isn't there"
[[ -z "$(sql "SELECT value FROM SystemSettings WHERE \`key\` = 'test.kept'")" ]] || fail "old data is still there"
[[ "$(docker compose exec -T -u node backend cat /uploads/1/file.txt)" == "an attachment" ]] || fail "the attachment isn't there"
[[ "$(setting SESSION_SECRET; setting ENCRYPTION_KEY)" == "$SECRETS" ]] || fail ".env doesn't have the backup's secrets"
grep -q '^BACKUP_PASSWORD=new-backup-password$' .env || fail ".env lost a setting"
[[ "$(stat -c %a .env.before-restore)" == 600 ]] || fail "others can read .env.before-restore"
echo "== A backup made on one install restored onto another"
