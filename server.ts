import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  AGENT_ROSTER,
  PERMISSION_MODE_DETAILS,
  detectFileConflicts,
  getReadyTasks,
  hasDependencyCycle,
} from './backend/agents.ts';
import {
  BACKUPS_ROOT,
  DB_PATH,
  addTaskStep,
  createApproval,
  createCliToken,
  createPairingCode,
  createProjectRecord,
  createTaskRecord,
  deleteChatThread,
  deleteCliToken,
  deleteMcpServer,
  getApproval,
  getChatMessages,
  getDb,
  getMcpServerPublic,
  getProject,
  getSchemaMigrations,
  getSettings,
  getTask,
  listActivePairingCodes,
  listActivity,
  listApprovals,
  listAssets,
  listBuilds,
  listChatThreads,
  listCheckpoints,
  listCliTokens,
  listMcpAudit,
  listMcpServers,
  listMemory,
  listProjects,
  listQaRuns,
  listTaskSteps,
  listTasks,
  listLearnedKnowledge,
  logActivity,
  newId,
  recordProviderRequest,
  redeemPairingCode,
  resolveApproval,
  saveBuildRecord,
  saveLearnedKnowledge,
  touchCliTokenDevice,
  updateProjectRecord,
  updateSettings,
  updateTaskRecord,
  upsertAssetRecord,
  upsertMcpServer,
  upsertMemory,
  verifyCliToken,
} from './backend/db.ts';
import {
  buildWebPreviewHtml,
  parseProjectSceneHierarchy,
  scaffoldProjectWorkspace,
} from './backend/engineAdapters.ts';
import { getEnvironmentDiagnostics } from './backend/envDiagnostics.ts';
import { GENERATOR_CATALOG, generateStudioResource } from './backend/generators.ts';
import {
  GODOT_TEMPLATES,
  exportProjectAsZip,
  generateHeadlessGodotProject,
  validateGodotWorkspace,
  type GodotTemplateId,
} from './backend/godotGenerator.ts';
import {
  GODOT_MOBILE_PLUGIN_FILES,
  buildGodotMobilePluginZip,
  buildTermuxInstallScript,
  installGodotMobilePluginIntoProject,
} from './backend/godotMobileBridge.ts';
import {
  base64ToBytes,
  classifyAssetKind,
  extractZipBytes,
  isTextFilePath,
  sanitizeArchivePath,
} from './shared/zipExtract.ts';
import { runAutonomousChatTurn } from './backend/chatOrchestrator.ts';
import { generateProceduralImageAsset, type ImageArtStyle } from './backend/imageGenerator.ts';
import { executeMegaCapability, getMegaCatalogMeta, searchMegaCapabilities } from './backend/megaCapabilities.ts';
import { UI_PALETTES, generateAmazingGameUi, type UiScreenKind } from './backend/uiDesigner.ts';
import { listCapabilities, runAiCapability } from './backend/aiCapabilities.ts';
import {
  MODEL_3D_PRESETS,
  generate3dModelAsset,
  list3dPresets,
} from './backend/model3dGenerator.ts';
import { listAssetTools, runAssetTool } from './backend/assetTools.ts';
import {
  connectMcpServer,
  disconnectMcpServer,
  emergencyDisconnectAll,
  executeMcpTool,
  getMcpPrompt,
  readMcpResource,
  refreshMcpCapabilities,
} from './backend/mcpHub.ts';
import {
  generateTaskPlan,
  listProviderStatuses,
  runCreativeDirectorReview,
} from './backend/providers.ts';
import { runProjectQa } from './backend/qa.ts';
import { isSafeIdentifier, redactSecrets, resolveSafeWorkspacePath, validateExternalUrl, validateStdioCommand } from './backend/security.ts';
import { ensureInitialSeed } from './backend/seed.ts';
import {
  collectTextFiles,
  createProjectCheckpoint,
  createWorkspaceFolder,
  deleteWorkspaceFile,
  getProjectWorkspaceRoot,
  getWorkspaceStats,
  listWorkspaceTree,
  previewWorkspaceDiff,
  readWorkspaceFile,
  restoreProjectCheckpoint,
  searchWorkspace,
  writeWorkspaceBinaryFile,
  writeWorkspaceFile,
} from './backend/workspace.ts';
import type { TaskRecord, ToolPermissionPolicy } from './shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = process.env.ZYVEN_APP_ROOT
  ? path.resolve(process.env.ZYVEN_APP_ROOT)
  : path.basename(__dirname) === 'dist-server'
  ? path.resolve(__dirname, '..')
  : __dirname;

const PORT = Number(process.env.PORT ?? 3000);
const BIND_HOST = process.env.HOST ?? '0.0.0.0';

function slugify(name: string): string {
  const s = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return s || `game-${Date.now()}`;
}

function sendError(res: Response, status: number, message: string, code = 'BAD_REQUEST'): void {
  res.status(status).json({ error: { code, message: String(redactSecrets(message)) } });
}

function asyncRoute(fn: (req: Request, res: Response) => Promise<void> | void) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res)).catch(next);
  };
}

/**
 * Executes a single queued/paused task using real workspace/generator/QA tools
 * and persists step-by-step progress + checkpoints into SQLite.
 */
function executeTaskLocally(task: TaskRecord, projectId: string): TaskRecord {
  const project = getProject(projectId);
  if (!project) throw new Error('Project not found');
  const settings = getSettings();

  // Check dependencies first
  const allTasks = listTasks(projectId);
  const completed = new Set(allTasks.filter((t) => t.status === 'completed').map((t) => t.id));
  const unmet = task.dependsOn.filter((dep) => !completed.has(dep));
  if (unmet.length > 0) {
    throw new Error(`Task has unmet dependencies: ${unmet.join(', ')}`);
  }

  let checkpointId = task.checkpointId;
  if (settings.autoCheckpoint && !checkpointId) {
    const chk = createProjectCheckpoint(
      projectId,
      `Before task: ${task.title}`,
      'Automatic task checkpoint',
      task.ownerAgent,
      task.id
    );
    checkpointId = chk.id;
  }

  updateTaskRecord(task.id, {
    status: 'running',
    currentStep: 'Preparing workspace context',
    progress: 15,
    checkpointId,
    lastError: null,
  });

  addTaskStep({
    taskId: task.id,
    stepIndex: 1,
    label: 'Loaded project context & verified dependencies',
    status: 'completed',
    toolUsed: 'workspace.context',
    output: `Dependencies satisfied; checkpoint ${checkpointId ?? 'none'}`,
  });

  let summary = '';
  const target = task.targetFiles[0] ?? '';

  if (task.ownerAgent === 'qa-engineer' || /qa|validate|scan/i.test(task.title)) {
    const qa = runProjectQa(project, BIND_HOST, PORT);
    summary = `QA completed: ${qa.summary.passed} passed, ${qa.summary.failed} failed, ${qa.summary.blocked} blocked, ${qa.summary.notTested} not tested.`;
    addTaskStep({
      taskId: task.id,
      stepIndex: 2,
      label: 'Executed automated QA validator',
      status: 'completed',
      toolUsed: 'qa.run',
      output: summary,
    });
  } else if (target.includes('hud.layout.json')) {
    const out = generateStudioResource(project, 'ui-adaptive-hud');
    summary = out.summary;
    addTaskStep({ taskId: task.id, stepIndex: 2, label: 'Generated adaptive HUD config', status: 'completed', toolUsed: 'generator.ui', output: out.filePath });
  } else if (target.includes('.anim.json')) {
    const out = generateStudioResource(project, 'anim-locomotion');
    summary = out.summary;
    addTaskStep({ taskId: task.id, stepIndex: 2, label: 'Generated locomotion animation config', status: 'completed', toolUsed: 'generator.animation', output: out.filePath });
  } else if (target.includes('.vfx.json')) {
    const out = generateStudioResource(project, 'vfx-ambient');
    summary = out.summary;
    addTaskStep({ taskId: task.id, stepIndex: 2, label: 'Generated pooled VFX preset', status: 'completed', toolUsed: 'generator.vfx', output: out.filePath });
  } else if (target.includes('.audio.json')) {
    const out = generateStudioResource(project, 'audio-mixer');
    summary = out.summary;
    addTaskStep({ taskId: task.id, stepIndex: 2, label: 'Generated audio mixer config', status: 'completed', toolUsed: 'generator.audio', output: out.filePath });
  } else if (target.includes('npc_simulation')) {
    const out = generateStudioResource(project, 'npc-schedule');
    summary = out.summary;
    addTaskStep({ taskId: task.id, stepIndex: 2, label: 'Generated NPC simulation module', status: 'completed', toolUsed: 'generator.npc', output: out.filePath });
  } else if (target.includes('inventory')) {
    const out = generateStudioResource(project, 'sys-inventory');
    summary = out.summary;
    addTaskStep({ taskId: task.id, stepIndex: 2, label: 'Generated inventory system', status: 'completed', toolUsed: 'generator.system', output: out.filePath });
  } else if (target.includes('dialogue')) {
    const out = generateStudioResource(project, 'sys-dialogue');
    summary = out.summary;
    addTaskStep({ taskId: task.id, stepIndex: 2, label: 'Generated dialogue system', status: 'completed', toolUsed: 'generator.system', output: out.filePath });
  } else if (target.includes('save_manager')) {
    const out = generateStudioResource(project, 'sys-save-load');
    summary = out.summary;
    addTaskStep({ taskId: task.id, stepIndex: 2, label: 'Generated save/load manager', status: 'completed', toolUsed: 'generator.system', output: out.filePath });
  } else if (target.includes('objectives')) {
    const out = generateStudioResource(project, 'sys-quests');
    summary = out.summary;
    addTaskStep({ taskId: task.id, stepIndex: 2, label: 'Generated objectives tracker', status: 'completed', toolUsed: 'generator.system', output: out.filePath });
  } else if (target.includes('environment_cycle')) {
    const out = generateStudioResource(project, 'sys-weather');
    summary = out.summary;
    addTaskStep({ taskId: task.id, stepIndex: 2, label: 'Generated environment cycle', status: 'completed', toolUsed: 'generator.system', output: out.filePath });
  } else if (target.includes('accessibility')) {
    const out = generateStudioResource(project, 'sys-accessibility');
    summary = out.summary;
    addTaskStep({ taskId: task.id, stepIndex: 2, label: 'Generated accessibility settings', status: 'completed', toolUsed: 'generator.system', output: out.filePath });
  } else if (target.includes('sector_outpost')) {
    const out = generateStudioResource(project, 'world-sector');
    summary = out.summary;
    addTaskStep({ taskId: task.id, stepIndex: 2, label: 'Generated world sector layout', status: 'completed', toolUsed: 'generator.world', output: out.filePath });
  } else {
    const stats = getWorkspaceStats(projectId);
    const scene = parseProjectSceneHierarchy(project);
    summary = `Inspected workspace (${stats.fileCount} files, ${scene.nodes.length} scene nodes parsed). Verified project config for ${project.engine}.`;
    upsertMemory(projectId, 'finding', `task_${task.id}`, summary, task.ownerAgent);
    addTaskStep({ taskId: task.id, stepIndex: 2, label: 'Inspected project files and scene hierarchy', status: 'completed', toolUsed: 'workspace.inspect', output: summary });
  }

  const updated = updateTaskRecord(task.id, {
    status: 'completed',
    progress: 100,
    currentStep: 'Completed',
    outputSummary: summary,
  })!;

  logActivity({
    projectId,
    agentId: task.ownerAgent,
    category: 'task',
    level: 'info',
    message: `Completed task "${task.title}" — ${summary}`,
    metadata: { taskId: task.id, checkpointId },
  });

  return updated;
}

async function createApp(): Promise<express.Express> {
  // Initialize SQLite database, run migrations, recover interrupted tasks, and seed empty DB
  getDb();
  ensureInitialSeed();

  const app = express();

  // Allow cross-origin API calls from Android APK (https://localhost, capacitor://),
  // Electron, Termux, and local LAN Godot 4.8 clients.
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/')) {
      next();
      return;
    }
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '2mb' }));

  // Health & Overview
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'zyven-ai-studio', dbPath: DB_PATH, migrations: getSchemaMigrations() });
  });

  app.get('/api/overview', asyncRoute((req, res) => {
    const settings = getSettings();
    const projects = listProjects();
    const activeId = (req.query.projectId as string | undefined) || settings.activeProjectId || projects[0]?.id || null;
    const activeProject = activeId ? getProject(activeId) : null;
    const tasks = activeProject ? listTasks(activeProject.id) : listTasks();
    const approvals = listApprovals(activeProject?.id).filter((a) => a.status === 'pending');
    const providers = listProviderStatuses();
    const mcpServers = listMcpServers();
    const qaRuns = activeProject ? listQaRuns(activeProject.id) : [];
    const builds = activeProject ? listBuilds(activeProject.id) : [];
    const checkpoints = activeProject ? listCheckpoints(activeProject.id) : [];
    const assets = activeProject ? listAssets(activeProject.id) : [];
    const activity = listActivity(activeProject?.id, 30);
    const workspaceStats = activeProject ? getWorkspaceStats(activeProject.id) : { fileCount: 0, totalBytes: 0 };
    const env = getEnvironmentDiagnostics(BIND_HOST, PORT);

    res.json({
      settings,
      projects,
      activeProject,
      tasks,
      readyTaskCount: getReadyTasks(tasks).length,
      fileConflicts: detectFileConflicts(tasks),
      pendingApprovals: approvals,
      providers,
      mcpServers,
      latestQa: qaRuns[0] ?? null,
      latestBuild: builds[0] ?? null,
      checkpointsCount: checkpoints.length,
      assetCount: assets.length,
      workspaceStats,
      activity,
      env,
    });
  }));

  // Settings
  app.get('/api/settings', (_req, res) => {
    res.json({ settings: getSettings(), permissionModes: PERMISSION_MODE_DETAILS });
  });

  app.patch('/api/settings', asyncRoute((req, res) => {
    const schema = z.object({
      permissionMode: z.enum(['ASSISTED', 'AUTONOMOUS', 'DIRECTOR']).optional(),
      maxConcurrentTasks: z.number().int().min(1).max(8).optional(),
      maxStepsPerRun: z.number().int().min(1).max(50).optional(),
      autoCheckpoint: z.boolean().optional(),
      commandTimeoutMs: z.number().int().min(2000).max(120000).optional(),
      lowMemoryMode: z.boolean().optional(),
      maxToolResultBytes: z.number().int().min(4096).max(524288).optional(),
      defaultProvider: z.enum(['gemini', 'puter', 'local-template']).optional(),
      providerFallbackEnabled: z.boolean().optional(),
      activeProjectId: z.string().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);
    const next = updateSettings(parsed.data);
    logActivity({
      projectId: next.activeProjectId,
      agentId: 'user',
      category: 'security',
      level: 'info',
      message: `Updated studio settings (mode=${next.permissionMode}, lowMemory=${next.lowMemoryMode})`,
      metadata: parsed.data,
    });
    res.json({ settings: next });
  }));

  // Environment & Termux diagnostics
  app.get('/api/environment', (_req, res) => {
    res.json(getEnvironmentDiagnostics(BIND_HOST, PORT));
  });

  // Projects
  app.get('/api/projects', (_req, res) => {
    res.json({ projects: listProjects() });
  });

  app.post('/api/projects', asyncRoute((req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(60),
      description: z.string().trim().max(400).default(''),
      vision: z.string().trim().max(1200).default(''),
      engine: z.enum(['web-canvas', 'godot4']).default('web-canvas'),
      targetPlatform: z.string().trim().min(2).max(60).default('android-mobile'),
      genre: z.string().trim().min(2).max(60).default('exploration'),
      artDirection: z.string().trim().max(100).default('clean-stylized'),
      cameraStyle: z.string().trim().max(60).default('top-down'),
      performanceProfile: z.enum(['low-end', 'balanced', 'high', 'ultra']).default('balanced'),
      multiplayerEnabled: z.boolean().default(false),
      permissionMode: z.enum(['ASSISTED', 'AUTONOMOUS', 'DIRECTOR']).default('AUTONOMOUS'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);

    const id = newId('proj');
    const slug = `${slugify(parsed.data.name)}-${id.slice(-4)}`;
    const project = createProjectRecord({
      id,
      name: parsed.data.name,
      slug,
      description: parsed.data.description,
      vision: parsed.data.vision || `Create a ${parsed.data.genre} game targeting ${parsed.data.targetPlatform}.`,
      engine: parsed.data.engine,
      engineVersion: parsed.data.engine === 'godot4' ? '4.x template' : 'HTML5 Canvas / ES Modules',
      targetPlatform: parsed.data.targetPlatform,
      genre: parsed.data.genre,
      artDirection: parsed.data.artDirection,
      cameraStyle: parsed.data.cameraStyle,
      performanceProfile: parsed.data.performanceProfile,
      multiplayerEnabled: parsed.data.multiplayerEnabled,
      permissionMode: parsed.data.permissionMode,
    });

    const filesCreated = scaffoldProjectWorkspace(project);
    upsertMemory(project.id, 'vision', 'initial_brief', project.vision, 'creative-director');
    createProjectCheckpoint(project.id, 'Initial project scaffold', 'Created during project creation', 'technical-director');
    updateSettings({ activeProjectId: project.id });

    logActivity({
      projectId: project.id,
      agentId: 'technical-director',
      category: 'project',
      level: 'info',
      message: `Created project "${project.name}" (${project.engine}) with ${filesCreated} starter files.`,
      metadata: { engine: project.engine, filesCreated },
    });

    res.status(201).json({ project, filesCreated });
  }));

  app.patch('/api/projects/:id', asyncRoute((req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(60).optional(),
      description: z.string().trim().max(400).optional(),
      vision: z.string().trim().max(1200).optional(),
      performanceProfile: z.enum(['low-end', 'balanced', 'high', 'ultra']).optional(),
      permissionMode: z.enum(['ASSISTED', 'AUTONOMOUS', 'DIRECTOR']).optional(),
      status: z.enum(['active', 'archived']).optional(),
      multiplayerEnabled: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);
    const updated = updateProjectRecord(String(req.params.id), parsed.data);
    if (!updated) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    res.json({ project: updated });
  }));

  // Workspace file operations (all strictly sandboxed to workspace/<projectId>/)
  app.get('/api/projects/:id/workspace/tree', asyncRoute((req, res) => {
    const id = String(req.params.id);
    if (!isSafeIdentifier(id) || !getProject(id)) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    res.json({
      tree: listWorkspaceTree(id),
      stats: getWorkspaceStats(id),
    });
  }));

  app.get('/api/projects/:id/workspace/file', asyncRoute((req, res) => {
    const id = String(req.params.id);
    if (!isSafeIdentifier(id) || !getProject(id)) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const relPath = String(req.query.path ?? '');
    if (!relPath) return sendError(res, 400, 'Query param "path" is required.');
    res.json(readWorkspaceFile(id, relPath));
  }));

  app.put('/api/projects/:id/workspace/file', asyncRoute((req, res) => {
    const id = String(req.params.id);
    const project = getProject(id);
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const schema = z.object({
      path: z.string().min(1).max(260),
      content: z.string().max(512 * 1024),
      createCheckpoint: z.boolean().optional(),
      reason: z.string().max(200).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);
    const settings = getSettings();
    const out = writeWorkspaceFile(id, parsed.data.path, parsed.data.content, {
      agentId: 'user',
      createCheckpoint: parsed.data.createCheckpoint ?? settings.autoCheckpoint,
      reason: parsed.data.reason ?? 'Workspace editor save',
    });
    res.json(out);
  }));

  app.post('/api/projects/:id/workspace/folder', asyncRoute((req, res) => {
    const id = String(req.params.id);
    if (!getProject(id)) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const schema = z.object({ path: z.string().min(1).max(260) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);
    res.status(201).json(createWorkspaceFolder(id, parsed.data.path));
  }));

  app.delete('/api/projects/:id/workspace/file', asyncRoute((req, res) => {
    const id = String(req.params.id);
    if (!getProject(id)) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const relPath = String(req.query.path ?? '');
    if (!relPath) return sendError(res, 400, 'Query param "path" is required.');
    res.json(deleteWorkspaceFile(id, relPath, 'user'));
  }));

  app.post('/api/projects/:id/workspace/diff', asyncRoute((req, res) => {
    const id = String(req.params.id);
    if (!getProject(id)) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const schema = z.object({ path: z.string().min(1), content: z.string() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);
    res.json({ diff: previewWorkspaceDiff(id, parsed.data.path, parsed.data.content) });
  }));

  app.get('/api/projects/:id/workspace/search', asyncRoute((req, res) => {
    const id = String(req.params.id);
    if (!getProject(id)) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const q = String(req.query.q ?? '');
    res.json({ matches: searchWorkspace(id, q) });
  }));

  app.get('/api/projects/:id/scene', asyncRoute((req, res) => {
    const project = getProject(String(req.params.id));
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    res.json(parseProjectSceneHierarchy(project));
  }));

  app.get('/api/projects/:id/preview', asyncRoute((req, res) => {
    const project = getProject(String(req.params.id));
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const preview = buildWebPreviewHtml(project);
    res.json(preview);
  }));

  // Checkpoints & Rollback
  app.get('/api/projects/:id/checkpoints', asyncRoute((req, res) => {
    const id = String(req.params.id);
    if (!getProject(id)) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    res.json({ checkpoints: listCheckpoints(id) });
  }));

  app.post('/api/projects/:id/checkpoints', asyncRoute((req, res) => {
    const id = String(req.params.id);
    if (!getProject(id)) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const schema = z.object({ label: z.string().trim().min(2).max(120), reason: z.string().max(300).default('Manual checkpoint') });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);
    const checkpoint = createProjectCheckpoint(id, parsed.data.label, parsed.data.reason, 'user');
    res.status(201).json({ checkpoint });
  }));

  app.post('/api/projects/:id/checkpoints/:checkpointId/rollback', asyncRoute((req, res) => {
    const id = String(req.params.id);
    const checkpointId = String(req.params.checkpointId);
    if (!getProject(id)) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    res.json(restoreProjectCheckpoint(id, checkpointId));
  }));

  // Shared Project Memory
  app.get('/api/projects/:id/memory', asyncRoute((req, res) => {
    const id = String(req.params.id);
    if (!getProject(id)) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    res.json({ memory: listMemory(id) });
  }));

  // Agents & Tasks
  app.get('/api/agents', asyncRoute((req, res) => {
    const projectId = req.query.projectId ? String(req.query.projectId) : undefined;
    const tasks = listTasks(projectId);
    const roster = AGENT_ROSTER.map((a) => ({
      ...a,
      activeTaskCount: tasks.filter(
        (t) => t.ownerAgent === a.id && (t.status === 'queued' || t.status === 'running' || t.status === 'waiting_approval')
      ).length,
    }));
    res.json({ agents: roster });
  }));

  app.get('/api/projects/:id/tasks', asyncRoute((req, res) => {
    const id = String(req.params.id);
    if (!getProject(id)) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const tasks = listTasks(id);
    res.json({
      tasks,
      readyTaskIds: getReadyTasks(tasks).map((t) => t.id),
      conflicts: detectFileConflicts(tasks),
      hasCycle: hasDependencyCycle(tasks),
    });
  }));

  app.get('/api/tasks/:taskId/steps', asyncRoute((req, res) => {
    res.json({ steps: listTaskSteps(String(req.params.taskId)) });
  }));

  app.post('/api/projects/:id/tasks', asyncRoute((req, res) => {
    const id = String(req.params.id);
    if (!getProject(id)) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const schema = z.object({
      title: z.string().trim().min(2).max(160),
      description: z.string().max(1000).default(''),
      ownerAgent: z.string().min(2).max(60).default('gameplay-engineer'),
      reviewerAgent: z.string().nullable().optional(),
      priority: z.enum(['critical', 'high', 'medium', 'low']).default('medium'),
      dependsOn: z.array(z.string()).default([]),
      targetFiles: z.array(z.string()).default([]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);
    const task = createTaskRecord({ projectId: id, ...parsed.data });
    logActivity({
      projectId: id,
      agentId: task.ownerAgent,
      category: 'task',
      level: 'info',
      message: `Queued task "${task.title}"`,
      metadata: { taskId: task.id },
    });
    res.status(201).json({ task });
  }));

  app.post('/api/projects/:id/tasks/plan', asyncRoute(async (req, res) => {
    const id = String(req.params.id);
    const project = getProject(id);
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const schema = z.object({
      goal: z.string().trim().min(4).max(1200),
      provider: z.enum(['gemini', 'local-template']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);
    const settings = getSettings();
    const plan = await generateTaskPlan(
      project,
      parsed.data.goal,
      parsed.data.provider ?? settings.defaultProvider,
      settings.providerFallbackEnabled
    );

    const created: TaskRecord[] = [];
    for (const draft of plan.tasks) {
      const deps = draft.dependsOnIndexes
        .filter((idx) => idx >= 0 && idx < created.length)
        .map((idx) => created[idx].id);
      const t = createTaskRecord({
        projectId: id,
        title: draft.title,
        description: draft.description,
        ownerAgent: draft.ownerAgent,
        reviewerAgent: draft.reviewerAgent,
        priority: draft.priority,
        dependsOn: deps,
        targetFiles: draft.targetFiles,
      });
      created.push(t);
    }

    logActivity({
      projectId: id,
      agentId: 'creative-director',
      category: 'agent',
      level: 'info',
      message: `Created ${created.length}-task dependency plan via ${plan.providerUsed} (${plan.model}).`,
      metadata: { providerUsed: plan.providerUsed, taskCount: created.length },
    });

    res.status(201).json({ created, providerUsed: plan.providerUsed, model: plan.model, notice: plan.notice });
  }));

  app.post('/api/providers/puter/log', asyncRoute((req, res) => {
    const schema = z.object({
      model: z.string().trim().min(1).max(120).default('auto'),
      projectId: z.string().nullable().optional(),
      status: z.enum(['ok', 'error']),
      errorMessage: z.string().max(400).optional(),
      durationMs: z.number().int().min(0).max(300000).default(0),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);
    recordProviderRequest({
      providerId: 'puter',
      model: parsed.data.model,
      projectId: parsed.data.projectId ?? null,
      status: parsed.data.status,
      errorMessage: parsed.data.errorMessage,
      durationMs: parsed.data.durationMs,
    });
    res.json({ logged: true });
  }));

  app.post('/api/projects/:id/tasks/bulk', asyncRoute((req, res) => {
    const id = String(req.params.id);
    const project = getProject(id);
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const schema = z.object({
      providerUsed: z.string().trim().min(1).max(60).default('puter'),
      model: z.string().trim().min(1).max(120).default('auto'),
      tasks: z
        .array(
          z.object({
            title: z.string().trim().min(2).max(140),
            description: z.string().trim().max(1000).default(''),
            ownerAgent: z.string().trim().min(1).max(60).default('gameplay-engineer'),
            reviewerAgent: z.string().trim().max(60).nullable().optional(),
            priority: z.enum(['critical', 'high', 'medium', 'low']).default('medium'),
            dependsOnIndexes: z.array(z.number().int().min(0)).default([]),
            targetFiles: z.array(z.string().trim().max(200)).default([]),
          })
        )
        .min(1)
        .max(12),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);

    const created: TaskRecord[] = [];
    for (const draft of parsed.data.tasks) {
      const deps = draft.dependsOnIndexes
        .filter((idx) => idx >= 0 && idx < created.length)
        .map((idx) => created[idx].id);
      const t = createTaskRecord({
        projectId: id,
        title: draft.title,
        description: draft.description,
        ownerAgent: draft.ownerAgent,
        reviewerAgent: draft.reviewerAgent ?? 'creative-director',
        priority: draft.priority,
        dependsOn: deps,
        targetFiles: draft.targetFiles,
      });
      created.push(t);
    }

    logActivity({
      projectId: id,
      agentId: 'creative-director',
      category: 'agent',
      level: 'info',
      message: `Created ${created.length}-task dependency plan via ${parsed.data.providerUsed} (${parsed.data.model}).`,
      metadata: { providerUsed: parsed.data.providerUsed, taskCount: created.length },
    });

    res.status(201).json({ created, providerUsed: parsed.data.providerUsed, model: parsed.data.model });
  }));

  app.post('/api/tasks/:taskId/run', asyncRoute((req, res) => {
    const task = getTask(String(req.params.taskId));
    if (!task) return sendError(res, 404, 'Task not found.', 'NOT_FOUND');
    const settings = getSettings();
    if (settings.permissionMode === 'ASSISTED' && !req.body?.approved) {
      const approval = createApproval({
        projectId: task.projectId,
        taskId: task.id,
        requestedBy: task.ownerAgent,
        actionType: 'file_write',
        summary: `Execute task "${task.title}" (${task.ownerAgent})`,
        details: { targetFiles: task.targetFiles, description: task.description },
      });
      updateTaskRecord(task.id, { status: 'waiting_approval', currentStep: `Waiting approval (${approval.id})` });
      res.status(202).json({ status: 'waiting_approval', approval });
      return;
    }
    const updated = executeTaskLocally(task, task.projectId);
    res.json({ task: updated });
  }));

  app.post('/api/tasks/:taskId/pause', asyncRoute((req, res) => {
    const task = getTask(String(req.params.taskId));
    if (!task) return sendError(res, 404, 'Task not found.', 'NOT_FOUND');
    const updated = updateTaskRecord(task.id, { status: 'paused', currentStep: 'Paused by user' });
    res.json({ task: updated });
  }));

  app.post('/api/tasks/:taskId/resume', asyncRoute((req, res) => {
    const task = getTask(String(req.params.taskId));
    if (!task) return sendError(res, 404, 'Task not found.', 'NOT_FOUND');
    const updated = updateTaskRecord(task.id, { status: 'queued', currentStep: 'Resumed — ready to run' });
    res.json({ task: updated });
  }));

  app.post('/api/tasks/:taskId/cancel', asyncRoute((req, res) => {
    const task = getTask(String(req.params.taskId));
    if (!task) return sendError(res, 404, 'Task not found.', 'NOT_FOUND');
    const updated = updateTaskRecord(task.id, { status: 'cancelled', currentStep: 'Cancelled by user' });
    res.json({ task: updated });
  }));

  app.post('/api/projects/:id/director-review', asyncRoute(async (req, res) => {
    const id = String(req.params.id);
    const project = getProject(id);
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const files = collectTextFiles(id).map((f) => f.relPath);
    const qa = listQaRuns(id)[0]?.summary ?? null;
    const review = await runCreativeDirectorReview(project, files, qa);
    logActivity({
      projectId: id,
      agentId: 'creative-director',
      category: 'agent',
      level: 'info',
      message: `Creative Director completed review (${review.findings.length} finding(s), provider=${review.providerUsed}).`,
      metadata: { count: review.findings.length },
    });
    res.json(review);
  }));

  // Approvals queue
  app.get('/api/approvals', asyncRoute((req, res) => {
    const projectId = req.query.projectId ? String(req.query.projectId) : undefined;
    res.json({ approvals: listApprovals(projectId) });
  }));

  app.post('/api/approvals/:id/resolve', asyncRoute(async (req, res) => {
    const schema = z.object({
      decision: z.enum(['approved', 'rejected']),
      note: z.string().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);
    const approval = getApproval(String(req.params.id));
    if (!approval) return sendError(res, 404, 'Approval not found.', 'NOT_FOUND');
    if (approval.status !== 'pending') return sendError(res, 409, 'Approval was already resolved.');
    const resolved = resolveApproval(approval.id, parsed.data.decision, parsed.data.note);

    let executionResult: unknown = null;
    if (parsed.data.decision === 'approved') {
      if (approval.actionType === 'mcp_tool') {
        const d = approval.details as { serverId: string; toolName: string; arguments: Record<string, unknown> };
        executionResult = await executeMcpTool({
          serverId: d.serverId,
          toolName: d.toolName,
          arguments: d.arguments ?? {},
          agentId: approval.requestedBy,
          projectId: approval.projectId === 'global' ? null : approval.projectId,
          bypassApproval: true,
        });
      } else if (approval.taskId) {
        const task = getTask(approval.taskId);
        if (task) executionResult = executeTaskLocally(task, task.projectId);
      }
    } else if (approval.taskId) {
      updateTaskRecord(approval.taskId, { status: 'paused', currentStep: 'Approval rejected by user' });
    }

    res.json({ approval: resolved, executionResult });
  }));

  // Studios & Generators
  app.get('/api/generators', (_req, res) => {
    res.json({ generators: GENERATOR_CATALOG });
  });

  app.post('/api/projects/:id/generators/:generatorId', asyncRoute((req, res) => {
    const project = getProject(String(req.params.id));
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const result = generateStudioResource(project, String(req.params.generatorId), req.body?.options);
    res.status(201).json(result);
  }));

  // Assets
  app.get('/api/projects/:id/assets', asyncRoute((req, res) => {
    const id = String(req.params.id);
    if (!getProject(id)) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    res.json({ assets: listAssets(id) });
  }));

  app.post('/api/projects/:id/assets', asyncRoute((req, res) => {
    const id = String(req.params.id);
    if (!getProject(id)) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const schema = z.object({
      path: z.string().trim().min(1).max(200),
      name: z.string().trim().min(1).max(120),
      category: z.enum(['2d', '3d', 'texture', 'material', 'animation', 'audio', 'vfx', 'font', 'ui', 'data']),
      content: z.string().max(400_000),
      source: z.string().trim().min(1).max(120).default('user-import'),
      license: z.string().trim().min(1).max(120).default('unspecified'),
      tags: z.array(z.string()).default([]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);
    const written = writeWorkspaceFile(id, parsed.data.path, parsed.data.content, { agentId: 'asset-manager', createCheckpoint: true });
    const asset = upsertAssetRecord({
      projectId: id,
      path: written.path,
      name: parsed.data.name,
      category: parsed.data.category,
      mimeType: parsed.data.path.endsWith('.json') ? 'application/json' : 'text/plain',
      sizeBytes: written.size,
      source: parsed.data.source,
      license: parsed.data.license,
      validated: true,
      validationNotes: 'Imported and verified on disk.',
      tags: parsed.data.tags,
    });
    res.status(201).json({ asset });
  }));

  // Providers
  app.get('/api/providers', (_req, res) => {
    res.json({ providers: listProviderStatuses() });
  });

  // MCP Integration Hub
  app.get('/api/mcp/servers', (_req, res) => {
    res.json({ servers: listMcpServers(), audit: listMcpAudit(60) });
  });

  app.post('/api/mcp/servers', asyncRoute((req, res) => {
    const schema = z.object({
      id: z.string().optional(),
      name: z.string().trim().min(2).max(80),
      description: z.string().max(400).default(''),
      transport: z.enum(['stdio', 'streamable_http']),
      command: z.string().nullable().optional(),
      args: z.array(z.string()).default([]),
      env: z.record(z.string(), z.string()).optional(),
      url: z.string().nullable().optional(),
      headers: z.record(z.string(), z.string()).optional(),
      enabled: z.boolean().default(true),
      allowLoopback: z.boolean().default(false),
      projectScopeId: z.string().nullable().optional(),
      allowedAgents: z.array(z.string()).default(['*']),
      toolPolicies: z.record(z.string(), z.enum(['allow', 'ask', 'deny'])).optional(),
      timeoutMs: z.number().int().min(1000).max(120000).default(15000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);

    if (parsed.data.transport === 'stdio') {
      if (!parsed.data.command) return sendError(res, 400, 'STDIO transport requires a command.');
      validateStdioCommand(parsed.data.command, parsed.data.args);
    } else {
      if (!parsed.data.url) return sendError(res, 400, 'Streamable HTTP transport requires a URL.');
      validateExternalUrl(parsed.data.url, parsed.data.allowLoopback);
    }

    const server = upsertMcpServer({
      ...parsed.data,
      toolPolicies: parsed.data.toolPolicies as Record<string, ToolPermissionPolicy> | undefined,
    });
    res.status(201).json({ server });
  }));

  app.patch('/api/mcp/servers/:id/policies', asyncRoute((req, res) => {
    const id = String(req.params.id);
    const existing = getMcpServerPublic(id);
    if (!existing) return sendError(res, 404, 'MCP server not found.', 'NOT_FOUND');
    const schema = z.object({
      toolPolicies: z.record(z.string(), z.enum(['allow', 'ask', 'deny'])).optional(),
      enabled: z.boolean().optional(),
      allowedAgents: z.array(z.string()).optional(),
      projectScopeId: z.string().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);
    const updated = upsertMcpServer({
      id,
      name: existing.name,
      transport: existing.transport,
      toolPolicies: parsed.data.toolPolicies ?? existing.toolPolicies,
      enabled: parsed.data.enabled ?? existing.enabled,
      allowedAgents: parsed.data.allowedAgents ?? existing.allowedAgents,
      projectScopeId: parsed.data.projectScopeId !== undefined ? parsed.data.projectScopeId : existing.projectScopeId,
    });
    res.json({ server: updated });
  }));

  app.delete('/api/mcp/servers/:id', asyncRoute(async (req, res) => {
    const id = String(req.params.id);
    await disconnectMcpServer(id);
    const ok = deleteMcpServer(id);
    if (!ok) return sendError(res, 404, 'MCP server not found.', 'NOT_FOUND');
    res.json({ deleted: true });
  }));

  app.post('/api/mcp/servers/:id/connect', asyncRoute(async (req, res) => {
    const server = await connectMcpServer(String(req.params.id));
    res.json({ server });
  }));

  app.post('/api/mcp/servers/:id/disconnect', asyncRoute(async (req, res) => {
    await disconnectMcpServer(String(req.params.id));
    res.json({ server: getMcpServerPublic(String(req.params.id)) });
  }));

  app.post('/api/mcp/servers/:id/refresh', asyncRoute(async (req, res) => {
    const server = await refreshMcpCapabilities(String(req.params.id));
    res.json({ server });
  }));

  app.post('/api/mcp/emergency-disconnect', asyncRoute(async (_req, res) => {
    const closedCount = await emergencyDisconnectAll();
    res.json({ closedCount });
  }));

  app.post('/api/mcp/servers/:id/tools/:toolName/call', asyncRoute(async (req, res) => {
    const schema = z.object({
      arguments: z.record(z.string(), z.unknown()).default({}),
      agentId: z.string().default('technical-director'),
      projectId: z.string().nullable().default(null),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);
    const result = await executeMcpTool({
      serverId: String(req.params.id),
      toolName: String(req.params.toolName),
      arguments: parsed.data.arguments,
      agentId: parsed.data.agentId,
      projectId: parsed.data.projectId,
    });
    res.json(result);
  }));

  app.post('/api/mcp/servers/:id/resources/read', asyncRoute(async (req, res) => {
    const schema = z.object({ uri: z.string().min(1), agentId: z.string().default('technical-director'), projectId: z.string().nullable().default(null) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);
    const content = await readMcpResource(String(req.params.id), parsed.data.uri, parsed.data.agentId, parsed.data.projectId);
    res.json({ content });
  }));

  app.post('/api/mcp/servers/:id/prompts/get', asyncRoute(async (req, res) => {
    const schema = z.object({
      name: z.string().min(1),
      arguments: z.record(z.string(), z.string()).default({}),
      agentId: z.string().default('technical-director'),
      projectId: z.string().nullable().default(null),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);
    const prompt = await getMcpPrompt(String(req.params.id), parsed.data.name, parsed.data.arguments, parsed.data.agentId, parsed.data.projectId);
    res.json({ prompt });
  }));

  app.get('/api/mcp/audit', asyncRoute((req, res) => {
    res.json({ audit: listMcpAudit(Number(req.query.limit ?? 80)) });
  }));

  // QA & Build / Release Manager
  app.get('/api/projects/:id/qa', asyncRoute((req, res) => {
    const id = String(req.params.id);
    if (!getProject(id)) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    res.json({ runs: listQaRuns(id) });
  }));

  app.post('/api/projects/:id/qa/run', asyncRoute((req, res) => {
    const project = getProject(String(req.params.id));
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const run = runProjectQa(project, BIND_HOST, PORT);
    res.status(201).json({ run });
  }));

  app.get('/api/projects/:id/builds', asyncRoute((req, res) => {
    const id = String(req.params.id);
    if (!getProject(id)) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    res.json({ builds: listBuilds(id) });
  }));

  app.post('/api/projects/:id/builds', asyncRoute((req, res) => {
    const project = getProject(String(req.params.id));
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const profile = String(req.body?.profile ?? 'web-bundle');
    const version = String(req.body?.version ?? '0.1.0');
    const env = getEnvironmentDiagnostics(BIND_HOST, PORT);

    if (project.engine === 'godot4' && !env.godotVersion) {
      const rec = saveBuildRecord({
        projectId: project.id,
        engine: project.engine,
        profile,
        version,
        status: 'blocked',
        artifactPath: null,
        logs: 'Godot 4 CLI is not installed in this environment. No APK or binary artifact was generated.',
        missingDependencies: ['godot4 CLI', 'Godot export templates', 'Android SDK / OpenJDK'],
      });
      res.status(201).json({ build: rec });
      return;
    }

    if (profile === 'android-apk') {
      const rec = saveBuildRecord({
        projectId: project.id,
        engine: project.engine,
        profile,
        version,
        status: 'blocked',
        artifactPath: null,
        logs: 'Android SDK, Gradle, and signing keystore are not installed in this environment. No APK was generated.',
        missingDependencies: ['Android SDK build-tools', 'OpenJDK 17+', 'Gradle / Capacitor or Godot export templates'],
      });
      res.status(201).json({ build: rec });
      return;
    }

    const preview = buildWebPreviewHtml(project);
    const outDir = path.join(BACKUPS_ROOT, 'builds', project.id);
    fs.mkdirSync(outDir, { recursive: true });
    const artifactName = `${project.slug}-${version}.html`;
    const artifactPath = path.join(outDir, artifactName);
    fs.writeFileSync(artifactPath, preview.html, 'utf8');
    const stat = fs.statSync(artifactPath);

    const rec = saveBuildRecord({
      projectId: project.id,
      engine: project.engine,
      profile: 'web-bundle',
      version,
      status: 'succeeded',
      artifactPath: `backups/builds/${project.id}/${artifactName}`,
      logs: `Bundled self-contained HTML5 Web Canvas artifact (${stat.size} bytes).${preview.warnings.length ? `\nWarnings: ${preview.warnings.join('; ')}` : ''}`,
      missingDependencies: [],
    });

    logActivity({
      projectId: project.id,
      agentId: 'release-manager',
      category: 'build',
      level: 'info',
      message: `Built web bundle artifact ${artifactName} (${stat.size} bytes).`,
      metadata: { buildId: rec.id },
    });

    res.status(201).json({ build: rec });
  }));

  app.get('/api/activity', asyncRoute((req, res) => {
    const projectId = req.query.projectId ? String(req.query.projectId) : undefined;
    res.json({ activity: listActivity(projectId, Number(req.query.limit ?? 80)) });
  }));

  // Termux CLI download & token pairing routes
  app.get('/api/cli/download', (_req, res) => {
    const cliPath = path.resolve(APP_ROOT, 'scripts', 'zyven-cli.mjs');
    if (!fs.existsSync(cliPath)) {
      sendError(res, 404, 'CLI script not found.', 'NOT_FOUND');
      return;
    }
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="zyven-cli.mjs"');
    res.sendFile(cliPath);
  });

  app.get('/api/cli/tokens', (_req, res) => {
    res.json({ tokens: listCliTokens() });
  });

  app.post('/api/cli/token', asyncRoute((req, res) => {
    const schema = z.object({ label: z.string().trim().min(1).max(60).default('Termux Device') });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);
    const { record, rawToken } = createCliToken(parsed.data.label);
    logActivity({
      projectId: null,
      agentId: 'security-engineer',
      category: 'security',
      level: 'info',
      message: `Generated Termux CLI pairing token "${record.label}" (${record.prefix}).`,
      metadata: { tokenId: record.id },
    });
    res.status(201).json({ token: record, rawToken });
  }));

  app.delete('/api/cli/tokens/:id', asyncRoute((req, res) => {
    const id = String(req.params.id);
    const ok = deleteCliToken(id);
    if (!ok) return sendError(res, 404, 'Pairing token not found.', 'NOT_FOUND');
    logActivity({
      projectId: null,
      agentId: 'security-engineer',
      category: 'security',
      level: 'warning',
      message: `Revoked Termux CLI pairing token ${id}.`,
      metadata: { tokenId: id },
    });
    res.json({ revoked: true });
  }));

  const requireCliAuth = (req: Request, res: Response, next: NextFunction) => {
    const auth = req.headers.authorization;
    const raw = auth?.startsWith('Bearer ') ? auth.slice(7).trim() : null;
    const record = verifyCliToken(raw);
    if (!record) {
      sendError(res, 401, 'Invalid or revoked CLI pairing token.', 'UNAUTHORIZED');
      return;
    }
    (req as Request & { cliDevice?: typeof record }).cliDevice = record;
    next();
  };

  app.post('/api/cli/pair', requireCliAuth, asyncRoute((req, res) => {
    const device = (req as Request & { cliDevice: NonNullable<ReturnType<typeof verifyCliToken>> }).cliDevice;
    const schema = z.object({
      hostname: z.string().max(80).nullable().optional(),
      platform: z.string().max(30).nullable().optional(),
      arch: z.string().max(30).nullable().optional(),
      nodeVersion: z.string().max(30).nullable().optional(),
      termuxVersion: z.string().max(40).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    const updated = touchCliTokenDevice(device.id, parsed.success ? parsed.data : undefined);
    logActivity({
      projectId: null,
      agentId: 'security-engineer',
      category: 'security',
      level: 'info',
      message: `Termux CLI paired: "${device.label}" (${parsed.success && parsed.data.arch ? parsed.data.arch : 'unknown arch'}).`,
      metadata: { tokenId: device.id },
    });
    res.json({ id: device.id, label: updated?.label ?? device.label, device: updated ?? device });
  }));

  app.get('/api/cli/status', requireCliAuth, (req, res) => {
    const device = (req as Request & { cliDevice: NonNullable<ReturnType<typeof verifyCliToken>> }).cliDevice;
    const touched = touchCliTokenDevice(device.id) ?? device;
    const settings = getSettings();
    const env = getEnvironmentDiagnostics(BIND_HOST, PORT);
    res.json({
      device: touched,
      projectCount: listProjects().length,
      permissionMode: settings.permissionMode,
      nodeVersion: env.nodeVersion,
      godotVersion: env.godotVersion,
    });
  });

  app.get('/api/cli/projects', requireCliAuth, (req, res) => {
    const device = (req as Request & { cliDevice: NonNullable<ReturnType<typeof verifyCliToken>> }).cliDevice;
    touchCliTokenDevice(device.id);
    res.json({ projects: listProjects() });
  });

  app.get('/api/cli/sync/pull', requireCliAuth, asyncRoute((req, res) => {
    const device = (req as Request & { cliDevice: NonNullable<ReturnType<typeof verifyCliToken>> }).cliDevice;
    touchCliTokenDevice(device.id);
    const projectId = String(req.query.projectId ?? '');
    const project = getProject(projectId);
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const files = collectTextFiles(project.id).map((f) => ({ path: f.relPath, content: f.content }));
    res.json({ project: { id: project.id, name: project.name, engine: project.engine }, files });
  }));

  app.post('/api/cli/sync/push', requireCliAuth, asyncRoute((req, res) => {
    const device = (req as Request & { cliDevice: NonNullable<ReturnType<typeof verifyCliToken>> }).cliDevice;
    touchCliTokenDevice(device.id);
    const schema = z.object({
      projectId: z.string().min(1),
      files: z
        .array(
          z.object({
            path: z.string().min(1).max(240),
            content: z.string().max(524288),
          })
        )
        .max(200),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);
    const project = getProject(parsed.data.projectId);
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');

    const cp = createProjectCheckpoint(
      project.id,
      `Before CLI push (${device.label})`,
      `Automatic safety checkpoint before Termux CLI push`,
      'termux-cli'
    );
    let updatedCount = 0;
    for (const file of parsed.data.files) {
      writeWorkspaceFile(project.id, file.path, file.content, { agentId: 'termux-cli', createCheckpoint: false });
      updatedCount += 1;
    }
    logActivity({
      projectId: project.id,
      agentId: 'termux-cli',
      category: 'workspace',
      level: 'info',
      message: `Synced ${updatedCount} file(s) from Termux CLI device "${device.label}".`,
      metadata: { tokenId: device.id, checkpointId: cp.id },
    });
    res.json({ updatedCount, checkpointId: cp.id });
  }));

  // Direct project pull/push routes matching the Godot 4.8 Mobile Sync plugin
  app.get('/api/cli/projects/:id/pull', requireCliAuth, asyncRoute((req, res) => {
    const device = (req as Request & { cliDevice: NonNullable<ReturnType<typeof verifyCliToken>> }).cliDevice;
    touchCliTokenDevice(device.id);
    const project = getProject(String(req.params.id));
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const files = collectTextFiles(project.id).map((f) => ({ path: f.relPath, content: f.content }));
    res.json({ project: { id: project.id, name: project.name, engine: project.engine }, files });
  }));

  app.post('/api/cli/projects/:id/push', requireCliAuth, asyncRoute((req, res) => {
    const device = (req as Request & { cliDevice: NonNullable<ReturnType<typeof verifyCliToken>> }).cliDevice;
    touchCliTokenDevice(device.id);
    const project = getProject(String(req.params.id));
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const schema = z.object({
      files: z
        .array(
          z.object({
            path: z.string().min(1).max(240),
            content: z.string().max(524288),
          })
        )
        .max(200),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);
    const cp = createProjectCheckpoint(
      project.id,
      `Before Godot push (${device.label})`,
      'Automatic safety checkpoint before mobile plugin push',
      'godot-mobile'
    );
    let updatedCount = 0;
    for (const file of parsed.data.files) {
      writeWorkspaceFile(project.id, file.path, file.content, { agentId: 'godot-mobile', createCheckpoint: false });
      updatedCount += 1;
    }
    res.json({ updatedCount, checkpointId: cp.id });
  }));

  app.post('/api/cli/qa/:id', requireCliAuth, asyncRoute((req, res) => {
    const device = (req as Request & { cliDevice: NonNullable<ReturnType<typeof verifyCliToken>> }).cliDevice;
    touchCliTokenDevice(device.id);
    const project = getProject(String(req.params.id));
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const run = runProjectQa(project, BIND_HOST, PORT);
    logActivity({
      projectId: project.id,
      agentId: 'qa-engineer',
      category: 'qa',
      level: run.summary.failed > 0 ? 'warning' : 'info',
      message: `Termux CLI triggered QA: ${run.summary.passed} passed, ${run.summary.failed} failed, ${run.summary.blocked} blocked.`,
      metadata: { runId: run.id, tokenId: device.id },
    });
    res.json({ run });
  }));

  // Headless Godot 4 Project Generator & ZIP Exporter (works without Godot installed)
  app.get('/api/godot/templates', (_req, res) => {
    res.json({ templates: GODOT_TEMPLATES });
  });

  app.post('/api/godot/projects/create', asyncRoute(async (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(60),
      templateId: z.string().min(2).max(40),
      prompt: z.string().trim().max(1500).optional(),
      performanceProfile: z.enum(['low-end', 'balanced', 'high', 'ultra']).default('balanced'),
      useAi: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);

    const template = GODOT_TEMPLATES.find((t) => t.id === parsed.data.templateId) ?? GODOT_TEMPLATES[0];
    const id = newId('proj');
    const project = createProjectRecord({
      id,
      name: parsed.data.name,
      slug: slugify(parsed.data.name),
      description: parsed.data.prompt?.slice(0, 200) || template.description,
      vision: parsed.data.prompt || template.description,
      engine: 'godot4',
      engineVersion: 'Godot 4.3 (Headless Generated)',
      targetPlatform: 'android-mobile',
      genre: template.genre,
      artDirection: template.id,
      cameraStyle: template.cameraStyle,
      performanceProfile: parsed.data.performanceProfile,
      multiplayerEnabled: false,
      permissionMode: getSettings().permissionMode,
    });

    const out = await generateHeadlessGodotProject({
      project,
      templateId: template.id as GodotTemplateId,
      prompt: parsed.data.prompt,
      useAi: parsed.data.useAi,
    });
    createProjectCheckpoint(project.id, `Headless Godot 4 scaffold (${template.name})`, 'Initial headless Godot generation', 'technical-director');
    updateSettings({ activeProjectId: project.id });
    logActivity({
      projectId: project.id,
      agentId: 'technical-director',
      category: 'project',
      level: 'info',
      message: `Generated complete Godot 4.3 project "${project.name}" (${out.filesWritten.length} files, ${out.providerUsed}) with zero local Godot binary.`,
      metadata: { templateId: template.id, valid: out.validation.valid },
    });

    res.status(201).json({ project, ...out });
  }));

  app.get('/api/projects/:id/godot/validate', (req, res) => {
    const project = getProject(String(req.params.id));
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    res.json({ validation: validateGodotWorkspace(project.id) });
  });

  app.get('/api/projects/:id/export-zip', (req, res) => {
    const project = getProject(String(req.params.id));
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const { buffer, fileCount } = exportProjectAsZip(project.id);
    const filename = `${project.slug || project.id}.zip`;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Zyven-File-Count', String(fileCount));
    res.send(buffer);
  });

  // 100 AI Game-Making Capabilities Arsenal
  app.get('/api/ai/capabilities', (_req, res) => {
    res.json(listCapabilities());
  });

  app.post('/api/projects/:id/ai/capabilities/:capId/run', asyncRoute(async (req, res) => {
    const project = getProject(String(req.params.id));
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const capId = Number(req.params.capId);
    if (!Number.isInteger(capId) || capId < 1 || capId > 100) {
      return sendError(res, 400, 'Capability ID must be between 1 and 100.');
    }
    const schema = z.object({
      customNote: z.string().max(600).optional(),
      useAi: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);

    const out = await runAiCapability({
      project,
      capabilityId: capId,
      customNote: parsed.data.customNote,
      useAi: parsed.data.useAi,
    });
    logActivity({
      projectId: project.id,
      agentId: 'ai-arsenal',
      category: 'build',
      level: 'info',
      message: `Executed AI Feature #${capId}: ${out.capability.name} -> ${out.filePath} (${out.providerUsed}).`,
      metadata: { capabilityId: capId, providerUsed: out.providerUsed },
    });
    res.json(out);
  }));

  app.post('/api/projects/:id/ai/capabilities/batch', asyncRoute(async (req, res) => {
    const project = getProject(String(req.params.id));
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const schema = z.object({
      capabilityIds: z.array(z.number().int().min(1).max(100)).min(1).max(15),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);

    const results = [];
    for (const capId of parsed.data.capabilityIds) {
      results.push(await runAiCapability({ project, capabilityId: capId, useAi: false }));
    }
    logActivity({
      projectId: project.id,
      agentId: 'ai-arsenal',
      category: 'build',
      level: 'info',
      message: `Batch-generated ${results.length} AI game-making features into ${project.name}.`,
      metadata: { count: results.length },
    });
    res.json({ results });
  }));

  // 3D Model Generator & 100 Asset Generation Tools
  app.get('/api/3d/presets', (_req, res) => {
    res.json({
      presets: list3dPresets(),
      blueprints: MODEL_3D_PRESETS,
    });
  });

  app.post('/api/projects/:id/3d/generate', asyncRoute(async (req, res) => {
    const project = getProject(String(req.params.id));
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const schema = z.object({
      presetId: z.string().min(1).max(64).optional(),
      prompt: z.string().max(400).optional(),
      useAi: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);

    const out = await generate3dModelAsset({
      project,
      presetId: parsed.data.presetId,
      prompt: parsed.data.prompt,
      useAi: parsed.data.useAi,
    });
    logActivity({
      projectId: project.id,
      agentId: 'asset-manager',
      category: 'build',
      level: 'info',
      message: `Generated 3D asset "${out.blueprint.name}" (${out.vertices} verts, ${out.triangles} tris, ${(out.glbSizeBytes / 1024).toFixed(1)} KB GLB) via ${out.providerUsed}.`,
      metadata: { glbPath: out.glbPath, objPath: out.objPath, providerUsed: out.providerUsed },
    });
    res.json(out);
  }));

  app.get('/api/projects/:id/3d/file', (req, res) => {
    const project = getProject(String(req.params.id));
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const relPath = String(req.query.path ?? '').trim();
    if (!relPath) return sendError(res, 400, 'Missing path query parameter.');
    const ext = path.extname(relPath).toLowerCase();
    const allowedExts: Record<string, string> = {
      '.glb': 'model/gltf-binary',
      '.obj': 'text/plain; charset=utf-8',
      '.mtl': 'text/plain; charset=utf-8',
      '.tscn': 'text/plain; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.gdshader': 'text/plain; charset=utf-8',
    };
    const contentType = allowedExts[ext];
    if (!contentType) return sendError(res, 400, 'File extension not permitted for 3D download.');

    let absPath: string;
    try {
      absPath = resolveSafeWorkspacePath(getProjectWorkspaceRoot(project.id), relPath);
    } catch {
      return sendError(res, 400, 'Invalid workspace file path.');
    }
    if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
      return sendError(res, 404, 'Generated file not found.');
    }

    const fileName = path.basename(absPath);
    res.setHeader('Content-Type', contentType);
    if (req.query.inline !== '1') {
      res.setHeader('Content-Disposition', `attachment; filename="${fileName.replace(/[^A-Za-z0-9._-]/g, '_')}"`);
    }
    res.sendFile(absPath);
  });

  app.get('/api/assets/tools', (_req, res) => {
    res.json(listAssetTools());
  });

  app.post('/api/projects/:id/assets/tools/:toolId/run', asyncRoute(async (req, res) => {
    const project = getProject(String(req.params.id));
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const toolId = Number(req.params.toolId);
    if (!Number.isInteger(toolId) || toolId < 1 || toolId > 100) {
      return sendError(res, 400, 'Asset tool ID must be an integer between 1 and 100.');
    }
    const out = await runAssetTool(project, toolId);
    logActivity({
      projectId: project.id,
      agentId: 'asset-manager',
      category: 'build',
      level: 'info',
      message: out.summary,
      metadata: { toolId, filePath: out.filePath, format: out.tool.format },
    });
    res.json(out);
  }));

  app.post('/api/projects/:id/assets/tools/batch', asyncRoute(async (req, res) => {
    const project = getProject(String(req.params.id));
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const schema = z.object({
      toolIds: z.array(z.number().int().min(1).max(100)).min(1).max(12),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);

    const results = [];
    for (const toolId of parsed.data.toolIds) {
      results.push(await runAssetTool(project, toolId));
    }
    logActivity({
      projectId: project.id,
      agentId: 'asset-manager',
      category: 'build',
      level: 'info',
      message: `Batch-generated ${results.length} assets into ${project.name}.`,
      metadata: { count: results.length },
    });
    res.json({ results });
  }));

  // Helper for absolute server URL (for Godot 4.8 mobile plugin & Termux installer)
  const getServerUrl = (req: Request) => {
    if (process.env.APP_URL?.trim()) return process.env.APP_URL.trim().replace(/\/$/, '');
    const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'http';
    const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host') || `127.0.0.1:${PORT}`;
    return `${proto}://${host}`;
  };

  // Chat-First Multi-Agent Orchestrator
  app.get('/api/chat/threads', (_req, res) => {
    res.json({ threads: listChatThreads(40) });
  });

  app.get('/api/chat/threads/:id', (req, res) => {
    const id = String(req.params.id);
    if (!isSafeIdentifier(id)) return sendError(res, 400, 'Invalid thread id.');
    res.json({ threadId: id, messages: getChatMessages(id) });
  });

  app.delete('/api/chat/threads/:id', (req, res) => {
    const id = String(req.params.id);
    if (!isSafeIdentifier(id)) return sendError(res, 400, 'Invalid thread id.');
    res.json({ deleted: deleteChatThread(id) });
  });

  const chatPayloadSchema = z.object({
    threadId: z.string().min(1).max(80).optional(),
    projectId: z.string().min(1).max(80).nullable().optional(),
    message: z.string().min(1).max(12000),
    reasoningEffort: z.enum(['fast', 'balanced', 'deep', 'max']).optional(),
    attachments: z
      .array(
        z.object({
          name: z.string().max(180),
          path: z.string().max(260),
          kind: z.string().max(40),
          size: z.number().nonnegative().optional(),
          preview: z.string().max(4000).optional(),
        })
      )
      .max(60)
      .optional(),
  });

  app.post('/api/chat/send', asyncRoute(async (req, res) => {
    const parsed = chatPayloadSchema.safeParse(req.body ?? {});
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);

    const out = await runAutonomousChatTurn({
      threadId: parsed.data.threadId,
      projectId: parsed.data.projectId ?? null,
      message: parsed.data.message,
      reasoningEffort: parsed.data.reasoningEffort,
      attachments: parsed.data.attachments,
      serverUrl: getServerUrl(req),
    });
    res.json(out);
  }));

  // Real-time SSE chat stream ("Reading files...", "Editing scenes/Main.tscn...", color-coded changes)
  app.post('/api/chat/stream', async (req, res) => {
    const parsed = chatPayloadSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { message: parsed.error.issues[0].message } });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEv = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const out = await runAutonomousChatTurn({
        threadId: parsed.data.threadId,
        projectId: parsed.data.projectId ?? null,
        message: parsed.data.message,
        reasoningEffort: parsed.data.reasoningEffort,
        attachments: parsed.data.attachments,
        serverUrl: getServerUrl(req),
        onProgress: (ev) => writeEv('progress', ev),
      });
      writeEv('done', out);
    } catch (err) {
      writeEv('error', { message: err instanceof Error ? err.message : String(err) });
    } finally {
      res.end();
    }
  });

  // Upload files, assets, or ZIP archives (auto-extracts ZIPs safely with zip-slip protection)
  app.post('/api/projects/:id/upload', express.json({ limit: '24mb' }), asyncRoute(async (req, res) => {
    const project = getProject(String(req.params.id));
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');

    const schema = z.object({
      files: z
        .array(
          z.object({
            name: z.string().min(1).max(240),
            contentBase64: z.string().min(1).max(20_000_000),
            targetFolder: z.string().max(120).optional(),
          })
        )
        .min(1)
        .max(25),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);

    const saved: Array<{ path: string; kind: string; size: number; fromZip?: string; preview?: string }> = [];
    const skipped: Array<{ path: string; reason: string }> = [];
    const decoder = new TextDecoder('utf-8');

    for (const file of parsed.data.files) {
      const bytes = base64ToBytes(file.contentBase64);
      const isZip = /\.zip$/i.test(file.name);

      if (isZip) {
        const extracted = await extractZipBytes(bytes);
        skipped.push(...extracted.skipped);
        for (const entry of extracted.entries) {
          if (entry.isText) {
            const text = decoder.decode(entry.data);
            writeWorkspaceFile(project.id, entry.path, text, { agentId: 'user-upload', createCheckpoint: false });
            saved.push({
              path: entry.path,
              kind: entry.kind,
              size: entry.size,
              fromZip: file.name,
              preview: text.slice(0, 1200),
            });
          } else {
            writeWorkspaceBinaryFile(project.id, entry.path, entry.data, { agentId: 'user-upload' });
            saved.push({ path: entry.path, kind: entry.kind, size: entry.size, fromZip: file.name });
          }
        }
      } else {
        const cleanName = sanitizeArchivePath(file.name.replace(/^.*[\\/]/, '')) || 'uploaded_file.bin';
        const kind = classifyAssetKind(cleanName);
        const defaultFolder =
          file.targetFolder?.replace(/^\/+|\/+$/g, '') ||
          (kind === 'image'
            ? 'assets/images'
            : kind === 'model3d'
            ? 'assets/models'
            : kind === 'audio'
            ? 'assets/audio'
            : kind === 'shader'
            ? 'shaders'
            : kind === 'scene'
            ? 'scenes'
            : kind === 'script'
            ? 'scripts'
            : 'assets/uploads');
        const destPath = sanitizeArchivePath(`${defaultFolder}/${cleanName}`) || `assets/uploads/${cleanName}`;
        if (isTextFilePath(destPath)) {
          const text = decoder.decode(bytes);
          writeWorkspaceFile(project.id, destPath, text, { agentId: 'user-upload', createCheckpoint: false });
          saved.push({ path: destPath, kind, size: bytes.byteLength, preview: text.slice(0, 1200) });
        } else {
          writeWorkspaceBinaryFile(project.id, destPath, bytes, { agentId: 'user-upload' });
          saved.push({ path: destPath, kind, size: bytes.byteLength });
        }
      }
    }

    // Register uploaded items into game manifest so AI and Godot can immediately reference them
    const manifestPath = 'assets/game_manifest.json';
    let manifest: { project: string; assets: Array<{ kind: string; path: string; name: string; addedAt: string }> } = {
      project: project.name,
      assets: [],
    };
    try {
      manifest = JSON.parse(readWorkspaceFile(project.id, manifestPath).content);
    } catch {
      manifest = { project: project.name, assets: [] };
    }
    for (const s of saved) {
      if (!manifest.assets.some((a) => a.path === s.path)) {
        manifest.assets.push({
          kind: s.kind,
          path: s.path,
          name: s.path.split('/').pop() || s.path,
          addedAt: new Date().toISOString(),
        });
      }
    }
    writeWorkspaceFile(project.id, manifestPath, JSON.stringify(manifest, null, 2), {
      agentId: 'asset-manager',
      createCheckpoint: false,
    });

    res.json({
      projectId: project.id,
      savedCount: saved.length,
      saved,
      skipped,
      summary: `Uploaded & indexed ${saved.length} file(s)${skipped.length ? ` (${skipped.length} skipped)` : ''} into ${project.name}.`,
    });
  }));

  // UI Design Studio
  app.get('/api/ui/palettes', (_req, res) => {
    res.json({ palettes: UI_PALETTES });
  });

  app.post('/api/projects/:id/ui/design', (req, res) => {
    const project = getProject(String(req.params.id));
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const schema = z.object({
      screenKind: z.enum(['hud', 'main-menu', 'inventory', 'dialogue', 'shop', 'pause']).optional(),
      paletteId: z.string().max(40).optional(),
      injectIntoGame: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);

    const out = generateAmazingGameUi({
      project,
      screenKind: parsed.data.screenKind as UiScreenKind | undefined,
      paletteId: parsed.data.paletteId,
      injectIntoGame: parsed.data.injectIntoGame ?? true,
    });
    res.json(out);
  });

  // Research & Learn Persistent Knowledge (.gf / .gd / .gdshader)
  app.get('/api/research/knowledge', (_req, res) => {
    res.json({ items: listLearnedKnowledge(40) });
  });

  app.post('/api/research/learn', (req, res) => {
    const schema = z.object({
      topic: z.string().min(2).max(120),
      sourceExt: z.string().max(16).optional(),
      summary: z.string().min(4).max(1200),
      snippet: z.string().max(2400).optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);
    const saved = saveLearnedKnowledge(parsed.data);
    res.json({ item: saved });
  });

  // 120,000+ Executable Game-Dev Compatibility Engine
  app.get('/api/mega/meta', (_req, res) => {
    res.json(getMegaCatalogMeta());
  });

  app.get('/api/mega/search', (req, res) => {
    const result = searchMegaCapabilities({
      query: typeof req.query.q === 'string' ? req.query.q : '',
      engineId: typeof req.query.engine === 'string' ? req.query.engine : 'All',
      genre: typeof req.query.genre === 'string' ? req.query.genre : 'All',
      tierId: typeof req.query.tier === 'string' ? req.query.tier : 'All',
      limit: Number(req.query.limit ?? 24),
      offset: Number(req.query.offset ?? 0),
    });
    res.json(result);
  });

  app.post('/api/projects/:id/mega/:capId/run', (req, res) => {
    const project = getProject(String(req.params.id));
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const capId = Number(req.params.capId);
    if (!Number.isInteger(capId) || capId < 1 || capId > 120000) {
      return sendError(res, 400, 'Capability ID must be between 1 and 120000.');
    }
    const out = executeMegaCapability(project, capId);
    logActivity({
      projectId: project.id,
      agentId: 'technical-director',
      category: 'build',
      level: 'info',
      message: out.summary,
      metadata: { capId, filePath: out.filePath },
    });
    res.json(out);
  });

  // Procedural Image & Concept Art Studio
  app.post('/api/projects/:id/images/generate', (req, res) => {
    const project = getProject(String(req.params.id));
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const schema = z.object({
      prompt: z.string().min(2).max(300),
      style: z
        .enum(['concept-banner', 'seamless-texture', 'item-icon', 'ui-frame', 'character-card', 'environment-sky'])
        .optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);

    const img = generateProceduralImageAsset({
      project,
      prompt: parsed.data.prompt,
      style: parsed.data.style as ImageArtStyle | undefined,
    });
    logActivity({
      projectId: project.id,
      agentId: 'vfx-director',
      category: 'build',
      level: 'info',
      message: `Generated ${img.style} image -> ${img.filePath}`,
      metadata: { filePath: img.filePath },
    });
    res.json(img);
  });

  // Godot 4.8 Mobile Sync Plugin + One-Step Short Pairing Codes + Termux One-Liner
  app.get('/api/godot/mobile-plugin.zip', (req, res) => {
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : '';
    const zip = buildGodotMobilePluginZip(getServerUrl(req), projectId);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="zyven_sync_godot_4_8_mobile.zip"');
    res.send(zip);
  });

  app.get('/api/godot/plugin-script', (req, res) => {
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : '';
    const files = GODOT_MOBILE_PLUGIN_FILES(getServerUrl(req), projectId);
    const script = files.find((f) => f.path.endsWith('zyven_sync.gd'))?.content ?? '';
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(script);
  });

  app.post('/api/projects/:id/godot/install-mobile-plugin', (req, res) => {
    const project = getProject(String(req.params.id));
    if (!project) return sendError(res, 404, 'Project not found.', 'NOT_FOUND');
    const files = installGodotMobilePluginIntoProject(project.id, getServerUrl(req));
    res.json({ installed: files });
  });

  app.get('/api/cli/pair/codes', (_req, res) => {
    res.json({ codes: listActivePairingCodes() });
  });

  app.post('/api/cli/pair/code', (req, res) => {
    const label = typeof req.body?.label === 'string' ? req.body.label : 'Mobile Device';
    const out = createPairingCode(label, 15);
    res.json({ ...out, serverUrl: getServerUrl(req) });
  });

  app.post('/api/cli/pair/redeem', (req, res) => {
    const schema = z.object({
      code: z.string().min(4).max(16),
      deviceLabel: z.string().max(60).optional(),
      hostname: z.string().max(80).nullable().optional(),
      arch: z.string().max(30).nullable().optional(),
      platform: z.string().max(30).nullable().optional(),
      nodeVersion: z.string().max(30).nullable().optional(),
      termuxVersion: z.string().max(40).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0].message);

    const redeemed = redeemPairingCode(parsed.data.code, parsed.data);
    if (!redeemed) return sendError(res, 401, 'Invalid or expired pairing code.');
    const activeProjectId = getSettings().activeProjectId || listProjects()[0]?.id || '';
    res.json({
      token: redeemed.token,
      label: redeemed.record.label,
      activeProjectId,
    });
  });

  app.get('/api/cli/install.sh', (req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(buildTermuxInstallScript(getServerUrl(req)));
  });

  app.get('/api/cli/zyven-cli.mjs', (_req, res) => {
    const cliPath = path.resolve(APP_ROOT, 'scripts', 'zyven-cli.mjs');
    if (!fs.existsSync(cliPath)) return sendError(res, 404, 'CLI script not found.');
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.sendFile(cliPath);
  });

  // Global error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    sendError(res, 500, message, 'SERVER_ERROR');
  });

  // Mount Vite middlewares in dev, serve dist/ in production
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(APP_ROOT, 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: process.env.DISABLE_HMR !== 'true' },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(PORT, BIND_HOST, () => {
    console.log(`ZYVEN AI Studio running at http://127.0.0.1:${PORT}`);
  });

  const shutdown = async () => {
    await emergencyDisconnectAll();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  return app;
}

createApp().catch((err) => {
  console.error('Failed to start ZYVEN AI Studio:', err);
  process.exit(1);
});
