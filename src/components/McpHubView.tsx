import { useEffect, useState } from 'react';
import { Plug, Plus, RefreshCw, ShieldAlert, Trash2, Unplug } from 'lucide-react';
import type { McpAuditEntry, McpServerConfig, ProjectRecord, ToolPermissionPolicy } from '../../shared/types.ts';
import { api } from '../lib/api.ts';

interface Props {
  activeProject: ProjectRecord | null;
  onRefreshOverview: () => void;
}

export function McpHubView({ activeProject, onRefreshOverview }: Props) {
  const [servers, setServers] = useState<McpServerConfig[]>([]);
  const [audit, setAudit] = useState<McpAuditEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [transport, setTransport] = useState<'stdio' | 'streamable_http'>('streamable_http');
  const [command, setCommand] = useState('node');
  const [argsText, setArgsText] = useState('');
  const [url, setUrl] = useState('');
  const [allowLoopback, setAllowLoopback] = useState(false);
  const [toolArgsMap, setToolArgsMap] = useState<Record<string, string>>({});
  const [toolResult, setToolResult] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const res = await api.getMcpServers();
      setServers(res.servers);
      setAudit(res.audit);
      if (!selectedId && res.servers.length > 0) setSelectedId(res.servers[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load MCP Hub.');
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selected = servers.find((s) => s.id === selectedId) ?? servers[0] ?? null;

  const handleAddServer = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      const res = await api.addMcpServer({
        name: name.trim(),
        description: description.trim(),
        transport,
        command: transport === 'stdio' ? command.trim() : undefined,
        args: transport === 'stdio' ? argsText.split(' ').map((s) => s.trim()).filter(Boolean) : undefined,
        url: transport === 'streamable_http' ? url.trim() : undefined,
        allowLoopback: transport === 'streamable_http' ? allowLoopback : false,
        projectScopeId: null,
        allowedAgents: ['*'],
      });
      setShowAdd(false);
      setName('');
      setDescription('');
      setUrl('');
      setArgsText('');
      setSelectedId(res.server.id);
      setMessage(`Registered MCP server "${res.server.name}". Connect to discover real capabilities.`);
      await load();
      onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not register server.');
    }
  };

  const handleConnect = async (id: string) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await api.connectMcp(id);
      setMessage(
        `Connected "${res.server.name}" (${res.server.discoveredTools.length} tools, ${res.server.discoveredResources.length} resources, ${res.server.discoveredPrompts.length} prompts).`
      );
      await load();
      onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connection failed.');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async (id: string) => {
    setError(null);
    await api.disconnectMcp(id);
    setMessage('Server disconnected.');
    await load();
    onRefreshOverview();
  };

  const handleRefresh = async (id: string) => {
    setError(null);
    try {
      const res = await api.refreshMcp(id);
      setMessage(`Refreshed capabilities: ${res.server.discoveredTools.length} tool(s).`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Refresh failed.');
    }
  };

  const handleEmergency = async () => {
    const res = await api.emergencyDisconnectMcp();
    setMessage(`Emergency disconnect closed ${res.closedCount} active connection(s).`);
    await load();
    onRefreshOverview();
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Remove this MCP server registration?')) return;
    await api.deleteMcpServer(id);
    setSelectedId(null);
    await load();
    onRefreshOverview();
  };

  const handlePolicyChange = async (server: McpServerConfig, toolName: string, policy: ToolPermissionPolicy) => {
    const nextPolicies = { ...server.toolPolicies, [toolName]: policy };
    await api.updateMcpPolicies(server.id, { toolPolicies: nextPolicies });
    setMessage(`Updated policy for "${toolName}" -> ${policy}.`);
    await load();
  };

  const handleInvokeTool = async (server: McpServerConfig, toolName: string) => {
    setError(null);
    setMessage(null);
    setToolResult(null);
    let parsedArgs: Record<string, unknown> = {};
    const raw = toolArgsMap[toolName]?.trim();
    if (raw) {
      try {
        parsedArgs = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        setError(`Invalid JSON arguments for ${toolName}.`);
        return;
      }
    }
    try {
      const res = await api.callMcpTool(server.id, toolName, parsedArgs, 'technical-director', activeProject?.id ?? null);
      if (res.status === 'blocked') {
        setError(`Blocked: ${res.reason ?? 'Permission denied.'}`);
      } else if (res.status === 'approval_required') {
        setMessage(`Approval required (${res.approvalId}). Review it in Agents -> Approvals.`);
      } else {
        setMessage(`Executed "${toolName}" in ${res.durationMs}ms.`);
        setToolResult(JSON.stringify(res.result, null, 2));
      }
      await load();
      onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tool call failed.');
    }
  };

  const handleReadResource = async (server: McpServerConfig, uri: string) => {
    setError(null);
    try {
      const res = await api.readMcpResource(server.id, uri, 'technical-director', activeProject?.id ?? null);
      setToolResult(JSON.stringify(res.content, null, 2));
      setMessage(`Read resource ${uri}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read resource.');
    }
  };

  const handleGetPrompt = async (server: McpServerConfig, promptName: string) => {
    setError(null);
    try {
      const res = await api.getMcpPrompt(server.id, promptName, {}, 'technical-director', activeProject?.id ?? null);
      setToolResult(JSON.stringify(res.prompt, null, 2));
      setMessage(`Retrieved prompt "${promptName}"`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not retrieve prompt.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[#F1F5F9]">MCP Integration Hub</h1>
          <p className="text-xs text-[#94A3B8] mt-0.5">
            Official Model Context Protocol host (STDIO + Streamable HTTP) with capability discovery, per-tool policies, and secret-redacted audit logs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowAdd(!showAdd)}
            className="min-h-[40px] px-3.5 text-xs font-medium bg-amber-500 hover:bg-amber-400 text-[#090C11] rounded-lg flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> Add Server
          </button>
          <button
            type="button"
            onClick={() => void handleEmergency()}
            className="min-h-[40px] px-3.5 text-xs font-medium bg-[#131823] border border-red-500/40 text-red-300 hover:bg-red-500/10 rounded-lg flex items-center gap-1.5"
          >
            <ShieldAlert className="w-4 h-4" /> Emergency Disconnect
          </button>
        </div>
      </div>

      {message && <p className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2">{message}</p>}
      {error && <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">{error}</p>}

      {showAdd && (
        <form onSubmit={handleAddServer} className="bg-[#0E121A] border border-white/[0.08] rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-[#F1F5F9]">Register MCP Server</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Server Name"
              required
              aria-label="MCP Server Name"
              className="min-h-[42px] px-3 text-xs bg-[#090C11] border border-white/[0.08] rounded-lg text-[#F1F5F9]"
            />
            <select
              value={transport}
              onChange={(e) => setTransport(e.target.value as 'stdio' | 'streamable_http')}
              aria-label="MCP Transport"
              className="min-h-[42px] px-3 text-xs bg-[#090C11] border border-white/[0.08] rounded-lg text-[#F1F5F9]"
            >
              <option value="streamable_http">Streamable HTTP</option>
              <option value="stdio">STDIO (local runtime)</option>
            </select>
          </div>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Description"
            aria-label="MCP Description"
            className="w-full min-h-[42px] px-3 text-xs bg-[#090C11] border border-white/[0.08] rounded-lg text-[#F1F5F9]"
          />
          {transport === 'stdio' ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                placeholder="node / tsx / python3"
                aria-label="STDIO command"
                className="min-h-[42px] px-3 text-xs font-mono bg-[#090C11] border border-white/[0.08] rounded-lg text-[#F1F5F9]"
              />
              <input
                type="text"
                value={argsText}
                onChange={(e) => setArgsText(e.target.value)}
                placeholder="Args (space separated)"
                aria-label="STDIO arguments"
                className="sm:col-span-2 min-h-[42px] px-3 text-xs font-mono bg-[#090C11] border border-white/[0.08] rounded-lg text-[#F1F5F9]"
              />
            </div>
          ) : (
            <div className="space-y-2">
              <input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.com/mcp"
                aria-label="Streamable HTTP endpoint URL"
                required
                className="w-full min-h-[42px] px-3 text-xs font-mono bg-[#090C11] border border-white/[0.08] rounded-lg text-[#F1F5F9]"
              />
              <label className="flex items-center gap-2 text-xs text-[#94A3B8]">
                <input
                  type="checkbox"
                  checked={allowLoopback}
                  onChange={(e) => setAllowLoopback(e.target.checked)}
                  className="accent-amber-500"
                />
                Allow local loopback (127.0.0.1 / localhost) for local dev testing
              </label>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowAdd(false)} className="min-h-[40px] px-4 text-xs text-[#94A3B8]">Cancel</button>
            <button type="submit" className="min-h-[40px] px-4 text-xs font-medium bg-amber-500 text-[#090C11] rounded-lg">Save Server</button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Registered Servers */}
        <div className="lg:col-span-4 space-y-3">
          {servers.map((srv) => (
            <button
              key={srv.id}
              type="button"
              onClick={() => setSelectedId(srv.id)}
              className={`w-full text-left p-4 rounded-2xl border transition-colors ${
                selected?.id === srv.id
                  ? 'bg-[#131823] border-amber-500/60'
                  : 'bg-[#0E121A] border-white/[0.06] hover:border-white/[0.08]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs font-mono">
                <span className={srv.connectionStatus === 'connected' ? 'text-emerald-400' : srv.connectionStatus === 'error' ? 'text-red-400' : 'text-[#94A3B8]'}>
                  {srv.connectionStatus}
                </span>
                <span className="text-[#94A3B8]">{srv.transport}</span>
              </div>
              <div className="text-sm font-semibold text-[#F1F5F9] mt-1">{srv.name}</div>
              <div className="text-xs text-[#94A3B8] mt-1 line-clamp-2">{srv.description}</div>
              <div className="text-xs font-mono text-[#94A3B8] mt-2">
                {srv.discoveredTools.length} tools · {srv.discoveredResources.length} res · {srv.discoveredPrompts.length} prompts
              </div>
            </button>
          ))}
        </div>

        {/* Selected Server Explorer */}
        <div className="lg:col-span-8 bg-[#0E121A] border border-white/[0.06] rounded-2xl p-5 space-y-5">
          {!selected ? (
            <p className="text-sm text-[#94A3B8]">Select or register an MCP server to inspect capabilities.</p>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-white/[0.06]">
                <div className="space-y-1">
                  <div className="text-base font-semibold text-[#F1F5F9]">{selected.name}</div>
                  <div className="text-xs font-mono text-[#94A3B8]">
                    {selected.transport} · {selected.protocolVersion ?? 'not negotiated'} · status: {selected.connectionStatus}
                  </div>
                  {selected.lastError && <div className="text-xs text-red-400">{selected.lastError}</div>}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {selected.connectionStatus === 'connected' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleRefresh(selected.id)}
                        className="min-h-[40px] px-3 text-xs bg-[#131823] border border-white/[0.08] rounded-lg text-[#F1F5F9] flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> Refresh
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDisconnect(selected.id)}
                        className="min-h-[40px] px-3 text-xs bg-[#131823] border border-white/[0.08] rounded-lg text-[#F1F5F9] flex items-center gap-1.5"
                      >
                        <Unplug className="w-3.5 h-3.5" /> Disconnect
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleConnect(selected.id)}
                      className="min-h-[40px] px-4 text-xs font-medium bg-amber-500 hover:bg-amber-400 text-[#090C11] rounded-lg flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Plug className="w-3.5 h-3.5" /> {busy ? 'Connecting...' : 'Connect'}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Remove ${selected.name}`}
                    onClick={() => void handleDelete(selected.id)}
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#94A3B8] hover:text-red-400 border border-white/[0.08] rounded-lg"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Tools Explorer */}
              <div className="space-y-3">
                <h3 className="text-xs font-semibold text-[#F1F5F9]">Discovered Tools ({selected.discoveredTools.length})</h3>
                {selected.discoveredTools.length === 0 ? (
                  <p className="text-xs text-[#94A3B8]">Connect to discover real tools exposed by this server.</p>
                ) : (
                  <div className="space-y-3">
                    {selected.discoveredTools.map((tool) => {
                      const policy = selected.toolPolicies[tool.name] ?? 'ask';
                      return (
                        <div key={tool.name} className="bg-[#090C11] border border-white/[0.06] rounded-lg p-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-mono font-medium text-amber-300">{tool.name}</span>
                            <select
                              value={policy}
                              aria-label={`Permission policy for ${tool.name}`}
                              onChange={(e) => void handlePolicyChange(selected, tool.name, e.target.value as ToolPermissionPolicy)}
                              className="min-h-[34px] px-2 text-xs bg-[#0E121A] border border-white/[0.08] rounded-md text-[#F1F5F9]"
                            >
                              <option value="allow">Allow</option>
                              <option value="ask">Ask Approval</option>
                              <option value="deny">Deny</option>
                            </select>
                          </div>
                          <p className="text-xs text-[#94A3B8]">{tool.description}</p>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              value={toolArgsMap[tool.name] ?? ''}
                              onChange={(e) => setToolArgsMap({ ...toolArgsMap, [tool.name]: e.target.value })}
                              placeholder='{} (JSON args)'
                              aria-label={`JSON arguments for ${tool.name}`}
                              className="flex-1 min-h-[38px] px-2.5 text-xs font-mono bg-[#0E121A] border border-white/[0.08] rounded-lg text-[#F1F5F9]"
                            />
                            <button
                              type="button"
                              onClick={() => void handleInvokeTool(selected, tool.name)}
                              className="min-h-[38px] px-3.5 text-xs font-medium bg-[#131823] hover:bg-[#1A2130] border border-white/[0.08] text-[#F1F5F9] rounded-lg whitespace-nowrap"
                            >
                              Invoke Tool
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Resources & Prompts */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[#F1F5F9]">Resources ({selected.discoveredResources.length})</h3>
                  {selected.discoveredResources.map((r) => (
                    <button
                      key={r.uri}
                      type="button"
                      onClick={() => void handleReadResource(selected, r.uri)}
                      className="w-full text-left p-2.5 bg-[#090C11] border border-white/[0.06] hover:border-amber-500/40 rounded-lg"
                    >
                      <div className="text-xs font-mono text-amber-300 truncate">{r.name}</div>
                      <div className="text-[11px] font-mono text-[#94A3B8] truncate">{r.uri}</div>
                    </button>
                  ))}
                </div>
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[#F1F5F9]">Prompts ({selected.discoveredPrompts.length})</h3>
                  {selected.discoveredPrompts.map((p) => (
                    <button
                      key={p.name}
                      type="button"
                      onClick={() => void handleGetPrompt(selected, p.name)}
                      className="w-full text-left p-2.5 bg-[#090C11] border border-white/[0.06] hover:border-amber-500/40 rounded-lg"
                    >
                      <div className="text-xs font-mono text-amber-300 truncate">{p.name}</div>
                      <div className="text-[11px] text-[#94A3B8] truncate">{p.description}</div>
                    </button>
                  ))}
                </div>
              </div>

              {toolResult && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-[#F1F5F9]">Normalized Response</div>
                  <pre className="p-3 bg-[#090C11] border border-white/[0.06] rounded-lg text-xs font-mono text-emerald-300 overflow-x-auto max-h-56">
                    {toolResult}
                  </pre>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Audit History */}
      <div className="bg-[#0E121A] border border-white/[0.06] rounded-2xl p-5 space-y-3">
        <h2 className="text-sm font-semibold text-[#F1F5F9]">MCP Audit Log (secrets redacted)</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[#94A3B8] border-b border-white/[0.06]">
              <tr>
                <th className="py-2 pr-3 font-medium">Operation</th>
                <th className="py-2 pr-3 font-medium">Target</th>
                <th className="py-2 pr-3 font-medium">Decision</th>
                <th className="py-2 pr-3 font-medium">Agent</th>
                <th className="py-2 font-medium text-right">Duration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] font-mono">
              {audit.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-4 text-[#94A3B8] font-sans">No MCP calls logged yet.</td>
                </tr>
              ) : (
                audit.slice(0, 20).map((a) => (
                  <tr key={a.id}>
                    <td className="py-2 pr-3 text-[#F1F5F9]">{a.operation}</td>
                    <td className="py-2 pr-3 text-[#F1F5F9]">{a.target}</td>
                    <td className={`py-2 pr-3 ${a.decision === 'allowed' ? 'text-emerald-400' : a.decision === 'blocked' || a.decision === 'error' ? 'text-red-400' : 'text-amber-400'}`}>
                      {a.decision}
                    </td>
                    <td className="py-2 pr-3 text-[#94A3B8]">{a.agentId}</td>
                    <td className="py-2 text-right tabular-nums text-[#94A3B8]">{a.durationMs}ms</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
