#!/usr/bin/env bash
# Build dan jalankan seluruh container.
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose up -d --build
docker compose ps
