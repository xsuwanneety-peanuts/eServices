#!/usr/bin/env bash
# Run from a PC on office Wi-Fi after checking LeaveOS and Daily Dashboard open:
#   ssh deskos bash /root/deskos/scripts/confirm-deploy.sh
# Keeps the deploy that deploy.sh just started (its guard would otherwise roll it back).
# Refused from the VPN: on 2026-12-17 the VPN still reached the server while Wi-Fi did not.
set -euo pipefail
cd "$(dirname "$0")/.."
client="${SSH_CLIENT:-}"
client="${client%% *}"
case "$client" in
  10.212.134.*) echo "you are on the VPN ($client): confirm from office Wi-Fi, which a bad deploy can cut off"; exit 1 ;;
  "") echo "run this over SSH from a PC on office Wi-Fi"; exit 1 ;;
esac
touch .deploy-confirmed
echo "$(date '+%F %T') deploy confirmed from $client" | tee -a deploy.log
