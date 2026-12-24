#!/usr/bin/env bash
set -euo pipefail

export HOST="${HOST:-127.0.0.1}"
export PORT="${PORT:-8765}"

echo "Starting ZYVEN AI Studio at http://${HOST}:${PORT} (Ctrl+C to stop)"
npm run dev
