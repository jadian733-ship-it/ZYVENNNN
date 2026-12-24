import { useState } from 'react';
import { ArrowRight, Plus, ShieldCheck, Terminal, X } from 'lucide-react';
import type { EngineId, PermissionMode, ProjectRecord } from '../../shared/types.ts';
import type { OverviewPayload } from '../lib/api.ts';

interface Props {
  overview: OverviewPayload;
  onSelectProject: (projectId: string) => void;
  onCreateProject: (payload: {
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
  }) => Promise<void>;
  onNavigate: (tab: string) => void;
  onQuickQa: () => Promise<void>;
  showNewModal: boolean;
  setShowNewModal: (open: boolean) => void;
}

function formatBytes(bytes: number | null): string {
  if (bytes === null || Number.isNaN(bytes)) return 'Unavailable';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function ControlCenterView({
  overview,
  onSelectProject,
  onCreateProject,
  onNavigate,
  onQuickQa,
  showNewModal,
  setShowNewModal,
}: Props) {
  const [name, setName] = useState('');
  const [vision, setVision] = useState('');
  const [engine, setEngine] = useState<EngineId>('web-canvas');
  const [genre, setGenre] = useState('exploration-arcade');
  const [cameraStyle, setCameraStyle] = useState('top-down-follow');
  const [profile, setProfile] = useState<ProjectRecord['performanceProfile']>('balanced');
  const [formError, setFormError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const active = overview.activeProject;
  const connectedMcp = overview.mcpServers.filter((s) => s.connectionStatus === 'connected').length;
  const completedTasks = overview.tasks.filter((t) => t.status === 'completed').length;
  const recentActivity = overview.activity.slice(0, 6);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      setFormError('Project name must be at least 2 characters.');
      return;
    }
    setFormError(null);
    setCreating(true);
    try {
      await onCreateProject({
        name: name.trim(),
        description: vision.trim().slice(0, 180),
        vision: vision.trim() || `Build a ${genre} game optimized for Android and mobile browsers.`,
        engine,
        targetPlatform: 'android-mobile',
        genre,
        artDirection: 'minimal-industrial-slate',
        cameraStyle,
        performanceProfile: profile,
        multiplayerEnabled: false,
        permissionMode: overview.settings.permissionMode,
      });
      setName('');
      setVision('');
      setShowNewModal(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not create project.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-10">
      {/* Calm Hero Focus Header */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="text-xs font-mono text-[#94A3B8] flex flex-wrap items-center gap-2">
            <span>{active ? active.engine : 'No active project'}</span>
            <span className="text-[#475569]">/</span>
            <span>{active ? active.performanceProfile : 'balanced'}</span>
            <span className="text-[#475569]">/</span>
            <span>{overview.settings.permissionMode}</span>
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-[#F1F5F9] text-balance">
            {active ? active.name : 'Create your first game project'}
          </h1>
          <p className="text-sm text-[#94A3B8] leading-relaxed">
            {active
              ? active.vision || active.description
              : 'Initialize an isolated workspace backed by real files, checkpoints, and engine validation.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {active ? (
            <>
              <button
                type="button"
                onClick={() => onNavigate('workspace')}
                className="min-h-[42px] px-4 text-xs font-medium bg-[#131823] hover:bg-[#1A2130] border border-white/[0.08] text-[#F1F5F9] rounded-xl transition-colors whitespace-nowrap"
              >
                Open Workspace
              </button>
              <button
                type="button"
                onClick={() => onNavigate('connect')}
                className="min-h-[42px] px-4 text-xs font-medium text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-white/[0.04] rounded-xl flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Terminal className="w-3.5 h-3.5 text-amber-400" />
                Connect Termux
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setShowNewModal(true)}
              className="min-h-[42px] px-4 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-[#090C11] rounded-xl transition-colors flex items-center gap-2 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              New Project
            </button>
          )}
        </div>
      </section>

      {/* Open Borderless 4-Column Stat Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-6 py-6 border-y border-white/[0.06]">
        <div className="space-y-1">
          <div className="text-xs text-[#64748B]">Workspace files</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#F1F5F9]">
            {overview.workspaceStats.fileCount}
          </div>
          <div className="text-xs text-[#94A3B8] tabular-nums">
            {formatBytes(overview.workspaceStats.totalBytes)} · {overview.checkpointsCount}{' '}
            {overview.checkpointsCount === 1 ? 'checkpoint' : 'checkpoints'}
          </div>
        </div>

        <div className="space-y-1">
          <div className="text-xs text-[#64748B]">Task queue</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#F1F5F9]">
            {completedTasks} / {overview.tasks.length}
          </div>
          <div className="text-xs text-[#94A3B8]">
            {overview.readyTaskCount} ready · {overview.pendingApprovals.length} pending
          </div>
        </div>

        <div className="space-y-1">
          <div className="text-xs text-[#64748B]">MCP connections</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#F1F5F9]">
            {connectedMcp} / {overview.mcpServers.length}
          </div>
          <div className="text-xs text-[#94A3B8]">
            {overview.providers.filter((p) => p.available).length} AI providers ready
          </div>
        </div>

        <div className="space-y-1">
          <div className="text-xs text-[#64748B]">Latest QA</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#F1F5F9]">
            {overview.latestQa ? `${overview.latestQa.summary.passed} pass` : 'Not run'}
          </div>
          <div className="text-xs text-[#94A3B8]">
            {overview.latestQa
              ? `${overview.latestQa.summary.failed} fail · ${overview.latestQa.summary.blocked} blocked`
              : 'Validate workspace files'}
          </div>
        </div>
      </section>

      {overview.pendingApprovals.length > 0 && (
        <div className="bg-amber-500/10 border border-amber-500/25 rounded-2xl p-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <ShieldCheck className="w-5 h-5 text-amber-400 shrink-0" />
            <div className="text-sm text-[#F1F5F9]">
              <span className="font-semibold">{overview.pendingApprovals.length} approval request(s)</span>
              <span className="text-[#94A3B8] ml-2 hidden sm:inline">waiting for your review.</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('agents')}
            className="min-h-[36px] px-3.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-[#090C11] rounded-xl whitespace-nowrap shrink-0"
          >
            Review
          </button>
        </div>
      )}

      {/* Calm 2-Column Main Area */}
      <section className="grid grid-cols-1 lg:grid-cols-5 gap-8">
        <div className="lg:col-span-3 space-y-8">
          {/* Projects List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F1F5F9]">Projects</h2>
              <span className="text-xs font-mono text-[#64748B] tabular-nums">{overview.projects.length}</span>
            </div>
            <div className="bg-[#0E121A] border border-white/[0.06] rounded-2xl divide-y divide-white/[0.06] overflow-hidden">
              {overview.projects.map((p) => {
                const isActive = p.id === active?.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onSelectProject(p.id)}
                    className={`w-full text-left px-5 py-4 transition-colors flex items-center justify-between gap-4 ${
                      isActive ? 'bg-amber-500/[0.07]' : 'hover:bg-white/[0.02]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#F1F5F9] truncate">{p.name}</div>
                      <div className="text-xs text-[#94A3B8] mt-0.5 truncate">
                        {p.engine} · {p.genre} · {p.performanceProfile}
                      </div>
                    </div>
                    <span className={`text-xs font-medium shrink-0 ${isActive ? 'text-amber-400' : 'text-[#64748B]'}`}>
                      {isActive ? 'Active' : 'Open'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quick Actions & Compact Host Info */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-white/[0.06]">
            <div className="text-xs font-mono text-[#94A3B8]">
              {overview.env.arch} · Node {overview.env.nodeVersion} · {formatBytes(overview.env.storage.availableBytes)} free
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onQuickQa}
                disabled={!active}
                className="min-h-[36px] px-3 text-xs font-medium bg-[#131823] hover:bg-[#1A2130] border border-white/[0.06] text-[#F1F5F9] rounded-xl disabled:opacity-40 whitespace-nowrap"
              >
                Run QA
              </button>
              <button
                type="button"
                onClick={() => onNavigate('mcp')}
                className="min-h-[36px] px-3 text-xs font-medium bg-[#131823] hover:bg-[#1A2130] border border-white/[0.06] text-[#F1F5F9] rounded-xl whitespace-nowrap"
              >
                MCP Hub
              </button>
              <button
                type="button"
                onClick={() => onNavigate('quality')}
                className="min-h-[36px] px-3 text-xs font-medium text-amber-400 hover:text-amber-300 flex items-center gap-1 whitespace-nowrap"
              >
                System <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Concise Recent Activity Feed */}
        <div className="lg:col-span-2 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F1F5F9]">Recent Activity</h2>
            <span className="text-xs font-mono text-[#64748B] tabular-nums">{overview.activity.length}</span>
          </div>
          <div className="bg-[#0E121A] border border-white/[0.06] rounded-2xl p-5 divide-y divide-white/[0.06]">
            {recentActivity.length === 0 ? (
              <p className="text-xs text-[#94A3B8]">No activity recorded yet.</p>
            ) : (
              recentActivity.map((entry) => (
                <div key={entry.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#64748B] font-mono">
                    <span className="truncate">{entry.category}{entry.agentId ? ` / ${entry.agentId}` : ''}</span>
                    <span className="tabular-nums shrink-0">
                      {new Date(entry.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <p className={`text-xs mt-1 leading-relaxed ${entry.level === 'error' ? 'text-red-400' : entry.level === 'warning' ? 'text-amber-300' : 'text-[#CBD5E1]'}`}>
                    {entry.message}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* New Project Modal */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4" role="dialog" aria-modal="true" aria-labelledby="new-project-title">
          <div className="bg-[#0E121A] border border-white/[0.08] rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 id="new-project-title" className="text-lg font-semibold text-[#F1F5F9]">Create Game Project</h2>
              <button
                type="button"
                aria-label="Close new project dialog"
                onClick={() => setShowNewModal(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#94A3B8] hover:text-[#F1F5F9] rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="proj-name" className="block text-xs font-medium text-[#94A3B8] mb-1.5">Project Name</label>
                <input
                  id="proj-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Skyward Drift"
                  required
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[#090C11] border border-white/[0.08] rounded-xl text-[#F1F5F9] placeholder:text-[#64748B]"
                />
              </div>

              <div>
                <label htmlFor="proj-vision" className="block text-xs font-medium text-[#94A3B8] mb-1.5">Game Vision</label>
                <textarea
                  id="proj-vision"
                  rows={3}
                  value={vision}
                  onChange={(e) => setVision(e.target.value)}
                  placeholder="Describe genre, core loop, camera style, and mobile controls."
                  className="w-full px-3.5 py-2.5 text-sm bg-[#090C11] border border-white/[0.08] rounded-xl text-[#F1F5F9] placeholder:text-[#64748B]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="proj-engine" className="block text-xs font-medium text-[#94A3B8] mb-1.5">Engine Adapter</label>
                  <select
                    id="proj-engine"
                    value={engine}
                    onChange={(e) => setEngine(e.target.value as EngineId)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm bg-[#090C11] border border-white/[0.08] rounded-xl text-[#F1F5F9]"
                  >
                    <option value="web-canvas">Web Canvas 2D (runnable here)</option>
                    <option value="godot4">Godot 4 (files &amp; parser)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="proj-profile" className="block text-xs font-medium text-[#94A3B8] mb-1.5">Device Profile</label>
                  <select
                    id="proj-profile"
                    value={profile}
                    onChange={(e) => setProfile(e.target.value as ProjectRecord['performanceProfile'])}
                    className="w-full min-h-[44px] px-3 py-2 text-sm bg-[#090C11] border border-white/[0.08] rounded-xl text-[#F1F5F9]"
                  >
                    <option value="low-end">Low-end Android</option>
                    <option value="balanced">Balanced Mobile</option>
                    <option value="high">High</option>
                    <option value="ultra">Ultra</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="proj-genre" className="block text-xs font-medium text-[#94A3B8] mb-1.5">Genre</label>
                  <input
                    id="proj-genre"
                    type="text"
                    value={genre}
                    onChange={(e) => setGenre(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[#090C11] border border-white/[0.08] rounded-xl text-[#F1F5F9]"
                  />
                </div>

                <div>
                  <label htmlFor="proj-camera" className="block text-xs font-medium text-[#94A3B8] mb-1.5">Camera Style</label>
                  <input
                    id="proj-camera"
                    type="text"
                    value={cameraStyle}
                    onChange={(e) => setCameraStyle(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[#090C11] border border-white/[0.08] rounded-xl text-[#F1F5F9]"
                  />
                </div>
              </div>

              {formError && <p className="text-xs text-red-400">{formError}</p>}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="min-h-[42px] px-4 text-sm text-[#94A3B8] hover:text-[#F1F5F9] rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="min-h-[42px] px-5 text-sm font-semibold bg-amber-500 hover:bg-amber-400 text-[#090C11] rounded-xl disabled:opacity-50"
                >
                  {creating ? 'Creating...' : 'Create Project'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
