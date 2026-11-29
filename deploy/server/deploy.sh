#!/usr/bin/env bash
# Deploys one version: two images, named by their digests (design decision 7).
#
#   deploy.sh <digest of the API image> <digest of the web image>
#
# 1. Pulls the two images, unless both are already on this server's disk: so
#    going back to the previous version, or starting the running one again,
#    needs neither the registry nor a sign-in to it that still works.
# 2. Runs the database migrations in a container of the new API image that is
#    given the database address and nothing else. If they fail it stops here,
#    and the version that is running has not been touched.
# 3. Starts the two containers and waits for the API to say it is ready.
# 4. If it does not, starts the previous version again, and fails.
# 5. Notes which version is running and which one ran before, and removes the
#    images of every older version.
#
# WHAT IT PRINTS. One line: "deploy: ok", or "deploy: failed (<kind>)". Never
# a log line, a setting or a name, because the deploy workflow shows this
# output in a public place. The details are in /var/lib/pilot/deploy.log,
# which only root can read; look at them on the server.
#
# The kinds of failure:
#   arguments                       not two digests
#   not-root, busy                  not run as root; another deploy is running
#   pull                            an image could not be fetched
#   settings                        the secrets are missing, the stored database address does
#                                   not check the database's certificate (it was not written by
#                                   set-secret), or the web image holds no usable settings for
#                                   the API, or a setting this script does not know
#   migration                       the migrations failed; nothing was changed
#   not-ready-previous-restored     the new version did not become ready; the previous one runs again
#   not-ready-previous-not-restored the new version did not become ready, and neither did the previous one
#   not-ready-no-previous           the first version ever did not become ready
#   internal                        anything else
set -euo pipefail

# A deploy that has begun is finished, whatever happens to the connection it
# was asked over. Without this, a login that drops half way would stop the
# script between starting a version and noting which one is running.
trap '' HUP

# shellcheck source=deploy/server/lib.sh
source "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/lib.sh"

# How long the API is given to say it is ready, in seconds.
READY_TIMEOUT="${PILOT_READY_TIMEOUT:-120}"
LOG_FILE="$PILOT_STATE/deploy.log"

# The one line anybody outside the server sees. Whatever happens, exactly one
# is printed: if the script ends without having said anything, it says that.
REPORTED=0
finish() {
  REPORTED=1
  echo "$1"
  if [[ "$1" == "deploy: ok" ]]; then exit 0; fi
  exit 1
}
trap 'if [[ "$REPORTED" -eq 0 ]]; then echo "deploy: failed (internal)"; fi' EXIT

fail() {
  finish "deploy: failed ($1)"
}

note() {
  printf '%s %s\n' "$(date --utc +%Y-%m-%dT%H:%M:%SZ)" "$*" >> "$LOG_FILE"
}

# Copies the API's settings out of the web image that is about to run (see
# the top of compose.yaml), into a file beside the one in use.
extract_settings() {
  local found="$SETTINGS_FILE.found" line
  rm -f "$found"
  compose run --rm --no-deps -T settings > "$found" 2>> "$LOG_FILE" < /dev/null || return 1
  [[ -s "$found" ]] || return 1
  # Lines of NAME=value and nothing else: no quote, space or `$` that
  # whatever reads the file could take for more than text. And only names
  # that are settings of the API (lib.sh): the file becomes the environment
  # of the API's container, where other names mean other things.
  local name known
  while IFS= read -r line; do
    [[ "$line" =~ ^[A-Z][A-Z0-9_]*=[A-Za-z0-9._~:/@%+,=-]*$ ]] || return 1
    known=0
    for name in "${API_SETTING_NAMES[@]}"; do
      [[ "${line%%=*}" == "$name" ]] && known=1
    done
    if [[ "$known" -eq 0 ]]; then
      note "the web image holds a setting this server does not know: ${line%%=*}"
      return 1
    fi
  done < "$found"
  chmod 0644 "$found"
}

# Whether the stored database address is one that set-secret wrote: exactly
# one, ending in the full check of the database's certificate. All three
# containers that are given the address (the API, the migrations, an operator
# command) get it from this one file, so this one look covers them all.
database_address_is_protected() {
  local line found=0
  while IFS= read -r line; do
    [[ "$line" == DATABASE_URL=* ]] || continue
    found=$((found + 1))
    # The ending is the last thing in the address, as a setting of its own.
    [[ "$line" == "DATABASE_URL='postgres"*"://"*"?$DATABASE_PROTECTION'" ||
      "$line" == "DATABASE_URL='postgres"*"://"*"?"*"&$DATABASE_PROTECTION'" ]] || return 1
  done < "$DATABASE_FILE"
  [[ "$found" -eq 1 ]]
}

# Whether both images of the pair that API_DIGEST and WEB_DIGEST name are on
# this server's disk already.
images_are_here() {
  local reference count=0
  while IFS= read -r reference; do
    [[ "$reference" == *@sha256:* ]] || return 1
    docker image inspect "$reference" > /dev/null 2>&1 || return 1
    count=$((count + 1))
  done < <(compose config --images 2>> "$LOG_FILE")
  [[ "$count" -ge 2 ]]
}

# Starts the pair that API_DIGEST and WEB_DIGEST name, with the settings from
# its own web image, and waits until the API is ready.
bring_up() {
  extract_settings || return 2
  mv -f "$SETTINGS_FILE.found" "$SETTINGS_FILE"
  compose up --detach --no-build --pull never --wait --wait-timeout "$READY_TIMEOUT" web api \
    >> "$LOG_FILE" 2>&1 < /dev/null
}

# Removes the images of versions older than the two on record. Nothing here
# can make a deploy fail.
remove_older_images() {
  local keep=("$@") reference repository digest wanted kept
  local -A repositories=()
  while IFS= read -r reference; do
    repositories["${reference%@*}"]=1
  done < <(compose --profile one-off config --images 2>> "$LOG_FILE")
  while IFS=' ' read -r repository digest; do
    [[ -n "${repositories[$repository]:-}" && "$digest" =~ $DIGEST_PATTERN ]] || continue
    kept=0
    for wanted in "${keep[@]}"; do
      [[ "$digest" == "$wanted" ]] && kept=1
    done
    if [[ "$kept" -eq 0 ]]; then
      docker image rm "$repository@$digest" >> "$LOG_FILE" 2>&1 || true
    fi
  done < <(docker image ls --digests --no-trunc --format '{{.Repository}} {{.Digest}}' 2>> "$LOG_FILE")
}

main() {
  [[ "$(id -u)" -eq 0 ]] || fail not-root
  [[ $# -eq 2 && "$1" =~ $DIGEST_PATTERN && "$2" =~ $DIGEST_PATTERN ]] || fail arguments
  local new_api="$1" new_web="$2"

  mkdir -p "$PILOT_STATE"
  chmod 0700 "$PILOT_STATE"
  exec 9> "$PILOT_STATE/lock"
  flock --nonblock 9 || fail busy

  # Everything that follows is written down on the server, and only there.
  if [[ -f "$LOG_FILE" ]]; then mv -f "$LOG_FILE" "$LOG_FILE.1"; fi
  (umask 077 && : > "$LOG_FILE")
  # From here on, anything a command complains about goes there too.
  exec 2>> "$LOG_FILE"
  note "deploy of $new_api $new_web"

  # The arrangement names three files that must exist before it can be read.
  [[ -e "$SETTINGS_FILE" ]] || (umask 022 && : > "$SETTINGS_FILE")
  if [[ ! -r "$DATABASE_FILE" || ! -r "$SECRETS_FILE" || ! -r "$DATABASE_AUTHORITY" ]]; then
    note "the secrets or the database's authority certificate are missing; see set-secret"
    fail settings
  fi
  if ! database_address_is_protected; then
    note "the stored database address does not end in the full check of the database's certificate; set it again with set-secret, never by hand"
    fail settings
  fi

  local had_api='' had_web=''
  if load_pair "$CURRENT_FILE"; then
    had_api="$API_DIGEST" had_web="$WEB_DIGEST"
  fi
  export API_DIGEST="$new_api" WEB_DIGEST="$new_web"

  if images_are_here; then
    note "both images are on this server already: not pulling"
  else
    note "pulling"
    compose pull --quiet web api >> "$LOG_FILE" 2>&1 < /dev/null || fail pull
  fi

  # Before anything else changes: if the web image is not one of ours, stop.
  extract_settings || fail settings

  note "migrating"
  compose run --rm --no-deps -T migrate >> "$LOG_FILE" 2>&1 < /dev/null || fail migration

  note "starting"
  local started=0
  bring_up || started=$?
  if [[ "$started" -ne 0 ]]; then
    note "the new version did not become ready (status $started)"
    if [[ -z "$had_api" ]]; then
      # There is nothing to go back to. The API is stopped, so that it is
      # plainly down and not half up; the web server stays.
      compose stop api >> "$LOG_FILE" 2>&1 || true
      fail not-ready-no-previous
    fi
    export API_DIGEST="$had_api" WEB_DIGEST="$had_web"
    note "starting the previous version again"
    if bring_up; then
      fail not-ready-previous-restored
    fi
    fail not-ready-previous-not-restored
  fi

  # Which version runs now, and which ran before it. Deploying the version
  # that is already running changes neither.
  if [[ "$had_api" != "$new_api" || "$had_web" != "$new_web" ]]; then
    if [[ -n "$had_api" ]]; then
      printf '%s\n%s\n' "$had_api" "$had_web" | write_file "$PREVIOUS_FILE"
    fi
    printf '%s\n%s\n' "$new_api" "$new_web" | write_file "$CURRENT_FILE"
  fi

  local keep=("$new_api" "$new_web")
  if load_pair "$PREVIOUS_FILE"; then keep+=("$API_DIGEST" "$WEB_DIGEST"); fi
  export API_DIGEST="$new_api" WEB_DIGEST="$new_web"
  remove_older_images "${keep[@]}"

  note "done"
  finish "deploy: ok"
}

main "$@"
