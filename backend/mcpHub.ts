import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type {
  McpPromptInfo,
  McpResourceInfo,
  McpServerConfig,
  McpToolInfo,
  ToolPermissionPolicy,
} from '../shared/types.ts';
import {
  createApproval,
  getMcpServerPublic,
  getMcpServerSecrets,
  getSettings,
  logActivity,
  logMcpAudit,
  updateMcpServerRuntime,
} from './db.ts';
import { boundText, redactSecrets, validateExternalUrl, validateStdioCommand } from './security.ts';

interface ActiveConnection {
  client: Client;
  transport: StdioClientTransport | StreamableHTTPClientTransport;
}

const activeConnections = new Map<string, ActiveConnection>();
const rateBuckets = new Map<string, number[]>();

function checkRateLimit(serverId: string, maxPerMin = 30): boolean {
  const now = Date.now();
  const prev = (rateBuckets.get(serverId) ?? []).filter((t) => now - t < 60_000);
  if (prev.length >= maxPerMin) return false;
  prev.push(now);
  rateBuckets.set(serverId, prev);
  return true;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export async function connectMcpServer(serverId: string): Promise<McpServerConfig> {
  const cfg = getMcpServerPublic(serverId);
  if (!cfg) throw new Error('MCP server not found.');
  if (!cfg.enabled) throw new Error('MCP server is disabled.');

  // Disconnect any previous active connection first
  await disconnectMcpServer(serverId);

  updateMcpServerRuntime(serverId, { connectionStatus: 'connecting', lastError: null });
  const secrets = getMcpServerSecrets(serverId) ?? { env: {}, headers: {} };

  const client = new Client(
    { name: 'zyven-ai-studio', version: '1.0.0' },
    { capabilities: {} }
  );

  let transport: StdioClientTransport | StreamableHTTPClientTransport;
  try {
    if (cfg.transport === 'stdio') {
      if (!cfg.command) throw new Error('STDIO server requires a command.');
      const validated = validateStdioCommand(cfg.command, cfg.args);
      const safeEnv: Record<string, string> = {};
      for (const [k, v] of Object.entries(process.env)) {
        if (typeof v === 'string' && !/GEMINI_API_KEY|SECRET|TOKEN|PASSWORD/i.test(k)) {
          safeEnv[k] = v;
        }
      }
      for (const [k, v] of Object.entries(secrets.env)) {
        safeEnv[k] = v;
      }
      transport = new StdioClientTransport({
        command: validated.command,
        args: validated.args,
        env: safeEnv,
      });
    } else {
      if (!cfg.url) throw new Error('Streamable HTTP server requires a URL.');
      const parsedUrl = validateExternalUrl(cfg.url, cfg.allowLoopback);
      transport = new StreamableHTTPClientTransport(parsedUrl, {
        requestInit: {
          headers: secrets.headers,
        },
      });
    }

    await withTimeout(client.connect(transport), cfg.timeoutMs, `Connecting to "${cfg.name}"`);
    activeConnections.set(serverId, { client, transport });

    const serverVersion = client.getServerVersion();
    const protocolVersion = serverVersion ? `${serverVersion.name} v${serverVersion.version}` : 'MCP negotiated';

    const capabilities = await discoverCapabilities(client, cfg.timeoutMs);

    updateMcpServerRuntime(serverId, {
      connectionStatus: 'connected',
      protocolVersion,
      lastConnectedAt: new Date().toISOString(),
      lastError: null,
      ...capabilities,
    });

    const tc = capabilities.discoveredTools.length;
    const rc = capabilities.discoveredResources.length;
    const pc = capabilities.discoveredPrompts.length;
    logActivity({
      projectId: cfg.projectScopeId,
      agentId: 'security-engineer',
      category: 'mcp',
      level: 'info',
      message: `Connected MCP server "${cfg.name}" (${tc} ${tc === 1 ? 'tool' : 'tools'}, ${rc} ${rc === 1 ? 'resource' : 'resources'}, ${pc} ${pc === 1 ? 'prompt' : 'prompts'})`,
      metadata: { serverId, transport: cfg.transport },
    });

    return getMcpServerPublic(serverId)!;
  } catch (err) {
    const msg = String(redactSecrets(err instanceof Error ? err.message : String(err)));
    try {
      await transport!?.close();
    } catch {
      // ignore close errors on failed connect
    }
    updateMcpServerRuntime(serverId, {
      connectionStatus: 'error',
      lastError: msg,
    });
    logActivity({
      projectId: cfg.projectScopeId,
      agentId: 'security-engineer',
      category: 'mcp',
      level: 'error',
      message: `Failed to connect MCP server "${cfg.name}": ${msg}`,
      metadata: { serverId },
    });
    throw new Error(msg);
  }
}

async function discoverCapabilities(
  client: Client,
  timeoutMs: number
): Promise<{
  discoveredTools: McpToolInfo[];
  discoveredResources: McpResourceInfo[];
  discoveredPrompts: McpPromptInfo[];
}> {
  let discoveredTools: McpToolInfo[] = [];
  let discoveredResources: McpResourceInfo[] = [];
  let discoveredPrompts: McpPromptInfo[] = [];

  try {
    const t = await withTimeout(client.listTools(), timeoutMs, 'listTools');
    discoveredTools = (t.tools ?? []).map((tool) => ({
      name: tool.name,
      description: tool.description ?? '',
      inputSchema: (tool.inputSchema ?? { type: 'object' }) as Record<string, unknown>,
    }));
  } catch {
    // server may not declare tools capability
  }

  try {
    const r = await withTimeout(client.listResources(), timeoutMs, 'listResources');
    discoveredResources = (r.resources ?? []).map((res) => ({
      uri: res.uri,
      name: res.name,
      description: res.description ?? '',
      mimeType: res.mimeType ?? null,
    }));
  } catch {
    // server may not declare resources capability
  }

  try {
    const p = await withTimeout(client.listPrompts(), timeoutMs, 'listPrompts');
    discoveredPrompts = (p.prompts ?? []).map((pr) => ({
      name: pr.name,
      description: pr.description ?? '',
      arguments: (pr.arguments ?? []).map((a) => ({
        name: a.name,
        description: a.description,
        required: a.required,
      })),
    }));
  } catch {
    // server may not declare prompts capability
  }

  return { discoveredTools, discoveredResources, discoveredPrompts };
}

export async function refreshMcpCapabilities(serverId: string): Promise<McpServerConfig> {
  const cfg = getMcpServerPublic(serverId);
  if (!cfg) throw new Error('MCP server not found.');
  const conn = activeConnections.get(serverId);
  if (!conn) throw new Error('Server is not connected. Connect first.');
  const capabilities = await discoverCapabilities(conn.client, cfg.timeoutMs);
  updateMcpServerRuntime(serverId, capabilities);
  return getMcpServerPublic(serverId)!;
}

export async function disconnectMcpServer(serverId: string): Promise<void> {
  const conn = activeConnections.get(serverId);
  if (conn) {
    activeConnections.delete(serverId);
    try {
      await conn.client.close();
    } catch {
      try {
        await conn.transport.close();
      } catch {
        // ignore
      }
    }
  }
  updateMcpServerRuntime(serverId, { connectionStatus: 'disconnected' });
}

export async function emergencyDisconnectAll(): Promise<number> {
  const ids = Array.from(activeConnections.keys());
  for (const id of ids) {
    await disconnectMcpServer(id);
  }
  logActivity({
    projectId: null,
    agentId: 'security-engineer',
    category: 'security',
    level: 'warning',
    message: `Emergency disconnect closed ${ids.length} active MCP server connection(s).`,
    metadata: { closedCount: ids.length },
  });
  return ids.length;
}

export interface ToolExecutionResponse {
  status: 'allowed' | 'blocked' | 'approval_required';
  result?: unknown;
  approvalId?: string;
  reason?: string;
  durationMs: number;
}

/**
 * Permission-controlled MCP tool execution router.
 * Enforces server enabled state, project scope, agent allowlist, per-tool policy,
 * rate limit, timeout, payload size bounds, secret redaction, and audit logging.
 */
export async function executeMcpTool(input: {
  serverId: string;
  toolName: string;
  arguments: Record<string, unknown>;
  agentId: string;
  projectId: string | null;
  bypassApproval?: boolean;
}): Promise<ToolExecutionResponse> {
  const started = Date.now();
  const cfg = getMcpServerPublic(input.serverId);
  if (!cfg) {
    throw new Error('MCP server not found.');
  }

  const auditAndReturn = (
    decision: 'allowed' | 'blocked' | 'approval_required' | 'error',
    resultPreview: string,
    extra: Partial<ToolExecutionResponse> = {}
  ): ToolExecutionResponse => {
    const durationMs = Date.now() - started;
    logMcpAudit({
      serverId: cfg.id,
      serverName: cfg.name,
      projectId: input.projectId,
      agentId: input.agentId,
      operation: 'tools/call',
      target: input.toolName,
      decision,
      argsPreview: JSON.stringify(redactSecrets(input.arguments)),
      resultPreview,
      durationMs,
    });
    return {
      status: decision === 'error' ? 'blocked' : decision,
      durationMs,
      ...extra,
    };
  };

  if (!cfg.enabled) {
    return auditAndReturn('blocked', 'Server is disabled.', { reason: 'Server is disabled.' });
  }
  if (cfg.projectScopeId && cfg.projectScopeId !== input.projectId) {
    return auditAndReturn('blocked', 'Cross-project MCP access denied.', {
      reason: `Server "${cfg.name}" is scoped to project ${cfg.projectScopeId}.`,
    });
  }
  if (!cfg.allowedAgents.includes('*') && !cfg.allowedAgents.includes(input.agentId)) {
    return auditAndReturn('blocked', `Agent "${input.agentId}" is not authorized for this server.`, {
      reason: `Agent "${input.agentId}" is not in allowedAgents for "${cfg.name}".`,
    });
  }

  const knownTool = cfg.discoveredTools.find((t) => t.name === input.toolName);
  if (!knownTool) {
    return auditAndReturn('blocked', `Tool "${input.toolName}" was not discovered on this server.`, {
      reason: `Unknown tool "${input.toolName}". Refresh capabilities first.`,
    });
  }

  const policy: ToolPermissionPolicy = cfg.toolPolicies[input.toolName] ?? 'ask';
  if (policy === 'deny') {
    return auditAndReturn('blocked', `Policy DENY blocked tool "${input.toolName}".`, {
      reason: `Tool "${input.toolName}" is explicitly denied by server policy.`,
    });
  }

  const settings = getSettings();
  if ((policy === 'ask' || settings.permissionMode === 'ASSISTED') && !input.bypassApproval) {
    const approval = createApproval({
      projectId: input.projectId ?? cfg.projectScopeId ?? 'global',
      requestedBy: input.agentId,
      actionType: 'mcp_tool',
      summary: `Invoke MCP tool "${input.toolName}" on "${cfg.name}"`,
      details: {
        serverId: cfg.id,
        toolName: input.toolName,
        arguments: redactSecrets(input.arguments),
      },
    });
    return auditAndReturn('approval_required', `Queued approval ${approval.id}`, {
      approvalId: approval.id,
      reason: 'User approval required by permission policy before executing this MCP tool.',
    });
  }

  if (!checkRateLimit(cfg.id)) {
    return auditAndReturn('blocked', 'Rate limit exceeded (30 calls/min).', {
      reason: 'Rate limit exceeded for this MCP server.',
    });
  }

  const conn = activeConnections.get(cfg.id);
  if (!conn) {
    return auditAndReturn('blocked', 'MCP server is not currently connected.', {
      reason: 'Server is disconnected. Connect before invoking tools.',
    });
  }

  try {
    const rawResult = await withTimeout(
      conn.client.callTool({ name: input.toolName, arguments: input.arguments }),
      cfg.timeoutMs,
      `MCP tool "${input.toolName}"`
    );
    const serialized = boundText(JSON.stringify(redactSecrets(rawResult)), settings.maxToolResultBytes);
    let normalized: unknown;
    try {
      normalized = JSON.parse(serialized);
    } catch {
      normalized = serialized;
    }
    return auditAndReturn('allowed', serialized, { result: normalized });
  } catch (err) {
    const msg = String(redactSecrets(err instanceof Error ? err.message : String(err)));
    return auditAndReturn('error', msg, { reason: msg });
  }
}

export async function readMcpResource(serverId: string, uri: string, agentId: string, projectId: string | null): Promise<unknown> {
  const started = Date.now();
  const cfg = getMcpServerPublic(serverId);
  if (!cfg) throw new Error('MCP server not found.');
  const conn = activeConnections.get(serverId);
  if (!conn) throw new Error('MCP server is disconnected.');
  const settings = getSettings();
  try {
    const res = await withTimeout(conn.client.readResource({ uri }), cfg.timeoutMs, `readResource(${uri})`);
    const text = boundText(JSON.stringify(redactSecrets(res)), settings.maxToolResultBytes);
    logMcpAudit({
      serverId,
      serverName: cfg.name,
      projectId,
      agentId,
      operation: 'resources/read',
      target: uri,
      decision: 'allowed',
      argsPreview: uri,
      resultPreview: text,
      durationMs: Date.now() - started,
    });
    return JSON.parse(text);
  } catch (err) {
    const msg = String(redactSecrets(err instanceof Error ? err.message : String(err)));
    logMcpAudit({
      serverId,
      serverName: cfg.name,
      projectId,
      agentId,
      operation: 'resources/read',
      target: uri,
      decision: 'error',
      argsPreview: uri,
      resultPreview: msg,
      durationMs: Date.now() - started,
    });
    throw new Error(msg);
  }
}

export async function getMcpPrompt(
  serverId: string,
  name: string,
  args: Record<string, string>,
  agentId: string,
  projectId: string | null
): Promise<unknown> {
  const started = Date.now();
  const cfg = getMcpServerPublic(serverId);
  if (!cfg) throw new Error('MCP server not found.');
  const conn = activeConnections.get(serverId);
  if (!conn) throw new Error('MCP server is disconnected.');
  const settings = getSettings();
  try {
    const res = await withTimeout(conn.client.getPrompt({ name, arguments: args }), cfg.timeoutMs, `getPrompt(${name})`);
    const text = boundText(JSON.stringify(redactSecrets(res)), settings.maxToolResultBytes);
    logMcpAudit({
      serverId,
      serverName: cfg.name,
      projectId,
      agentId,
      operation: 'prompts/get',
      target: name,
      decision: 'allowed',
      argsPreview: JSON.stringify(args),
      resultPreview: text,
      durationMs: Date.now() - started,
    });
    return JSON.parse(text);
  } catch (err) {
    const msg = String(redactSecrets(err instanceof Error ? err.message : String(err)));
    logMcpAudit({
      serverId,
      serverName: cfg.name,
      projectId,
      agentId,
      operation: 'prompts/get',
      target: name,
      decision: 'error',
      argsPreview: JSON.stringify(args),
      resultPreview: msg,
      durationMs: Date.now() - started,
    });
    throw new Error(msg);
  }
}
