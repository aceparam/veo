#!/usr/bin/env bash
# What the server's scripts share. Each of them reads this file first:
#
#   source "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/lib.sh"
#
# It runs nothing by itself. The scripts are installed in /opt/pilot/bin by
# install.sh, and each is also on the PATH as pilot-<name>.

# Where things are on the server. The checks on every change point these
# somewhere else, to run the same scripts against a throwaway arrangement;
# nothing on the server sets them. (sudo does not pass them on, so the user
# the deploy workflow logs in as cannot set them either.)
PILOT_ETC="${PILOT_ETC:-/etc/pilot}"       # secrets, readable by root alone
PILOT_STATE="${PILOT_STATE:-/var/lib/pilot}" # what the scripts note down
export PILOT_ETC PILOT_STATE

# The container arrangement. Docker Compose reads both of these itself.
export COMPOSE_FILE="${PILOT_COMPOSE_FILE:-/opt/pilot/compose.yaml}"
export COMPOSE_PROJECT_NAME="${PILOT_PROJECT:-pilot}"

# Where root's sign-in to the image registry is kept (`docker login`), said
# outright: a script started through sudo does not always look in root's own
# directory by itself.
export DOCKER_CONFIG="${DOCKER_CONFIG:-/root/.docker}"

SECRETS_FILE="$PILOT_ETC/api.env"
DATABASE_FILE="$PILOT_ETC/database.env"
DATABASE_AUTHORITY="$PILOT_ETC/database-ca.crt"
SETTINGS_FILE="$PILOT_STATE/api-settings.env"
CURRENT_FILE="$PILOT_STATE/current"
PREVIOUS_FILE="$PILOT_STATE/previous"

# The form of an image digest, and the only form a version is ever named in.
DIGEST_PATTERN='^sha256:[0-9a-f]{64}$'

require_root() {
  if [[ "$(id -u)" -ne 0 ]]; then
    echo "This must be run as root. Put \"sudo\" in front of the command." >&2
    exit 1
  fi
}

# Runs Docker Compose on the arrangement, without colours or progress bars.
compose() {
  docker compose --ansi never --progress quiet "$@"
}

# Reads a recorded pair of digests (the current version, or the previous one)
# into API_DIGEST and WEB_DIGEST, which the arrangement needs. Returns 1 if
# there is no such record or it is not two digests.
load_pair() {
  local file="$1" api='' web=''
  [[ -r "$file" ]] || return 1
  { IFS= read -r api && IFS= read -r web; } < "$file" || return 1
  [[ "$api" =~ $DIGEST_PATTERN && "$web" =~ $DIGEST_PATTERN ]] || return 1
  export API_DIGEST="$api" WEB_DIGEST="$web"
}

# Writes a file in one step, so that nothing ever reads half of it: the text
# on standard input goes to a new file beside it, which then takes its place.
# The file is readable by root alone unless a mode is given.
write_file() {
  local file="$1" mode="${2:-0600}" directory new
  directory="$(dirname "$file")"
  new="$(umask 077 && mktemp "$directory/.new.XXXXXXXX")"
  if ! cat > "$new" || ! chmod "$mode" "$new" || ! mv -f "$new" "$file"; then
    rm -f "$new"
    return 1
  fi
}
