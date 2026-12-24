import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, PackagePlus, Play, Search, ShieldCheck, Sparkles } from 'lucide-react';
import type { ProjectRecord } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { downloadFile } from '../lib/download.ts';

interface Props {
  activeProject: ProjectRecord | null;
  onProjectCreated: (projectId: string) => Promise<void>;
  onRefreshOverview: () => void;
}

interface GodotTemplate {
  id: string;
  name: string;
  genre: string;
  description: string;
  cameraStyle: string;
  palette: { bg: string; primary: string; accent: string; ink: string };
  highlights: string[];
}

interface CapabilityItem {
  id: number;
  slug: string;
  category: string;
  name: string;
  description: string;
  outputKind: string;
  godotPath: string;
  webPath: string;
}

export function AiArsenalView({ activeProject, onProjectCreated, onRefreshOverview }: Props) {
  const [subTab, setSubTab] = useState<'godot' | 'capabilities'>('godot');

  // Headless Godot 4 Generator State
  const [templates, setTemplates] = useState<GodotTemplate[]>([]);
  const [selectedTemplate, setSelectedTemplate] = useState('platformer-2d');
  const [gameName, setGameName] = useState('');
  const [gamePrompt, setGamePrompt] = useState('');
  const [perfProfile, setPerfProfile] = useState<ProjectRecord['performanceProfile']>('balanced');
  const [useAiGodot, setUseAiGodot] = useState(true);
  const [godotBusy, setGodotBusy] = useState(false);
  const [godotReport, setGodotReport] = useState<{
    projectId: string;
    name: string;
    filesCount: number;
    providerUsed: string;
    notice: string | null;
    valid: boolean;
    tscnCount: number;
    gdCount: number;
  } | null>(null);

  // 100 AI Capabilities State
  const [capabilities, setCapabilities] = useState<CapabilityItem[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [query, setQuery] = useState('');
  const [useAiCap, setUseAiCap] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [runningId, setRunningId] = useState<number | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [completedIds, setCompletedIds] = useState<Record<number, string>>({});

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api.getGodotTemplates().then((r) => setTemplates(r.templates)).catch(() => {});
    void api
      .getAiCapabilities()
      .then((r) => {
        setCapabilities(r.items);
        setCategories(r.categories);
      })
      .catch(() => {});
  }, []);

  const filteredCaps = useMemo(() => {
    const q = query.trim().toLowerCase();
    return capabilities.filter((c) => {
      if (activeCategory !== 'All' && c.category !== activeCategory) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        String(c.id) === q
      );
    });
  }, [capabilities, activeCategory, query]);

  const handleCreateGodot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (gameName.trim().length < 2) {
      setError('Enter a game name (at least 2 characters).');
      return;
    }
    setGodotBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.createHeadlessGodotProject({
        name: gameName.trim(),
        templateId: selectedTemplate,
        prompt: gamePrompt.trim() || undefined,
        performanceProfile: perfProfile,
        useAi: useAiGodot,
      });
      setGodotReport({
        projectId: res.project.id,
        name: res.project.name,
        filesCount: res.filesWritten.length,
        providerUsed: res.providerUsed,
        notice: res.notice,
        valid: res.validation.valid,
        tscnCount: res.validation.tscnCount,
        gdCount: res.validation.gdCount,
      });
      setGameName('');
      setGamePrompt('');
      await onProjectCreated(res.project.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate Godot project.');
    } finally {
      setGodotBusy(false);
    }
  };

  const handleValidateActive = async () => {
    if (!activeProject) return;
    setError(null);
    setNotice(null);
    try {
      const res = await api.validateGodotProject(activeProject.id);
      const v = res.validation;
      setNotice(
        `Headless Godot check: ${v.valid ? 'VALID' : 'ERRORS FOUND'} · ${v.checkedFiles} files (${v.tscnCount} .tscn, ${v.gdCount} .gd) · ${v.issues.length} issue(s).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Validation failed.');
    }
  };

  const handleRunCap = async (cap: CapabilityItem) => {
    if (!activeProject) {
      setError('Create or select a project first.');
      return;
    }
    setRunningId(cap.id);
    setError(null);
    setNotice(null);
    try {
      const res = await api.runAiCapability(activeProject.id, cap.id, { useAi: useAiCap });
      setCompletedIds((prev) => ({ ...prev, [cap.id]: res.filePath }));
      setNotice(
        `#${cap.id} ${cap.name} -> ${res.filePath} (${res.providerUsed})${res.notice ? ` · ${res.notice}` : ''}`
      );
      onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Capability execution failed.');
    } finally {
      setRunningId(null);
    }
  };

  const handleBatchRun = async () => {
    if (!activeProject || selectedIds.length === 0) return;
    setBatchBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.runAiCapabilitiesBatch(activeProject.id, selectedIds);
      const next: Record<number, string> = {};
      for (const r of res.results) next[r.capability.id] = r.filePath;
      setCompletedIds((prev) => ({ ...prev, ...next }));
      setNotice(`Batch-generated ${res.results.length} features into ${activeProject.name}.`);
      setSelectedIds([]);
      onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Batch generation failed.');
    } finally {
      setBatchBusy(false);
    }
  };

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 15 ? prev : [...prev, id]
    );
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-[#F1F5F9]">AI Arsenal &amp; Godot Factory</h1>
          <p className="text-sm text-[#94A3B8]">
            Generate complete Godot 4.3 projects with no Godot install required, and inject any of 100 game-making AI features.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#0E121A] border border-white/[0.06] rounded-xl self-start">
          <button
            type="button"
            onClick={() => setSubTab('godot')}
            className={`min-h-[36px] px-3.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              subTab === 'godot' ? 'bg-amber-500 text-[#090C11]' : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            Godot Factory
          </button>
          <button
            type="button"
            onClick={() => setSubTab('capabilities')}
            className={`min-h-[36px] px-3.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              subTab === 'capabilities' ? 'bg-amber-500 text-[#090C11]' : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            100 AI Features
          </button>
        </div>
      </div>

      {notice && (
        <div className="bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-4 py-3 text-xs text-emerald-300">
          {notice}
        </div>
      )}
      {error && (
        <div className="bg-red-500/10 border border-red-500/25 rounded-xl px-4 py-3 text-xs text-red-300">
          {error}
        </div>
      )}

      {subTab === 'godot' && (
        <div className="space-y-6">
          <form onSubmit={handleCreateGodot} className="bg-[#0E121A] border border-white/[0.06] rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#F1F5F9]">Create Godot 4.3 Project (Zero Local Godot Needed)</h2>
                <p className="text-xs text-[#94A3B8] mt-0.5">
                  Outputs valid project.godot, icon.svg, .tscn scenes, autoload singletons, GDScript 2.0 controllers, theme .tres, and ZIP export.
                </p>
              </div>
              {activeProject && (
                <div className="flex items-center gap-2">
                  {activeProject.engine === 'godot4' && (
                    <button
                      type="button"
                      onClick={() => void handleValidateActive()}
                      className="min-h-[36px] px-3 text-xs font-medium bg-[#131823] hover:bg-[#1A2130] border border-white/[0.08] text-[#F1F5F9] rounded-xl flex items-center gap-1.5"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                      Validate Active
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void downloadFile(
                        `/api/projects/${encodeURIComponent(activeProject.id)}/export-zip`,
                        `${activeProject.slug || activeProject.id}.zip`
                      ).catch((err) => setError(err instanceof Error ? err.message : 'Export failed.'));
                    }}
                    className="min-h-[36px] px-3 text-xs font-medium bg-[#131823] hover:bg-[#1A2130] border border-white/[0.08] text-amber-400 rounded-xl flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export Active ZIP
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {templates.map((tpl) => {
                const active = selectedTemplate === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setSelectedTemplate(tpl.id)}
                    className={`text-left p-4 rounded-xl border transition-colors space-y-1.5 ${
                      active
                        ? 'bg-amber-500/10 border-amber-500/50'
                        : 'bg-[#090C11] border-white/[0.06] hover:border-white/[0.14]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#F1F5F9]">{tpl.name}</span>
                      <span
                        className="w-3 h-3 rounded-sm shrink-0"
                        style={{ backgroundColor: tpl.palette.primary }}
                        aria-hidden="true"
                      />
                    </div>
                    <p className="text-[11px] text-[#94A3B8] leading-relaxed">{tpl.description}</p>
                    <div className="text-[11px] font-mono text-[#64748B] truncate">{tpl.genre} · {tpl.cameraStyle}</div>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={gameName}
                onChange={(e) => setGameName(e.target.value)}
                placeholder="Game title (e.g. Echo Runner)"
                aria-label="Godot game title"
                required
                className="sm:col-span-2 min-h-[44px] px-3.5 text-sm bg-[#090C11] border border-white/[0.08] rounded-xl text-[#F1F5F9] placeholder:text-[#64748B]"
              />
              <select
                value={perfProfile}
                onChange={(e) => setPerfProfile(e.target.value as ProjectRecord['performanceProfile'])}
                aria-label="Target device profile"
                className="min-h-[44px] px-3 text-xs bg-[#090C11] border border-white/[0.08] rounded-xl text-[#F1F5F9]"
              >
                <option value="low-end">Low-end Android</option>
                <option value="balanced">Balanced Mobile</option>
                <option value="high">High</option>
                <option value="ultra">Ultra</option>
              </select>
            </div>

            <textarea
              rows={2}
              value={gamePrompt}
              onChange={(e) => setGamePrompt(e.target.value)}
              placeholder="Optional vision prompt (e.g. Add double jump, grappling anchor nodes, and ambient rain particles)"
              aria-label="Godot game vision"
              className="w-full px-3.5 py-2.5 text-sm bg-[#090C11] border border-white/[0.08] rounded-xl text-[#F1F5F9] placeholder:text-[#64748B]"
            />

            <div className="flex flex-wrap items-center justify-between gap-4">
              <label className="flex items-center gap-2 text-xs text-[#94A3B8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={useAiGodot}
                  onChange={(e) => setUseAiGodot(e.target.checked)}
                  className="w-4 h-4 accent-amber-500"
                />
                <span>Use Gemini AI to generate extra custom GDScript modules when configured</span>
              </label>

              <button
                type="submit"
                disabled={godotBusy || gameName.trim().length < 2}
                className="min-h-[44px] px-5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-[#090C11] rounded-xl flex items-center gap-2 disabled:opacity-40 whitespace-nowrap"
              >
                <PackagePlus className="w-4 h-4" />
                {godotBusy ? 'Generating Godot Project...' : 'Generate Godot 4 Project'}
              </button>
            </div>
          </form>

          {godotReport && (
            <div className="bg-emerald-500/10 border border-emerald-500/25 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{godotReport.name} ready ({godotReport.filesCount} files)</span>
                </div>
                <div className="text-xs font-mono text-[#CBD5E1]">
                  {godotReport.tscnCount} .tscn scenes · {godotReport.gdCount} .gd scripts · validator: {godotReport.valid ? 'PASS' : 'WARN'} · source: {godotReport.providerUsed}
                </div>
                {godotReport.notice && <p className="text-xs text-[#94A3B8]">{godotReport.notice}</p>}
              </div>
              <button
                type="button"
                onClick={() => {
                  void downloadFile(
                    `/api/projects/${encodeURIComponent(godotReport.projectId)}/export-zip`,
                    `${godotReport.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'godot-game'}.zip`
                  ).catch((err) => setError(err instanceof Error ? err.message : 'Download failed.'));
                }}
                className="min-h-[40px] px-4 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-[#090C11] rounded-xl flex items-center gap-1.5 shrink-0 self-start sm:self-auto"
              >
                <Download className="w-3.5 h-3.5" />
                Download Godot .zip
              </button>
            </div>
          )}
        </div>
      )}

      {subTab === 'capabilities' && (
        <div className="space-y-5">
          {/* Search + Batch Action Bar */}
          <div className="bg-[#0E121A] border border-white/[0.06] rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search 100 game-making AI features (e.g. shader, dialogue, drift, save)..."
                aria-label="Search 100 AI capabilities"
                className="w-full min-h-[42px] pl-9 pr-3 text-xs bg-[#090C11] border border-white/[0.08] rounded-xl text-[#F1F5F9] placeholder:text-[#64748B]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-[#94A3B8] whitespace-nowrap cursor-pointer">
                <input
                  type="checkbox"
                  checked={useAiCap}
                  onChange={(e) => setUseAiCap(e.target.checked)}
                  className="w-4 h-4 accent-amber-500"
                />
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span>AI enhance</span>
              </label>

              {selectedIds.length > 0 && (
                <button
                  type="button"
                  disabled={batchBusy || !activeProject}
                  onClick={() => void handleBatchRun()}
                  className="min-h-[38px] px-4 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-[#090C11] rounded-xl disabled:opacity-40 whitespace-nowrap"
                >
                  {batchBusy ? 'Installing...' : `Install Selected (${selectedIds.length})`}
                </button>
              )}

              <span className="text-xs font-mono text-[#64748B] tabular-nums whitespace-nowrap">
                {filteredCaps.length} / {capabilities.length}
              </span>
            </div>
          </div>

          {/* Category Filter Bar */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {['All', ...categories].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`min-h-[34px] px-3 text-xs font-medium rounded-xl whitespace-nowrap shrink-0 transition-colors ${
                  activeCategory === cat
                    ? 'bg-amber-500 text-[#090C11]'
                    : 'bg-[#0E121A] border border-white/[0.06] text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* 100 Features Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {filteredCaps.map((cap) => {
              const checked = selectedIds.includes(cap.id);
              const targetPath = activeProject?.engine === 'godot4' ? cap.godotPath : cap.webPath;
              const donePath = completedIds[cap.id];
              return (
                <div
                  key={cap.id}
                  className={`bg-[#0E121A] border rounded-2xl p-4 flex flex-col justify-between gap-3 transition-colors ${
                    checked ? 'border-amber-500/45' : 'border-white/[0.06]'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#64748B]">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelect(cap.id)}
                          aria-label={`Select feature ${cap.name}`}
                          className="w-3.5 h-3.5 accent-amber-500"
                        />
                        <span>#{String(cap.id).padStart(3, '0')} · {cap.category}</span>
                      </label>
                      <span className="text-amber-400/90">{cap.outputKind}</span>
                    </div>
                    <div className="text-sm font-semibold text-[#F1F5F9]">{cap.name}</div>
                    <p className="text-xs text-[#94A3B8] leading-relaxed">{cap.description}</p>
                    <div className="text-[11px] font-mono text-[#64748B] truncate">{donePath || targetPath}</div>
                  </div>

                  <button
                    type="button"
                    disabled={!activeProject || runningId === cap.id}
                    onClick={() => void handleRunCap(cap)}
                    className="min-h-[36px] px-3 text-xs font-medium bg-[#131823] hover:bg-[#1A2130] border border-white/[0.08] text-[#F1F5F9] rounded-xl flex items-center justify-center gap-1.5 disabled:opacity-40 self-start"
                  >
                    {donePath ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Play className="w-3.5 h-3.5 text-amber-400" />
                    )}
                    {runningId === cap.id ? 'Generating...' : donePath ? 'Regenerate' : 'Generate Feature'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
