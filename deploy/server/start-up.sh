#!/usr/bin/env bash
# Sets up a new server, once, when it is first started (design decisions 3, 7
# and 8). The host runs it as root on the first boot, when its text is given
# as the server's "user data"; deploy/PROVISIONING.md says where to paste it.
#
# It holds no secret and asks for none. The two lines below are the only
# thing to fill in: where this repository is, and which commit of it the
# server's files are taken from. Neither is a secret.
#
# THIS SCRIPT HAS NEVER RUN ON A SERVER. It has been read and checked for
# syntax, and nothing more: no machine where it could be tried has systemd.
# The first server made with it is its test; deploy/PROVISIONING.md has the
# list of what to look at afterwards.
#
# What it does, in order:
#
#    1. system packages: updates, then Docker and git from the distribution
#    2. time: kept by the network; the clock in UTC
#    3. IPv6: off
#    4. a swap file of 1 GB
#    5. the journal: persistent, 30 days and no longer, nothing copied elsewhere
#    6. Docker: containers survive a restart of Docker; logs go to the journal
#    7. logging in: keys only, no passwords, no root; two users
#    8. automatic security updates, restarting at night when one needs it
#    9. the server's own files, from the repository at the commit named below
#   10. a note that it finished
#
# Written for Ubuntu 24.04. It stops at the first step that fails, and
# /var/log/pilot-start-up.log says where.
set -euo pipefail

# --- The two things to fill in ---------------------------------------------------
# The address of this repository, as in the browser's address bar, and the
# 40-character identifier of the commit on its main branch to install from.
REPOSITORY_URL="https://github.com/OWNER/REPOSITORY"
COMMIT="0000000000000000000000000000000000000000"
# -----------------------------------------------------------------------------------

exec > >(tee -a /var/log/pilot-start-up.log) 2>&1
step() {
  printf '\n== %s == %s\n' "$(date --utc +%H:%M:%S)" "$1"
}

if [[ "$(id -u)" -ne 0 ]]; then
  echo "This runs as root, on the first start of a new server."
  exit 1
fi
if [[ ! "$REPOSITORY_URL" =~ ^https://github\.com/[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ || "$REPOSITORY_URL" == */OWNER/REPOSITORY ]]; then
  echo "REPOSITORY_URL at the top of this script was not filled in."
  exit 1
fi
if [[ ! "$COMMIT" =~ ^[0-9a-f]{40}$ || "$COMMIT" =~ ^0+$ ]]; then
  echo "COMMIT at the top of this script was not filled in."
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive

step "1. System packages"
apt-get update
apt-get --yes upgrade
# Docker and its Compose plugin as the distribution packages them: signed by
# the distribution, and kept up to date by the automatic security updates
# below. No other package source is added.
apt-get --yes install docker.io docker-compose-v2 git ca-certificates unattended-upgrades
# The arrangement needs a Compose that can wait for a container to be ready.
docker compose version
compose_version="$(docker compose version --short)"
compose_major="${compose_version%%.*}"
compose_rest="${compose_version#*.}"
if [[ "${compose_major#v}" -lt 2 || ("${compose_major#v}" -eq 2 && "${compose_rest%%.*}" -lt 24) ]]; then
  echo "Docker Compose $compose_version is older than 2.24, which the arrangement needs."
  exit 1
fi

step "2. Time"
timedatectl set-timezone Etc/UTC
timedatectl set-ntp true

step "3. IPv6 off"
# The domain has no IPv6 record. With Docker's default networking every
# IPv6 caller would look like the same one to the service (design decision 3).
cat > /etc/sysctl.d/60-pilot-no-ipv6.conf <<'SETTINGS'
net.ipv6.conf.all.disable_ipv6 = 1
net.ipv6.conf.default.disable_ipv6 = 1
SETTINGS
sysctl --system > /dev/null

step "4. Swap"
# The server has 1 GB of memory. Swap keeps a short peak from stopping it.
if [[ ! -e /swapfile ]]; then
  fallocate --length 1G /swapfile
  chmod 0600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
cat > /etc/sysctl.d/60-pilot-swap.conf <<'SETTINGS'
vm.swappiness = 10
SETTINGS
sysctl --system > /dev/null

step "5. The journal"
# The service's log lines are kept for 30 days and then deleted (design
# decision 8). A new file every day, so that what is deleted is never more
# than a day past the limit. Nothing is passed on to the older log service,
# which would keep a second copy with rules of its own.
install --directory --mode 0755 /etc/systemd/journald.conf.d
cat > /etc/systemd/journald.conf.d/pilot.conf <<'SETTINGS'
[Journal]
Storage=persistent
MaxRetentionSec=30day
MaxFileSec=1day
SystemMaxUse=2G
ForwardToSyslog=no
SETTINGS
systemctl restart systemd-journald

step "6. Docker"
# - Containers keep running while Docker itself is restarted by an update.
# - Anything a container writes goes to the journal unless the arrangement
#   says otherwise, so no container keeps a log file that grows for ever.
# - Docker's own IPv6 stays off.
install --directory --mode 0755 /etc/docker
cat > /etc/docker/daemon.json <<'SETTINGS'
{
  "live-restore": true,
  "log-driver": "journald",
  "ipv6": false
}
SETTINGS
systemctl enable docker
systemctl restart docker

step "7. Logging in"
# Two users, neither with a password:
#   admin    the founder, through the host's web console; may use sudo.
#   deploy   the deploy workflow. Its key runs one script and nothing else.
if ! id admin > /dev/null 2>&1; then
  adduser --disabled-password --gecos '' admin
fi
if ! id deploy > /dev/null 2>&1; then
  adduser --system --group --shell /bin/bash --home /home/deploy deploy
fi
cat > /etc/sudoers.d/pilot <<'SETTINGS'
# The founder, who logs in with a key and has no password to type.
admin ALL=(ALL) NOPASSWD: ALL
# The deploy workflow: one script as root, and nothing else.
deploy ALL=(root) NOPASSWD: /opt/pilot/bin/deploy.sh
SETTINGS
chmod 0440 /etc/sudoers.d/pilot
visudo --check --quiet --file /etc/sudoers.d/pilot

# The key of the deploy workflow is kept where its user cannot change it.
# It is put there later, by `pilot-new-deploy-key`.
touch /etc/ssh/pilot-deploy-keys
chown root:root /etc/ssh/pilot-deploy-keys
chmod 0644 /etc/ssh/pilot-deploy-keys

# Read before the files the host or the distribution put there, so these win.
cat > /etc/ssh/sshd_config.d/00-pilot.conf <<'SETTINGS'
# Keys only. No password is ever asked for, and root cannot log in.
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitEmptyPasswords no
PubkeyAuthentication yes
PermitRootLogin no
AllowUsers admin deploy
AddressFamily inet
X11Forwarding no
AllowAgentForwarding no

# The deploy workflow's user can do one thing: ask for a deploy.
Match User deploy
    AuthorizedKeysFile /etc/ssh/pilot-deploy-keys
    ForceCommand /opt/pilot/bin/deploy-gate
    PermitTTY no
    AllowTcpForwarding no
    PermitTunnel no
    PermitUserRC no
SETTINGS
chmod 0644 /etc/ssh/sshd_config.d/00-pilot.conf
sshd -t
# (Restarted, not reloaded: on this distribution the service may not be running yet.)
systemctl restart ssh

step "8. Automatic security updates"
# Installed every day. When one needs the server restarted, it restarts at
# 21:30 UTC, which is 03:00 in India; the service is back in about a minute.
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'SETTINGS'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
SETTINGS
cat > /etc/apt/apt.conf.d/52pilot-unattended-upgrades <<'SETTINGS'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-WithUsers "true";
Unattended-Upgrade::Automatic-Reboot-Time "21:30";
Unattended-Upgrade::Remove-Unused-Dependencies "true";
SETTINGS
systemctl enable --now unattended-upgrades

step "9. The server's own files"
# The container arrangement and the scripts, from the repository at the
# commit named at the top. Images older than the running version and the one
# before it are removed by the deploy script at every deploy.
install --directory --owner root --group root --mode 0755 /opt/pilot
if [[ ! -d /opt/pilot/src/.git ]]; then
  git init --quiet /opt/pilot/src
  git -C /opt/pilot/src remote add origin "$REPOSITORY_URL"
fi
git -C /opt/pilot/src fetch --quiet --depth 1 origin "$COMMIT"
git -C /opt/pilot/src checkout --quiet --detach "$COMMIT"
/opt/pilot/src/deploy/server/install.sh

step "10. Finished"
date --utc +%Y-%m-%dT%H:%M:%SZ > /var/lib/pilot/start-up-finished
echo "The server is set up. Nothing is deployed yet, and no secret is set."
