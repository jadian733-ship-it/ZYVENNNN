# ZYVEN AI Studio — Android & Termux Guide

ZYVEN AI Studio runs without root, `sudo`, Docker, `systemd`, or desktop-only IDEs.

## Requirements
- Termux on Android (ARM64 recommended; 32-bit `armv7l` works with pure JS/TS features only).
- Node.js 22+ (provides built-in `node:sqlite` for `backend/zyven.db` with zero C++ native compilation).
- Optional: `git`, `python3`, and `godot4` (when available for your device architecture).

## Setup
```bash
chmod +x scripts/termux-setup.sh scripts/termux-start.sh
./scripts/termux-setup.sh
```

## Start & Stop
```bash
./scripts/termux-start.sh
# Opens at http://127.0.0.1:8765 (override with PORT=3000)
# Press Ctrl+C in Termux to stop safely (active MCP connections are disconnected on shutdown).
```

## Storage & Low-Memory Notes
- All project workspaces remain inside `./workspace/<projectId>/`.
- Database & migrations are stored in `./backend/zyven.db`.
- Enable **Low-memory mode** in `QA & System -> Settings` on older Android devices to bound task concurrency and tool payload sizes.
- Android may pause or terminate background Termux sessions; ZYVEN automatically recovers any interrupted `running` tasks to `paused` state on restart so you can safely inspect and resume them.

## Honest Engine & Export Notes
- **Web Canvas 2D** works natively on Android browsers with live preview and standalone HTML bundle export.
- **Godot 4 CLI** is optional and only detected when installed on your `PATH`. Android APK export requires external Android SDK / export templates and is reported as blocked when unavailable.
