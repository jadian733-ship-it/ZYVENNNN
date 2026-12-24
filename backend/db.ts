import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  ActivityEntry,
  ApprovalRecord,
  AssetRecord,
  BuildRecord,
  CheckpointRecord,
  CliTokenRecord,
  McpAuditEntry,
  McpServerConfig,
  PermissionMode,
  ProjectMemoryEntry,
  ProjectRecord,
  QaRunRecord,
  StudioSettings,
  TaskRecord,
  TaskStepRecord,
  ToolPermissionPolicy,
} from '../shared/types.ts';
import { redactSecrets } from './security.ts';

const DATA_ROOT = process.env.ZYVEN_DATA_DIR ? path.resolve(process.env.ZYVEN_DATA_DIR) : null;
const DB_DIR = DATA_ROOT ? DATA_ROOT : path.resolve(process.cwd(), 'backend');
export const DB_PATH = path.join(DB_DIR, 'zyven.db');
export const WORKSPACE_ROOT = DATA_ROOT
  ? path.join(DATA_ROOT, 'workspace')
  : path.resolve(process.cwd(), 'workspace');
export const BACKUPS_ROOT = DATA_ROOT
  ? path.join(DATA_ROOT, 'backups')
  : path.resolve(process.cwd(), 'backups');

fs.mkdirSync(DB_DIR, { recursive: true });
fs.mkdirSync(WORKSPACE_ROOT, { recursive: true });
fs.mkdirSync(BACKUPS_ROOT, { recursive: true });

let dbInstance: DatabaseSync | null = null;

function nowIso(): string {
  return new Date().toISOString();
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  runMigrations(db);
  recoverInterruptedTasks(db);
  dbInstance = db;
  return db;
}

function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = new Set<number>(
    (db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>).map(
      (r) => r.version
    )
  );

  const migrations: Array<{ version: number; name: string; sql: string }> = [
    {
      version: 1,
      name: 'initial_zyven_core_schema',
      sql: `
        CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS projects (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          slug TEXT NOT NULL UNIQUE,
          description TEXT NOT NULL DEFAULT '',
          vision TEXT NOT NULL DEFAULT '',
          engine TEXT NOT NULL,
          engine_version TEXT NOT NULL DEFAULT 'detected',
          target_platform TEXT NOT NULL DEFAULT 'android-mobile',
          genre TEXT NOT NULL DEFAULT 'arcade',
          art_direction TEXT NOT NULL DEFAULT 'stylized-clean',
          camera_style TEXT NOT NULL DEFAULT 'top-down',
          performance_profile TEXT NOT NULL DEFAULT 'balanced',
          multiplayer_enabled INTEGER NOT NULL DEFAULT 0,
          permission_mode TEXT NOT NULL DEFAULT 'AUTONOMOUS',
          status TEXT NOT NULL DEFAULT 'active',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS project_memory (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          category TEXT NOT NULL,
          key TEXT NOT NULL,
          value TEXT NOT NULL,
          author_agent TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(project_id, category, key),
          FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS tasks (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          owner_agent TEXT NOT NULL,
          reviewer_agent TEXT,
          status TEXT NOT NULL DEFAULT 'queued',
          priority TEXT NOT NULL DEFAULT 'medium',
          depends_on TEXT NOT NULL DEFAULT '[]',
          target_files TEXT NOT NULL DEFAULT '[]',
          current_step TEXT NOT NULL DEFAULT 'Queued',
          progress INTEGER NOT NULL DEFAULT 0,
          retry_count INTEGER NOT NULL DEFAULT 0,
          last_error TEXT,
          checkpoint_id TEXT,
          output_summary TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS task_steps (
          id TEXT PRIMARY KEY,
          task_id TEXT NOT NULL,
          step_index INTEGER NOT NULL,
          label TEXT NOT NULL,
          status TEXT NOT NULL,
          tool_used TEXT,
          output TEXT,
          timestamp TEXT NOT NULL,
          FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS approvals (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          task_id TEXT,
          requested_by TEXT NOT NULL,
          action_type TEXT NOT NULL,
          summary TEXT NOT NULL,
          details TEXT NOT NULL DEFAULT '{}',
          status TEXT NOT NULL DEFAULT 'pending',
          resolution_note TEXT,
          created_at TEXT NOT NULL,
          resolved_at TEXT,
          FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS checkpoints (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          task_id TEXT,
          label TEXT NOT NULL,
          reason TEXT NOT NULL DEFAULT '',
          file_count INTEGER NOT NULL DEFAULT 0,
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL,
          FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS checkpoint_files (
          checkpoint_id TEXT NOT NULL,
          rel_path TEXT NOT NULL,
          content TEXT NOT NULL,
          sha256 TEXT NOT NULL,
          PRIMARY KEY (checkpoint_id, rel_path),
          FOREIGN KEY (checkpoint_id) REFERENCES checkpoints(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS assets (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          path TEXT NOT NULL,
          name TEXT NOT NULL,
          category TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          source TEXT NOT NULL,
          license TEXT NOT NULL,
          validated INTEGER NOT NULL DEFAULT 0,
          validation_notes TEXT,
          tags TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL,
          UNIQUE(project_id, path),
          FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS qa_runs (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          summary TEXT NOT NULL,
          results TEXT NOT NULL,
          created_at TEXT NOT NULL,
          FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS builds (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          engine TEXT NOT NULL,
          profile TEXT NOT NULL,
          version TEXT NOT NULL,
          status TEXT NOT NULL,
          artifact_path TEXT,
          logs TEXT NOT NULL DEFAULT '',
          missing_dependencies TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL,
          FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS mcp_servers (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL UNIQUE,
          description TEXT NOT NULL DEFAULT '',
          transport TEXT NOT NULL,
          command TEXT,
          args TEXT NOT NULL DEFAULT '[]',
          env_json TEXT NOT NULL DEFAULT '{}',
          url TEXT,
          headers_json TEXT NOT NULL DEFAULT '{}',
          enabled INTEGER NOT NULL DEFAULT 1,
          allow_loopback INTEGER NOT NULL DEFAULT 0,
          project_scope_id TEXT,
          allowed_agents TEXT NOT NULL DEFAULT '["*"]',
          connection_status TEXT NOT NULL DEFAULT 'disconnected',
          protocol_version TEXT,
          last_connected_at TEXT,
          last_error TEXT,
          discovered_tools TEXT NOT NULL DEFAULT '[]',
          discovered_resources TEXT NOT NULL DEFAULT '[]',
          discovered_prompts TEXT NOT NULL DEFAULT '[]',
          tool_policies TEXT NOT NULL DEFAULT '{}',
          timeout_ms INTEGER NOT NULL DEFAULT 15000,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS mcp_audit_log (
          id TEXT PRIMARY KEY,
          server_id TEXT NOT NULL,
          server_name TEXT NOT NULL,
          project_id TEXT,
          agent_id TEXT NOT NULL,
          operation TEXT NOT NULL,
          target TEXT NOT NULL,
          decision TEXT NOT NULL,
          args_preview TEXT NOT NULL DEFAULT '',
          result_preview TEXT NOT NULL DEFAULT '',
          duration_ms INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS activity_log (
          id TEXT PRIMARY KEY,
          project_id TEXT,
          agent_id TEXT,
          category TEXT NOT NULL,
          level TEXT NOT NULL DEFAULT 'info',
          message TEXT NOT NULL,
          metadata TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS provider_requests (
          id TEXT PRIMARY KEY,
          provider_id TEXT NOT NULL,
          model TEXT NOT NULL,
          project_id TEXT,
          status TEXT NOT NULL,
          error_message TEXT,
          duration_ms INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id, status);
        CREATE INDEX IF NOT EXISTS idx_approvals_project ON approvals(project_id, status);
        CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_log(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_mcp_audit_created ON mcp_audit_log(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_checkpoints_project ON checkpoints(project_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_qa_runs_project ON qa_runs(project_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_builds_project ON builds(project_id, created_at DESC);
      `,
    },
    {
      version: 2,
      name: 'add_cli_tokens_table',
      sql: `
        CREATE TABLE IF NOT EXISTS cli_tokens (
          id TEXT PRIMARY KEY,
          label TEXT NOT NULL,
          token_hash TEXT NOT NULL UNIQUE,
          prefix TEXT NOT NULL,
          hostname TEXT,
          arch TEXT,
          platform TEXT,
          node_version TEXT,
          termux_version TEXT,
          last_seen_at TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_cli_tokens_hash ON cli_tokens(token_hash);
      `,
    },
  ];

  for (const m of migrations) {
    if (!applied.has(m.version)) {
      db.exec('BEGIN;');
      try {
        db.exec(m.sql);
        db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
          m.version,
          m.name,
          nowIso()
        );
        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }
    }
  }
}

/**
 * Safely marks any tasks left in 'running' state after a process termination
 * or Android pause as 'paused' so they can be explicitly inspected and resumed.
 */
function recoverInterruptedTasks(db: DatabaseSync): void {
  const rows = db.prepare("SELECT id, project_id, title FROM tasks WHERE status = 'running'").all() as Array<{
    id: string;
    project_id: string;
    title: string;
  }>;
  if (rows.length > 0) {
    const ts = nowIso();
    const stmt = db.prepare(
      "UPDATE tasks SET status = 'paused', current_step = 'Paused after server restart — ready to resume', updated_at = ? WHERE id = ?"
    );
    for (const r of rows) {
      stmt.run(ts, r.id);
      logActivity({
        projectId: r.project_id,
        agentId: 'technical-director',
        category: 'task',
        level: 'warning',
        message: `Task "${r.title}" was interrupted by a restart and paused safely for resume.`,
        metadata: { taskId: r.id },
      }, db);
    }
  }
  // Reset any stale 'connected' or 'connecting' MCP statuses since transports do not survive restarts
  db.prepare(
    "UPDATE mcp_servers SET connection_status = 'disconnected', updated_at = ? WHERE connection_status IN ('connected', 'connecting')"
  ).run(nowIso());
}

const DEFAULT_SETTINGS: StudioSettings = {
  permissionMode: 'AUTONOMOUS',
  maxConcurrentTasks: 2,
  maxStepsPerRun: 12,
  autoCheckpoint: true,
  commandTimeoutMs: 15000,
  lowMemoryMode: false,
  maxToolResultBytes: 65536,
  defaultProvider: 'gemini',
  providerFallbackEnabled: true,
  activeProjectId: null,
};

export function getSettings(): StudioSettings {
  const db = getDb();
  const rows = db.prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>;
  const out: StudioSettings = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.value);
      if (row.key in out) {
        (out as unknown as Record<string, unknown>)[row.key] = parsed;
      }
    } catch {
      // ignore corrupt setting row
    }
  }
  return out;
}

export function updateSettings(patch: Partial<StudioSettings>): StudioSettings {
  const db = getDb();
  const current = getSettings();
  const next: StudioSettings = { ...current, ...patch };
  const ts = nowIso();
  const stmt = db.prepare(
    'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
  );
  for (const [k, v] of Object.entries(next)) {
    stmt.run(k, JSON.stringify(v), ts);
  }
  return next;
}

function mapProject(row: Record<string, unknown>): ProjectRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    slug: String(row.slug),
    description: String(row.description ?? ''),
    vision: String(row.vision ?? ''),
    engine: String(row.engine) as ProjectRecord['engine'],
    engineVersion: String(row.engine_version ?? 'detected'),
    targetPlatform: String(row.target_platform ?? 'android-mobile'),
    genre: String(row.genre ?? 'arcade'),
    artDirection: String(row.art_direction ?? 'stylized-clean'),
    cameraStyle: String(row.camera_style ?? 'top-down'),
    performanceProfile: String(row.performance_profile ?? 'balanced') as ProjectRecord['performanceProfile'],
    multiplayerEnabled: Boolean(row.multiplayer_enabled),
    permissionMode: String(row.permission_mode ?? 'AUTONOMOUS') as PermissionMode,
    status: String(row.status ?? 'active') as ProjectRecord['status'],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function listProjects(): ProjectRecord[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM projects ORDER BY updated_at DESC').all() as Array<Record<string, unknown>>;
  return rows.map(mapProject);
}

export function getProject(id: string): ProjectRecord | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? mapProject(row) : null;
}

export function createProjectRecord(input: {
  id: string;
  name: string;
  slug: string;
  description: string;
  vision: string;
  engine: ProjectRecord['engine'];
  engineVersion: string;
  targetPlatform: string;
  genre: string;
  artDirection: string;
  cameraStyle: string;
  performanceProfile: ProjectRecord['performanceProfile'];
  multiplayerEnabled: boolean;
  permissionMode: PermissionMode;
}): ProjectRecord {
  const db = getDb();
  const ts = nowIso();
  db.prepare(
    `INSERT INTO projects (
      id, name, slug, description, vision, engine, engine_version, target_platform,
      genre, art_direction, camera_style, performance_profile, multiplayer_enabled,
      permission_mode, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`
  ).run(
    input.id,
    input.name,
    input.slug,
    input.description,
    input.vision,
    input.engine,
    input.engineVersion,
    input.targetPlatform,
    input.genre,
    input.artDirection,
    input.cameraStyle,
    input.performanceProfile,
    input.multiplayerEnabled ? 1 : 0,
    input.permissionMode,
    ts,
    ts
  );
  return getProject(input.id)!;
}

export function updateProjectRecord(
  id: string,
  patch: Partial<
    Pick<
      ProjectRecord,
      'name' | 'description' | 'vision' | 'performanceProfile' | 'permissionMode' | 'status' | 'artDirection' | 'cameraStyle' | 'targetPlatform' | 'multiplayerEnabled'
    >
  >
): ProjectRecord | null {
  const existing = getProject(id);
  if (!existing) return null;
  const db = getDb();
  const ts = nowIso();
  db.prepare(
    `UPDATE projects SET
      name = ?, description = ?, vision = ?, performance_profile = ?, permission_mode = ?,
      status = ?, art_direction = ?, camera_style = ?, target_platform = ?, multiplayer_enabled = ?,
      updated_at = ?
     WHERE id = ?`
  ).run(
    patch.name ?? existing.name,
    patch.description ?? existing.description,
    patch.vision ?? existing.vision,
    patch.performanceProfile ?? existing.performanceProfile,
    patch.permissionMode ?? existing.permissionMode,
    patch.status ?? existing.status,
    patch.artDirection ?? existing.artDirection,
    patch.cameraStyle ?? existing.cameraStyle,
    patch.targetPlatform ?? existing.targetPlatform,
    (patch.multiplayerEnabled ?? existing.multiplayerEnabled) ? 1 : 0,
    ts,
    id
  );
  return getProject(id);
}

export function listMemory(projectId: string): ProjectMemoryEntry[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM project_memory WHERE project_id = ? ORDER BY updated_at DESC')
    .all(projectId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    projectId: String(r.project_id),
    category: String(r.category) as ProjectMemoryEntry['category'],
    key: String(r.key),
    value: String(r.value),
    authorAgent: String(r.author_agent),
    updatedAt: String(r.updated_at),
  }));
}

export function upsertMemory(
  projectId: string,
  category: ProjectMemoryEntry['category'],
  key: string,
  value: string,
  authorAgent: string
): ProjectMemoryEntry {
  const db = getDb();
  const ts = nowIso();
  const id = newId('mem');
  db.prepare(
    `INSERT INTO project_memory (id, project_id, category, key, value, author_agent, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(project_id, category, key)
     DO UPDATE SET value = excluded.value, author_agent = excluded.author_agent, updated_at = excluded.updated_at`
  ).run(id, projectId, category, key, value, authorAgent, ts);
  const row = db
    .prepare('SELECT * FROM project_memory WHERE project_id = ? AND category = ? AND key = ?')
    .get(projectId, category, key) as Record<string, unknown>;
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    category: String(row.category) as ProjectMemoryEntry['category'],
    key: String(row.key),
    value: String(row.value),
    authorAgent: String(row.author_agent),
    updatedAt: String(row.updated_at),
  };
}

function mapTask(row: Record<string, unknown>): TaskRecord {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    title: String(row.title),
    description: String(row.description ?? ''),
    ownerAgent: String(row.owner_agent),
    reviewerAgent: row.reviewer_agent ? String(row.reviewer_agent) : null,
    status: String(row.status) as TaskRecord['status'],
    priority: String(row.priority) as TaskRecord['priority'],
    dependsOn: JSON.parse(String(row.depends_on || '[]')) as string[],
    targetFiles: JSON.parse(String(row.target_files || '[]')) as string[],
    currentStep: String(row.current_step ?? ''),
    progress: Number(row.progress ?? 0),
    retryCount: Number(row.retry_count ?? 0),
    lastError: row.last_error ? String(row.last_error) : null,
    checkpointId: row.checkpoint_id ? String(row.checkpoint_id) : null,
    outputSummary: row.output_summary ? String(row.output_summary) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function listTasks(projectId?: string): TaskRecord[] {
  const db = getDb();
  const rows = (
    projectId
      ? db.prepare('SELECT * FROM tasks WHERE project_id = ? ORDER BY created_at ASC').all(projectId)
      : db.prepare('SELECT * FROM tasks ORDER BY updated_at DESC').all()
  ) as Array<Record<string, unknown>>;
  return rows.map(mapTask);
}

export function getTask(taskId: string): TaskRecord | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId) as Record<string, unknown> | undefined;
  return row ? mapTask(row) : null;
}

export function createTaskRecord(input: {
  projectId: string;
  title: string;
  description: string;
  ownerAgent: string;
  reviewerAgent?: string | null;
  priority?: TaskRecord['priority'];
  dependsOn?: string[];
  targetFiles?: string[];
  status?: TaskRecord['status'];
  currentStep?: string;
}): TaskRecord {
  const db = getDb();
  const id = newId('tsk');
  const ts = nowIso();
  db.prepare(
    `INSERT INTO tasks (
      id, project_id, title, description, owner_agent, reviewer_agent, status, priority,
      depends_on, target_files, current_step, progress, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(
    id,
    input.projectId,
    input.title,
    input.description,
    input.ownerAgent,
    input.reviewerAgent ?? null,
    input.status ?? 'queued',
    input.priority ?? 'medium',
    JSON.stringify(input.dependsOn ?? []),
    JSON.stringify(input.targetFiles ?? []),
    input.currentStep ?? 'Queued',
    ts,
    ts
  );
  return getTask(id)!;
}

export function updateTaskRecord(
  taskId: string,
  patch: Partial<
    Pick<
      TaskRecord,
      'status' | 'currentStep' | 'progress' | 'retryCount' | 'lastError' | 'checkpointId' | 'outputSummary' | 'ownerAgent' | 'reviewerAgent'
    >
  >
): TaskRecord | null {
  const existing = getTask(taskId);
  if (!existing) return null;
  const db = getDb();
  db.prepare(
    `UPDATE tasks SET
      status = ?, current_step = ?, progress = ?, retry_count = ?, last_error = ?,
      checkpoint_id = ?, output_summary = ?, owner_agent = ?, reviewer_agent = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    patch.status ?? existing.status,
    patch.currentStep ?? existing.currentStep,
    patch.progress ?? existing.progress,
    patch.retryCount ?? existing.retryCount,
    patch.lastError !== undefined ? patch.lastError : existing.lastError,
    patch.checkpointId !== undefined ? patch.checkpointId : existing.checkpointId,
    patch.outputSummary !== undefined ? patch.outputSummary : existing.outputSummary,
    patch.ownerAgent ?? existing.ownerAgent,
    patch.reviewerAgent !== undefined ? patch.reviewerAgent : existing.reviewerAgent,
    nowIso(),
    taskId
  );
  return getTask(taskId);
}

export function addTaskStep(input: {
  taskId: string;
  stepIndex: number;
  label: string;
  status: TaskStepRecord['status'];
  toolUsed?: string | null;
  output?: string | null;
}): TaskStepRecord {
  const db = getDb();
  const id = newId('stp');
  const ts = nowIso();
  db.prepare(
    `INSERT INTO task_steps (id, task_id, step_index, label, status, tool_used, output, timestamp)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, input.taskId, input.stepIndex, input.label, input.status, input.toolUsed ?? null, input.output ?? null, ts);
  return {
    id,
    taskId: input.taskId,
    stepIndex: input.stepIndex,
    label: input.label,
    status: input.status,
    toolUsed: input.toolUsed ?? null,
    output: input.output ?? null,
    timestamp: ts,
  };
}

export function listTaskSteps(taskId: string): TaskStepRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM task_steps WHERE task_id = ? ORDER BY step_index ASC, timestamp ASC')
    .all(taskId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    taskId: String(r.task_id),
    stepIndex: Number(r.step_index),
    label: String(r.label),
    status: String(r.status) as TaskStepRecord['status'],
    toolUsed: r.tool_used ? String(r.tool_used) : null,
    output: r.output ? String(r.output) : null,
    timestamp: String(r.timestamp),
  }));
}

export function createApproval(input: {
  projectId: string;
  taskId?: string | null;
  requestedBy: string;
  actionType: ApprovalRecord['actionType'];
  summary: string;
  details: Record<string, unknown>;
}): ApprovalRecord {
  const db = getDb();
  const id = newId('apr');
  const ts = nowIso();
  const safeDetails = redactSecrets(input.details) as Record<string, unknown>;
  db.prepare(
    `INSERT INTO approvals (id, project_id, task_id, requested_by, action_type, summary, details, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
  ).run(id, input.projectId, input.taskId ?? null, input.requestedBy, input.actionType, input.summary, JSON.stringify(safeDetails), ts);
  return getApproval(id)!;
}

export function getApproval(id: string): ApprovalRecord | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM approvals WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    taskId: row.task_id ? String(row.task_id) : null,
    requestedBy: String(row.requested_by),
    actionType: String(row.action_type) as ApprovalRecord['actionType'],
    summary: String(row.summary),
    details: JSON.parse(String(row.details || '{}')) as Record<string, unknown>,
    status: String(row.status) as ApprovalRecord['status'],
    resolutionNote: row.resolution_note ? String(row.resolution_note) : null,
    createdAt: String(row.created_at),
    resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
  };
}

export function listApprovals(projectId?: string): ApprovalRecord[] {
  const db = getDb();
  const rows = (
    projectId
      ? db.prepare('SELECT * FROM approvals WHERE project_id = ? ORDER BY created_at DESC').all(projectId)
      : db.prepare('SELECT * FROM approvals ORDER BY created_at DESC').all()
  ) as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: String(row.id),
    projectId: String(row.project_id),
    taskId: row.task_id ? String(row.task_id) : null,
    requestedBy: String(row.requested_by),
    actionType: String(row.action_type) as ApprovalRecord['actionType'],
    summary: String(row.summary),
    details: JSON.parse(String(row.details || '{}')) as Record<string, unknown>,
    status: String(row.status) as ApprovalRecord['status'],
    resolutionNote: row.resolution_note ? String(row.resolution_note) : null,
    createdAt: String(row.created_at),
    resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
  }));
}

export function resolveApproval(id: string, status: 'approved' | 'rejected', note?: string): ApprovalRecord | null {
  const db = getDb();
  db.prepare('UPDATE approvals SET status = ?, resolution_note = ?, resolved_at = ? WHERE id = ?').run(
    status,
    note ?? null,
    nowIso(),
    id
  );
  return getApproval(id);
}

export function saveCheckpoint(
  projectId: string,
  label: string,
  reason: string,
  createdBy: string,
  files: Array<{ relPath: string; content: string }>,
  taskId?: string | null
): CheckpointRecord {
  const db = getDb();
  const id = newId('chk');
  const ts = nowIso();
  db.exec('BEGIN;');
  try {
    db.prepare(
      'INSERT INTO checkpoints (id, project_id, task_id, label, reason, file_count, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, projectId, taskId ?? null, label, reason, files.length, createdBy, ts);
    const stmt = db.prepare(
      'INSERT INTO checkpoint_files (checkpoint_id, rel_path, content, sha256) VALUES (?, ?, ?, ?)'
    );
    for (const f of files) {
      const hash = crypto.createHash('sha256').update(f.content).digest('hex');
      stmt.run(id, f.relPath, f.content, hash);
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
  return { id, projectId, taskId: taskId ?? null, label, reason, fileCount: files.length, createdBy, createdAt: ts };
}

export function listCheckpoints(projectId: string): CheckpointRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM checkpoints WHERE project_id = ? ORDER BY created_at DESC LIMIT 50')
    .all(projectId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    projectId: String(r.project_id),
    taskId: r.task_id ? String(r.task_id) : null,
    label: String(r.label),
    reason: String(r.reason ?? ''),
    fileCount: Number(r.file_count ?? 0),
    createdBy: String(r.created_by),
    createdAt: String(r.created_at),
  }));
}

export function getCheckpointFiles(checkpointId: string): Array<{ relPath: string; content: string; sha256: string }> {
  const db = getDb();
  const rows = db
    .prepare('SELECT rel_path, content, sha256 FROM checkpoint_files WHERE checkpoint_id = ? ORDER BY rel_path ASC')
    .all(checkpointId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    relPath: String(r.rel_path),
    content: String(r.content),
    sha256: String(r.sha256),
  }));
}

export function upsertAssetRecord(input: {
  projectId: string;
  path: string;
  name: string;
  category: AssetRecord['category'];
  mimeType: string;
  sizeBytes: number;
  source: string;
  license: string;
  validated: boolean;
  validationNotes?: string | null;
  tags?: string[];
}): AssetRecord {
  const db = getDb();
  const ts = nowIso();
  const id = newId('ast');
  db.prepare(
    `INSERT INTO assets (id, project_id, path, name, category, mime_type, size_bytes, source, license, validated, validation_notes, tags, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(project_id, path) DO UPDATE SET
       name = excluded.name, category = excluded.category, mime_type = excluded.mime_type,
       size_bytes = excluded.size_bytes, source = excluded.source, license = excluded.license,
       validated = excluded.validated, validation_notes = excluded.validation_notes, tags = excluded.tags`
  ).run(
    id,
    input.projectId,
    input.path,
    input.name,
    input.category,
    input.mimeType,
    input.sizeBytes,
    input.source,
    input.license,
    input.validated ? 1 : 0,
    input.validationNotes ?? null,
    JSON.stringify(input.tags ?? []),
    ts
  );
  const row = db
    .prepare('SELECT * FROM assets WHERE project_id = ? AND path = ?')
    .get(input.projectId, input.path) as Record<string, unknown>;
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    path: String(row.path),
    name: String(row.name),
    category: String(row.category) as AssetRecord['category'],
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes),
    source: String(row.source),
    license: String(row.license),
    validated: Boolean(row.validated),
    validationNotes: row.validation_notes ? String(row.validation_notes) : null,
    tags: JSON.parse(String(row.tags || '[]')) as string[],
    createdAt: String(row.created_at),
  };
}

export function listAssets(projectId: string): AssetRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM assets WHERE project_id = ? ORDER BY created_at DESC')
    .all(projectId) as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: String(row.id),
    projectId: String(row.project_id),
    path: String(row.path),
    name: String(row.name),
    category: String(row.category) as AssetRecord['category'],
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes),
    source: String(row.source),
    license: String(row.license),
    validated: Boolean(row.validated),
    validationNotes: row.validation_notes ? String(row.validation_notes) : null,
    tags: JSON.parse(String(row.tags || '[]')) as string[],
    createdAt: String(row.created_at),
  }));
}

export function saveQaRun(projectId: string, summary: QaRunRecord['summary'], results: QaRunRecord['results']): QaRunRecord {
  const db = getDb();
  const id = newId('qa');
  const ts = nowIso();
  db.prepare('INSERT INTO qa_runs (id, project_id, summary, results, created_at) VALUES (?, ?, ?, ?, ?)').run(
    id,
    projectId,
    JSON.stringify(summary),
    JSON.stringify(results),
    ts
  );
  return { id, projectId, summary, results, createdAt: ts };
}

export function listQaRuns(projectId: string): QaRunRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM qa_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 20')
    .all(projectId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    projectId: String(r.project_id),
    summary: JSON.parse(String(r.summary)) as QaRunRecord['summary'],
    results: JSON.parse(String(r.results)) as QaRunRecord['results'],
    createdAt: String(r.created_at),
  }));
}

export function saveBuildRecord(input: Omit<BuildRecord, 'id' | 'createdAt'>): BuildRecord {
  const db = getDb();
  const id = newId('bld');
  const ts = nowIso();
  db.prepare(
    `INSERT INTO builds (id, project_id, engine, profile, version, status, artifact_path, logs, missing_dependencies, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.projectId,
    input.engine,
    input.profile,
    input.version,
    input.status,
    input.artifactPath,
    input.logs,
    JSON.stringify(input.missingDependencies),
    ts
  );
  return { id, ...input, createdAt: ts };
}

export function listBuilds(projectId: string): BuildRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM builds WHERE project_id = ? ORDER BY created_at DESC LIMIT 25')
    .all(projectId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    projectId: String(r.project_id),
    engine: String(r.engine) as BuildRecord['engine'],
    profile: String(r.profile),
    version: String(r.version),
    status: String(r.status) as BuildRecord['status'],
    artifactPath: r.artifact_path ? String(r.artifact_path) : null,
    logs: String(r.logs ?? ''),
    missingDependencies: JSON.parse(String(r.missing_dependencies || '[]')) as string[],
    createdAt: String(r.created_at),
  }));
}

function mapMcpServer(row: Record<string, unknown>): McpServerConfig {
  const envObj = JSON.parse(String(row.env_json || '{}')) as Record<string, string>;
  const headersObj = JSON.parse(String(row.headers_json || '{}')) as Record<string, string>;
  return {
    id: String(row.id),
    name: String(row.name),
    description: String(row.description ?? ''),
    transport: String(row.transport) as McpServerConfig['transport'],
    command: row.command ? String(row.command) : null,
    args: JSON.parse(String(row.args || '[]')) as string[],
    envKeys: Object.keys(envObj),
    url: row.url ? String(row.url) : null,
    headerKeys: Object.keys(headersObj),
    enabled: Boolean(row.enabled),
    allowLoopback: Boolean(row.allow_loopback),
    projectScopeId: row.project_scope_id ? String(row.project_scope_id) : null,
    allowedAgents: JSON.parse(String(row.allowed_agents || '["*"]')) as string[],
    connectionStatus: String(row.connection_status ?? 'disconnected') as McpServerConfig['connectionStatus'],
    protocolVersion: row.protocol_version ? String(row.protocol_version) : null,
    lastConnectedAt: row.last_connected_at ? String(row.last_connected_at) : null,
    lastError: row.last_error ? String(row.last_error) : null,
    discoveredTools: JSON.parse(String(row.discovered_tools || '[]')),
    discoveredResources: JSON.parse(String(row.discovered_resources || '[]')),
    discoveredPrompts: JSON.parse(String(row.discovered_prompts || '[]')),
    toolPolicies: JSON.parse(String(row.tool_policies || '{}')) as Record<string, ToolPermissionPolicy>,
    timeoutMs: Number(row.timeout_ms ?? 15000),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function listMcpServers(): McpServerConfig[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM mcp_servers ORDER BY created_at ASC').all() as Array<Record<string, unknown>>;
  return rows.map(mapMcpServer);
}

export function getMcpServerPublic(id: string): McpServerConfig | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM mcp_servers WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? mapMcpServer(row) : null;
}

export function getMcpServerSecrets(id: string): { env: Record<string, string>; headers: Record<string, string> } | null {
  const db = getDb();
  const row = db.prepare('SELECT env_json, headers_json FROM mcp_servers WHERE id = ?').get(id) as
    | { env_json: string; headers_json: string }
    | undefined;
  if (!row) return null;
  return {
    env: JSON.parse(row.env_json || '{}') as Record<string, string>,
    headers: JSON.parse(row.headers_json || '{}') as Record<string, string>,
  };
}

export function upsertMcpServer(input: {
  id?: string;
  name: string;
  description?: string;
  transport: 'stdio' | 'streamable_http';
  command?: string | null;
  args?: string[];
  env?: Record<string, string>;
  url?: string | null;
  headers?: Record<string, string>;
  enabled?: boolean;
  allowLoopback?: boolean;
  projectScopeId?: string | null;
  allowedAgents?: string[];
  toolPolicies?: Record<string, ToolPermissionPolicy>;
  timeoutMs?: number;
}): McpServerConfig {
  const db = getDb();
  const ts = nowIso();
  const existing = input.id ? getMcpServerPublic(input.id) : null;
  if (existing && input.id) {
    const prevSecrets = getMcpServerSecrets(input.id) ?? { env: {}, headers: {} };
    db.prepare(
      `UPDATE mcp_servers SET
        name = ?, description = ?, transport = ?, command = ?, args = ?,
        env_json = ?, url = ?, headers_json = ?, enabled = ?, allow_loopback = ?,
        project_scope_id = ?, allowed_agents = ?, tool_policies = ?, timeout_ms = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      input.name,
      input.description ?? existing.description,
      input.transport,
      input.command !== undefined ? input.command : existing.command,
      JSON.stringify(input.args ?? existing.args),
      JSON.stringify(input.env ?? prevSecrets.env),
      input.url !== undefined ? input.url : existing.url,
      JSON.stringify(input.headers ?? prevSecrets.headers),
      (input.enabled ?? existing.enabled) ? 1 : 0,
      (input.allowLoopback ?? existing.allowLoopback) ? 1 : 0,
      input.projectScopeId !== undefined ? input.projectScopeId : existing.projectScopeId,
      JSON.stringify(input.allowedAgents ?? existing.allowedAgents),
      JSON.stringify(input.toolPolicies ?? existing.toolPolicies),
      input.timeoutMs ?? existing.timeoutMs,
      ts,
      input.id
    );
    return getMcpServerPublic(input.id)!;
  }

  const id = input.id ?? newId('mcp');
  db.prepare(
    `INSERT INTO mcp_servers (
      id, name, description, transport, command, args, env_json, url, headers_json,
      enabled, allow_loopback, project_scope_id, allowed_agents, tool_policies,
      timeout_ms, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.name,
    input.description ?? '',
    input.transport,
    input.command ?? null,
    JSON.stringify(input.args ?? []),
    JSON.stringify(input.env ?? {}),
    input.url ?? null,
    JSON.stringify(input.headers ?? {}),
    (input.enabled ?? true) ? 1 : 0,
    (input.allowLoopback ?? false) ? 1 : 0,
    input.projectScopeId ?? null,
    JSON.stringify(input.allowedAgents ?? ['*']),
    JSON.stringify(input.toolPolicies ?? {}),
    input.timeoutMs ?? 15000,
    ts,
    ts
  );
  return getMcpServerPublic(id)!;
}

export function updateMcpServerRuntime(
  id: string,
  patch: Partial<{
    connectionStatus: McpServerConfig['connectionStatus'];
    protocolVersion: string | null;
    lastConnectedAt: string | null;
    lastError: string | null;
    discoveredTools: McpServerConfig['discoveredTools'];
    discoveredResources: McpServerConfig['discoveredResources'];
    discoveredPrompts: McpServerConfig['discoveredPrompts'];
  }>
): void {
  const existing = getMcpServerPublic(id);
  if (!existing) return;
  const db = getDb();
  db.prepare(
    `UPDATE mcp_servers SET
      connection_status = ?, protocol_version = ?, last_connected_at = ?, last_error = ?,
      discovered_tools = ?, discovered_resources = ?, discovered_prompts = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    patch.connectionStatus ?? existing.connectionStatus,
    patch.protocolVersion !== undefined ? patch.protocolVersion : existing.protocolVersion,
    patch.lastConnectedAt !== undefined ? patch.lastConnectedAt : existing.lastConnectedAt,
    patch.lastError !== undefined ? patch.lastError : existing.lastError,
    JSON.stringify(patch.discoveredTools ?? existing.discoveredTools),
    JSON.stringify(patch.discoveredResources ?? existing.discoveredResources),
    JSON.stringify(patch.discoveredPrompts ?? existing.discoveredPrompts),
    nowIso(),
    id
  );
}

export function deleteMcpServer(id: string): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM mcp_servers WHERE id = ?').run(id);
  return res.changes > 0;
}

export function logMcpAudit(entry: Omit<McpAuditEntry, 'id' | 'createdAt'>): McpAuditEntry {
  const db = getDb();
  const id = newId('aud');
  const ts = nowIso();
  const safeArgs = String(redactSecrets(entry.argsPreview));
  const safeResult = String(redactSecrets(entry.resultPreview));
  db.prepare(
    `INSERT INTO mcp_audit_log (
      id, server_id, server_name, project_id, agent_id, operation, target,
      decision, args_preview, result_preview, duration_ms, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    entry.serverId,
    entry.serverName,
    entry.projectId,
    entry.agentId,
    entry.operation,
    entry.target,
    entry.decision,
    safeArgs.slice(0, 1000),
    safeResult.slice(0, 2000),
    entry.durationMs,
    ts
  );
  return { id, ...entry, argsPreview: safeArgs.slice(0, 1000), resultPreview: safeResult.slice(0, 2000), createdAt: ts };
}

export function listMcpAudit(limit = 60): McpAuditEntry[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM mcp_audit_log ORDER BY created_at DESC LIMIT ?')
    .all(Math.min(200, Math.max(1, limit))) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    serverId: String(r.server_id),
    serverName: String(r.server_name),
    projectId: r.project_id ? String(r.project_id) : null,
    agentId: String(r.agent_id),
    operation: String(r.operation),
    target: String(r.target),
    decision: String(r.decision) as McpAuditEntry['decision'],
    argsPreview: String(r.args_preview ?? ''),
    resultPreview: String(r.result_preview ?? ''),
    durationMs: Number(r.duration_ms ?? 0),
    createdAt: String(r.created_at),
  }));
}

export function logActivity(
  entry: Omit<ActivityEntry, 'id' | 'createdAt'>,
  explicitDb?: DatabaseSync
): ActivityEntry {
  const db = explicitDb ?? getDb();
  const id = newId('act');
  const ts = nowIso();
  const safeMeta = redactSecrets(entry.metadata ?? {}) as Record<string, unknown>;
  db.prepare(
    `INSERT INTO activity_log (id, project_id, agent_id, category, level, message, metadata, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    entry.projectId,
    entry.agentId,
    entry.category,
    entry.level,
    String(redactSecrets(entry.message)),
    JSON.stringify(safeMeta),
    ts
  );
  // Bounded log growth for low-end Android/Termux storage hygiene
  db.exec(
    'DELETE FROM activity_log WHERE id NOT IN (SELECT id FROM activity_log ORDER BY created_at DESC LIMIT 500)'
  );
  return { id, ...entry, metadata: safeMeta, createdAt: ts };
}

export function listActivity(projectId?: string, limit = 80): ActivityEntry[] {
  const db = getDb();
  const bounded = Math.min(200, Math.max(1, limit));
  const rows = (
    projectId
      ? db
          .prepare('SELECT * FROM activity_log WHERE project_id = ? OR project_id IS NULL ORDER BY created_at DESC LIMIT ?')
          .all(projectId, bounded)
      : db.prepare('SELECT * FROM activity_log ORDER BY created_at DESC LIMIT ?').all(bounded)
  ) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    projectId: r.project_id ? String(r.project_id) : null,
    agentId: r.agent_id ? String(r.agent_id) : null,
    category: String(r.category) as ActivityEntry['category'],
    level: String(r.level) as ActivityEntry['level'],
    message: String(r.message),
    metadata: JSON.parse(String(r.metadata || '{}')) as Record<string, unknown>,
    createdAt: String(r.created_at),
  }));
}

export function recordProviderRequest(input: {
  providerId: string;
  model: string;
  projectId: string | null;
  status: 'ok' | 'error';
  errorMessage?: string | null;
  durationMs: number;
}): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO provider_requests (id, provider_id, model, project_id, status, error_message, duration_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    newId('prv'),
    input.providerId,
    input.model,
    input.projectId,
    input.status,
    input.errorMessage ? String(redactSecrets(input.errorMessage)).slice(0, 500) : null,
    input.durationMs,
    nowIso()
  );
}

export function getProviderStats(): Array<{
  providerId: string;
  total: number;
  succeeded: number;
  failed: number;
  lastError: string | null;
}> {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT provider_id,
              COUNT(*) as total,
              SUM(CASE WHEN status = 'ok' THEN 1 ELSE 0 END) as succeeded,
              SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) as failed
       FROM provider_requests GROUP BY provider_id`
    )
    .all() as Array<{ provider_id: string; total: number; succeeded: number; failed: number }>;
  return rows.map((r) => {
    const errRow = db
      .prepare(
        "SELECT error_message FROM provider_requests WHERE provider_id = ? AND status = 'error' ORDER BY created_at DESC LIMIT 1"
      )
      .get(r.provider_id) as { error_message: string | null } | undefined;
    return {
      providerId: r.provider_id,
      total: Number(r.total),
      succeeded: Number(r.succeeded),
      failed: Number(r.failed),
      lastError: errRow?.error_message ?? null,
    };
  });
}

export function getSchemaMigrations(): Array<{ version: number; name: string; appliedAt: string }> {
  const db = getDb();
  const rows = db
    .prepare('SELECT version, name, applied_at FROM schema_migrations ORDER BY version ASC')
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    version: Number(r.version),
    name: String(r.name),
    appliedAt: String(r.applied_at),
  }));
}

function hashCliToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
}

function mapCliToken(row: Record<string, unknown>): CliTokenRecord {
  return {
    id: String(row.id),
    label: String(row.label),
    prefix: String(row.prefix),
    hostname: row.hostname ? String(row.hostname) : null,
    arch: row.arch ? String(row.arch) : null,
    platform: row.platform ? String(row.platform) : null,
    nodeVersion: row.node_version ? String(row.node_version) : null,
    termuxVersion: row.termux_version ? String(row.termux_version) : null,
    lastSeenAt: row.last_seen_at ? String(row.last_seen_at) : null,
    createdAt: String(row.created_at),
  };
}

export function createCliToken(label: string): { record: CliTokenRecord; rawToken: string } {
  const db = getDb();
  const id = newId('cli');
  const rawToken = `zyv_${crypto.randomBytes(24).toString('hex')}`;
  const tokenHash = hashCliToken(rawToken);
  const prefix = `${rawToken.slice(0, 10)}...`;
  const createdAt = nowIso();
  const safeLabel = label.trim().slice(0, 60) || 'Termux Device';

  db.prepare(
    `INSERT INTO cli_tokens (id, label, token_hash, prefix, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(id, safeLabel, tokenHash, prefix, createdAt);

  return {
    record: {
      id,
      label: safeLabel,
      prefix,
      hostname: null,
      arch: null,
      platform: null,
      nodeVersion: null,
      termuxVersion: null,
      lastSeenAt: null,
      createdAt,
    },
    rawToken,
  };
}

export function listCliTokens(): CliTokenRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT id, label, prefix, hostname, arch, platform, node_version, termux_version, last_seen_at, created_at FROM cli_tokens ORDER BY created_at DESC')
    .all() as Array<Record<string, unknown>>;
  return rows.map(mapCliToken);
}

export function deleteCliToken(id: string): boolean {
  const db = getDb();
  const info = db.prepare('DELETE FROM cli_tokens WHERE id = ?').run(id);
  return Number(info.changes) > 0;
}

export function verifyCliToken(rawToken: string | null | undefined): CliTokenRecord | null {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const trimmed = rawToken.trim();
  if (!trimmed.startsWith('zyv_') || trimmed.length < 16) return null;

  const candidateHex = hashCliToken(trimmed);
  const candidateBuf = Buffer.from(candidateHex, 'hex');
  const db = getDb();
  const rows = db
    .prepare('SELECT id, label, token_hash, prefix, hostname, arch, platform, node_version, termux_version, last_seen_at, created_at FROM cli_tokens')
    .all() as Array<Record<string, unknown>>;

  for (const row of rows) {
    const storedHex = String(row.token_hash || '');
    if (storedHex.length !== candidateHex.length) continue;
    const storedBuf = Buffer.from(storedHex, 'hex');
    if (crypto.timingSafeEqual(candidateBuf, storedBuf)) {
      return mapCliToken(row);
    }
  }
  return null;
}

export function touchCliTokenDevice(
  id: string,
  meta?: {
    hostname?: string | null;
    arch?: string | null;
    platform?: string | null;
    nodeVersion?: string | null;
    termuxVersion?: string | null;
  }
): CliTokenRecord | null {
  const db = getDb();
  const ts = nowIso();
  if (meta) {
    db.prepare(
      `UPDATE cli_tokens
       SET hostname = COALESCE(?, hostname),
           arch = COALESCE(?, arch),
           platform = COALESCE(?, platform),
           node_version = COALESCE(?, node_version),
           termux_version = COALESCE(?, termux_version),
           last_seen_at = ?
       WHERE id = ?`
    ).run(
      meta.hostname ? String(meta.hostname).slice(0, 80) : null,
      meta.arch ? String(meta.arch).slice(0, 30) : null,
      meta.platform ? String(meta.platform).slice(0, 30) : null,
      meta.nodeVersion ? String(meta.nodeVersion).slice(0, 30) : null,
      meta.termuxVersion ? String(meta.termuxVersion).slice(0, 40) : null,
      ts,
      id
    );
  } else {
    db.prepare('UPDATE cli_tokens SET last_seen_at = ? WHERE id = ?').run(ts, id);
  }
  const row = db
    .prepare('SELECT id, label, prefix, hostname, arch, platform, node_version, termux_version, last_seen_at, created_at FROM cli_tokens WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapCliToken(row) : null;
}

// ---------------------------------------------------------------------------
// Short 6-char pairing codes (Termux & Godot 4.8 Mobile)
// ---------------------------------------------------------------------------
function ensureExtraTables() {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS pairing_codes (
      code TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      redeemed_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chat_threads (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      project_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      metadata_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ai_knowledge (
      id TEXT PRIMARY KEY,
      topic TEXT NOT NULL,
      source_ext TEXT NOT NULL,
      summary TEXT NOT NULL,
      snippet TEXT NOT NULL,
      tags_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
}

export function createPairingCode(label = 'Mobile Device', ttlMinutes = 15): { code: string; label: string; expiresAt: string } {
  ensureExtraTables();
  const db = getDb();
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const rand = (n: number) => Array.from(crypto.randomBytes(n)).map((b) => alphabet[b % alphabet.length]).join('');
  const code = `${rand(3)}-${rand(3)}`;
  const createdAt = nowIso();
  const expiresAt = new Date(Date.now() + ttlMinutes * 60_000).toISOString();
  const safeLabel = label.trim().slice(0, 60) || 'Mobile Device';
  db.prepare(
    'INSERT OR REPLACE INTO pairing_codes (code, label, expires_at, redeemed_at, created_at) VALUES (?, ?, ?, NULL, ?)'
  ).run(code, safeLabel, expiresAt, createdAt);
  return { code, label: safeLabel, expiresAt };
}

export function listActivePairingCodes(): Array<{ code: string; label: string; expiresAt: string }> {
  ensureExtraTables();
  const db = getDb();
  const now = nowIso();
  const rows = db
    .prepare('SELECT code, label, expires_at FROM pairing_codes WHERE redeemed_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 8')
    .all(now) as Array<Record<string, unknown>>;
  return rows.map((r) => ({ code: String(r.code), label: String(r.label), expiresAt: String(r.expires_at) }));
}

export function redeemPairingCode(
  rawCode: string,
  meta?: {
    deviceLabel?: string;
    hostname?: string | null;
    arch?: string | null;
    platform?: string | null;
    nodeVersion?: string | null;
    termuxVersion?: string | null;
  }
): { token: string; record: CliTokenRecord } | null {
  ensureExtraTables();
  const db = getDb();
  const code = rawCode.trim().toUpperCase();
  const row = db
    .prepare('SELECT code, label, expires_at, redeemed_at FROM pairing_codes WHERE code = ?')
    .get(code) as Record<string, unknown> | undefined;
  if (!row || row.redeemed_at || String(row.expires_at) < nowIso()) return null;

  db.prepare('UPDATE pairing_codes SET redeemed_at = ? WHERE code = ?').run(nowIso(), code);
  const label = meta?.deviceLabel?.trim() || String(row.label) || 'Mobile Device';
  const { record, rawToken } = createCliToken(label);
  const updated = touchCliTokenDevice(record.id, meta) ?? record;
  return { token: rawToken, record: updated };
}

// ---------------------------------------------------------------------------
// Chat-First Multi-Agent Thread Persistence
// ---------------------------------------------------------------------------
export interface ChatThreadRecord {
  id: string;
  title: string;
  projectId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessageRecord {
  id: string;
  threadId: string;
  role: 'user' | 'assistant';
  content: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export function createChatThread(title: string, projectId: string | null = null): ChatThreadRecord {
  ensureExtraTables();
  const db = getDb();
  const id = newId('chat');
  const ts = nowIso();
  const safeTitle = title.trim().slice(0, 72) || 'New game idea';
  db.prepare('INSERT INTO chat_threads (id, title, project_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
    id,
    safeTitle,
    projectId,
    ts,
    ts
  );
  return { id, title: safeTitle, projectId, createdAt: ts, updatedAt: ts };
}

export function updateChatThreadProject(threadId: string, projectId: string, title?: string): void {
  ensureExtraTables();
  const db = getDb();
  const ts = nowIso();
  if (title) {
    db.prepare('UPDATE chat_threads SET project_id = ?, title = ?, updated_at = ? WHERE id = ?').run(
      projectId,
      title.trim().slice(0, 72),
      ts,
      threadId
    );
  } else {
    db.prepare('UPDATE chat_threads SET project_id = ?, updated_at = ? WHERE id = ?').run(projectId, ts, threadId);
  }
}

export function listChatThreads(limit = 40): ChatThreadRecord[] {
  ensureExtraTables();
  const db = getDb();
  const rows = db
    .prepare('SELECT id, title, project_id, created_at, updated_at FROM chat_threads ORDER BY updated_at DESC LIMIT ?')
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    projectId: r.project_id ? String(r.project_id) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));
}

export function deleteChatThread(threadId: string): boolean {
  ensureExtraTables();
  const db = getDb();
  db.prepare('DELETE FROM chat_messages WHERE thread_id = ?').run(threadId);
  const info = db.prepare('DELETE FROM chat_threads WHERE id = ?').run(threadId);
  return Number(info.changes) > 0;
}

export function getChatMessages(threadId: string): ChatMessageRecord[] {
  ensureExtraTables();
  const db = getDb();
  const rows = db
    .prepare('SELECT id, thread_id, role, content, metadata_json, created_at FROM chat_messages WHERE thread_id = ? ORDER BY created_at ASC')
    .all(threadId) as Array<Record<string, unknown>>;
  return rows.map((r) => {
    let metadata: Record<string, unknown> = {};
    try {
      metadata = JSON.parse(String(r.metadata_json || '{}'));
    } catch {
      metadata = {};
    }
    return {
      id: String(r.id),
      threadId: String(r.thread_id),
      role: r.role === 'user' ? 'user' : 'assistant',
      content: String(r.content),
      metadata,
      createdAt: String(r.created_at),
    };
  });
}

export function appendChatMessage(input: {
  threadId: string;
  role: 'user' | 'assistant';
  content: string;
  metadata?: Record<string, unknown>;
}): ChatMessageRecord {
  ensureExtraTables();
  const db = getDb();
  const id = newId('msg');
  const ts = nowIso();
  const metadata = input.metadata ?? {};
  db.prepare(
    'INSERT INTO chat_messages (id, thread_id, role, content, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, input.threadId, input.role, input.content, JSON.stringify(metadata), ts);
  db.prepare('UPDATE chat_threads SET updated_at = ? WHERE id = ?').run(ts, input.threadId);
  return { id, threadId: input.threadId, role: input.role, content: input.content, metadata, createdAt: ts };
}

// ---------------------------------------------------------------------------
// AI Research & Learn Memory (.gf / .gd / .gdshader / Game-Dev Knowledge)
// ---------------------------------------------------------------------------
export interface LearnedKnowledgeRecord {
  id: string;
  topic: string;
  sourceExt: string;
  summary: string;
  snippet: string;
  tags: string[];
  createdAt: string;
}

export function saveLearnedKnowledge(input: {
  topic: string;
  sourceExt?: string;
  summary: string;
  snippet?: string;
  tags?: string[];
}): LearnedKnowledgeRecord {
  ensureExtraTables();
  const db = getDb();
  const id = newId('know');
  const createdAt = nowIso();
  const sourceExt = (input.sourceExt || '.gf').trim().slice(0, 16);
  const topic = input.topic.trim().slice(0, 120);
  const summary = input.summary.trim().slice(0, 1200);
  const snippet = (input.snippet || '').slice(0, 2400);
  const tags = (input.tags || []).slice(0, 10);
  db.prepare(
    'INSERT INTO ai_knowledge (id, topic, source_ext, summary, snippet, tags_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, topic, sourceExt, summary, snippet, JSON.stringify(tags), createdAt);
  return { id, topic, sourceExt, summary, snippet, tags, createdAt };
}

export function listLearnedKnowledge(limit = 30): LearnedKnowledgeRecord[] {
  ensureExtraTables();
  const db = getDb();
  const rows = db
    .prepare('SELECT id, topic, source_ext, summary, snippet, tags_json, created_at FROM ai_knowledge ORDER BY created_at DESC LIMIT ?')
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    topic: String(r.topic),
    sourceExt: String(r.source_ext),
    summary: String(r.summary),
    snippet: String(r.snippet),
    tags: JSON.parse(String(r.tags_json || '[]')),
    createdAt: String(r.created_at),
  }));
}

export function searchLearnedKnowledge(query: string, limit = 6): LearnedKnowledgeRecord[] {
  const q = query.trim().toLowerCase();
  const all = listLearnedKnowledge(80);
  if (!q) return all.slice(0, limit);
  return all
    .filter((k) => k.topic.toLowerCase().includes(q) || k.summary.toLowerCase().includes(q) || k.sourceExt.toLowerCase().includes(q))
    .slice(0, limit);
}



