#!/bin/sh
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
git pull --ff-only
# Use sudo for Docker when the deploy user is not in the docker group.
DOCKER=docker
if ! docker info >/dev/null 2>&1; then DOCKER='sudo docker'; fi
if [ ! -f .env ]; then
    umask 077
    db_secret=$(openssl rand -hex 32)
    jwt_secret=$(openssl rand -hex 32)
    # Atomic installation prevents an interrupted run leaving a partial .env.
    env_tmp=$(mktemp .env.XXXXXX)
    trap 'rm -f "$env_tmp"' EXIT HUP INT TERM
    sed -e "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$db_secret/" \
        -e "s/^JWT_SECRET=.*/JWT_SECRET=$jwt_secret/" .env.example > "$env_tmp"
    mv "$env_tmp" .env
    trap - EXIT HUP INT TERM
    echo 'Created .env with generated secrets. Keep a secure backup.'
fi
$DOCKER compose -f compose.prod.yaml config --quiet
if ! $DOCKER compose -f compose.prod.yaml up -d --build --wait --wait-timeout 180; then
    $DOCKER compose -f compose.prod.yaml ps
    $DOCKER compose -f compose.prod.yaml logs --tail=80 app db
    exit 1
fi
$DOCKER compose -f compose.prod.yaml ps
echo 'Deployment healthy. Open https://time-capsule.ailab-sdu.com/app/ after configuring the tunnel.'
