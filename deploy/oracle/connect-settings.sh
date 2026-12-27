#!/bin/bash
# Copies the live site's settings from Vercel to the server and starts the site there. Run it in
# the same Cloud Shell, after create-server.sh. It shows no secret and leaves no copy behind.
#
#   curl -fsSL https://raw.githubusercontent.com/venkat-narayanans/EventKit/main/deploy/oracle/connect-settings.sh -o settings.sh && bash settings.sh
set -euo pipefail
address=$(cat ~/feztra-address)
on_server() { ssh -i ~/.ssh/feztra -o StrictHostKeyChecking=accept-new "$@"; }
to=ubuntu@$address

echo "== Waiting until the server has installed itself"
for _ in $(seq 60); do on_server -o ConnectTimeout=5 "$to" test -x /usr/local/bin/feztra-status 2>/dev/null && break; sleep 10; done
on_server "$to" cloud-init status --wait >/dev/null || { echo "The installation failed. See: sudo tail -50 /var/log/cloud-init-output.log"; exit 1; }

echo "== Settings from Vercel. Open the link it shows and approve the sign-in."
umask 077
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
cd "$work"
npx --yes vercel@latest login
npx --yes vercel@latest link --yes --scope venkat-f04f --project eventkit >/dev/null
npx --yes vercel@latest env pull --yes --environment=production pulled >/dev/null
on_server "$to" sudo feztra-settings /dev/stdin < pulled

echo "== The key for emails. Vercel never shows it again, so make a new one at https://resend.com/api-keys"
on_server -t "$to" sudo feztra-settings --set RESEND_API_KEY

echo "== Building the site, about five minutes"
on_server "$to" sudo feztra-deploy
on_server "$to" sudo feztra-status
npx --yes vercel@latest logout >/dev/null 2>&1 || true
echo "The site runs at $address. Visitors still go to Vercel until the address of feztra.online is changed."
