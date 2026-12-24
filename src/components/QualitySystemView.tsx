import { useEffect, useState } from 'react';
import { History, PackageCheck, RotateCcw, ShieldCheck } from 'lucide-react';
import type {
  BuildRecord,
  CheckpointRecord,
  EnvironmentDiagnostics,
  ProjectRecord,
  ProviderStatus,
  QaRunRecord,
  StudioSettings,
} from '../../shared/types.ts';
import { api } from '../lib/api.ts';

interface Props {
  project: ProjectRecord | null;
  providers: ProviderStatus[];
  env: EnvironmentDiagnostics;
  settings: StudioSettings;
  onUpdateSettings: (patch: Partial<StudioSettings>) => Promise<void>;
  onRefreshOverview: () => void;
  onNavigate?: (tab: string) => void;
}

function fmtBytes(n: number | null): string {
  if (n === null) return 'Unavailable';
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function QualitySystemView({ project, providers, env, settings, onUpdateSettings, onRefreshOverview, onNavigate }: Props) {
  const [tab, setTab] = useState<'qa' | 'builds' | 'checkpoints' | 'providers' | 'termux' | 'settings'>('qa');
  const [qaRuns, setQaRuns] = useState<QaRunRecord[]>([]);
  const [builds, setBuilds] = useState<BuildRecord[]>([]);
  const [checkpoints, setCheckpoints] = useState<CheckpointRecord[]>([]);
  const [chkLabel, setChkLabel] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    if (!project) return;
    try {
      const [qRes, bRes, cRes] = await Promise.all([
        api.getQaRuns(project.id),
        api.getBuilds(project.id),
        api.getCheckpoints(project.id),
      ]);
      setQaRuns(qRes.runs);
      setBuilds(bRes.builds);
      setCheckpoints(cRes.checkpoints);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load diagnostics.');
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id]);

  const handleRunQa = async () => {
    if (!project) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await api.runQa(project.id);
      setMessage(`QA finished: ${res.run.summary.passed} passed, ${res.run.summary.failed} failed, ${res.run.summary.blocked} blocked.`);
      await load();
      onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'QA failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleBuild = async (profile: string) => {
    if (!project) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await api.runBuild(project.id, profile, '0.1.0');
      setMessage(
        res.build.status === 'succeeded'
          ? `Build succeeded: ${res.build.artifactPath}`
          : `Build ${res.build.status}: ${res.build.logs}`
      );
      await load();
      onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Build request failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCheckpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!project || chkLabel.trim().length < 2) return;
    try {
      await api.createCheckpoint(project.id, chkLabel.trim(), 'Manual studio checkpoint');
      setChkLabel('');
      setMessage('Checkpoint saved.');
      await load();
      onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save checkpoint.');
    }
  };

  const handleRollback = async (checkpointId: string) => {
    if (!project) return;
    if (!window.confirm('Roll back workspace files to this checkpoint? A pre-rollback safety snapshot will be created first.')) return;
    try {
      const res = await api.rollbackCheckpoint(project.id, checkpointId);
      setMessage(`Restored ${res.restoredFiles} file(s). Safety snapshot: ${res.safetyCheckpointId}`);
      await load();
      onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rollback failed.');
    }
  };

  const latestQa = qaRuns[0] ?? null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-[#F1F5F9]">QA, Builds &amp; Environment</h1>
        <p className="text-xs text-[#94A3B8] mt-0.5">
          Honest validation statuses, real build artifacts, checkpoints, AI providers, and Termux/Android diagnostics.
        </p>
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {([
          ['qa', 'QA Validator'],
          ['builds', 'Builds'],
          ['checkpoints', 'Checkpoints'],
          ['providers', 'AI Providers'],
          ['termux', 'Termux / Device'],
          ['settings', 'Settings'],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`min-h-[38px] px-3.5 text-xs font-medium rounded-2xl whitespace-nowrap shrink-0 transition-colors ${
              tab === key
                ? 'bg-amber-500 text-[#090C11]'
                : 'bg-[#0E121A] border border-white/[0.06] text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {message && <p className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2">{message}</p>}
      {error && <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">{error}</p>}

      {tab === 'qa' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0E121A] border border-white/[0.06] rounded-2xl p-5">
            <div>
              <h2 className="text-sm font-semibold text-[#F1F5F9]">Automated Project Validation</h2>
              <p className="text-xs text-[#94A3B8] mt-0.5">
                {latestQa
                  ? `${latestQa.summary.passed} passed · ${latestQa.summary.failed} failed · ${latestQa.summary.blocked} blocked · ${latestQa.summary.notTested} not tested`
                  : 'Run QA to inspect real files, JSON/JS syntax, scenes, assets, VFX budgets, and secret boundaries.'}
              </p>
            </div>
            <button
              type="button"
              disabled={!project || busy}
              onClick={() => void handleRunQa()}
              className="min-h-[44px] px-4 text-xs font-medium bg-amber-500 hover:bg-amber-400 text-[#090C11] rounded-lg flex items-center gap-2 disabled:opacity-40"
            >
              <ShieldCheck className="w-4 h-4" />
              {busy ? 'Running...' : 'Run QA Suite'}
            </button>
          </div>

          {latestQa && (
            <div className="bg-[#0E121A] border border-white/[0.06] rounded-2xl divide-y divide-white/[0.06]">
              {latestQa.results.map((r) => (
                <div key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="text-xs font-mono text-[#94A3B8]">{r.category}{r.filePath ? ` · ${r.filePath}` : ''}</div>
                    <div className="text-sm font-medium text-[#F1F5F9]">{r.name}</div>
                    <div className="text-xs text-[#94A3B8]">{r.message}</div>
                  </div>
                  <span
                    className={`text-xs font-mono font-medium shrink-0 ${
                      r.status === 'passed'
                        ? 'text-emerald-400'
                        : r.status === 'failed'
                          ? 'text-red-400'
                          : r.status === 'blocked'
                            ? 'text-amber-400'
                            : 'text-[#94A3B8]'
                    }`}
                  >
                    {r.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'builds' && (
        <div className="space-y-4">
          <div className="bg-[#0E121A] border border-white/[0.06] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#F1F5F9]">Build &amp; Release Manager</h2>
              <p className="text-xs text-[#94A3B8] mt-0.5">
                Web Canvas projects export a real standalone HTML artifact. Android APK builds honestly report missing SDK dependencies.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!project || busy}
                onClick={() => void handleBuild('web-bundle')}
                className="min-h-[42px] px-4 text-xs font-medium bg-amber-500 hover:bg-amber-400 text-[#090C11] rounded-lg flex items-center gap-1.5 disabled:opacity-40"
              >
                <PackageCheck className="w-4 h-4" /> Build Web Bundle
              </button>
              <button
                type="button"
                disabled={!project || busy}
                onClick={() => void handleBuild('android-apk')}
                className="min-h-[42px] px-4 text-xs font-medium bg-[#131823] border border-white/[0.08] text-[#F1F5F9] rounded-lg disabled:opacity-40"
              >
                Check Android APK Export
              </button>
            </div>
          </div>

          <div className="bg-[#0E121A] border border-white/[0.06] rounded-2xl divide-y divide-white/[0.06]">
            {builds.length === 0 ? (
              <div className="p-5 text-xs text-[#94A3B8]">No build attempts recorded for this project yet.</div>
            ) : (
              builds.map((b) => (
                <div key={b.id} className="p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className={b.status === 'succeeded' ? 'text-emerald-400' : 'text-amber-400'}>
                      {b.status} · {b.profile} · v{b.version}
                    </span>
                    <span className="text-[#94A3B8]">{new Date(b.createdAt).toLocaleString()}</span>
                  </div>
                  <p className="text-xs text-[#F1F5F9] whitespace-pre-wrap">{b.logs}</p>
                  {b.artifactPath && (
                    <div className="text-xs font-mono text-emerald-300">Artifact: {b.artifactPath}</div>
                  )}
                  {b.missingDependencies.length > 0 && (
                    <div className="text-xs text-amber-300">Missing: {b.missingDependencies.join(', ')}</div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'checkpoints' && (
        <div className="space-y-4">
          <form onSubmit={handleSaveCheckpoint} className="bg-[#0E121A] border border-white/[0.06] rounded-2xl p-5 flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={chkLabel}
              onChange={(e) => setChkLabel(e.target.value)}
              placeholder="Checkpoint label (e.g. Before HUD refactor)"
              aria-label="Checkpoint label"
              className="flex-1 min-h-[44px] px-3 text-xs bg-[#090C11] border border-white/[0.08] rounded-lg text-[#F1F5F9]"
            />
            <button
              type="submit"
              disabled={!project || chkLabel.trim().length < 2}
              className="min-h-[44px] px-4 text-xs font-medium bg-amber-500 hover:bg-amber-400 text-[#090C11] rounded-lg flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              <History className="w-4 h-4" /> Save Checkpoint
            </button>
          </form>

          <div className="bg-[#0E121A] border border-white/[0.06] rounded-2xl divide-y divide-white/[0.06]">
            {checkpoints.length === 0 ? (
              <div className="p-5 text-xs text-[#94A3B8]">No checkpoints yet.</div>
            ) : (
              checkpoints.map((c) => (
                <div key={c.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-[#F1F5F9]">{c.label}</div>
                    <div className="text-xs font-mono text-[#94A3B8] mt-0.5">
                      {c.fileCount} files · by {c.createdBy} · {new Date(c.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRollback(c.id)}
                    className="min-h-[40px] px-3 text-xs bg-[#131823] border border-white/[0.08] hover:border-amber-500/50 text-[#F1F5F9] rounded-lg flex items-center gap-1.5 self-start sm:self-auto"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Rollback
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'providers' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {providers.map((p) => (
              <div key={p.id} className="bg-[#0E121A] border border-white/[0.06] rounded-2xl p-5 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className={p.available ? 'text-emerald-400' : 'text-amber-400'}>
                    {p.available ? 'ready' : 'unavailable'}
                  </span>
                  <span className="text-[#64748B]">{p.kind}</span>
                </div>
                <div className="text-sm font-semibold text-[#F1F5F9]">{p.name}</div>
                <div className="text-xs text-[#CBD5E1]">{p.statusLabel}</div>
                <div className="text-xs text-[#94A3B8] leading-relaxed">{p.notes}</div>
                <div className="text-xs font-mono text-[#64748B] pt-2 border-t border-white/[0.06]">
                  {p.usageTracking}
                </div>
                {p.lastError && <div className="text-xs text-red-400">{p.lastError}</div>}
                {p.id === 'puter' && onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('connect')}
                    className="min-h-[34px] px-3 text-xs font-medium bg-[#131823] hover:bg-[#1A2130] border border-white/[0.08] text-amber-400 rounded-xl"
                  >
                    Manage Puter sign-in
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'termux' && (
        <div className="space-y-4">
          {onNavigate && (
            <div className="bg-[#0E121A] border border-white/[0.06] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-[#F1F5F9]">Connect a Termux device</div>
                <div className="text-xs text-[#94A3B8] mt-0.5">Generate a pairing token and download the standalone Node CLI to pull, push, and run QA from Termux.</div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('connect')}
                className="min-h-[38px] px-4 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-[#090C11] rounded-xl whitespace-nowrap"
              >
                Open Termux CLI
              </button>
            </div>
          )}
          <div className="bg-[#0E121A] border border-white/[0.06] rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            <div><span className="text-[#94A3B8]">Platform</span><div className="font-mono text-[#F1F5F9] mt-0.5">{env.platform} ({env.osRelease})</div></div>
            <div><span className="text-[#94A3B8]">CPU Arch</span><div className="font-mono text-[#F1F5F9] mt-0.5">{env.arch} · {env.bitness}</div></div>
            <div><span className="text-[#94A3B8]">Termux / Android</span><div className="font-mono text-[#F1F5F9] mt-0.5">{env.isTermux ? 'Termux' : 'Standard Linux'} / {env.isAndroid ? 'Android' : 'Non-Android'}</div></div>
            <div><span className="text-[#94A3B8]">Memory (free / total)</span><div className="font-mono tabular-nums text-[#F1F5F9] mt-0.5">{fmtBytes(env.memory.freeBytes)} / {fmtBytes(env.memory.totalBytes)}</div></div>
            <div><span className="text-[#94A3B8]">Process RSS / Heap</span><div className="font-mono tabular-nums text-[#F1F5F9] mt-0.5">{fmtBytes(env.memory.processRssBytes)} / {fmtBytes(env.memory.processHeapUsedBytes)}</div></div>
            <div><span className="text-[#94A3B8]">Storage (free / total)</span><div className="font-mono tabular-nums text-[#F1F5F9] mt-0.5">{fmtBytes(env.storage.availableBytes)} / {fmtBytes(env.storage.totalBytes)}</div></div>
          </div>

          <div className="bg-[#0E121A] border border-white/[0.06] rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[#F1F5F9]">Detected Dependencies</h2>
            <div className="divide-y divide-white/[0.06]">
              {env.dependencies.map((d) => (
                <div key={d.name} className="py-2.5 flex items-center justify-between gap-4 text-xs">
                  <div>
                    <span className="text-[#F1F5F9] font-medium">{d.name}</span>
                    <span className="text-[#94A3B8] ml-2">{d.detail}</span>
                  </div>
                  <span className={`font-mono shrink-0 ${d.available ? 'text-emerald-400' : d.required ? 'text-red-400' : 'text-[#94A3B8]'}`}>
                    {d.available ? 'available' : d.required ? 'missing' : 'optional'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {env.termuxWarnings.length > 0 && (
            <div className="bg-[#0E121A] border border-amber-500/40 rounded-2xl p-5 space-y-2 text-xs text-amber-200">
              <div className="font-semibold">Environment Notes</div>
              <ul className="list-disc pl-4 space-y-1">
                {env.termuxWarnings.map((w, i) => <li key={i}>{w}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}

      {tab === 'settings' && (
        <div className="bg-[#0E121A] border border-white/[0.06] rounded-2xl p-5 space-y-5 max-w-2xl">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-[#F1F5F9]">Automatic checkpoints before edits</div>
              <div className="text-xs text-[#94A3B8]">Snapshots workspace files in SQLite before saves and agent tasks.</div>
            </div>
            <input
              type="checkbox"
              aria-label="Automatic checkpoints"
              checked={settings.autoCheckpoint}
              onChange={(e) => void onUpdateSettings({ autoCheckpoint: e.target.checked })}
              className="w-5 h-5 accent-amber-500"
            />
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-[#F1F5F9]">Low-memory mode (Termux / older Android)</div>
              <div className="text-xs text-[#94A3B8]">Restricts task concurrency and keeps bounded tool payloads.</div>
            </div>
            <input
              type="checkbox"
              aria-label="Low-memory mode"
              checked={settings.lowMemoryMode}
              onChange={(e) => void onUpdateSettings({ lowMemoryMode: e.target.checked, maxConcurrentTasks: e.target.checked ? 1 : 2 })}
              className="w-5 h-5 accent-amber-500"
            />
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-[#F1F5F9]">Allow deterministic offline fallback</div>
              <div className="text-xs text-[#94A3B8]">Use the clearly labeled local planner when GEMINI_API_KEY is unset.</div>
            </div>
            <input
              type="checkbox"
              aria-label="Provider fallback enabled"
              checked={settings.providerFallbackEnabled}
              onChange={(e) => void onUpdateSettings({ providerFallbackEnabled: e.target.checked })}
              className="w-5 h-5 accent-amber-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/[0.06]">
            <div>
              <label htmlFor="set-mode" className="block text-xs text-[#94A3B8] mb-1.5">Default Permission Mode</label>
              <select
                id="set-mode"
                value={settings.permissionMode}
                onChange={(e) => void onUpdateSettings({ permissionMode: e.target.value as StudioSettings['permissionMode'] })}
                className="w-full min-h-[42px] px-3 text-xs bg-[#090C11] border border-white/[0.08] rounded-lg text-[#F1F5F9]"
              >
                <option value="ASSISTED">ASSISTED (ask before changes)</option>
                <option value="AUTONOMOUS">AUTONOMOUS (workspace-scoped)</option>
                <option value="DIRECTOR">DIRECTOR (full coordination)</option>
              </select>
            </div>
            <div>
              <label htmlFor="set-provider" className="block text-xs text-[#94A3B8] mb-1.5">Default Task Planner</label>
              <select
                id="set-provider"
                value={settings.defaultProvider}
                onChange={(e) => void onUpdateSettings({ defaultProvider: e.target.value as StudioSettings['defaultProvider'] })}
                className="w-full min-h-[42px] px-3 text-xs bg-[#090C11] border border-white/[0.08] rounded-lg text-[#F1F5F9]"
              >
                <option value="gemini">Gemini API (server adapter)</option>
                <option value="puter">Puter.js (browser AI)</option>
                <option value="local-template">Local deterministic planner</option>
              </select>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
