#!/usr/bin/env bash
set -euo pipefail

BRANCH="${1:-main}"
echo "[Hostinger Deploy] Pulling latest changes from origin/${BRANCH}..."
git fetch origin "${BRANCH}"
git checkout "${BRANCH}"
git pull --ff-only origin "${BRANCH}"

echo "[Hostinger Deploy] Installing dependencies & building Next.js + Express server..."
npm ci --no-audit --no-fund
npm run build
node --check server.js

echo "[Hostinger Deploy] Build verified. Start production server with: PORT=8080 NODE_ENV=production npm start"
