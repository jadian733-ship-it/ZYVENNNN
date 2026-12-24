export type PermissionMode = 'ASSISTED' | 'AUTONOMOUS' | 'DIRECTOR';

export type EngineId = 'web-canvas' | 'godot4';

export type TaskStatus =
  | 'queued'
  | 'running'
  | 'paused'
  | 'waiting_approval'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type QaStatus = 'passed' | 'failed' | 'blocked' | 'not_tested';

export type HonestyLabel =
  | 'implemented_tested'
  | 'implemented_untested'
  | 'partial'
  | 'blocked'
  | 'proposed';

export type ToolPermissionPolicy = 'allow' | 'ask' | 'deny';

export type PerformanceProfile = 'low-end' | 'balanced' | 'high' | 'ultra';

export interface ProjectRecord {
  id: string;
  name: string;
  slug: string;
  description: string;
  vision: string;
  engine: EngineId;
  engineVersion: string;
  targetPlatform: string;
  genre: string;
  artDirection: string;
  cameraStyle: string;
  performanceProfile: PerformanceProfile;
  multiplayerEnabled: boolean;
  permissionMode: PermissionMode;
  status: 'active' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface ProjectMemoryEntry {
  id: string;
  projectId: string;
  category: 'vision' | 'architecture' | 'decision' | 'constraint' | 'finding';
  key: string;
  value: string;
  authorAgent: string;
  updatedAt: string;
}

export interface AgentProfile {
  id: string;
  name: string;
  role: string;
  department: 'direction' | 'engineering' | 'content' | 'quality';
  summary: string;
  capabilities: string[];
  defaultTools: string[];
  activeTaskCount?: number;
}

export interface TaskRecord {
  id: string;
  projectId: string;
  title: string;
  description: string;
  ownerAgent: string;
  reviewerAgent: string | null;
  status: TaskStatus;
  priority: 'critical' | 'high' | 'medium' | 'low';
  dependsOn: string[];
  targetFiles: string[];
  currentStep: string;
  progress: number;
  retryCount: number;
  lastError: string | null;
  checkpointId: string | null;
  outputSummary: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskStepRecord {
  id: string;
  taskId: string;
  stepIndex: number;
  label: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
  toolUsed: string | null;
  output: string | null;
  timestamp: string;
}

export interface ApprovalRecord {
  id: string;
  projectId: string;
  taskId: string | null;
  requestedBy: string;
  actionType: 'file_write' | 'file_delete' | 'mcp_tool' | 'provider_spend' | 'system_action';
  summary: string;
  details: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected';
  resolutionNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface CheckpointRecord {
  id: string;
  projectId: string;
  taskId: string | null;
  label: string;
  reason: string;
  fileCount: number;
  createdBy: string;
  createdAt: string;
}

export interface DiffLine {
  type: 'context' | 'add' | 'remove';
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

export interface WorkspaceNode {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size?: number;
  modifiedAt?: string;
  extension?: string;
  children?: WorkspaceNode[];
}

export interface SearchMatch {
  path: string;
  line: number;
  preview: string;
}

export interface SceneNodeInfo {
  id: string;
  name: string;
  type: string;
  parent: string | null;
  properties: Record<string, unknown>;
}

export interface AssetRecord {
  id: string;
  projectId: string;
  path: string;
  name: string;
  category: '2d' | '3d' | 'texture' | 'material' | 'animation' | 'audio' | 'vfx' | 'font' | 'ui' | 'data';
  mimeType: string;
  sizeBytes: number;
  source: string;
  license: string;
  validated: boolean;
  validationNotes: string | null;
  tags: string[];
  createdAt: string;
}

export interface QaCheckResult {
  id: string;
  category: string;
  name: string;
  status: QaStatus;
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info';
  message: string;
  filePath?: string;
  evidence?: string;
}

export interface QaRunRecord {
  id: string;
  projectId: string;
  summary: {
    passed: number;
    failed: number;
    blocked: number;
    notTested: number;
  };
  results: QaCheckResult[];
  createdAt: string;
}

export interface BuildRecord {
  id: string;
  projectId: string;
  engine: EngineId;
  profile: string;
  version: string;
  status: 'succeeded' | 'failed' | 'blocked';
  artifactPath: string | null;
  logs: string;
  missingDependencies: string[];
  createdAt: string;
}

export interface ProviderStatus {
  id: 'gemini' | 'puter' | 'local-template';
  name: string;
  kind: 'server-api' | 'browser-bridge' | 'offline-deterministic';
  available: boolean;
  statusLabel: string;
  models: string[];
  capabilities: string[];
  lastError: string | null;
  usageTracking: string;
  notes: string;
}

export interface McpServerConfig {
  id: string;
  name: string;
  description: string;
  transport: 'stdio' | 'streamable_http';
  command: string | null;
  args: string[];
  envKeys: string[];
  url: string | null;
  headerKeys: string[];
  enabled: boolean;
  allowLoopback: boolean;
  projectScopeId: string | null;
  allowedAgents: string[];
  connectionStatus: 'disconnected' | 'connecting' | 'connected' | 'error' | 'unsupported';
  protocolVersion: string | null;
  lastConnectedAt: string | null;
  lastError: string | null;
  discoveredTools: McpToolInfo[];
  discoveredResources: McpResourceInfo[];
  discoveredPrompts: McpPromptInfo[];
  toolPolicies: Record<string, ToolPermissionPolicy>;
  timeoutMs: number;
  createdAt: string;
  updatedAt: string;
}

export interface McpToolInfo {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpResourceInfo {
  uri: string;
  name: string;
  description: string;
  mimeType: string | null;
}

export interface McpPromptInfo {
  name: string;
  description: string;
  arguments: Array<{ name: string; description?: string; required?: boolean }>;
}

export interface McpAuditEntry {
  id: string;
  serverId: string;
  serverName: string;
  projectId: string | null;
  agentId: string;
  operation: string;
  target: string;
  decision: 'allowed' | 'blocked' | 'approval_required' | 'error';
  argsPreview: string;
  resultPreview: string;
  durationMs: number;
  createdAt: string;
}

export interface ActivityEntry {
  id: string;
  projectId: string | null;
  agentId: string | null;
  category: 'project' | 'workspace' | 'agent' | 'task' | 'mcp' | 'provider' | 'qa' | 'build' | 'security' | 'checkpoint';
  level: 'info' | 'warning' | 'error';
  message: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface EngineCapability {
  id: EngineId;
  name: string;
  installed: boolean;
  version: string | null;
  runtimePreviewSupported: boolean;
  exportSupported: boolean;
  notes: string;
  installGuidance: string;
}

export interface EnvironmentDiagnostics {
  timestamp: string;
  platform: string;
  osRelease: string;
  arch: string;
  bitness: '64-bit' | '32-bit';
  isAndroid: boolean;
  isTermux: boolean;
  nodeVersion: string;
  npmVersion: string | null;
  pythonVersion: string | null;
  gitVersion: string | null;
  godotVersion: string | null;
  memory: {
    totalBytes: number;
    freeBytes: number;
    processRssBytes: number;
    processHeapUsedBytes: number;
  };
  storage: {
    availableBytes: number | null;
    totalBytes: number | null;
  };
  workspacePath: string;
  bindHost: string;
  port: number;
  engines: EngineCapability[];
  dependencies: Array<{
    name: string;
    required: boolean;
    available: boolean;
    detail: string;
  }>;
  termuxWarnings: string[];
}

export interface StudioSettings {
  permissionMode: PermissionMode;
  maxConcurrentTasks: number;
  maxStepsPerRun: number;
  autoCheckpoint: boolean;
  commandTimeoutMs: number;
  lowMemoryMode: boolean;
  maxToolResultBytes: number;
  defaultProvider: 'gemini' | 'puter' | 'local-template';
  providerFallbackEnabled: boolean;
  activeProjectId: string | null;
}

export interface CliTokenRecord {
  id: string;
  label: string;
  prefix: string;
  hostname: string | null;
  arch: string | null;
  platform: string | null;
  nodeVersion: string | null;
  termuxVersion: string | null;
  lastSeenAt: string | null;
  createdAt: string;
}

