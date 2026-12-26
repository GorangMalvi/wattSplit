#!/usr/bin/env bash
# One-time setup of the wattSplit backend VM (Ubuntu 24.04, Oracle Cloud). Safe to re-run.
#   sudo bash setup-server.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run with sudo"; exit 1; }
export DEBIAN_FRONTEND=noninteractive

apt-get update -q
apt-get -yq upgrade
apt-get -yq install docker.io docker-compose-v2 git curl unattended-upgrades
systemctl enable --now docker
usermod -aG docker ubuntu

# Security updates install automatically; reboot at 04:30 (server time) when one needs it.
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'CONF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
CONF
cat > /etc/apt/apt.conf.d/52wattsplit <<'CONF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:30";
CONF

# Swap: the 1 GB AMD micro VM needs it; harmless on bigger ones.
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# App folders: code (public repo), secrets file and TLS certificate (owner-only).
install -d -m 755 -o ubuntu -g ubuntu /opt/wattsplit
install -d -m 700 /opt/wattsplit/certs
[ -d /opt/wattsplit/app/.git ] || sudo -u ubuntu git clone -q https://github.com/GorangMalvi/wattSplit.git /opt/wattsplit/app
[ -f /opt/wattsplit/backend.env ] || install -m 600 -o ubuntu -g ubuntu /dev/null /opt/wattsplit/backend.env

# Firewall: HTTPS from Cloudflare only, applied at every boot and refreshed weekly.
install -m 755 /opt/wattsplit/app/deploy/cloudflare-firewall.sh /usr/local/sbin/wattsplit-firewall
cat > /etc/systemd/system/wattsplit-firewall.service <<'UNIT'
[Unit]
Description=wattSplit: allow HTTPS from Cloudflare only
Wants=network-online.target
After=network-online.target netfilter-persistent.service

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/wattsplit-firewall

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now wattsplit-firewall.service
echo "17 3 * * 1 root /usr/local/sbin/wattsplit-firewall >/var/log/wattsplit-firewall.log 2>&1" > /etc/cron.d/wattsplit-firewall

echo "Done. Next: certificate in /opt/wattsplit/certs, secrets in /opt/wattsplit/backend.env, then deploy.sh"
