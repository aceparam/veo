#!/usr/bin/env bash
# What the server's scripts share. Each of them reads this file first:
#
#   source "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/lib.sh"
#
# It runs nothing by itself. The scripts are installed in /opt/pilot/bin by
# install.sh, and each is also on the PATH as pilot-<name>.

# Letters are the 26 unaccented ones and a character is a byte, whatever
# language the server or the person logged in is set to. The scripts decide
# what a name, a digest, a setting or a stored address may be with patterns
# such as [A-Za-z0-9]; under some settings of language those take in other
# letters, and bytes that are no character at all are read differently. It
# also means that everything a script prints is the same on every server:
# the scripts' own lines are plain English, and a program they call (df,
# free, docker) answers in English too.
export LC_ALL=C

# Where things are on the server. The checks on every change point these
# somewhere else, to run the same scripts against a throwaway arrangement;
# nothing on the server sets them. sudo takes no variable over from whoever
# calls it, and the sudo rules (start-up.sh) let neither user put one in front
# of a command: the user the deploy workflow logs in as may run one script,
# and `admin` is refused `sudo PILOT_ETC=... pilot-...` (NOSETENV). That keeps
# one from being set by mistake or by a pasted line. It is no wall against
# `admin`, who may run any program as root.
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

# How every stored database address ends: the database's certificate is
# checked fully, against the authority's file as the service's containers see
# it (design decision 1). set-secret writes this ending, as the whole of what
# follows the "?"; deploy.sh, operator and prepare-database refuse a stored
# address that is not written that way (database_address_is_protected below);
# prepare-database connects the same way.
DATABASE_AUTHORITY_IN_CONTAINERS=/etc/pilot/database-ca.crt
DATABASE_PROTECTION="sslmode=verify-full&sslrootcert=$DATABASE_AUTHORITY_IN_CONTAINERS"

# The characters a connection string is stored with. One that holds anything
# else (a quote, a space, a `$`, a `#`, a backslash) is refused by set-secret,
# because the file it is kept in gives those a meaning. Such a character can
# be written as "%" and its code.
STORABLE='^[A-Za-z0-9._~:/@%+,=?&_-]+$'

# Every setting a web image may hand the API (see the top of compose.yaml),
# and so every name deploy.sh accepts from one. A name that is not here stops
# the deploy: a web image must never be able to set, say, NODE_OPTIONS for the
# API. The list is what `apiVariables` in deploy/tools/settings.mjs can
# produce, and scripts/deploy-arrangement.test.mjs fails when the two differ.
# A change that adds a setting there adds it here, and reaches the server
# with `pilot-update-files` BEFORE the deploy that needs it.
API_SETTING_NAMES=(
  CORS_ALLOWED_ORIGINS
  MEMBER_APP_ORIGIN
  MEMBER_APP_URL
  PRODUCT_NAME
  CONTACT_EMAIL
  CONTACT_REPLY_DAYS
  TRUSTED_PROXY_HEADER
  EMAIL_SENDER
  EMAIL_FROM
  MINIMUM_VERSION_ANDROID
  MINIMUM_VERSION_IOS
  DOCUMENT_TERMS_VERSION
  DOCUMENT_TERMS_URL
  DOCUMENT_PRIVACY_NOTICE_VERSION
  DOCUMENT_PRIVACY_NOTICE_URL
  DOCUMENT_AGE_DECLARATION_VERSION
)

require_root() {
  if [[ "$(id -u)" -ne 0 ]]; then
    echo "This must be run as root. Put \"sudo\" in front of the command." >&2
    exit 1
  fi
}

# The value of NAME in a file of NAME=value or NAME='value' lines, or nothing.
# Never print what this returns: the files it reads hold the secrets.
value_of() {
  local file="$1" name="$2" line value=''
  [[ -r "$file" ]] || return 0
  # (The last line counts when no line end follows it, as it does for Docker
  # Compose: diagnose blanks out what this returns.)
  while IFS= read -r line || [[ -n "$line" ]]; do
    if [[ "$line" == "$name="* ]]; then
      value="${line#*=}"
      value="${value#\'}"
      value="${value%\'}"
    fi
  done < "$file"
  printf '%s' "$value"
}

# Whether the file of the stored database address is exactly what set-secret
# writes: one line and no other, `DATABASE_URL='<address>?<the ending above>'`,
# in the characters set-secret stores. All three containers that are given
# the address (the API, the migrations, an operator command) get it from this
# one file, so this one look covers them all. What it refuses, and why:
#
# - a second line of any kind: another variable would reach the containers
#   (NODE_OPTIONS, say), and of two addresses a container takes the last. That
#   includes a line that only looks different to this script, such as one
#   with a space or `export ` in front;
# - anything after the "?" but the ending: the driver lets `user`, `password`,
#   `host` and `port` there replace the ones in the address, and a second
#   `sslmode` replace the first;
# - a "#": everything after one is no part of the address at all, so the
#   ending behind it would protect nothing;
# - a NUL byte anywhere: bash drops one from a line it reads, so the line
#   looked at here would not be the line the file holds.
#
# An empty line is not a line, and the one line counts whether or not a line
# end follows it. Nothing is printed: the file holds a secret.
database_address_is_protected() {
  local line value found=0
  [[ -r "$DATABASE_FILE" ]] || return 1
  [[ "$(tr -cd '\000' < "$DATABASE_FILE" | wc -c)" == 0 ]] || return 1
  while IFS= read -r line || [[ -n "$line" ]]; do
    [[ -n "$line" ]] || continue
    found=$((found + 1))
    [[ "$found" -eq 1 ]] || return 1
    [[ "$line" == "DATABASE_URL='"*"'" ]] || return 1
    value="${line#DATABASE_URL=\'}"
    value="${value%\'}"
    [[ "$value" =~ $STORABLE ]] || return 1
    [[ "$value" =~ ^postgres(ql)?://[^?]+\?(.*)$ ]] || return 1
    [[ "${BASH_REMATCH[2]}" == "$DATABASE_PROTECTION" ]] || return 1
  done < "$DATABASE_FILE"
  [[ "$found" -eq 1 ]]
}

# Takes the spaces and tabs off both ends of a line that was typed or pasted,
# and the carriage return some terminals add. Prints the rest.
trimmed() {
  local text="$1"
  text="${text//$'\r'/}"
  text="${text#"${text%%[![:space:]]*}"}"
  text="${text%"${text##*[![:space:]]}"}"
  printf '%s' "$text"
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
