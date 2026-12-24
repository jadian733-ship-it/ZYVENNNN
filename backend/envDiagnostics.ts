import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import type { EngineCapability, EnvironmentDiagnostics } from '../shared/types.ts';
import { WORKSPACE_ROOT } from './db.ts';

function probeVersion(bin: string, args: string[]): string | null {
  try {
    const out = execFileSync(bin, args, {
      timeout: 2500,
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
    });
    const line = out.trim().split('\n')[0]?.trim();
    return line || null;
  } catch {
    return null;
  }
}

export function getEnvironmentDiagnostics(bindHost: string, port: number): EnvironmentDiagnostics {
  const arch = os.arch();
  const bitness: '64-bit' | '32-bit' =
    arch === 'arm64' || arch === 'x64' || arch === 'ppc64' || arch === 's390x' ? '64-bit' : '32-bit';
  const isTermux = Boolean(process.env.TERMUX_VERSION || (process.env.PREFIX ?? '').includes('com.termux'));
  const isAndroid = os.platform() === 'android' || isTermux || Boolean(process.env.ANDROID_ROOT);

  const npmVersion = probeVersion('npm', ['--version']);
  const pythonVersion = probeVersion('python3', ['--version']) ?? probeVersion('python', ['--version']);
  const gitVersion = probeVersion('git', ['--version']);
  const godotVersion = probeVersion('godot4', ['--version']) ?? probeVersion('godot', ['--version']);

  let availableBytes: number | null = null;
  let totalBytes: number | null = null;
  try {
    const stats = fs.statfsSync(WORKSPACE_ROOT);
    availableBytes = Number(stats.bavail) * Number(stats.bsize);
    totalBytes = Number(stats.blocks) * Number(stats.bsize);
  } catch {
    availableBytes = null;
    totalBytes = null;
  }

  const mem = process.memoryUsage();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();

  const engines: EngineCapability[] = [
    {
      id: 'web-canvas',
      name: 'Web Canvas 2D / TypeScript',
      installed: true,
      version: `Node ${process.version}`,
      runtimePreviewSupported: true,
      exportSupported: true,
      notes: 'Runs directly in any Android or desktop browser without native SDKs or root access.',
      installGuidance: 'No extra installation required.',
    },
    {
      id: 'godot4',
      name: 'Godot 4 Engine',
      installed: Boolean(godotVersion),
      version: godotVersion,
      runtimePreviewSupported: Boolean(godotVersion),
      exportSupported: false,
      notes: godotVersion
        ? 'Godot CLI detected. Headless script checks available; Android APK export requires export templates & Android SDK.'
        : 'Godot CLI is not installed in this environment. ZYVEN can still generate/parse project.godot, .tscn, and .gd files safely.',
      installGuidance: isTermux
        ? 'On Termux, Godot CLI builds depend on architecture (ARM64 preferred). APK export requires Android SDK/templates outside core Termux.'
        : 'Install Godot 4 CLI (godot4) on your PATH to enable headless validation.',
    },
  ];

  const termuxWarnings: string[] = [];
  if (bitness === '32-bit') {
    termuxWarnings.push('32-bit architecture detected (e.g., armv7l). Prefer pure JS/TS packages and avoid native C++ addons.');
  }
  if (!godotVersion) {
    termuxWarnings.push('Godot 4 CLI is unavailable here; Godot runtime launch and APK export are reported as blocked.');
  }
  if (freeMem < 512 * 1024 * 1024) {
    termuxWarnings.push('Low free memory detected (<512 MB). Enable Low-Memory Mode in Settings to bound concurrency.');
  }
  if (!process.env.GEMINI_API_KEY) {
    termuxWarnings.push('GEMINI_API_KEY is not configured. Remote AI calls will report unavailable; offline deterministic templates remain usable.');
  }

  return {
    timestamp: new Date().toISOString(),
    platform: os.platform(),
    osRelease: os.release(),
    arch,
    bitness,
    isAndroid,
    isTermux,
    nodeVersion: process.version,
    npmVersion,
    pythonVersion,
    gitVersion,
    godotVersion,
    memory: {
      totalBytes: totalMem,
      freeBytes: freeMem,
      processRssBytes: mem.rss,
      processHeapUsedBytes: mem.heapUsed,
    },
    storage: {
      availableBytes,
      totalBytes,
    },
    workspacePath: WORKSPACE_ROOT,
    bindHost,
    port,
    engines,
    dependencies: [
      {
        name: 'Node.js runtime',
        required: true,
        available: true,
        detail: `${process.version} (node:sqlite enabled)`,
      },
      {
        name: 'npm package manager',
        required: false,
        available: Boolean(npmVersion),
        detail: npmVersion ?? 'Not found on PATH',
      },
      {
        name: 'Python 3 (optional MCP/tools)',
        required: false,
        available: Boolean(pythonVersion),
        detail: pythonVersion ?? 'Not found on PATH',
      },
      {
        name: 'Git (optional version control)',
        required: false,
        available: Boolean(gitVersion),
        detail: gitVersion ?? 'Not found on PATH',
      },
      {
        name: 'Godot 4 CLI (optional engine)',
        required: false,
        available: Boolean(godotVersion),
        detail: godotVersion ?? 'Not installed',
      },
      {
        name: 'Official MCP SDK',
        required: true,
        available: true,
        detail: '@modelcontextprotocol/sdk (STDIO + Streamable HTTP)',
      },
    ],
    termuxWarnings,
  };
}
