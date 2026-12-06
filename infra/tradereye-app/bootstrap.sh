#!/bin/bash
# First boot of the tradereye app machine (Terraform user_data). Runs once, as root. Log: /var/log/cloud-init-output.log
# Leaves the clock on UTC on purpose: that is what Vercel ran on, and the app's date logic was written against it.
set -euxo pipefail

# 3 GB swap: "next build" needs more memory than the machine's 2 GB
fallocate -l 3G /swapfile
chmod 600 /swapfile
mkswap /swapfile
swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab

apt-get update
apt-get install -y git curl ca-certificates

# Node 22 (same major as Vercel's)
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs
npm install -g pm2

# Cloudflare Tunnel client
curl -fsSL -o /tmp/cloudflared.deb https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64.deb
dpkg -i /tmp/cloudflared.deb

# the app
sudo -u ubuntu git clone https://github.com/Niskarsh/tradereye.git /home/ubuntu/tradereye

# ~/deploy.sh: pull main, then build and (re)start with the repo's scripts/deploy-ec2.sh (the same steps the
# GitHub Actions deploy runs). Run it by hand only outside market hours.
cat > /home/ubuntu/deploy.sh <<'EOF'
#!/bin/bash
set -euo pipefail
cd ~/tradereye && git pull --ff-only origin main && exec bash scripts/deploy-ec2.sh
EOF
chown ubuntu:ubuntu /home/ubuntu/deploy.sh
chmod +x /home/ubuntu/deploy.sh

# start pm2's saved apps after a reboot
env PATH="$PATH:/usr/bin" pm2 startup systemd -u ubuntu --hp /home/ubuntu

touch /home/ubuntu/BOOTSTRAP_DONE
