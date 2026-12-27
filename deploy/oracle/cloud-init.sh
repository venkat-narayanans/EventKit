#!/bin/bash
# Paste this into "Cloud-init script" when creating the Oracle server. It installs everything
# except the secrets and the certificate. Progress: sudo tail -f /var/log/cloud-init-output.log
set -euo pipefail
export HOME=/root
apt-get update -q && apt-get install -yq git
git clone --quiet https://github.com/venkat-narayanans/EventKit.git /srv/feztra/repo
bash /srv/feztra/repo/deploy/oracle/setup.sh
