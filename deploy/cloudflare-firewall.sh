#!/usr/bin/env bash
# Allow HTTPS (443) only from Cloudflare's published IPv4 ranges; drop everyone else.
# Idempotent: run at boot (wattsplit-firewall.service) and weekly (cron) to pick up new ranges.
set -euo pipefail
ranges=$(curl -fsS --max-time 20 https://www.cloudflare.com/ips-v4)
count=$(printf '%s\n' "$ranges" | grep -cE '^[0-9.]+/[0-9]+$' || true)
if [ "$count" -lt 5 ]; then
  echo "Cloudflare ranges look wrong ($count); keeping the current rules" >&2
  exit 1
fi
iptables -N WATTSPLIT_HTTPS 2>/dev/null || true
iptables -F WATTSPLIT_HTTPS
for r in $ranges; do
  iptables -A WATTSPLIT_HTTPS -s "$r" -j ACCEPT
done
# Jump to the allow-list, then drop any other 443 traffic. Kept at the top of INPUT.
iptables -C INPUT -p tcp --dport 443 -j DROP 2>/dev/null || iptables -I INPUT 1 -p tcp --dport 443 -j DROP
iptables -C INPUT -p tcp --dport 443 -j WATTSPLIT_HTTPS 2>/dev/null || iptables -I INPUT 1 -p tcp --dport 443 -j WATTSPLIT_HTTPS
echo "443 open to $count Cloudflare ranges"
