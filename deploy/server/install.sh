#!/usr/bin/env bash
# Puts the server's files in place from a copy of the repository.
#
#   <copy of the repository>/deploy/server/install.sh
#
# start-up.sh runs it when the server is made, and update-files runs it when
# the files are to be brought up to a later commit. It copies:
#
#   deploy/compose.yaml   to /opt/pilot/compose.yaml
#   deploy/server/*       to /opt/pilot/bin, each also on the PATH as pilot-<name>
#
# Everything belongs to root and cannot be changed by anybody else. It holds
# no secret and touches none.
set -euo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  echo "This must be run as root." >&2
  exit 1
fi

source_directory="$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"
deploy_directory="$(dirname "$source_directory")"

# Where the server's file system begins. Nothing on the server sets this; the
# checks on every change point it at a throwaway directory.
root="${PILOT_INSTALL_ROOT:-}"

install --directory --owner root --group root --mode 0755 "$root/opt/pilot" "$root/opt/pilot/bin" "$root/usr/local/sbin"
install --directory --owner root --group root --mode 0700 "$root/etc/pilot" "$root/var/lib/pilot"
install --owner root --group root --mode 0644 "$deploy_directory/compose.yaml" "$root/opt/pilot/compose.yaml"
install --owner root --group root --mode 0644 "$source_directory/lib.sh" "$root/opt/pilot/bin/lib.sh"

for name in deploy.sh operator set-secret diagnose redeploy stop deploy-gate new-deploy-key update-files prepare-database; do
  install --owner root --group root --mode 0755 "$source_directory/$name" "$root/opt/pilot/bin/$name"
done
# On the PATH, under names that say what they belong to.
ln -sfn "$root/opt/pilot/bin/deploy.sh" "$root/usr/local/sbin/pilot-deploy"
for name in operator set-secret diagnose redeploy stop new-deploy-key update-files prepare-database; do
  ln -sfn "$root/opt/pilot/bin/$name" "$root/usr/local/sbin/pilot-$name"
done

# Which commit the files are from, for `pilot-diagnose` and `pilot-update-files`.
if commit="$(git -C "$deploy_directory" rev-parse HEAD 2> /dev/null)"; then
  printf '%s\n' "$commit" > "$root/opt/pilot/VERSION"
fi
echo "The server's files are in place."
