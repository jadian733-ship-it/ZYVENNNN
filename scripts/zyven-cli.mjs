#!/usr/bin/env node
/**
 * ZYVEN CLI — Zero-dependency Termux & Linux bridge for ZYVEN AI Studio.
 * Uses only built-in Node.js modules so it runs smoothly on ARM64 & armv7l Termux.
 *
 * Commands:
 *   zyven connect <server-url> <pairing-token>   Pair this Termux device with ZYVEN
 *   zyven status                                 Check connection & server environment
 *   zyven projects                               List isolated game projects
 *   zyven pull <project-id> [dest-dir]           Download project files into Termux
 *   zyven push <project-id> [src-dir]            Upload local Termux project edits back
 *   zyven qa <project-id>                        Trigger real server-side QA suite
 *   zyven disconnect                             Remove stored local config
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CONFIG_PATH = path.join(os.homedir(), '.zyven-cli.json');
const SKIP_DIRS = new Set(['node_modules', '.git', '.godot', 'dist', '.cache']);
const MAX_FILE_BYTES = 512 * 1024;

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    throw new Error('Not connected yet. Run: zyven connect <url> <token>');
  }
  return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
}

function saveConfig(cfg) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), { mode: 0o600 });
}

function normalizeUrl(raw) {
  return raw.trim().replace(/\/+$/, '');
}

async function api(cfg, endpoint, opts = {}) {
  const res = await fetch(`${cfg.url}${endpoint}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.token}`,
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    throw new Error(json?.error?.message || `HTTP ${res.status}: ${text.slice(0, 160)}`);
  }
  return json;
}

function resolveSafeLocal(baseDir, relPath) {
  if (relPath.includes('\0') || path.isAbsolute(relPath)) {
    throw new Error(`Unsafe relative path rejected: ${relPath}`);
  }
  const base = path.resolve(baseDir);
  const resolved = path.resolve(base, relPath);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) {
    throw new Error(`Path escapes target directory: ${relPath}`);
  }
  return resolved;
}

function collectFiles(rootDir) {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(abs);
      else if (entry.isFile()) {
        const stat = fs.statSync(abs);
        if (stat.size > MAX_FILE_BYTES) continue;
        const ext = path.extname(entry.name).toLowerCase();
        if (['.png', '.jpg', '.jpeg', '.webp', '.wav', '.mp3', '.ogg', '.glb', '.bin'].includes(ext)) continue;
        const rel = path.relative(rootDir, abs).split(path.sep).join('/');
        files.push({ path: rel, content: fs.readFileSync(abs, 'utf8') });
      }
    }
  };
  walk(rootDir);
  return files;
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);

  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
    console.log([
      'ZYVEN CLI (Termux Bridge)',
      '',
      'Usage:',
      '  zyven pair-code <server-url> <6-char-code>   Easy one-step pairing (recommended)',
      '  zyven connect <server-url> <pairing-token>   Pair with full token',
      '  zyven status',
      '  zyven projects',
      '  zyven pull <project-id> [dest-dir]',
      '  zyven push <project-id> [src-dir]',
      '  zyven qa <project-id>',
      '  zyven disconnect',
    ].join('\n'));
    return;
  }

  if (cmd === 'pair-code') {
    const [rawUrl, rawCode] = args;
    if (!rawUrl || !rawCode) throw new Error('Usage: zyven pair-code <server-url> <6-char-code>');
    const url = normalizeUrl(rawUrl);
    const res = await fetch(`${url}/api/cli/pair/redeem`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: rawCode.trim().toUpperCase(),
        deviceLabel: `Termux (${os.hostname()})`,
        hostname: os.hostname(),
        platform: os.platform(),
        arch: os.arch(),
        nodeVersion: process.version,
        termuxVersion: process.env.TERMUX_VERSION || null,
      }),
    });
    const text = await res.text();
    const json = text ? JSON.parse(text) : null;
    if (!res.ok) throw new Error(json?.error?.message || `HTTP ${res.status}: ${text.slice(0, 160)}`);
    saveConfig({ url, token: json.token });
    console.log(`Paired with ${url} as "${json.label}"! Active project: ${json.activeProjectId || 'none'}.`);
    return;
  }

  if (cmd === 'connect') {
    const [rawUrl, token] = args;
    if (!rawUrl || !token) throw new Error('Usage: connect <server-url> <pairing-token>');
    const url = normalizeUrl(rawUrl);
    const meta = {
      hostname: os.hostname(),
      platform: os.platform(),
      arch: os.arch(),
      nodeVersion: process.version,
      termuxVersion: process.env.TERMUX_VERSION || null,
    };
    const cfg = { url, token: token.trim() };
    const result = await api(cfg, '/api/cli/pair', { method: 'POST', body: JSON.stringify(meta) });
    saveConfig(cfg);
    console.log(`Connected to ${url} as "${result.label}" (${meta.arch}, Node ${meta.nodeVersion}).`);
    return;
  }

  if (cmd === 'disconnect') {
    if (fs.existsSync(CONFIG_PATH)) fs.rmSync(CONFIG_PATH);
    console.log('Removed local CLI pairing config.');
    return;
  }

  const cfg = loadConfig();

  if (cmd === 'status') {
    const st = await api(cfg, '/api/cli/status');
    console.log(`Server: ${cfg.url}`);
    console.log(`Device: ${st.device.label} (${st.device.arch || 'unknown'})`);
    console.log(`Projects: ${st.projectCount} | Mode: ${st.permissionMode}`);
    console.log(`Host Node: ${st.nodeVersion} | Godot CLI: ${st.godotVersion || 'not installed'}`);
    return;
  }

  if (cmd === 'projects') {
    const res = await api(cfg, '/api/cli/projects');
    if (!res.projects.length) {
      console.log('No projects found.');
      return;
    }
    for (const p of res.projects) {
      console.log(`${p.id}  ${p.name}  [${p.engine}, ${p.performanceProfile}]`);
    }
    return;
  }

  if (cmd === 'pull') {
    const [projectId, destArg] = args;
    if (!projectId) throw new Error('Usage: pull <project-id> [dest-dir]');
    const dest = path.resolve(destArg || path.join(os.homedir(), 'ZYVEN', 'workspace', projectId));
    fs.mkdirSync(dest, { recursive: true });
    const res = await api(cfg, `/api/cli/sync/pull?projectId=${encodeURIComponent(projectId)}`);
    for (const f of res.files) {
      const target = resolveSafeLocal(dest, f.path);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, f.content, 'utf8');
    }
    console.log(`Pulled ${res.files.length} file(s) from "${res.project.name}" into ${dest}`);
    return;
  }

  if (cmd === 'push') {
    const [projectId, srcArg] = args;
    if (!projectId) throw new Error('Usage: push <project-id> [src-dir]');
    const src = path.resolve(srcArg || path.join(os.homedir(), 'ZYVEN', 'workspace', projectId));
    if (!fs.existsSync(src)) throw new Error(`Local folder not found: ${src}`);
    const files = collectFiles(src);
    const res = await api(cfg, '/api/cli/sync/push', {
      method: 'POST',
      body: JSON.stringify({ projectId, files }),
    });
    console.log(`Pushed ${res.updatedCount} file(s) to ${projectId} (checkpoint: ${res.checkpointId || 'none'}).`);
    return;
  }

  if (cmd === 'qa') {
    const [projectId] = args;
    if (!projectId) throw new Error('Usage: qa <project-id>');
    const res = await api(cfg, `/api/cli/qa/${encodeURIComponent(projectId)}`, { method: 'POST' });
    const s = res.run.summary;
    console.log(`QA: ${s.passed} passed | ${s.failed} failed | ${s.blocked} blocked | ${s.notTested} not tested`);
    for (const r of res.run.results) {
      if (r.status !== 'passed') console.log(`  [${r.status}] ${r.name}: ${r.message}`);
    }
    return;
  }

  throw new Error(`Unknown command "${cmd}". Run "node zyven-cli.mjs help".`);
}

main().catch((err) => {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
