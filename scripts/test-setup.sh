#!/usr/bin/env bash
# Runs setup.sh with stand-ins for Docker and curl, and checks what it leaves
# in .env. Then checks the compose files refuse to run without passwords.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
fail() { echo "FAILED: $*" >&2; exit 1; }
mode() { stat -c %a "$1"; }

mkdir -p "$WORK/bin" "$WORK/prism"
printf '#!/bin/sh\nexit 0\n' | tee "$WORK/bin/docker" >"$WORK/bin/curl"
chmod +x "$WORK/bin/docker" "$WORK/bin/curl"
cp "$REPO/setup.sh" "$WORK/prism"
cd "$WORK/prism"
setup() { printf '%s\n' "$@" | PATH="$WORK/bin:$PATH" bash ./setup.sh >"$WORK/out" 2>&1 || { cat "$WORK/out"; fail "setup.sh stopped"; }; }
umask 022
unset DB_PASSWORD DB_ROOT_PASSWORD # they would win over .env

# A new install: admin, made-up password, port, no Active Directory, plain HTTP.
setup admin "" 18080 n 3
[[ "$(mode .env)" == 600 ]] || fail ".env can be read by others ($(mode .env))"
grep -qx 'BOOTSTRAP_LOCAL_PASSWORD=' .env || fail "the administrator's password stayed in .env"
grep -q 'Password:.*[0-9a-f]\{20\}' "$WORK/out" || fail "the made-up password wasn't shown"
grep -Eq '^DB_PASSWORD=[0-9a-f]{64}$' .env || fail "no database password"
grep -Eq '^DB_ROOT_PASSWORD=[0-9a-f]{64}$' .env || fail "no database root password"

# An older install, kept as it is: made private, given a backup password, the
# administrator's password removed only on a yes.
sed -i 's/^BOOTSTRAP_LOCAL_PASSWORD=.*/BOOTSTRAP_LOCAL_PASSWORD=from-before/' .env
sed -i '/^BACKUP_PASSWORD=/d' .env
chmod 644 .env
setup n n
grep -Eq '^BACKUP_PASSWORD=.{16}' .env || fail "an existing .env got no backup password"
[[ "$(mode .env)" == 600 ]] || fail "an existing .env stayed readable by others"
grep -qx 'BOOTSTRAP_LOCAL_PASSWORD=from-before' .env || fail "the password was removed without a yes"
setup n y
grep -qx 'BOOTSTRAP_LOCAL_PASSWORD=' .env || fail "the password wasn't removed after a yes"
grep -Eq '^DB_PASSWORD=[0-9a-f]{64}$' .env || fail "the database password was lost"

# Run again while PRISM is up: its own port isn't "in use". Another program's is.
printf '#!/bin/sh\necho "LISTEN 0 4096 0.0.0.0:18080 0.0.0.0:*"\n' >"$WORK/bin/ss"
printf '#!/bin/sh\ncase "$*" in *"port frontend 80"*) echo 0.0.0.0:18080 ;; esac\n' >"$WORK/bin/docker"
chmod +x "$WORK/bin/ss"
setup n
grep -qx 'APP_PORT=18080' .env || fail "a running PRISM was moved to another port"
printf '#!/bin/sh\nexit 0\n' >"$WORK/bin/docker"
setup n 18081
grep -qx 'APP_PORT=18081' .env || fail "a port another program uses was kept"
rm "$WORK/bin/ss" "$WORK/bin/docker"

# The compose files need both database passwords.
if docker compose version >/dev/null 2>&1; then
  for file in docker-compose.yml docker-compose.dev.yml; do
    cp "$REPO/$file" .
    docker compose -f "$file" config -q || fail "$file doesn't accept setup.sh's .env"
    for name in DB_PASSWORD DB_ROOT_PASSWORD; do
      cp .env .env.good
      sed -i "s/^$name=.*/$name=/" .env
      docker compose -f "$file" config -q 2>"$WORK/err" && fail "$file runs without $name"
      grep -q "Set $name in .env" "$WORK/err" || fail "$file doesn't say what is missing: $(cat "$WORK/err")"
      mv .env.good .env
    done
  done
fi
echo "setup.sh: all checks passed"
