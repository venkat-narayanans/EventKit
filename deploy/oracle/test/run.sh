#!/bin/bash
# Installs Feztra on this machine exactly as on the Oracle server, checks it, and measures it with
# two processor cores. For a throwaway machine only: GitHub's test runner. It changes the system.
#   sudo bash run.sh BRANCH
set -euo pipefail
[ "${CI:-}" = true ] || { echo "Only for a throwaway test machine."; exit 1; }
branch=$1
here=$(cd "$(dirname "$0")" && pwd)
name=server.test
fails=0
check() { if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "FAIL  $1: expected '$2', got '$3'"; fails=$((fails + 1)); fi; }
get() { curl -sk --resolve $name:443:127.0.0.1 "$@"; }
code() { get -o /dev/null -w '%{http_code}' "$@"; }

memory() {
  local port
  for port in 3001 3002; do ps -o rss= -p "$(systemctl show feztra@$port -p MainPID --value)" | awk -v p=$port '{printf "Copy %s uses %d MB\n", p, $1/1024}'; done
  awk '{printf "Most that site and build used together: %d MB, ", $1/1048576}' /sys/fs/cgroup/site.slice/memory.peak
  awk '{printf "and %d MB of swap\n", $1/1048576}' /sys/fs/cgroup/site.slice/memory.swap.peak
}
systemctl stop docker docker.socket containerd 2>/dev/null || true
apt-get install -yq wrk >/dev/null
mkdir -p /srv/feztra
git clone --quiet --depth 1 --branch "$branch" https://github.com/venkat-narayanans/EventKit.git /srv/feztra/repo
bash /srv/feztra/repo/deploy/oracle/setup.sh

# What "vercel env pull" writes, with made-up values.
cat > /tmp/pulled <<'V'
NEXT_PUBLIC_SUPABASE_URL="http://127.0.0.1:54321"
NEXT_PUBLIC_SUPABASE_ANON_KEY="test"
SUPABASE_SERVICE_ROLE_KEY="test"
FESTRA_SIGNING_SECRET="made-up-value-for-the-server-test"
NEXT_PUBLIC_QR_SIGNING_SECRET="test"
NEXT_PUBLIC_SITE_URL="https://server.test"
EMAIL_FROM_ADDRESS="Feztra <noreply@feztra.online>"
FESTRA_ALLOW_TEST_CHECKOUT="true"
RESEND_API_KEY=""
VERCEL="1"
VERCEL_ENV="preview"
V
feztra-settings /tmp/pulled
check "settings are readable by the app only" "640 root feztra" "$(stat -c '%a %U %G' /etc/feztra/env)"
check "Vercel's own values are left out" 0 "$(grep -cE 'VERCEL|TEST_CHECKOUT' /etc/feztra/env || true)"

systemd-run --quiet --unit=fake-database --slice=test.slice /usr/local/bin/node "$here/fake-database.mjs"
mkdir -p /etc/letsencrypt/live/test
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=$name -keyout /etc/letsencrypt/live/test/privkey.pem -out /etc/letsencrypt/live/test/fullchain.pem 2>/dev/null
echo $name > /etc/feztra/test-name
feztra-https --config-only

# The site gets two cores, like the free server. The test uses the others.
# Building and running together get the memory that Ubuntu leaves on a 2 GB server; the rest is swap.
printf '[Slice]\nAllowedCPUs=0,1\nMemoryHigh=1500M\nMemoryMax=1600M\n' > /etc/systemd/system/site.slice
for unit in feztra@ nginx; do
  mkdir -p /etc/systemd/system/$unit.service.d
  printf '[Service]\nSlice=site.slice\n' > /etc/systemd/system/$unit.service.d/test.conf
done
systemctl daemon-reload
systemctl restart nginx
started=$(date +%s)
systemd-run --quiet --wait --pipe --slice=site.slice /usr/local/bin/feztra-deploy "$branch"
echo "Built and switched in $(($(date +%s) - started)) seconds on two cores"

check "home page" 200 "$(code https://$name/)"
check "poster page" 200 "$(code https://$name/portal)"
check "share picture" 200 "$(code https://$name/opengraph-image)"
check "health" 200 "$(code https://$name/api/health)"
check "unknown address gets no page" 000 "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1/ -H 'Host: other.test' || true)"
check "sign-in returns to our own address" "https://$name/?auth_error=x" "$(get -o /dev/null -w '%{redirect_url}' "https://$name/auth/callback?error=x")"
check "browser rules are sent" 1 "$(get -I https://$name/ | grep -ci '^content-security-policy')"
script=$(get https://$name/ | grep -o '/_next/static/[^"]*\.js' | head -1)
check "scripts are compressed and kept" "gzip public, max-age=31536000, immutable" "$(get -o /dev/null -H 'Accept-Encoding: gzip' -D - "https://$name$script" | tr -d '\r' | awk -F': ' 'tolower($1)=="content-encoding"{e=$2} tolower($1)=="cache-control"{c=$2} END{print e, c}')"
portal="https://$name/api/workspace?scope=portal&event=ev-1"
check "a poster shows the college's events" 10 "$(get "$portal" | jq '.events | length')"
check "the second phone is answered from the store" HIT "$(get -o /dev/null -D - "$portal" | tr -d '\r' | awk -F': ' 'tolower($1)=="x-cache"{print $2}')"
check "the first page is answered from the store" HIT "$(get -o /dev/null -D - https://$name/portal | tr -d '\r' | awk -F': ' 'tolower($1)=="x-cache"{print $2}')"
check "each poster keeps its own page" "$(get "http://127.0.0.1:3001/portal?event=ev-2" | grep -c 'event=ev-2')" "$(get "https://$name/portal?event=ev-2" | grep -c 'event=ev-2')"
cookie="festra_session=$(printf 'a%.0s' $(seq 43))"
organizer="https://$name/api/workspace?scope=organizer"
check "an organiser sees the squads" 500 "$(get -b "$cookie" "$organizer" | jq '.teams | length')"
check "nobody else gets them, also right after" 401 "$(code "$organizer")"
check "pretend payments stay off" true "$(get -b "$cookie" -H 'Content-Type: application/json' -d '{"plan":"pro"}' https://$name/api/payments/checkout | jq '(.sandbox // false) != true and (.ok != true)')"
# Each of the two copies allows 120 a minute. Invented addresses must not add more.
blocked=$(for i in $(seq 280); do code -X POST -H "X-Forwarded-For: 10.0.0.$i" -H 'Content-Type: application/json' -d '{"action":"none"}' https://$name/api/workspace; echo; done | grep -c 429 || true)
check "an invented address does not get around the limits" yes "$([ "$blocked" -ge 40 ] && echo yes || echo "no, only $blocked refused")"
systemctl start feztra-tick.service && echo "ok    the five-minute job runs"

echo "== Memory at rest"; feztra-status || true
memory

echo "== Load, with the app and nginx on two cores"
echo "$name" | sed 's/^/127.0.0.1 /' >> /etc/hosts
load() { echo "-- $1"; shift; taskset -c 2,3 wrk -t2 --latency "$@" | grep -E "50%|99%|Requests/sec|Non-2xx|Socket" || true; }
echo 'n = 0; request = function() n = n + 1; return wrk.format("GET", "/portal?event=" .. n .. tostring({}):sub(8)) end' > /tmp/new.lua
load "home page, 100 at once" -c100 -d10s https://$name/
load "a new poster page every time, 50 at once" -c50 -d10s -s /tmp/new.lua https://$name/
load "students looking at a poster page, 200 at once" -c200 -d10s "$portal"
load "same, without the shared store" -c100 -d10s "http://127.0.0.1:3001/api/workspace?scope=portal&event=ev-1"
load "organiser's screens, everything sent again, 20 at once" -c20 -d10s -H "Cookie: $cookie" "$organizer"
memory

echo "== An update while people use the site"
taskset -c 2,3 bash -c "for i in \$(seq 100000); do [ -f /tmp/stop ] && break; curl -sk -m 10 -o /dev/null -w '%{http_code}\n' https://$name/portal; done" > /tmp/during &
before=$(readlink -f /srv/feztra/current)
systemd-run --quiet --wait --pipe --slice=site.slice /usr/local/bin/feztra-deploy --again "$branch" > /tmp/again.log 2>&1 || { tail -30 /tmp/again.log; fails=$((fails + 1)); }
grep -c "" /tmp/during | sed 's/$/ requests during the update/'; memory
check "the update is live" 1 "$([ "$before" != "$(readlink -f /srv/feztra/current)" ] && echo 1)"
systemd-run --quiet --wait --pipe --slice=site.slice /usr/local/bin/feztra-deploy --back
check "going back works" "$before" "$(readlink -f /srv/feztra/current)"
systemctl kill -s KILL feztra@3001; sleep 0.2
check "one crashed copy is not noticed" 200 "$(code https://$name/)"
sleep 6
check "and it comes back" active "$(systemctl is-active feztra@3001)"
touch /tmp/stop; wait
grep -v '^200$' /tmp/during | sort | uniq -c || true
check "no visitor saw an error in all that time" 0 "$(grep -vc '^200$' /tmp/during || true)"

[ $fails = 0 ] || { echo "$fails checks failed"; journalctl -u 'feztra@*' -n 40 --no-pager; exit 1; }
echo "All checks passed"
