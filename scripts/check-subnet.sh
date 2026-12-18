#!/usr/bin/env bash
# bash scripts/check-subnet.sh <cidr>   (run by deploy.sh on the server)
# Refuses a DeskOS network range that overlaps the company ranges we know of, this server's routes
# or another Docker network: an overlap cuts the server off from those people (as on 2026-12-17,
# when Docker picked 172.20.0.0/16, the office Wi-Fi's range).
# DESKOS_AVOID (comma-separated CIDRs) replaces the known company ranges.
set -euo pipefail
want="${1:?usage: check-subnet.sh <cidr>}"
avoid="${DESKOS_AVOID:-172.20.0.0/16,10.212.134.0/24,192.168.0.0/16}"
# On a redeploy DeskOS's own network exists, with a route on its bridge: skip that one route only
own_dev=""
if docker network inspect deskos_default >/dev/null 2>&1; then
  own_dev=$(docker network inspect -f '{{index .Options "com.docker.network.bridge.name"}}' deskos_default)
  case "$own_dev" in ""|"<no value>") own_dev="br-$(docker network inspect -f '{{.Id}}' deskos_default | cut -c1-12)" ;; esac
fi
taken=$( {
  ip -4 route show | awk -v own="$own_dev" '$1 != "default" {
    dev = ""; for (i = 1; i < NF; i++) if ($i == "dev") dev = $(i + 1)
    if (own != "" && dev == own) next
    print $1 " route" }'
  for id in $(docker network ls -q); do
    docker network inspect -f '{{.Name}} {{range .IPAM.Config}}{{.Subnet}} {{end}}' "$id"
  done | awk '$1 != "deskos_default" { for (i = 2; i <= NF; i++) print $i " docker:" $1 }'
} )
python3 - "$want" "$avoid" "$taken" <<'PY'
import ipaddress, sys
want_text, avoid, taken = sys.argv[1], sys.argv[2], sys.argv[3]
try:
    want = ipaddress.ip_network(want_text, strict=True)
except ValueError as e:
    sys.exit(f"DESKOS_SUBNET {want_text!r} is not a network address: {e}")
if want.version != 4 or not want.is_private:
    sys.exit(f"DESKOS_SUBNET {want} must be a private IPv4 range")
if not 16 <= want.prefixlen <= 28:
    sys.exit(f"DESKOS_SUBNET {want}: use /16 to /28 (a /24 is plenty)")
problems = []
for cidr in filter(None, avoid.split(",")):
    if want.overlaps(ipaddress.ip_network(cidr.strip(), strict=False)):
        problems.append(f"{cidr.strip()} (company range)")
for line in taken.splitlines():
    parts = line.split()
    if len(parts) < 2 or "/" not in parts[0]:
        continue
    try:
        net = ipaddress.ip_network(parts[0], strict=False)
    except ValueError:
        continue
    if net.version == 4 and want.overlaps(net):
        problems.append(f"{net} ({parts[1]})")
if problems:
    sys.exit(f"DESKOS_SUBNET {want} overlaps: " + ", ".join(problems))
print(f"DESKOS_SUBNET {want}: no overlap found")
PY
