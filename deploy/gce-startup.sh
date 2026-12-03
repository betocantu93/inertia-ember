#!/bin/bash
# Compute Engine startup script for the demo, on Ubuntu 24.04. It runs as root on every boot, so a reset deploys the
# latest image. Secrets are generated once on the VM's disk (/opt/inertia-ember/.env), never in the image or metadata.
#
# Optional instance metadata: `image` (default ghcr.io/betocantu93/inertia-ember-demo:latest), `domain` (default
# <external-ip>.sslip.io), and `ghcr-token` (a GitHub token with read:packages, only while the image is private).
set -euo pipefail

meta() { curl -fs -H 'Metadata-Flavor: Google' "http://metadata.google.internal/computeMetadata/v1/instance/$1" || true; }

# An e2-micro has 1 GB of RAM: add 2 GB of swap once.
if ! swapon --show | grep -q /swapfile; then
  [ -f /swapfile ] || { fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile; }
  swapon /swapfile
  grep -q /swapfile /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

if ! command -v docker > /dev/null; then
  apt-get update
  apt-get install -y docker.io docker-compose-v2
fi

IMAGE=$(meta attributes/image)
IMAGE=${IMAGE:-ghcr.io/betocantu93/inertia-ember-demo:latest}
TOKEN=$(meta attributes/ghcr-token)
if [ -n "$TOKEN" ]; then
  echo "$TOKEN" | docker login ghcr.io -u token --password-stdin
fi

mkdir -p /opt/inertia-ember
cd /opt/inertia-ember
docker pull "$IMAGE"

# The image carries its own compose file and Caddyfile.
docker run --rm "$IMAGE" cat deploy/compose.yaml > compose.yaml
docker run --rm "$IMAGE" cat deploy/Caddyfile > Caddyfile

if [ ! -f secrets.env ]; then
  (
    umask 077
    echo "APP_KEY=$(docker run --rm "$IMAGE" inertia-ember-demo key:generate --show)"
    echo "REVERB_APP_SECRET=$(openssl rand -hex 32)"
  ) > secrets.env
fi

DOMAIN=$(meta attributes/domain)
if [ -z "$DOMAIN" ]; then
  IP=$(meta network-interfaces/0/access-configs/0/external-ip)
  DOMAIN="${IP//./-}.sslip.io"
fi

# Compose reads .env for ${...}; rebuild it each boot, since an ephemeral IP can change.
(
  umask 077
  cat secrets.env
  echo "IMAGE=$IMAGE"
  echo "DOMAIN=$DOMAIN"
) > .env

docker compose up -d --remove-orphans
docker image prune -f
echo "inertia-ember is up at https://$DOMAIN"
