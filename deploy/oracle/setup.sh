#!/bin/bash
# Prepares an Ubuntu 24.04 server for Feztra. Safe to run again: it only brings things up to date.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run this with sudo."; exit 1; }

here=$(cd "$(dirname "$0")" && pwd)
root=/srv/feztra
node_major=22
export DEBIAN_FRONTEND=noninteractive

echo "== Packages"
apt-get update -q
apt-get install -yq nginx certbot curl git jq xz-utils ca-certificates iptables unattended-upgrades

echo "== Node.js $node_major"
arch=$(dpkg --print-architecture | sed 's/amd64/x64/')
if ! /usr/local/bin/node --version 2>/dev/null | grep -q "^v$node_major\."; then
  work=$(mktemp -d)
  base=https://nodejs.org/dist/latest-v$node_major.x
  curl -fsS --retry 3 "$base/SHASUMS256.txt" -o "$work/sums"
  file=$(grep -o "node-v[0-9.]*-linux-$arch.tar.xz" "$work/sums" | head -1)
  curl -fsS --retry 3 "$base/$file" -o "$work/$file"
  (cd "$work" && grep " $file\$" sums | sha256sum -c -)
  tar -xJf "$work/$file" -C /usr/local --strip-components=1 --exclude='*.md' --exclude=LICENSE
  rm -rf "$work"
fi

echo "== User and folders"
id feztra >/dev/null 2>&1 || useradd --system --home-dir $root --shell /usr/sbin/nologin feztra
mkdir -p $root/releases $root/static $root/npm-cache /etc/feztra /var/www/acme
chown root:root $root
chown -R feztra:feztra $root/releases $root/static $root/npm-cache
[ ! -d $root/repo ] || chown -R feztra:feztra $root/repo
chown root:feztra /etc/feztra && chmod 750 /etc/feztra

echo "== Swap, so that building an update never takes memory from the site"
if [ ! -f /swapfile ] && [ -z "${FEZTRA_NO_SWAP:-}" ]; then
  fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null
  echo "/swapfile none swap sw 0 0" >> /etc/fstab
  echo "vm.swappiness=10" > /etc/sysctl.d/60-feztra.conf
  swapon /swapfile && sysctl -q -p /etc/sysctl.d/60-feztra.conf
fi

echo "== Web ports. Oracle's Ubuntu closes them on the server itself, next to its own network rules."
for port in 80 443; do
  iptables -C INPUT -p tcp --dport $port -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp --dport $port -j ACCEPT
done
if [ -d /etc/iptables ]; then iptables-save > /etc/iptables/rules.v4; fi

echo "== Commands and services"
install -m 755 "$here"/bin/* /usr/local/bin/
install -m 644 "$here"/systemd/* /etc/systemd/system/
install -m 644 "$here"/nginx/feztra-shared.conf /etc/nginx/conf.d/feztra-shared.conf
install -m 644 "$here"/nginx/feztra-site.inc /etc/nginx/feztra-site.inc
rm -f /etc/nginx/sites-enabled/default
feztra-https --config-only
mkdir -p /etc/systemd/journald.conf.d
printf '[Journal]\nSystemMaxUse=500M\nMaxRetentionSec=30day\n' > /etc/systemd/journald.conf.d/feztra.conf
printf 'Unattended-Upgrade::Automatic-Reboot "true";\nUnattended-Upgrade::Automatic-Reboot-Time "04:30";\n' \
  > /etc/apt/apt.conf.d/60feztra
timedatectl set-timezone Asia/Kolkata 2>/dev/null || true
systemctl daemon-reload
systemctl restart systemd-journald
systemctl enable -q --now nginx
systemctl enable -q feztra@3001 feztra@3002 feztra-tick.timer feztra-update.timer

if [ -s /etc/feztra/env ]; then
  systemctl start feztra-tick.timer feztra-update.timer
  echo "The server is ready. Next: sudo feztra-deploy"
else
  echo "The server is ready. Next: add the settings with sudo feztra-settings FILE"
fi
