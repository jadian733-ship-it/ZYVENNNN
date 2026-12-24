#!/usr/bin/env bash
set -euo pipefail

echo "=== ZYVEN AI Studio — Termux Setup ==="
echo "Arch: $(uname -m)"
if [ -n "${TERMUX_VERSION:-}" ]; then
  echo "Termux detected: ${TERMUX_VERSION}"
  pkg update -y
  pkg install -y nodejs-lts git python
else
  echo "Standard Linux detected (no pkg changes made)."
fi

NODE_MAJOR="$(node -v | sed 's/v//' | cut -d. -f1)"
echo "Node version: $(node -v)"
if [ "${NODE_MAJOR}" -lt 22 ]; then
  echo "WARNING: Node 22+ is recommended for built-in node:sqlite (backend/zyven.db)."
fi

if [ -f "package.json" ]; then
  npm install
fi

echo "Setup complete. Run ./scripts/termux-start.sh to start ZYVEN bound to 127.0.0.1."
