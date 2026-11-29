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

install --directory --owner root --group root --mode 0755 /opt/pilot /opt/pilot/bin
install --directory --owner root --group root --mode 0700 /etc/pilot /var/lib/pilot
install --owner root --group root --mode 0644 "$deploy_directory/compose.yaml" /opt/pilot/compose.yaml
install --owner root --group root --mode 0644 "$source_directory/lib.sh" /opt/pilot/bin/lib.sh

for name in deploy.sh operator set-secret diagnose redeploy deploy-gate new-deploy-key update-files; do
  install --owner root --group root --mode 0755 "$source_directory/$name" "/opt/pilot/bin/$name"
done
# On the PATH, under names that say what they belong to.
ln -sfn /opt/pilot/bin/deploy.sh /usr/local/sbin/pilot-deploy
for name in operator set-secret diagnose redeploy new-deploy-key update-files; do
  ln -sfn "/opt/pilot/bin/$name" "/usr/local/sbin/pilot-$name"
done

# Which commit the files are from, for `pilot-diagnose`.
if commit="$(git -C "$deploy_directory" rev-parse HEAD 2> /dev/null)"; then
  printf '%s\n' "$commit" > /opt/pilot/VERSION
fi
echo "The server's files are in place."
