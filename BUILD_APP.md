# Build ZYVEN AI Studio as a Standalone App (No Website Hosting Needed)

## Android APK (Recommended for Mobile)
1. Push this project to GitHub (use the **GitHub** button in AI Studio chat).
2. Open your repository on GitHub → click the **Actions** tab.
3. Wait for **Build Android APK** to finish (it runs automatically on push to `main`).
4. Download **ZYVEN-AI-Studio-Android-APK**, unzip it, and tap **`ZYVEN-AI-Studio-Android.apk`** on your Android phone to install.

### What works completely offline on Android (zero hosting):
- Chat-first autonomous builder with **Reasoning Effort** (`Fast` / `Balanced` / `Deep` / `Max`), collapsible **Thinking Trace**, and **Root-Cause Audit**
- Local Godot 4.8 project generator + downloadable `.zip` archive
- 120,000+ algorithmic skill index search
- Procedural concept art SVG & safe-area mobile UI designer
- Persistent local storage for projects, chats, files, and learned `.gf` shader notes
- Optional: connect to a local Termux server (`http://127.0.0.1:3000`) by setting `localStorage.zyven_remote_server`

## Desktop App (Windows / macOS / Linux)
1. In GitHub **Actions**, select **Build Desktop App (Win / Mac / Linux)** and click **Run workflow**.
2. Download the `.exe` (Windows), `.dmg` (macOS), or `.AppImage` / `.deb` (Linux) installer.
3. The desktop app bundles the full Express + SQLite backend locally inside the app — zero Node.js install or website hosting required.
