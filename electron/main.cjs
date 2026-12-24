const { app, BrowserWindow, shell, ipcMain, dialog } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

let mainWindow = null;
let serverProcess = null;
let activePort = 3000;
let isQuitting = false;

// Ensure only one desktop window runs at a time
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

function getAppRoot() {
  return app.isPackaged ? path.join(process.resourcesPath, 'app') : path.resolve(__dirname, '..');
}

function getDataDir() {
  return path.join(app.getPath('userData'), 'zyven-data');
}

function loadUserEnv(dataDir) {
  const envFile = path.join(dataDir, '.env');
  const extras = {};
  if (!fs.existsSync(envFile)) return extras;
  try {
    const raw = fs.readFileSync(envFile, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx === -1) continue;
      const key = trimmed.slice(0, idx).trim();
      const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
      if (key && !process.env[key]) extras[key] = val;
    }
  } catch {
    // Ignore malformed .env file
  }
  return extras;
}

function findAvailablePort(preferred = 3000) {
  return new Promise((resolve, reject) => {
    const tester = net.createServer();
    tester.once('error', () => {
      // Fallback to any free ephemeral port
      const fallback = net.createServer();
      fallback.once('error', reject);
      fallback.listen(0, '127.0.0.1', () => {
        const addr = fallback.address();
        fallback.close(() => resolve(addr.port));
      });
    });
    tester.listen(preferred, '127.0.0.1', () => {
      tester.close(() => resolve(preferred));
    });
  });
}

function waitForHealth(port, timeoutMs = 25000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (Date.now() - started > timeoutMs) {
        reject(new Error('Embedded ZYVEN backend did not become ready in time.'));
        return;
      }
      const req = http.get(`http://127.0.0.1:${port}/api/health`, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) {
          resolve();
        } else {
          setTimeout(tick, 200);
        }
      });
      req.on('error', () => setTimeout(tick, 200));
      req.setTimeout(1500, () => {
        req.destroy();
        setTimeout(tick, 200);
      });
    };
    tick();
  });
}

function startEmbeddedServer(port) {
  const appRoot = getAppRoot();
  const dataDir = getDataDir();
  fs.mkdirSync(dataDir, { recursive: true });

  const serverEntry = path.join(appRoot, 'dist-server', 'server.mjs');
  if (!fs.existsSync(serverEntry)) {
    throw new Error(`Missing bundled backend at ${serverEntry}. Run npm run build:app first.`);
  }

  const userEnv = loadUserEnv(dataDir);
  const env = {
    ...process.env,
    ...userEnv,
    ELECTRON_RUN_AS_NODE: '1',
    NODE_ENV: 'production',
    HOST: '127.0.0.1',
    PORT: String(port),
    ZYVEN_APP_ROOT: appRoot,
    ZYVEN_DATA_DIR: dataDir,
    APP_URL: `http://127.0.0.1:${port}`,
  };

  serverProcess = spawn(process.execPath, [serverEntry], {
    cwd: dataDir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  serverProcess.stdout.on('data', (chunk) => {
    process.stdout.write(`[zyven-server] ${chunk}`);
  });
  serverProcess.stderr.on('data', (chunk) => {
    process.stderr.write(`[zyven-server] ${chunk}`);
  });
  serverProcess.on('exit', (code) => {
    serverProcess = null;
    if (!isQuitting && code !== 0 && code !== null) {
      dialog.showErrorBox(
        'ZYVEN Local Engine Stopped',
        `The local backend exited unexpectedly (code ${code}). Restart ZYVEN Studio to continue.`
      );
    }
  });
}

function stopEmbeddedServer() {
  if (!serverProcess) return;
  const proc = serverProcess;
  serverProcess = null;
  try {
    proc.kill('SIGTERM');
    setTimeout(() => {
      try {
        if (!proc.killed) proc.kill('SIGKILL');
      } catch {
        // Already exited
      }
    }, 2500).unref();
  } catch {
    // Already exited
  }
}

function createWindow(port) {
  const iconPath = path.join(getAppRoot(), 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 390,
    minHeight: 600,
    title: 'ZYVEN AI Studio',
    backgroundColor: '#1F1E1C',
    autoHideMenuBar: true,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  mainWindow.loadURL(baseUrl);

  // Open external links in system browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(baseUrl)) return { action: 'allow' };
    shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(baseUrl)) {
      event.preventDefault();
      shell.openExternal(url).catch(() => {});
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('zyven:open-data-folder', async () => {
  const dir = getDataDir();
  fs.mkdirSync(dir, { recursive: true });
  await shell.openPath(dir);
  return dir;
});

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  try {
    activePort = await findAvailablePort(Number(process.env.ZYVEN_PORT || 3000));
    startEmbeddedServer(activePort);
    await waitForHealth(activePort);
    createWindow(activePort);
  } catch (err) {
    dialog.showErrorBox(
      'Unable to Launch ZYVEN Studio',
      err instanceof Error ? err.message : String(err)
    );
    stopEmbeddedServer();
    app.quit();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow(activePort);
    }
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  stopEmbeddedServer();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    isQuitting = true;
    stopEmbeddedServer();
    app.quit();
  }
});
