#!/usr/bin/env bash
# Which Task API runs on this host: TypeScript (the default) or Rust (ADR 5099; runbook infra/docs/runbooks/rust-api-switch.md).
#   sudo /opt/shrincs/current/host/rust/shrincs-server.sh status
#   sudo /opt/shrincs/current/host/rust/shrincs-server.sh rust
#   sudo /opt/shrincs/current/host/rust/shrincs-server.sh typescript
# `rust` also installs this file as /usr/local/sbin/shrincs-server, so that the way back does not depend on a release.
#
# The choice is one systemd drop-in for shrincs-api.service, and no drop-in is TypeScript. It names the release it was made for:
# on any other release, with or without a Rust binary, the same drop-in starts TypeScript. It stays in /run until Rust is healthy,
# so a reboot in the middle of a switch also ends on TypeScript.
# Exit codes: 0 done, 1 refused or went back to TypeScript, 2 wrong usage, 3 TypeScript is not healthy either.
set -euo pipefail

PREFIX=/opt/shrincs
UNIT=shrincs-api.service
ENV_FILE=/etc/shrincs/api.env
KEPT=/etc/systemd/system/$UNIT.d/50-rust.conf
TRIAL=/run/systemd/system/$UNIT.d/50-rust.conf
CMD=/usr/local/sbin/shrincs-server
# Seconds until the Rust API must be healthy. It imports the content before it listens. The secrets and the stop come on top.
TIMEOUT=${SHRINCS_SWITCH_TIMEOUT:-120}

say() { echo "shrincs-server: $*" 2>/dev/null || true; logger -t shrincs-server -- "$*" || true; }
die() { say "$1"; exit "${2:-1}"; }
usage() { echo "usage: shrincs-server status | rust | typescript" >&2; exit 2; }

[ "$#" -eq 1 ] || usage
case "$1" in status|rust|typescript) ;; *) usage ;; esac
[ "$(id -u)" -eq 0 ] || { echo "shrincs-server: run with sudo" >&2; exit 1; }
[[ "$TIMEOUT" =~ ^[1-9][0-9]{0,3}$ ]] || die "SHRINCS_SWITCH_TIMEOUT must be a number of seconds" 2
PORT=$(sed -n 's/^API_PORT=\([0-9]*\)[[:space:]]*$/\1/p' "$ENV_FILE" | tail -n 1)
PORT=${PORT:-8080}

pid() { systemctl show -p MainPID --value "$UNIT"; }
# The program that runs, not the one that was asked for.
running() {
  local p; p=$(pid)
  case "$(readlink "/proc/$p/exe" 2>/dev/null || true)" in
    */bin/shrincs-api|*/bin/shrincs-api\ *) echo rust ;;
    */bin/bun|*/bin/bun\ *) echo typescript ;;
    *) echo nothing ;;
  esac
}
healthy() { curl -fsS --max-time 2 --noproxy '*' "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1; }
# The release in the drop-in, or nothing.
chosen() { cat "$KEPT" "$TRIAL" 2>/dev/null | sed -n 's/^# release: //p' | tail -n 1 || true; }

# wait_for rust|typescript: healthy three times in a row. Rust gets one try: a process that ended is a failed switch.
wait_for() {
  local limit=$TIMEOUT end good=0 first=0 p
  [ "$1" = rust ] || limit=300 # There is nothing else to go back to. The same as install.sh.
  end=$((SECONDS + limit))
  while [ "$SECONDS" -lt "$end" ]; do
    p=$(pid)
    [ "$first" != 0 ] || first=$p
    if [ "$1" = rust ] && { [ "$p" = 0 ] || [ "$p" != "$first" ]; }; then say "the Rust API ended"; return 1; fi
    if healthy && [ "$(running)" = "$1" ]; then good=$((good + 1)); else good=0; fi
    [ "$good" -lt 3 ] || return 0
    sleep 1
  done
  say "not healthy within $limit s"
  return 1
}

to_typescript() {
  rm -f "$KEPT" "$TRIAL"
  systemctl daemon-reload
  systemctl restart "$UNIT" || say "the first start failed; systemd tries again"
  wait_for typescript
}

status() {
  local p choice current; p=$(pid); choice=$(chosen); current=$(basename "$(readlink -f "$PREFIX/current")")
  echo "running:  $(running) (pid $p, healthz $(healthy && echo ok || echo FAILS))"
  echo "release:  $current ($([ -x "$PREFIX/current/bin/shrincs-api" ] && echo "has the Rust API" || echo "without the Rust API"))"
  if [ -z "$choice" ]; then echo "choice:   typescript (the default)"
  elif [ "$choice" != "$current" ]; then echo "choice:   rust, but only for release $choice: this release runs typescript"
  elif [ -f "$KEPT" ]; then echo "choice:   rust"
  else echo "choice:   rust, on trial: a switch is running or was cut short"; fi
  [ "$p" = 0 ] || journalctl -q -o cat "_PID=$p" -u "$UNIT" 2>/dev/null | grep -E '"msg":"(content\.boot|clients)"|listening on|ALERT' | tail -n 12 | sed 's/^/log:      /' || true
}

switch_to_rust() {
  local rel version
  rel=$(readlink -f "$PREFIX/current"); version=$(basename "$rel")
  [ -x "$rel/bin/shrincs-api" ] || die "release $version has no Rust API (it was packaged without --rust-api)"
  if [ "$(running)" = rust ] && [ -f "$KEPT" ] && [ "$(chosen)" = "$version" ] && healthy; then say "the Rust API runs already"; return 0; fi
  # Everything that can be checked while TypeScript still serves.
  (cd "$rel" && grep -E '  (bin/shrincs-api|host/rust/.*)$' SHA256SUMS | sha256sum --quiet --strict -c) || die "the files of the Rust API do not match SHA256SUMS"
  systemd-run --quiet --pipe --wait --collect --uid=shrincs --gid=shrincs -p EnvironmentFile="$ENV_FILE" "$rel/host/rust/start.sh" --check \
    || die "nothing changed: the Rust API cannot start here"
  install -o root -g root -m 0755 "$rel/host/rust/shrincs-server.sh" "$CMD.tmp" && mv -f "$CMD.tmp" "$CMD"

  rm -f "$KEPT"
  install -d -m 0755 "$(dirname "$TRIAL")" "$(dirname "$KEPT")"
  # -ef: the same file. False when the release changed or its binary is gone.
  cat > "$TRIAL" <<EOF
# Written by shrincs-server. Remove it with: shrincs-server typescript
# release: $version
[Service]
ExecStart=
ExecStart=/bin/sh -c 'if [ $PREFIX/current/bin/shrincs-api -ef $PREFIX/releases/$version/bin/shrincs-api ]; then exec $PREFIX/current/host/rust/start.sh; fi; exec $PREFIX/current/bin/bun $PREFIX/current/app/server.js'
EOF
  say "switching to the Rust API of release $version"
  if systemctl daemon-reload && systemctl restart "$UNIT" && wait_for rust; then
    install -o root -g root -m 0644 "$TRIAL" "$KEPT.tmp" && mv -f "$KEPT.tmp" "$KEPT" && rm -f "$TRIAL" && systemctl daemon-reload \
      || say "WARNING: the choice could not be kept in $KEPT: the next reboot starts TypeScript"
    say "the Rust API is healthy"
    return 0
  fi
  say "going back to TypeScript; see: journalctl -u $UNIT"
  to_typescript && die "went back: the TypeScript API is healthy"
  die "THE TYPESCRIPT API IS NOT HEALTHY EITHER. systemd keeps trying; see journalctl -u $UNIT" 3
}

if [ "$1" = status ]; then status; exit 0; fi
# A lost session must not end the switch: what cannot be shown is still in the journal.
trap '' PIPE HUP
# The switch runs as a unit of its own: it goes on when this session ends, and a second one cannot start beside it.
if [ "${SHRINCS_SWITCH_UNIT:-}" != 1 ]; then
  case "$(systemctl show -p ActiveState --value shrincs-server-switch.service)" in
    active|activating|deactivating) die "another switch is running: journalctl -f -t shrincs-server" ;;
  esac
  exec systemd-run --quiet --pipe --wait --collect --unit=shrincs-server-switch \
    -E SHRINCS_SWITCH_UNIT=1 -E SHRINCS_SWITCH_TIMEOUT="$TIMEOUT" "$(readlink -f "${BASH_SOURCE[0]}")" "$1"
fi
if [ "$1" = rust ]; then switch_to_rust; exit 0; fi
if [ "$(running)" = typescript ] && healthy; then
  # It may run because of a release the choice was not made for: forget the choice, without a restart.
  if [ -n "$(chosen)" ]; then rm -f "$KEPT" "$TRIAL"; systemctl daemon-reload; fi
  say "the TypeScript API runs already"; exit 0
fi
say "switching to the TypeScript API"
to_typescript || die "THE TYPESCRIPT API IS NOT HEALTHY. systemd keeps trying; see journalctl -u $UNIT" 3
say "the TypeScript API is healthy"
