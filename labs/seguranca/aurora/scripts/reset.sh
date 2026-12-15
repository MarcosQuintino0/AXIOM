#!/usr/bin/env sh
# Recreates the lab from scratch: removes containers and volumes of the aurora-lab project and starts it again.
set -eu
cd "$(dirname "$0")/.."
docker compose -p aurora-lab down -v --remove-orphans
docker compose -p aurora-lab up -d --build --wait
echo "Laboratório Aurora pronto em http://127.0.0.1:8088"
