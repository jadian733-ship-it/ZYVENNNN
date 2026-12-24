import { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  Box,
  Cable,
  Cpu,
  FolderKanban,
  Gauge,
  Image as ImageIcon,
  Layers,
  Menu,
  MessageSquarePlus,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { EngineId, PermissionMode, ProjectRecord, StudioSettings } from '../shared/types.ts';
import { AgentsView } from './components/AgentsView.tsx';
import { AiArsenalView } from './components/AiArsenalView.tsx';
import { ChatHomeView } from './components/ChatHomeView.tsx';
import { ConnectTermuxView } from './components/ConnectTermuxView.tsx';
import { ControlCenterView } from './components/ControlCenterView.tsx';
import { ImageUiStudioView } from './components/ImageUiStudioView.tsx';
import { McpHubView } from './components/McpHubView.tsx';
import { MegaSkillsView } from './components/MegaSkillsView.tsx';
import { Model3dStudioView } from './components/Model3dStudioView.tsx';
import { QualitySystemView } from './components/QualitySystemView.tsx';
import { StudiosView } from './components/StudiosView.tsx';
import { ViewErrorBoundary } from './components/ViewErrorBoundary.tsx';
import { WorkspaceView } from './components/WorkspaceView.tsx';
import { api, type ChatMessageItem, type ChatThreadItem, type OverviewPayload } from './lib/api.ts';
import { checkGitHubForUpdates, loadGitHubConfig } from './lib/githubSync.ts';

type NavKey =
  | 'chat'
  | 'mega'
  | 'studio3d'
  | 'imagestudio'
  | 'arsenal'
  | 'connect'
  | 'workspace'
  | 'agents'
  | 'studios'
  | 'mcp'
  | 'overview'
  | 'quality';

const TOOL_NAV: Array<{ key: NavKey; label: string; shortLabel: string; icon: typeof Gauge }> = [
  { key: 'chat', label: 'Chat Studio', shortLabel: 'Chat', icon: Sparkles },
  { key: 'mega', label: '120K & Learn .gf', shortLabel: 'Skills', icon: Cpu },
  { key: 'studio3d', label: '3D & 100 Assets', shortLabel: '3D', icon: Box },
  { key: 'imagestudio', label: 'UI & Image Studio', shortLabel: 'Design', icon: ImageIcon },
  { key: 'arsenal', label: 'Godot & 100 AI', shortLabel: 'Godot', icon: Layers },
  { key: 'connect', label: 'Godot 4.8 & Termux', shortLabel: 'Mobile', icon: Smartphone },
  { key: 'workspace', label: 'Workspace Files', shortLabel: 'Files', icon: FolderKanban },
  { key: 'agents', label: 'Agents & Tasks', shortLabel: 'Agents', icon: Bot },
  { key: 'mcp', label: 'MCP Hub', shortLabel: 'MCP', icon: Cable },
  { key: 'overview', label: 'Project Overview', shortLabel: 'Home', icon: Gauge },
  { key: 'studios', label: 'Classic Studios', shortLabel: 'Tools', icon: Layers },
  { key: 'quality', label: 'QA & System', shortLabel: 'QA', icon: ShieldCheck },
];

const MOBILE_TABS: NavKey[] = ['chat', 'studio3d', 'imagestudio', 'mega', 'connect'];

export default function App() {
  const [nav, setNav] = useState<NavKey>('chat');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showNewModal, setShowNewModal] = useState(false);

  // Chat sessions state
  const [threads, setThreads] = useState<ChatThreadItem[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>([]);
  const [updateAvailable, setUpdateAvailable] = useState(false);

  const loadOverview = useCallback(async (projectId?: string) => {
    try {
      const data = await api.getOverview(projectId);
      setOverview(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach ZYVEN server.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadThreads = useCallback(async () => {
    try {
      const res = await api.getChatThreads();
      setThreads(Array.isArray(res.threads) ? res.threads : []);
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    void loadOverview();
    void loadThreads();
    const cfg = loadGitHubConfig();
    if (cfg.autoCheck && cfg.repo) {
      void checkGitHubForUpdates(cfg).then((s) => setUpdateAvailable(s.updateAvailable));
    }
  }, [loadOverview, loadThreads]);

  const handleNewChat = () => {
    setActiveThreadId(null);
    setChatMessages([]);
    setNav('chat');
    setMobileMenuOpen(false);
  };

  const handleOpenThread = async (t: ChatThreadItem) => {
    setActiveThreadId(t.id);
    setNav('chat');
    setMobileMenuOpen(false);
    try {
      const res = await api.getChatThreadMessages(t.id);
      setChatMessages(res.messages);
      if (t.projectId) void loadOverview(t.projectId);
    } catch {
      setChatMessages([]);
    }
  };

  const handleDeleteThread = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    await api.deleteChatThread(id);
    setThreads((prev) => prev.filter((t) => t.id !== id));
    if (activeThreadId === id) {
      setActiveThreadId(null);
      setChatMessages([]);
    }
  };

  const handleSelectProject = async (projectId: string) => {
    await api.updateSettings({ activeProjectId: projectId });
    await loadOverview(projectId);
  };

  const handleCreateProject = async (payload: {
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
  }) => {
    const res = await api.createProject(payload);
    await loadOverview(res.project.id);
  };

  const handleUpdateSettings = async (patch: Partial<StudioSettings>) => {
    await api.updateSettings(patch);
    await loadOverview(overview?.activeProject?.id);
  };

  const handleQuickQa = async () => {
    if (!overview?.activeProject) return;
    await api.runQa(overview.activeProject.id);
    await loadOverview(overview.activeProject.id);
    setNav('quality');
  };

  const activeNavLabel = TOOL_NAV.find((n) => n.key === nav)?.label ?? 'Chat Studio';
  const activeProject = overview?.activeProject ?? null;

  const sidebarContent = (isMobile = false) => (
    <div className="flex flex-col h-full">
      {/* Brand Header */}
      <div className="h-14 px-4 flex items-center justify-between border-b border-[#F2EEE6]/[0.06] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-6 h-6 rounded-lg bg-[#D97757] text-[#1F1E1C] flex items-center justify-center font-editorial font-semibold text-sm shrink-0">
            Z
          </div>
          {(!sidebarCollapsed || isMobile) && (
            <span className="font-editorial text-[17px] text-[#F2EEE6] tracking-tight truncate">ZYVEN</span>
          )}
        </div>
        {isMobile ? (
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileMenuOpen(false)}
            className="w-9 h-9 flex items-center justify-center text-[#ABA396]"
          >
            <X className="w-5 h-5" />
          </button>
        ) : (
          <button
            type="button"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-[#7D766B] hover:text-[#F2EEE6] hover:bg-[#F2EEE6]/[0.05]"
          >
            {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        )}
      </div>

      {/* New Chat Button */}
      <div className="p-3 shrink-0">
        <button
          type="button"
          onClick={handleNewChat}
          className={`w-full min-h-[38px] rounded-xl bg-[#D97757] hover:bg-[#C46345] text-[#1F1E1C] text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
            sidebarCollapsed && !isMobile ? 'px-0' : 'px-3'
          }`}
        >
          <MessageSquarePlus className="w-4 h-4 shrink-0" />
          {(!sidebarCollapsed || isMobile) && <span>New Chat</span>}
        </button>
      </div>

      {/* Scrollable Organized Sections */}
      <div className="flex-1 overflow-y-auto px-2.5 pb-4 space-y-5">
        {/* Studio Tools */}
        <div className="space-y-0.5">
          {(!sidebarCollapsed || isMobile) && (
            <div className="px-2.5 pb-1 text-[10px] uppercase tracking-wider text-[#7D766B] font-medium">
              Studio Tools
            </div>
          )}
          {TOOL_NAV.map((item) => {
            const Icon = item.icon;
            const active = nav === item.key;
            return (
              <button
                key={item.key}
                type="button"
                title={item.label}
                onClick={() => {
                  setNav(item.key);
                  setMobileMenuOpen(false);
                }}
                className={`w-full min-h-[36px] px-2.5 rounded-xl text-[13px] flex items-center gap-2.5 transition-all duration-150 active:scale-[0.98] whitespace-nowrap ${
                  active
                    ? 'bg-[#2E2C28] text-[#F2EEE6] font-medium'
                    : 'text-[#ABA396] hover:text-[#F2EEE6] hover:bg-[#F2EEE6]/[0.04]'
                } ${sidebarCollapsed && !isMobile ? 'justify-center px-0' : ''}`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#D97757]' : ''}`} />
                {(!sidebarCollapsed || isMobile) && <span className="truncate flex-1 text-left">{item.label}</span>}
                {item.key === 'connect' && updateAvailable && (
                  <span className="w-2 h-2 rounded-full bg-[#D97757] shrink-0" title="GitHub update available" />
                )}
              </button>
            );
          })}
        </div>

        {/* Recent Chats */}
        {(!sidebarCollapsed || isMobile) && threads.length > 0 && (
          <div className="space-y-0.5">
            <div className="px-2.5 pb-1 text-[10px] uppercase tracking-wider text-[#7D766B] font-medium">
              Recent Chats
            </div>
            {threads.slice(0, 12).map((t) => {
              const active = nav === 'chat' && activeThreadId === t.id;
              return (
                <div
                  key={t.id}
                  onClick={() => void handleOpenThread(t)}
                  className={`group w-full min-h-[34px] px-2.5 rounded-xl text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                    active ? 'bg-[#272522] text-[#F2EEE6]' : 'text-[#ABA396] hover:text-[#F2EEE6] hover:bg-[#F2EEE6]/[0.04]'
                  }`}
                >
                  <span className="truncate">{t.title}</span>
                  <button
                    type="button"
                    aria-label="Delete chat"
                    onClick={(e) => void handleDeleteThread(t.id, e)}
                    className="opacity-0 group-hover:opacity-100 text-[#7D766B] hover:text-[#E08A8A] shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Active Project Footer */}
      {(!sidebarCollapsed || isMobile) && activeProject && (
        <div className="p-3.5 border-t border-[#F2EEE6]/[0.06] text-xs space-y-0.5 shrink-0">
          <div className="text-[10px] uppercase tracking-wider text-[#7D766B]">Active project</div>
          <div className="font-medium text-[#F2EEE6] truncate">{activeProject.name}</div>
          <div className="font-mono text-[11px] text-[#ABA396] truncate">{activeProject.engine}</div>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#1F1E1C] text-[#F2EEE6] flex">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col shrink-0 bg-[#171614] border-r border-[#F2EEE6]/[0.06] sticky top-0 h-screen transition-[width] duration-200 ${
          sidebarCollapsed ? 'w-[68px]' : 'w-[258px]'
        }`}
      >
        {sidebarContent(false)}
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Minimal Top Bar */}
        <header className="sticky top-0 z-30 h-[52px] bg-[#1F1E1C]/90 backdrop-blur-md border-b border-[#F2EEE6]/[0.06] px-4 lg:px-7 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden min-h-[38px] min-w-[38px] -ml-1.5 flex items-center justify-center text-[#ABA396] hover:text-[#F2EEE6] rounded-xl"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-medium text-[#F2EEE6] truncate">{activeNavLabel}</span>
            {activeProject && (
              <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#272522] border border-[#F2EEE6]/[0.07] text-[11px] text-[#ABA396] truncate max-w-[200px]">
                {activeProject.name}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={handleNewChat}
            className="min-h-[34px] px-3 rounded-xl bg-[#272522] hover:bg-[#2E2C28] border border-[#F2EEE6]/[0.08] text-xs font-medium text-[#F2EEE6] whitespace-nowrap transition-colors"
          >
            New Chat
          </button>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 px-4 py-5 lg:px-8 lg:py-6 pb-24 lg:pb-10 max-w-[1220px] w-full mx-auto">
          {loading && !overview && (
            <div className="max-w-[680px] mx-auto py-16 space-y-4">
              <div className="h-10 w-64 mx-auto bg-[#272522] rounded-2xl animate-pulse" />
              <div className="h-28 bg-[#272522] rounded-3xl animate-pulse" />
            </div>
          )}

          {error && (
            <div className="bg-[#C96B6B]/10 border border-[#C96B6B]/30 rounded-2xl p-4 text-sm text-[#EBA3A3] space-y-2 mb-4">
              <div className="font-semibold">Server communication error</div>
              <p className="text-xs">{error}</p>
            </div>
          )}

          <ViewErrorBoundary viewKey={nav} onResetToChat={() => setNav('chat')}>
            <div key={nav} className="view-enter">
              {overview && nav === 'chat' && (
                <ChatHomeView
                  threadId={activeThreadId}
                  messages={chatMessages}
                  activeProject={activeProject}
                  onThreadUpdated={(tid, pid, nextMsgs) => {
                    setActiveThreadId(tid);
                    setChatMessages(nextMsgs);
                    void loadThreads();
                    if (pid) void loadOverview(pid);
                    else void loadOverview();
                  }}
                  onOpenView={(v) => setNav(v as NavKey)}
                />
              )}

              {overview && nav === 'mega' && (
                <MegaSkillsView activeProject={activeProject} onRefreshOverview={() => void loadOverview(activeProject?.id)} />
              )}

              {overview && nav === 'studio3d' && (
                <Model3dStudioView activeProject={activeProject} onRefreshOverview={() => void loadOverview(activeProject?.id)} />
              )}

              {overview && nav === 'imagestudio' && (
                <ImageUiStudioView activeProject={activeProject} onRefreshOverview={() => void loadOverview(activeProject?.id)} />
              )}

              {overview && nav === 'arsenal' && (
                <AiArsenalView
                  activeProject={activeProject}
                  onProjectCreated={async (id) => {
                    await loadOverview(id);
                  }}
                  onRefreshOverview={() => void loadOverview(activeProject?.id)}
                />
              )}

              {overview && nav === 'connect' && (
                <ConnectTermuxView
                  activeProjectId={activeProject?.id}
                  onRefreshOverview={() => void loadOverview(activeProject?.id)}
                  onUpdateStatus={setUpdateAvailable}
                />
              )}

              {overview && nav === 'overview' && (
                <ControlCenterView
                  overview={overview}
                  onSelectProject={(id) => void handleSelectProject(id)}
                  onCreateProject={handleCreateProject}
                  onNavigate={(t) => setNav(t as NavKey)}
                  onQuickQa={handleQuickQa}
                  showNewModal={showNewModal}
                  setShowNewModal={setShowNewModal}
                />
              )}

              {overview && (nav === 'workspace' || nav === 'agents' || nav === 'studios') && !activeProject && (
                <div className="max-w-md mx-auto my-12 bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-2xl p-6 text-center space-y-4">
                  <div className="w-10 h-10 rounded-2xl bg-[#D97757]/15 text-[#E59275] flex items-center justify-center mx-auto">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="font-editorial text-xl text-[#F2EEE6]">No active project yet</h2>
                    <p className="text-xs text-[#ABA396] mt-1">
                      Send one message in Chat Studio and ZYVEN will automatically create a Godot 4.8 project for you.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setNav('chat')}
                    className="min-h-[40px] px-5 rounded-xl bg-[#D97757] hover:bg-[#C46345] active:scale-[0.98] text-[#1F1E1C] text-xs font-semibold transition"
                  >
                    Open Chat Studio
                  </button>
                </div>
              )}

              {overview && nav === 'workspace' && activeProject && (
                <WorkspaceView project={activeProject} onRefreshOverview={() => void loadOverview(activeProject.id)} />
              )}

              {overview && nav === 'agents' && activeProject && (
                <AgentsView
                  project={activeProject}
                  settings={overview.settings}
                  pendingApprovals={overview.pendingApprovals}
                  onChangeMode={(mode) => handleUpdateSettings({ permissionMode: mode })}
                  onRefreshOverview={() => void loadOverview(activeProject.id)}
                />
              )}

              {overview && nav === 'studios' && activeProject && (
                <StudiosView project={activeProject} onRefreshOverview={() => void loadOverview(activeProject.id)} />
              )}

              {overview && nav === 'mcp' && (
                <McpHubView activeProject={activeProject} onRefreshOverview={() => void loadOverview(activeProject?.id)} />
              )}

              {overview && nav === 'quality' && (
                <QualitySystemView
                  project={activeProject}
                  providers={overview.providers}
                  env={overview.env}
                  settings={overview.settings}
                  onUpdateSettings={handleUpdateSettings}
                  onRefreshOverview={() => void loadOverview(activeProject?.id)}
                  onNavigate={(target) => setNav(target as NavKey)}
                />
              )}
            </div>
          </ViewErrorBoundary>
        </main>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div className="w-[272px] bg-[#171614] border-r border-[#F2EEE6]/[0.08] h-full">
            {sidebarContent(true)}
          </div>
          <button
            type="button"
            aria-label="Dismiss menu backdrop"
            onClick={() => setMobileMenuOpen(false)}
            className="flex-1 bg-black/60"
          />
        </div>
      )}

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Quick mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-14 pb-safe bg-[#171614]/95 backdrop-blur-md border-t border-[#F2EEE6]/[0.06] grid grid-cols-5 items-center"
      >
        {MOBILE_TABS.map((key) => {
          const item = TOOL_NAV.find((n) => n.key === key)!;
          const Icon = item.icon;
          const active = nav === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setNav(item.key)}
              className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                active ? 'text-[#D97757]' : 'text-[#ABA396]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
