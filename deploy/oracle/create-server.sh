#!/bin/bash
# Makes the free server. Run it in Oracle's Cloud Shell (the >_ button at the top of the console):
#
#   curl -fsSL https://raw.githubusercontent.com/venkat-narayanans/EventKit/main/deploy/oracle/create-server.sh -o create.sh && bash create.sh
#
# 2 cores, 2 GB of memory and a 50 GB disk: inside the free 2 cores, 12 GB and 200 GB. The site
# needs about a third of 2 GB. That keeps it above the 20% under which Oracle calls a server idle
# and may take it back; with 12 GB it would be far below. More memory can be added later. It stops
# when this account already has a server, so running it twice cannot go over the free amount.
# When Oracle has no free machine at the moment, it keeps asking until there is one.
set -euo pipefail
name=feztra
cores=2 memory=2 disk=50
export OCI_CLI_SUPPRESS_FILE_PERMISSIONS_WARNING=True
home=${OCI_TENANCY:?Run this in the Cloud Shell of the Oracle console.}
region=$(oci iam region-subscription list --query 'data[?"is-home-region"]|[0]."region-name"' --raw-output)
[ "$region" = "${OCI_REGION:-$region}" ] || { echo "Servers are free only in your home region. Change the region at the top right to $region and open Cloud Shell again."; exit 1; }

first() { [ "$1" != null ] && [ "$1" != None ] && echo "$1" || true; }
there=$(oci compute instance list -c "$home" --all --query "length(data[?\"lifecycle-state\"!='TERMINATED'])" --raw-output || true)
[ -z "$there" ] || [ "$there" = 0 ] || { echo "This account already has a server. Nothing was made."; exit 1; }

echo "== Network"
vcn=$(first "$(oci network vcn list -c "$home" --display-name $name --query 'data[0].id' --raw-output)")
if [ -z "$vcn" ]; then
  vcn=$(oci network vcn create -c "$home" --display-name $name --cidr-blocks '["10.0.0.0/16"]' --dns-label $name --wait-for-state AVAILABLE --query data.id --raw-output)
fi
gateway=$(first "$(oci network internet-gateway list -c "$home" --vcn-id "$vcn" --query 'data[0].id' --raw-output)")
if [ -z "$gateway" ]; then
  gateway=$(oci network internet-gateway create -c "$home" --vcn-id "$vcn" --is-enabled true --display-name $name --wait-for-state AVAILABLE --query data.id --raw-output)
fi
routes=$(oci network vcn get --vcn-id "$vcn" --query 'data."default-route-table-id"' --raw-output)
oci network route-table update --rt-id "$routes" --force --route-rules "[{\"destination\":\"0.0.0.0/0\",\"destinationType\":\"CIDR_BLOCK\",\"networkEntityId\":\"$gateway\"}]" >/dev/null
# Open to everyone: 22 to manage the server (only with the key), 80 and 443 for the site.
open() { printf '{"protocol":"6","source":"0.0.0.0/0","tcpOptions":{"destinationPortRange":{"min":%d,"max":%d}}}' "$1" "$1"; }
rules=$(oci network vcn get --vcn-id "$vcn" --query 'data."default-security-list-id"' --raw-output)
oci network security-list update --security-list-id "$rules" --force \
  --ingress-security-rules "[$(open 22),$(open 80),$(open 443),{\"protocol\":\"1\",\"source\":\"0.0.0.0/0\",\"icmpOptions\":{\"type\":3,\"code\":4}}]" \
  --egress-security-rules '[{"protocol":"all","destination":"0.0.0.0/0"}]' >/dev/null
subnet=$(first "$(oci network subnet list -c "$home" --vcn-id "$vcn" --query 'data[0].id' --raw-output)")
if [ -z "$subnet" ]; then
  subnet=$(oci network subnet create -c "$home" --vcn-id "$vcn" --display-name $name --cidr-block 10.0.0.0/24 --dns-label web --wait-for-state AVAILABLE --query data.id --raw-output)
fi

echo "== Key and system"
[ -f ~/.ssh/feztra ] || { mkdir -p ~/.ssh && chmod 700 ~/.ssh && ssh-keygen -q -t ed25519 -N '' -C $name -f ~/.ssh/feztra; }
image=$(oci compute image list -c "$home" --operating-system "Canonical Ubuntu" --operating-system-version 24.04 --shape VM.Standard.A1.Flex \
  --sort-by TIMECREATED --sort-order DESC --query 'data[0].id' --raw-output)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
curl -fsSL "https://raw.githubusercontent.com/venkat-narayanans/EventKit/main/deploy/oracle/cloud-init.sh" -o "$work/init"
mapfile -t zones < <(oci iam availability-domain list -c "$home" --query 'data[].name' --output json | jq -r '.[]')

echo "== Server ($cores cores, $memory GB, $disk GB disk)"
server=""
for try in $(seq 1 1000); do
  zone=${zones[$(((try - 1) % ${#zones[@]}))]}
  if server=$(oci compute instance launch -c "$home" --availability-domain "$zone" --display-name $name \
      --shape VM.Standard.A1.Flex --shape-config "{\"ocpus\":$cores,\"memoryInGBs\":$memory}" \
      --image-id "$image" --boot-volume-size-in-gbs $disk --subnet-id "$subnet" --assign-public-ip true \
      --ssh-authorized-keys-file ~/.ssh/feztra.pub --user-data-file "$work/init" \
      --query data.id --raw-output 2>"$work/error"); then
    break
  fi
  server=""
  grep -qiE 'out of (host )?capacity|TooManyRequests|InternalError' "$work/error" || { cat "$work/error"; exit 1; }
  echo "$(date +%H:%M)  try $try: Oracle has no free machine right now. Asking again in 2 minutes. Keep this tab open."
  sleep 120
done
[ -n "$server" ] || { echo "Still no free machine. Run this again later: the network is kept."; exit 1; }
for _ in $(seq 60); do
  [ "$(oci compute instance get --instance-id "$server" --query 'data."lifecycle-state"' --raw-output)" = RUNNING ] && break
  sleep 5
done
address=$(oci compute instance list-vnics --instance-id "$server" --query 'data[0]."public-ip"' --raw-output)
echo "$address" > ~/feztra-address
echo
echo "The server exists: $address"
echo "It installs itself now, which takes about five minutes. Next: bash settings.sh"
