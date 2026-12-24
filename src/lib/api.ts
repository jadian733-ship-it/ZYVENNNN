import type {
  ActivityEntry,
  AgentProfile,
  ApprovalRecord,
  AssetRecord,
  BuildRecord,
  CheckpointRecord,
  CliTokenRecord,
  DiffLine,
  EngineId,
  EnvironmentDiagnostics,
  McpAuditEntry,
  McpServerConfig,
  PermissionMode,
  ProjectMemoryEntry,
  ProjectRecord,
  ProviderStatus,
  QaRunRecord,
  SceneNodeInfo,
  SearchMatch,
  StudioSettings,
  TaskRecord,
  TaskStepRecord,
  ToolPermissionPolicy,
  WorkspaceNode,
} from '../../shared/types.ts';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const errObj = data as { error?: { message?: string } } | null;
    throw new Error(errObj?.error?.message || `Request failed (${res.status})`);
  }
  return data as T;
}

export interface OverviewPayload {
  settings: StudioSettings;
  projects: ProjectRecord[];
  activeProject: ProjectRecord | null;
  tasks: TaskRecord[];
  readyTaskCount: number;
  fileConflicts: Array<{ file: string; taskIds: string[]; taskTitles: string[] }>;
  pendingApprovals: ApprovalRecord[];
  providers: ProviderStatus[];
  mcpServers: McpServerConfig[];
  latestQa: QaRunRecord | null;
  latestBuild: BuildRecord | null;
  checkpointsCount: number;
  assetCount: number;
  workspaceStats: { fileCount: number; totalBytes: number };
  activity: ActivityEntry[];
  env: EnvironmentDiagnostics;
}

export interface GeneratorItem {
  id: string;
  studio: 'systems' | 'animation' | 'vfx' | 'audio' | 'world' | 'npc' | 'ui';
  name: string;
  description: string;
  outputNote: string;
  engines: EngineId[];
}

export const api = {
  getOverview: (projectId?: string) =>
    request<OverviewPayload>(`/api/overview${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`),

  updateSettings: (patch: Partial<StudioSettings>) =>
    request<{ settings: StudioSettings }>('/api/settings', { method: 'PATCH', body: JSON.stringify(patch) }),

  createProject: (payload: {
    name: string;
    description: string;
    vision: string;
    engine: EngineId;
    targetPlatform: string;
    genre: string;
    artDirection: string;
    cameraStyle: string;
    performanceProfile: ProjectRecord['performanceProfile'];
    multiplayerEnabled: boolean;
    permissionMode: PermissionMode;
  }) => request<{ project: ProjectRecord; filesCreated: number }>('/api/projects', { method: 'POST', body: JSON.stringify(payload) }),

  getWorkspaceTree: (projectId: string) =>
    request<{ tree: WorkspaceNode[]; stats: { fileCount: number; totalBytes: number } }>(
      `/api/projects/${encodeURIComponent(projectId)}/workspace/tree`
    ),

  readFile: (projectId: string, relPath: string) =>
    request<{ path: string; content: string; size: number; modifiedAt: string }>(
      `/api/projects/${encodeURIComponent(projectId)}/workspace/file?path=${encodeURIComponent(relPath)}`
    ),

  saveFile: (projectId: string, relPath: string, content: string, reason?: string) =>
    request<{ path: string; size: number; diff: DiffLine[]; checkpointId: string | null }>(
      `/api/projects/${encodeURIComponent(projectId)}/workspace/file`,
      { method: 'PUT', body: JSON.stringify({ path: relPath, content, reason }) }
    ),

  createFolder: (projectId: string, relPath: string) =>
    request<{ path: string }>(`/api/projects/${encodeURIComponent(projectId)}/workspace/folder`, {
      method: 'POST',
      body: JSON.stringify({ path: relPath }),
    }),

  deleteFile: (projectId: string, relPath: string) =>
    request<{ deleted: string; checkpointId: string }>(
      `/api/projects/${encodeURIComponent(projectId)}/workspace/file?path=${encodeURIComponent(relPath)}`,
      { method: 'DELETE' }
    ),

  previewDiff: (projectId: string, relPath: string, content: string) =>
    request<{ diff: DiffLine[] }>(`/api/projects/${encodeURIComponent(projectId)}/workspace/diff`, {
      method: 'POST',
      body: JSON.stringify({ path: relPath, content }),
    }),

  searchWorkspace: (projectId: string, q: string) =>
    request<{ matches: SearchMatch[] }>(
      `/api/projects/${encodeURIComponent(projectId)}/workspace/search?q=${encodeURIComponent(q)}`
    ),

  getScene: (projectId: string) =>
    request<{ sceneFile: string | null; nodes: SceneNodeInfo[] }>(`/api/projects/${encodeURIComponent(projectId)}/scene`),

  getPreview: (projectId: string) =>
    request<{ html: string; warnings: string[] }>(`/api/projects/${encodeURIComponent(projectId)}/preview`),

  getCheckpoints: (projectId: string) =>
    request<{ checkpoints: CheckpointRecord[] }>(`/api/projects/${encodeURIComponent(projectId)}/checkpoints`),

  createCheckpoint: (projectId: string, label: string, reason: string) =>
    request<{ checkpoint: CheckpointRecord }>(`/api/projects/${encodeURIComponent(projectId)}/checkpoints`, {
      method: 'POST',
      body: JSON.stringify({ label, reason }),
    }),

  rollbackCheckpoint: (projectId: string, checkpointId: string) =>
    request<{ restoredFiles: number; safetyCheckpointId: string }>(
      `/api/projects/${encodeURIComponent(projectId)}/checkpoints/${encodeURIComponent(checkpointId)}/rollback`,
      { method: 'POST' }
    ),

  getAgents: (projectId?: string) =>
    request<{ agents: AgentProfile[] }>(`/api/agents${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`),

  getMemory: (projectId: string) =>
    request<{ memory: ProjectMemoryEntry[] }>(`/api/projects/${encodeURIComponent(projectId)}/memory`),

  getTasks: (projectId: string) =>
    request<{
      tasks: TaskRecord[];
      readyTaskIds: string[];
      conflicts: Array<{ file: string; taskIds: string[]; taskTitles: string[] }>;
      hasCycle: boolean;
    }>(`/api/projects/${encodeURIComponent(projectId)}/tasks`),

  getTaskSteps: (taskId: string) =>
    request<{ steps: TaskStepRecord[] }>(`/api/tasks/${encodeURIComponent(taskId)}/steps`),

  planTasks: (projectId: string, goal: string, provider?: 'gemini' | 'puter' | 'local-template') =>
    request<{ created: TaskRecord[]; providerUsed: string; model: string; notice: string | null }>(
      `/api/projects/${encodeURIComponent(projectId)}/tasks/plan`,
      { method: 'POST', body: JSON.stringify({ goal, provider }) }
    ),

  logPuterRequest: (payload: {
    model: string;
    projectId?: string | null;
    status: 'ok' | 'error';
    errorMessage?: string;
    durationMs: number;
  }) => request<{ logged: boolean }>('/api/providers/puter/log', { method: 'POST', body: JSON.stringify(payload) }),

  createTasksBulk: (
    projectId: string,
    payload: {
      providerUsed: string;
      model: string;
      tasks: Array<{
        title: string;
        description: string;
        ownerAgent: string;
        reviewerAgent?: string | null;
        priority: TaskRecord['priority'];
        dependsOnIndexes: number[];
        targetFiles: string[];
      }>;
    }
  ) =>
    request<{ created: TaskRecord[]; providerUsed: string; model: string }>(
      `/api/projects/${encodeURIComponent(projectId)}/tasks/bulk`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  createTask: (
    projectId: string,
    payload: { title: string; description: string; ownerAgent: string; priority: TaskRecord['priority']; targetFiles: string[] }
  ) => request<{ task: TaskRecord }>(`/api/projects/${encodeURIComponent(projectId)}/tasks`, { method: 'POST', body: JSON.stringify(payload) }),

  runTask: (taskId: string) =>
    request<{ task?: TaskRecord; status?: string; approval?: ApprovalRecord }>(`/api/tasks/${encodeURIComponent(taskId)}/run`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  pauseTask: (taskId: string) =>
    request<{ task: TaskRecord }>(`/api/tasks/${encodeURIComponent(taskId)}/pause`, { method: 'POST' }),

  resumeTask: (taskId: string) =>
    request<{ task: TaskRecord }>(`/api/tasks/${encodeURIComponent(taskId)}/resume`, { method: 'POST' }),

  cancelTask: (taskId: string) =>
    request<{ task: TaskRecord }>(`/api/tasks/${encodeURIComponent(taskId)}/cancel`, { method: 'POST' }),

  directorReview: (projectId: string) =>
    request<{
      providerUsed: string;
      findings: Array<{ severity: string; title: string; detail: string; recommendation: string }>;
      notice: string | null;
    }>(`/api/projects/${encodeURIComponent(projectId)}/director-review`, { method: 'POST' }),

  resolveApproval: (approvalId: string, decision: 'approved' | 'rejected', note?: string) =>
    request<{ approval: ApprovalRecord; executionResult: unknown }>(
      `/api/approvals/${encodeURIComponent(approvalId)}/resolve`,
      { method: 'POST', body: JSON.stringify({ decision, note }) }
    ),

  getGenerators: () => request<{ generators: GeneratorItem[] }>('/api/generators'),

  runGenerator: (projectId: string, generatorId: string, options?: Record<string, unknown>) =>
    request<{ filePath: string; summary: string; agentId: string }>(
      `/api/projects/${encodeURIComponent(projectId)}/generators/${encodeURIComponent(generatorId)}`,
      { method: 'POST', body: JSON.stringify({ options }) }
    ),

  getAssets: (projectId: string) =>
    request<{ assets: AssetRecord[] }>(`/api/projects/${encodeURIComponent(projectId)}/assets`),

  importAsset: (
    projectId: string,
    payload: { path: string; name: string; category: AssetRecord['category']; content: string; source: string; license: string; tags: string[] }
  ) => request<{ asset: AssetRecord }>(`/api/projects/${encodeURIComponent(projectId)}/assets`, { method: 'POST', body: JSON.stringify(payload) }),

  getMcpServers: () => request<{ servers: McpServerConfig[]; audit: McpAuditEntry[] }>('/api/mcp/servers'),

  addMcpServer: (payload: {
    name: string;
    description: string;
    transport: 'stdio' | 'streamable_http';
    command?: string;
    args?: string[];
    url?: string;
    allowLoopback?: boolean;
    projectScopeId?: string | null;
    allowedAgents?: string[];
  }) => request<{ server: McpServerConfig }>('/api/mcp/servers', { method: 'POST', body: JSON.stringify(payload) }),

  updateMcpPolicies: (
    serverId: string,
    payload: { toolPolicies?: Record<string, ToolPermissionPolicy>; enabled?: boolean; allowedAgents?: string[] }
  ) =>
    request<{ server: McpServerConfig }>(`/api/mcp/servers/${encodeURIComponent(serverId)}/policies`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteMcpServer: (serverId: string) =>
    request<{ deleted: boolean }>(`/api/mcp/servers/${encodeURIComponent(serverId)}`, { method: 'DELETE' }),

  connectMcp: (serverId: string) =>
    request<{ server: McpServerConfig }>(`/api/mcp/servers/${encodeURIComponent(serverId)}/connect`, { method: 'POST' }),

  disconnectMcp: (serverId: string) =>
    request<{ server: McpServerConfig }>(`/api/mcp/servers/${encodeURIComponent(serverId)}/disconnect`, { method: 'POST' }),

  refreshMcp: (serverId: string) =>
    request<{ server: McpServerConfig }>(`/api/mcp/servers/${encodeURIComponent(serverId)}/refresh`, { method: 'POST' }),

  emergencyDisconnectMcp: () =>
    request<{ closedCount: number }>('/api/mcp/emergency-disconnect', { method: 'POST' }),

  callMcpTool: (serverId: string, toolName: string, args: Record<string, unknown>, agentId: string, projectId: string | null) =>
    request<{ status: string; result?: unknown; approvalId?: string; reason?: string; durationMs: number }>(
      `/api/mcp/servers/${encodeURIComponent(serverId)}/tools/${encodeURIComponent(toolName)}/call`,
      { method: 'POST', body: JSON.stringify({ arguments: args, agentId, projectId }) }
    ),

  readMcpResource: (serverId: string, uri: string, agentId: string, projectId: string | null) =>
    request<{ content: unknown }>(`/api/mcp/servers/${encodeURIComponent(serverId)}/resources/read`, {
      method: 'POST',
      body: JSON.stringify({ uri, agentId, projectId }),
    }),

  getMcpPrompt: (serverId: string, name: string, args: Record<string, string>, agentId: string, projectId: string | null) =>
    request<{ prompt: unknown }>(`/api/mcp/servers/${encodeURIComponent(serverId)}/prompts/get`, {
      method: 'POST',
      body: JSON.stringify({ name, arguments: args, agentId, projectId }),
    }),

  getQaRuns: (projectId: string) =>
    request<{ runs: QaRunRecord[] }>(`/api/projects/${encodeURIComponent(projectId)}/qa`),

  runQa: (projectId: string) =>
    request<{ run: QaRunRecord }>(`/api/projects/${encodeURIComponent(projectId)}/qa/run`, { method: 'POST' }),

  getBuilds: (projectId: string) =>
    request<{ builds: BuildRecord[] }>(`/api/projects/${encodeURIComponent(projectId)}/builds`),

  runBuild: (projectId: string, profile: string, version: string) =>
    request<{ build: BuildRecord }>(`/api/projects/${encodeURIComponent(projectId)}/builds`, {
      method: 'POST',
      body: JSON.stringify({ profile, version }),
    }),

  listCliTokens: () => request<{ tokens: CliTokenRecord[] }>('/api/cli/tokens'),

  createCliToken: (label: string) =>
    request<{ token: CliTokenRecord; rawToken: string }>('/api/cli/token', {
      method: 'POST',
      body: JSON.stringify({ label }),
    }),

  revokeCliToken: (id: string) =>
    request<{ revoked: boolean }>(`/api/cli/tokens/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getGodotTemplates: () =>
    request<{
      templates: Array<{
        id: string;
        name: string;
        genre: string;
        description: string;
        cameraStyle: string;
        palette: { bg: string; primary: string; accent: string; ink: string };
        highlights: string[];
      }>;
    }>('/api/godot/templates'),

  createHeadlessGodotProject: (payload: {
    name: string;
    templateId: string;
    prompt?: string;
    performanceProfile?: ProjectRecord['performanceProfile'];
    useAi?: boolean;
  }) =>
    request<{
      project: ProjectRecord;
      filesWritten: string[];
      providerUsed: string;
      notice: string | null;
      validation: {
        valid: boolean;
        checkedFiles: number;
        tscnCount: number;
        gdCount: number;
        hasProjectGodot: boolean;
        mainSceneExists: boolean;
        issues: Array<{ severity: 'error' | 'warning'; file: string; message: string }>;
      };
    }>('/api/godot/projects/create', { method: 'POST', body: JSON.stringify(payload) }),

  validateGodotProject: (projectId: string) =>
    request<{
      validation: {
        valid: boolean;
        checkedFiles: number;
        tscnCount: number;
        gdCount: number;
        hasProjectGodot: boolean;
        mainSceneExists: boolean;
        issues: Array<{ severity: 'error' | 'warning'; file: string; message: string }>;
      };
    }>(`/api/projects/${encodeURIComponent(projectId)}/godot/validate`),

  getAiCapabilities: () =>
    request<{
      total: number;
      categories: string[];
      items: Array<{
        id: number;
        slug: string;
        category: string;
        name: string;
        description: string;
        outputKind: string;
        godotPath: string;
        webPath: string;
      }>;
    }>('/api/ai/capabilities'),

  runAiCapability: (projectId: string, capId: number, payload?: { customNote?: string; useAi?: boolean }) =>
    request<{
      capability: { id: number; name: string };
      filePath: string;
      providerUsed: string;
      notice: string | null;
    }>(`/api/projects/${encodeURIComponent(projectId)}/ai/capabilities/${capId}/run`, {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),

  runAiCapabilitiesBatch: (projectId: string, capabilityIds: number[]) =>
    request<{ results: Array<{ capability: { id: number; name: string }; filePath: string }> }>(
      `/api/projects/${encodeURIComponent(projectId)}/ai/capabilities/batch`,
      { method: 'POST', body: JSON.stringify({ capabilityIds }) }
    ),

  get3dPresets: () =>
    request<{
      presets: Array<{
        id: string;
        name: string;
        category: string;
        description: string;
        partCount: number;
        accentColor: string;
      }>;
      blueprints: Array<Model3dBlueprint>;
    }>('/api/3d/presets'),

  generate3dModel: (projectId: string, payload: { presetId?: string; prompt?: string; useAi?: boolean }) =>
    request<{
      blueprint: Model3dBlueprint;
      glbPath: string;
      objPath: string;
      mtlPath: string;
      tscnPath: string | null;
      glbSizeBytes: number;
      vertices: number;
      triangles: number;
      providerUsed: 'gemini' | 'procedural-sculptor';
      notice: string | null;
    }>(`/api/projects/${encodeURIComponent(projectId)}/3d/generate`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getAssetTools: () =>
    request<{
      total: number;
      categories: string[];
      items: Array<AssetToolItem>;
    }>('/api/assets/tools'),

  runAssetTool: (projectId: string, toolId: number) =>
    request<{
      tool: AssetToolItem;
      filePath: string;
      extraFiles: string[];
      summary: string;
    }>(`/api/projects/${encodeURIComponent(projectId)}/assets/tools/${toolId}/run`, {
      method: 'POST',
    }),

  runAssetToolsBatch: (projectId: string, toolIds: number[]) =>
    request<{
      results: Array<{
        tool: AssetToolItem;
        filePath: string;
        extraFiles: string[];
        summary: string;
      }>;
    }>(`/api/projects/${encodeURIComponent(projectId)}/assets/tools/batch`, {
      method: 'POST',
      body: JSON.stringify({ toolIds }),
    }),

  // Chat-First Multi-Agent Orchestrator
  getChatThreads: () =>
    request<{ threads: ChatThreadItem[] }>('/api/chat/threads'),

  getChatThreadMessages: (threadId: string) =>
    request<{ threadId: string; messages: ChatMessageItem[] }>(`/api/chat/threads/${encodeURIComponent(threadId)}`),

  deleteChatThread: (threadId: string) =>
    request<{ deleted: boolean }>(`/api/chat/threads/${encodeURIComponent(threadId)}`, { method: 'DELETE' }),

  uploadProjectFiles: (
    projectId: string,
    files: Array<{ name: string; contentBase64: string; targetFolder?: string }>
  ) =>
    request<{
      projectId: string;
      savedCount: number;
      saved: Array<{ path: string; kind: string; size: number; fromZip?: string; preview?: string }>;
      skipped: Array<{ path: string; reason: string }>;
      summary: string;
    }>(`/api/projects/${encodeURIComponent(projectId)}/upload`, {
      method: 'POST',
      body: JSON.stringify({ files }),
    }),

  sendChatMessage: (payload: {
    threadId?: string;
    projectId?: string | null;
    message: string;
    reasoningEffort?: ReasoningEffort;
    attachments?: ChatAttachmentItem[];
  }) =>
    request<{
      threadId: string;
      project: ProjectRecord | null;
      createdProject: boolean;
      userMessage: ChatMessageItem;
      assistantMessage: ChatMessageItem;
    }>('/api/chat/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // 120K+ Executable Game-Dev Skill Engine
  getMegaMeta: () =>
    request<{
      total: number;
      baseMatrix: number;
      bonusRecipes: number;
      systems: string[];
      genres: string[];
      engines: Array<{ id: string; label: string; ext: string }>;
      tiers: Array<{ id: string; label: string }>;
    }>('/api/mega/meta'),

  searchMegaSkills: (params: { q?: string; engine?: string; genre?: string; tier?: string; limit?: number; offset?: number }) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.engine && params.engine !== 'All') qs.set('engine', params.engine);
    if (params.genre && params.genre !== 'All') qs.set('genre', params.genre);
    if (params.tier && params.tier !== 'All') qs.set('tier', params.tier);
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.offset) qs.set('offset', String(params.offset));
    return request<{ total: number; matchedEstimate: number; items: MegaSkillItem[] }>(`/api/mega/search?${qs.toString()}`);
  },

  runMegaSkill: (projectId: string, capId: number) =>
    request<{ capability: MegaSkillItem; filePath: string; sizeBytes: number; summary: string }>(
      `/api/projects/${encodeURIComponent(projectId)}/mega/${capId}/run`,
      { method: 'POST' }
    ),

  // Procedural Image Studio
  generateImageAsset: (
    projectId: string,
    payload: {
      prompt: string;
      style: 'concept-banner' | 'seamless-texture' | 'item-icon' | 'ui-frame' | 'character-card' | 'environment-sky';
    }
  ) =>
    request<{
      id: string;
      title: string;
      style: string;
      prompt: string;
      filePath: string;
      mimeType: string;
      sizeBytes: number;
      width: number;
      height: number;
      palette: string[];
      svgContent: string;
    }>(`/api/projects/${encodeURIComponent(projectId)}/images/generate`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Godot 4.8 Mobile Sync + Short Pairing Codes
  createPairingCode: (label: string) =>
    request<{ code: string; label: string; expiresAt: string; serverUrl: string }>('/api/cli/pair/code', {
      method: 'POST',
      body: JSON.stringify({ label }),
    }),

  listPairingCodes: () =>
    request<{ codes: Array<{ code: string; label: string; expiresAt: string }> }>('/api/cli/pair/codes'),

  installGodotMobilePlugin: (projectId: string) =>
    request<{ installed: string[] }>(`/api/projects/${encodeURIComponent(projectId)}/godot/install-mobile-plugin`, {
      method: 'POST',
    }),

  // UI Design Studio
  getUiPalettes: () =>
    request<{ palettes: UiPaletteItem[] }>('/api/ui/palettes'),

  designGameUi: (projectId: string, payload: { screenKind: string; paletteId: string; injectIntoGame?: boolean }) =>
    request<{
      screenKind: string;
      palette: UiPaletteItem;
      tscnPath: string;
      tresPath: string;
      htmlPath: string;
      htmlPreview: string;
    }>(`/api/projects/${encodeURIComponent(projectId)}/ui/design`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Research & Learn (.gf / .gd / shader knowledge)
  getLearnedKnowledge: () =>
    request<{ items: LearnedKnowledgeItem[] }>('/api/research/knowledge'),

  saveLearnedKnowledge: (payload: { topic: string; sourceExt?: string; summary: string; snippet?: string }) =>
    request<{ item: LearnedKnowledgeItem }>('/api/research/learn', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

export interface UiPaletteItem {
  id: string;
  name: string;
  bg: string;
  panel: string;
  border: string;
  primary: string;
  accent: string;
  text: string;
  muted: string;
  radius: number;
}

export interface LearnedKnowledgeItem {
  id: string;
  topic: string;
  sourceExt: string;
  summary: string;
  snippet: string;
  tags: string[];
  createdAt: string;
}

export interface ModelPartSpec {
  name: string;
  shape: 'box' | 'cylinder' | 'sphere' | 'cone' | 'torus' | 'icosphere' | 'capsule' | 'pyramid';
  position: [number, number, number];
  rotation?: [number, number, number];
  scale: [number, number, number];
  color: string;
  metalness: number;
  roughness: number;
  emissive?: string;
  emissiveIntensity?: number;
  segments?: number;
}

export interface Model3dBlueprint {
  id: string;
  name: string;
  category: string;
  description: string;
  parts: ModelPartSpec[];
}

export interface AssetToolItem {
  id: number;
  slug: string;
  category: string;
  name: string;
  description: string;
  format: 'glb' | 'svg' | 'gdshader' | 'json';
  preset3dId?: string;
}

export interface ChatThreadItem {
  id: string;
  title: string;
  projectId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChatStepTrace {
  agentId: string;
  agentName: string;
  role: string;
  action: string;
  status: 'done';
  artifactPath?: string;
}

export interface ChatChangeBadge {
  kind: 'added' | 'modified' | 'removed';
  filePath: string;
  detail: string;
}

export interface ChatArtifactCard {
  kind: 'project' | 'model3d' | 'image' | 'capability' | 'godot-plugin' | 'validation' | 'ui-design' | 'research';
  title: string;
  subtitle: string;
  filePath?: string;
  downloadUrl?: string;
  previewSvg?: string;
  previewHtml?: string;
  blueprintId?: string;
  projectId?: string;
}

export type ReasoningEffort = 'fast' | 'balanced' | 'deep' | 'max';

export interface ThinkingTraceBlock {
  stage: 'context' | 'plan' | 'critique' | 'audit' | 'verify';
  title: string;
  content: string;
  durationMs: number;
}

export interface AuditFinding {
  severity: 'error' | 'warning' | 'info';
  filePath: string;
  line?: number;
  message: string;
  suggestion: string;
}

export interface ChatAttachmentItem {
  name: string;
  path: string;
  kind: string;
  size?: number;
  preview?: string;
}

export interface ChatMessageItem {
  id: string;
  threadId: string;
  role: 'user' | 'assistant';
  content: string;
  metadata: {
    providerUsed?: string;
    reasoningEffort?: ReasoningEffort;
    thinkingTrace?: ThinkingTraceBlock[];
    auditFindings?: AuditFinding[];
    attachments?: ChatAttachmentItem[];
    projectId?: string | null;
    projectName?: string | null;
    createdProject?: boolean;
    steps?: ChatStepTrace[];
    artifacts?: ChatArtifactCard[];
    changes?: ChatChangeBadge[];
    liveLogs?: string[];
  };
  createdAt: string;
}

export interface MegaSkillItem {
  id: number;
  code: string;
  name: string;
  system: string;
  genre: string;
  engineId: string;
  engineLabel: string;
  tierId: string;
  tierLabel: string;
  description: string;
  outputPath: string;
  ext: string;
  kind: 'core-system' | 'content-recipe';
}



