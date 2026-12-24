import fs from 'node:fs';
import path from 'node:path';
import type { CheckpointRecord, DiffLine, SearchMatch, WorkspaceNode } from '../shared/types.ts';
import {
  WORKSPACE_ROOT,
  getCheckpointFiles,
  logActivity,
  saveCheckpoint,
} from './db.ts';
import {
  computeLineDiff,
  isSafeIdentifier,
  resolveSafeWorkspacePath,
  toRelativeWorkspacePath,
} from './security.ts';

const MAX_READ_BYTES = 512 * 1024;
const MAX_SNAPSHOT_FILES = 120;
const SKIP_DIRS = new Set(['node_modules', '.git', '.godot', 'dist', '.cache']);

export function getProjectDir(projectId: string): string {
  if (!isSafeIdentifier(projectId)) {
    throw new Error(`Invalid project identifier: ${projectId}`);
  }
  const dir = resolveSafeWorkspacePath(WORKSPACE_ROOT, projectId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export const getProjectWorkspaceRoot = getProjectDir;

export function listWorkspaceTree(projectId: string, relDir = ''): WorkspaceNode[] {
  const base = getProjectDir(projectId);
  const target = resolveSafeWorkspacePath(base, relDir);
  if (!fs.existsSync(target)) return [];

  const readDir = (dir: string, depth: number): WorkspaceNode[] => {
    if (depth > 8) return [];
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const nodes: WorkspaceNode[] = [];
    for (const entry of entries) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const abs = path.join(dir, entry.name);
      const rel = toRelativeWorkspacePath(base, abs);
      if (entry.isDirectory()) {
        nodes.push({
          name: entry.name,
          path: rel,
          type: 'directory',
          children: readDir(abs, depth + 1),
        });
      } else if (entry.isFile()) {
        const stat = fs.statSync(abs);
        nodes.push({
          name: entry.name,
          path: rel,
          type: 'file',
          size: stat.size,
          modifiedAt: stat.mtime.toISOString(),
          extension: path.extname(entry.name).toLowerCase(),
        });
      }
    }
    return nodes.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  };

  return readDir(target, 0);
}

export function readWorkspaceFile(projectId: string, relPath: string): { path: string; content: string; size: number; modifiedAt: string } {
  const base = getProjectDir(projectId);
  const abs = resolveSafeWorkspacePath(base, relPath);
  if (!fs.existsSync(abs)) {
    throw new Error(`File not found: ${relPath}`);
  }
  const stat = fs.statSync(abs);
  if (!stat.isFile()) {
    throw new Error(`Path is not a file: ${relPath}`);
  }
  if (stat.size > MAX_READ_BYTES) {
    throw new Error(`File exceeds safe read limit (${MAX_READ_BYTES} bytes).`);
  }
  return {
    path: toRelativeWorkspacePath(base, abs),
    content: fs.readFileSync(abs, 'utf8'),
    size: stat.size,
    modifiedAt: stat.mtime.toISOString(),
  };
}

export function writeWorkspaceFile(
  projectId: string,
  relPath: string,
  content: string,
  opts?: { agentId?: string; createCheckpoint?: boolean; reason?: string }
): { path: string; size: number; diff: DiffLine[]; checkpointId: string | null } {
  const base = getProjectDir(projectId);
  const abs = resolveSafeWorkspacePath(base, relPath);
  const normalizedRel = toRelativeWorkspacePath(base, abs);

  let checkpointId: string | null = null;
  const existed = fs.existsSync(abs);
  const prevContent = existed && fs.statSync(abs).isFile() ? fs.readFileSync(abs, 'utf8') : '';

  if (opts?.createCheckpoint && existed && prevContent !== content) {
    const chk = createProjectCheckpoint(
      projectId,
      `Before editing ${normalizedRel}`,
      opts.reason ?? 'Automatic pre-edit checkpoint',
      opts.agentId ?? 'user'
    );
    checkpointId = chk.id;
  }

  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
  const stat = fs.statSync(abs);

  logActivity({
    projectId,
    agentId: opts?.agentId ?? null,
    category: 'workspace',
    level: 'info',
    message: `${existed ? 'Updated' : 'Created'} ${normalizedRel} (${stat.size} bytes)`,
    metadata: { path: normalizedRel, checkpointId },
  });

  return {
    path: normalizedRel,
    size: stat.size,
    diff: computeLineDiff(prevContent, content),
    checkpointId,
  };
}

export function writeWorkspaceBinaryFile(
  projectId: string,
  relPath: string,
  data: Uint8Array,
  opts?: { agentId?: string }
): { path: string; size: number } {
  const base = getProjectDir(projectId);
  const abs = resolveSafeWorkspacePath(base, relPath);
  const normalizedRel = toRelativeWorkspacePath(base, abs);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, data);
  const stat = fs.statSync(abs);
  logActivity({
    projectId,
    agentId: opts?.agentId ?? 'user',
    category: 'workspace',
    level: 'info',
    message: `Uploaded binary asset ${normalizedRel} (${stat.size} bytes)`,
    metadata: { path: normalizedRel },
  });
  return { path: normalizedRel, size: stat.size };
}

export function createWorkspaceFolder(projectId: string, relPath: string): { path: string } {
  const base = getProjectDir(projectId);
  const abs = resolveSafeWorkspacePath(base, relPath);
  fs.mkdirSync(abs, { recursive: true });
  const normalizedRel = toRelativeWorkspacePath(base, abs);
  logActivity({
    projectId,
    agentId: null,
    category: 'workspace',
    level: 'info',
    message: `Created folder ${normalizedRel}`,
    metadata: { path: normalizedRel },
  });
  return { path: normalizedRel };
}

export function deleteWorkspaceFile(projectId: string, relPath: string, agentId?: string): { deleted: string; checkpointId: string } {
  const base = getProjectDir(projectId);
  const abs = resolveSafeWorkspacePath(base, relPath);
  const normalizedRel = toRelativeWorkspacePath(base, abs);
  if (!fs.existsSync(abs)) {
    throw new Error(`File not found: ${relPath}`);
  }
  const chk = createProjectCheckpoint(
    projectId,
    `Before deleting ${normalizedRel}`,
    'Safety checkpoint before deletion',
    agentId ?? 'user'
  );
  fs.rmSync(abs, { recursive: true, force: false });
  logActivity({
    projectId,
    agentId: agentId ?? null,
    category: 'workspace',
    level: 'warning',
    message: `Deleted ${normalizedRel} (checkpoint ${chk.id} created for rollback)`,
    metadata: { path: normalizedRel, checkpointId: chk.id },
  });
  return { deleted: normalizedRel, checkpointId: chk.id };
}

export function previewWorkspaceDiff(projectId: string, relPath: string, nextContent: string): DiffLine[] {
  const base = getProjectDir(projectId);
  const abs = resolveSafeWorkspacePath(base, relPath);
  const prevContent = fs.existsSync(abs) && fs.statSync(abs).isFile() ? fs.readFileSync(abs, 'utf8') : '';
  return computeLineDiff(prevContent, nextContent);
}

export function searchWorkspace(projectId: string, query: string, maxResults = 60): SearchMatch[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const lower = trimmed.toLowerCase();
  const base = getProjectDir(projectId);
  const matches: SearchMatch[] = [];

  const walk = (dir: string): void => {
    if (matches.length >= maxResults) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (matches.length >= maxResults) return;
      if (SKIP_DIRS.has(entry.name)) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(abs);
      } else if (entry.isFile()) {
        const stat = fs.statSync(abs);
        if (stat.size > MAX_READ_BYTES) continue;
        const ext = path.extname(entry.name).toLowerCase();
        if (['.png', '.jpg', '.jpeg', '.webp', '.wav', '.mp3', '.ogg', '.glb', '.bin', '.wasm'].includes(ext)) continue;
        const content = fs.readFileSync(abs, 'utf8');
        const lines = content.split('\n');
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].toLowerCase().includes(lower)) {
            matches.push({
              path: toRelativeWorkspacePath(base, abs),
              line: i + 1,
              preview: lines[i].trim().slice(0, 180),
            });
            if (matches.length >= maxResults) return;
          }
        }
      }
    }
  };

  walk(base);
  return matches;
}

export function collectTextFiles(projectId: string): Array<{ relPath: string; content: string; sizeBytes: number }> {
  const base = getProjectDir(projectId);
  const files: Array<{ relPath: string; content: string; sizeBytes: number }> = [];
  const walk = (dir: string): void => {
    if (files.length >= MAX_SNAPSHOT_FILES) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (files.length >= MAX_SNAPSHOT_FILES) return;
      if (SKIP_DIRS.has(entry.name)) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(abs);
      } else if (entry.isFile()) {
        const stat = fs.statSync(abs);
        if (stat.size > MAX_READ_BYTES) continue;
        const ext = path.extname(entry.name).toLowerCase();
        if (['.png', '.jpg', '.jpeg', '.webp', '.wav', '.mp3', '.ogg', '.glb', '.bin', '.wasm'].includes(ext)) continue;
        files.push({
          relPath: toRelativeWorkspacePath(base, abs),
          content: fs.readFileSync(abs, 'utf8'),
          sizeBytes: stat.size,
        });
      }
    }
  };
  walk(base);
  return files;
}

export function createProjectCheckpoint(
  projectId: string,
  label: string,
  reason: string,
  createdBy: string,
  taskId?: string | null
): CheckpointRecord {
  const files = collectTextFiles(projectId).map((f) => ({ relPath: f.relPath, content: f.content }));
  const chk = saveCheckpoint(projectId, label, reason, createdBy, files, taskId);
  logActivity({
    projectId,
    agentId: createdBy,
    category: 'checkpoint',
    level: 'info',
    message: `Checkpoint "${label}" saved (${files.length} files)`,
    metadata: { checkpointId: chk.id },
  });
  return chk;
}

export function restoreProjectCheckpoint(projectId: string, checkpointId: string): { restoredFiles: number; safetyCheckpointId: string } {
  const files = getCheckpointFiles(checkpointId);
  if (files.length === 0) {
    throw new Error('Checkpoint not found or contains no files.');
  }
  const safety = createProjectCheckpoint(
    projectId,
    `Pre-rollback safety (${checkpointId})`,
    'Automatic snapshot before rollback',
    'user'
  );
  const base = getProjectDir(projectId);
  for (const f of files) {
    const abs = resolveSafeWorkspacePath(base, f.relPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, f.content, 'utf8');
  }
  logActivity({
    projectId,
    agentId: 'user',
    category: 'checkpoint',
    level: 'warning',
    message: `Rolled back ${files.length} files from checkpoint ${checkpointId}`,
    metadata: { checkpointId, safetyCheckpointId: safety.id },
  });
  return { restoredFiles: files.length, safetyCheckpointId: safety.id };
}

export function getWorkspaceStats(projectId: string): { fileCount: number; totalBytes: number } {
  const base = getProjectDir(projectId);
  let fileCount = 0;
  let totalBytes = 0;
  const walk = (dir: string): void => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(abs);
      else if (entry.isFile()) {
        fileCount++;
        totalBytes += fs.statSync(abs).size;
      }
    }
  };
  walk(base);
  return { fileCount, totalBytes };
}
