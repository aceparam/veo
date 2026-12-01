#!/usr/bin/env bash
# Sets up a new server, once, when it is first started (design decisions 3, 7
# and 8). The host runs it as root on the first boot, when its text is given
# as the server's "user data"; deploy/PROVISIONING.md says where to paste it.
#
# It holds no secret and asks for none. The two lines below are the only
# thing to fill in: where this repository is, and which commit of it the
# server's files are taken from. Neither is a secret.
#
# THIS SCRIPT HAS NEVER RUN ON A SERVER. As a whole it has been read and
# checked for syntax, and nothing more: no machine where it could be tried
# has systemd. (A few of its lines are tried by themselves by the checks on
# every change; deploy/README.md says which.) The first server made with it
# is its test; deploy/PROVISIONING.md has the list of what to look at
# afterwards.
#
# What it does, in order:
#
#    1. logging in: keys only, no passwords, no root; two users. FIRST, before
#       anything that can fail, so that a server on which this script stopped
#       half way is not left open to a password
#    2. system packages: updates, then Docker, git and psql from the distribution
#    3. time: kept by the network; the clock in UTC
#    4. IPv6: off
#    5. a swap file of 1 GB
#    6. no copy of a crashed program's memory is ever written to the disk
#    7. the journal: persistent, nothing older than 180 days, nothing copied elsewhere
#    8. Docker: containers survive a restart of Docker; logs go to the journal
#    9. automatic security updates, restarting at night when one needs it
#   10. the server's own files, from the repository at the commit named below
#   11. a last look at how logging in is set, and a note that it finished
#
# Written for Ubuntu 24.04. It stops at the first step that fails, and
# /var/log/pilot-start-up.log says where. A SERVER ON WHICH IT DID NOT FINISH
# IS DESTROYED AND MADE AGAIN, never repaired: deploy/PROVISIONING.md says so.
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

# Waits up to five minutes for another program that is installing packages
# (the system updates itself on its first start) instead of failing at once.
apt() {
  apt-get -o DPkg::Lock::Timeout=300 "$@"
}

# Stops unless logging in with a password, and as root, is off: asked of the
# SSH server itself, which says what it will really do with every file it
# reads. Asked three times: in general, and for a login as `root` and as
# `admin`, because a file can hold a rule for one user or one address alone
# (a `Match` block), which the general answer does not show.
assert_logging_in_is_locked() {
  local effective who
  for who in '' root admin; do
    if [[ -z "$who" ]]; then
      effective="$(sshd -T)"
    else
      effective="$(sshd -T -C "user=$who,host=localhost,addr=127.0.0.1")"
    fi
    if ! grep --quiet --line-regexp 'passwordauthentication no' <<< "$effective" ||
      ! grep --quiet --line-regexp 'permitrootlogin no' <<< "$effective" ||
      ! grep --quiet --line-regexp 'kbdinteractiveauthentication no' <<< "$effective"; then
      echo "LOGGING IN IS NOT LOCKED DOWN: the SSH server would still accept a password or root. Destroy this server."
      exit 1
    fi
  done
}

# Stops if any account at all has the number 1000. The programs inside the
# containers run as user number 1000, and one that broke out of its container
# would be that account on the server. This script gives the number to
# nobody, but the image the server is made from may have: the system's own
# first-start set-up makes its users before it runs this script, and on some
# hosts it makes one called `ubuntu`, number 1000, that may use sudo. Nothing
# is removed here: which account it is, is said, and the server is not used.
assert_no_account_has_number_1000() {
  local account
  account="$(getent passwd 1000 || true)"
  if [[ -n "$account" ]]; then
    echo "AN ACCOUNT OF THIS SERVER HAS THE NUMBER 1000, which the programs inside the containers run as: ${account%%:*}. Nothing was removed. This script has to be changed for this image before a server made from it is used. Destroy this server."
    exit 1
  fi
}

step "1. Logging in"
# Two users, neither with a password:
#   admin    the founder, through the host's web console; may use sudo.
#   deploy   the deploy workflow. Its key runs one script and nothing else.
# `admin` is given a number of its own. The programs inside the containers
# run as user number 1000, which is the number a first user would get; one
# that broke out of its container must not find itself to be the user that
# may use sudo. (Whether the image made an account with that number is looked
# at below, once logging in is locked.)
if ! id admin > /dev/null 2>&1; then
  adduser --disabled-password --gecos '' --uid 2001 admin
fi
if ! id deploy > /dev/null 2>&1; then
  adduser --system --group --shell /bin/bash --home /home/deploy deploy
fi
cat > /etc/sudoers.d/pilot <<'SETTINGS'
# The founder, who logs in through the host's console and has no password to
# type. NOSETENV: `sudo NAME=value command` is refused, so the variables the
# server's scripts read for the checks on every change (PILOT_ETC and the
# like) are not set by a mistyped or pasted line.
admin ALL=(ALL) NOPASSWD: NOSETENV: ALL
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
    DisableForwarding yes
    AllowTcpForwarding no
    PermitTunnel no
    PermitUserRC no
SETTINGS
chmod 0644 /etc/ssh/sshd_config.d/00-pilot.conf
# The SSH server checks nothing without this directory, which on this
# distribution exists only while its service is running, and the service may
# never have started yet: it is started by the first connection.
install --directory --mode 0755 /run/sshd
sshd -t
assert_logging_in_is_locked
# (Restarted, not reloaded: on this distribution the service may not be running yet.)
systemctl restart ssh

# Now that nobody can log in with a password, whatever happens next: the one
# thing in this step that the image, and not this script, decides.
assert_no_account_has_number_1000

# No shell keeps a history of what was typed, for any user. A secret or an
# address that is pasted when no question is waiting for it lands at the
# shell's prompt; it must not also be written to a file. (Read by every
# interactive shell, whether or not it is a login.)
cat > /etc/pilot-no-history.sh <<'SETTINGS'
# No history of what is typed is kept on this server (deploy/server/start-up.sh).
unset HISTFILE
export LESSHISTFILE=-
export PSQL_HISTORY=/dev/null
SETTINGS
chmod 0644 /etc/pilot-no-history.sh
if ! grep --quiet --fixed-strings '/etc/pilot-no-history.sh' /etc/bash.bashrc; then
  printf '\n. /etc/pilot-no-history.sh\n' >> /etc/bash.bashrc
fi
ln -sfn /etc/pilot-no-history.sh /etc/profile.d/pilot-no-history.sh
# Ending last in each of the two users' own files, after anything they set.
for home in /root /home/admin; do
  printf '\n. /etc/pilot-no-history.sh\n' >> "$home/.bashrc"
  rm -f "$home/.bash_history"
done
chown admin:admin /home/admin/.bashrc

step "2. System packages"
apt update
apt --yes upgrade
# Docker and its Compose plugin as the distribution packages them: signed by
# the distribution, and kept up to date by the automatic security updates
# below. No other package source is added. `postgresql-client` is psql, which
# `pilot-prepare-database` uses once; it runs no database here.
apt --yes install docker.io docker-compose-v2 git ca-certificates unattended-upgrades postgresql-client
# The arrangement needs a Compose that can wait for a container to be ready.
docker compose version
compose_version="$(docker compose version --short)"
compose_major="${compose_version%%.*}"
compose_rest="${compose_version#*.}"
if [[ "${compose_major#v}" -lt 2 || ("${compose_major#v}" -eq 2 && "${compose_rest%%.*}" -lt 24) ]]; then
  echo "Docker Compose $compose_version is older than 2.24, which the arrangement needs."
  exit 1
fi

step "3. Time"
timedatectl set-timezone Etc/UTC
timedatectl set-ntp true

step "4. IPv6 off"
# The domain has no IPv6 record. With Docker's default networking every
# IPv6 caller would look like the same one to the service (design decision 3).
cat > /etc/sysctl.d/60-pilot-no-ipv6.conf <<'SETTINGS'
net.ipv6.conf.all.disable_ipv6 = 1
net.ipv6.conf.default.disable_ipv6 = 1
SETTINGS
sysctl --system > /dev/null

step "5. Swap"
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

step "6. No crash dumps"
# When a program crashes, the system can write a copy of its memory to the
# disk. For the API that copy would hold members' addresses and all three
# secrets. So: the distribution's crash collector is switched off and cannot
# be started; whatever a crash produces is handed to a program that throws it
# away; and no program may write such a file itself.
if [[ -e /etc/default/apport ]]; then
  sed --in-place 's/^enabled=.*/enabled=0/' /etc/default/apport
fi
systemctl stop apport.service > /dev/null 2>&1 || true
systemctl mask apport.service > /dev/null 2>&1 || true
cat > /etc/sysctl.d/60-pilot-no-crash-dumps.conf <<'SETTINGS'
kernel.core_pattern = |/bin/false
fs.suid_dumpable = 0
SETTINGS
sysctl --system > /dev/null
cat > /etc/security/limits.d/60-pilot-no-crash-dumps.conf <<'SETTINGS'
* hard core 0
root hard core 0
SETTINGS
install --directory --mode 0755 /etc/systemd/system.conf.d
cat > /etc/systemd/system.conf.d/60-pilot-no-crash-dumps.conf <<'SETTINGS'
[Manager]
DefaultLimitCORE=0
SETTINGS
if [[ "$(sysctl --values kernel.core_pattern)" != '|/bin/false' ]]; then
  echo "Crash dumps are not switched off: something else decides what happens to them."
  exit 1
fi

step "7. The journal"
# No log line is kept longer than 180 days (design decision 8, as the founder
# changed it on 2026-11-30). The journal deletes whole files, and looks for
# files to delete when it begins a new one, which it is told to do once a
# day. A file goes at the first such moment after its FIRST line has passed
# the limit, so a line can outlive the limit by up to a day. Hence a limit of
# 179 days: the oldest line that can exist is then just under 180 days old,
# and no line goes before it is about 178 days old. (Worked out from how the
# journal is documented and written, and watched at a scale of seconds, with
# this distribution's own journal, on a developer's machine. Nobody has
# watched it on a server over months. Look after six months.)
#
# TWO OTHER LIMITS can delete a line before its 180 days, and both are set
# here so that in ordinary use they do not:
#
# - The number of files. The journal keeps 100 files unless told otherwise,
#   which with a file a day would be 100 days whatever the limit above says
#   (seen happening, at the scale of seconds). 1000 is a file a day for 180
#   days, a second file on every day somebody logged in (a user's lines go to
#   a file of their own), and room for the extra file a restart can begin.
#
# - The space. Measured with this distribution's journal: every file starts
#   with about 3.7 MB of tables, a line a container writes takes about 0.85
#   KB, and a line of the system's own about 0.5 KB. One day is then roughly:
#     the file's tables                                           3.7 MB
#     the API: 2,880 lines for the readiness check that Docker
#       makes every 30 seconds, and a few hundred for a handful
#       of members                                                2.9 MB
#     the system's own line for each of those 2,880 checks, which
#       Docker's checks are known to cause; not yet seen here     1.5 MB
#     the SSH server answering strangers who try port 22,
#       guessed at 3,000 lines                                    1.5 MB
#     sudo, the timers, updates, Docker and the web server,
#       guessed at 500 lines                                      0.3 MB
#   which is about 10 MB a day, and about 2 GB for 180 days with the extra
#   files of the days somebody logged in. Only the first two rows were
#   measured. The widest guess is the strangers: with ten times as many it
#   is about 4.2 GB. 8 GB leaves that twice over, and is reached at about 44
#   MB a day, every day for six months: some 75,000 lines a day from the SSH
#   server, or some 40,000 requests a day to the API.
#   WHAT IT DOES NOT COVER: a flood. The door for the easiest one is the
#   ordinary one, HTTPS. Every request under /v1 makes the API write one
#   line, whatever the answer is: a caller the API's own limits refuse still
#   gets a line for each request, and the web server limits nobody. All that
#   the containers write reaches the journal through Docker, and the journal
#   lets one service write at least 10,000 lines in 30 seconds before it
#   drops any, which is gigabytes in a day. Strangers trying port 22, or a
#   program that logs in a loop, can do the same. THE LIMIT OF 8 GB MEANS THE
#   DISK CANNOT FILL. What a flood costs is the oldest lines, which then go
#   before their 180 days, all kinds alike: the API's, and the system's own
#   notes of every login and of every command run with sudo.
#   `pilot-diagnose` prints the space the journal takes and the day of its
#   oldest line, and the runbook has both read every week.
#   On the disk of 25 GB: the system about 5 GB (never measured on this
#   image), swap 1 GB, three versions of the two images at the most about
#   1.5 GB, the journal up to 8 GB; some 9 GB stay free. The journal also
#   keeps 15 percent of the disk free of its own accord, and deletes its
#   oldest files to do so if something else fills the disk: `pilot-diagnose`
#   shows how full the disk is.
#
# Nothing is passed on to the older log service, which would keep a second
# copy with rules of its own.
install --directory --mode 0755 /etc/systemd/journald.conf.d
cat > /etc/systemd/journald.conf.d/pilot.conf <<'SETTINGS'
[Journal]
Storage=persistent
MaxRetentionSec=179day
MaxFileSec=1day
SystemMaxUse=8G
SystemMaxFiles=1000
ForwardToSyslog=no
SETTINGS
systemctl restart systemd-journald

step "8. Docker"
# - Containers keep running while Docker itself is restarted by an update.
# - Anything a container writes goes to the journal unless the arrangement
#   says otherwise, so no container keeps a log file that grows for ever.
# - Docker's own IPv6 stays off.
# - No container may write a copy of a crashed program's memory (step 6).
install --directory --mode 0755 /etc/docker
cat > /etc/docker/daemon.json <<'SETTINGS'
{
  "live-restore": true,
  "log-driver": "journald",
  "ipv6": false,
  "default-ulimits": {
    "core": { "Name": "core", "Hard": 0, "Soft": 0 }
  }
}
SETTINGS
systemctl enable docker
systemctl restart docker

step "9. Automatic security updates"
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

step "10. The server's own files"
# The container arrangement and the scripts, from the repository at the
# commit named at the top. These files run as root, so the commit must be on
# the repository's main branch: the same address also serves commits that are
# on no branch of it (from a pull request, or from somebody else's copy), and
# one of those is refused. Images older than the running version and the one
# before it are removed by the deploy script at every deploy.
install --directory --owner root --group root --mode 0755 /opt/pilot
if [[ ! -d /opt/pilot/src/.git ]]; then
  git init --quiet /opt/pilot/src
  git -C /opt/pilot/src remote add origin "$REPOSITORY_URL"
fi
git -C /opt/pilot/src fetch --quiet origin refs/heads/main
if ! git -C /opt/pilot/src merge-base --is-ancestor "$COMMIT" FETCH_HEAD 2> /dev/null; then
  echo "COMMIT at the top of this script is not a commit on the main branch of the repository."
  exit 1
fi
git -C /opt/pilot/src checkout --quiet --detach "$COMMIT"
/opt/pilot/src/deploy/server/install.sh

step "11. Finished"
# Looked at once more, now that the updates have been through: an update of
# the SSH server must not have brought a password back.
install --directory --mode 0755 /run/sshd
sshd -t
assert_logging_in_is_locked
date --utc +%Y-%m-%dT%H:%M:%SZ > /var/lib/pilot/start-up-finished
echo "The server is set up. Nothing is deployed yet, and no secret is set."
