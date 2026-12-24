import { useEffect, useState } from 'react';
import { PackagePlus, Smartphone, Wand2 } from 'lucide-react';
import type { AssetRecord, ProjectRecord } from '../../shared/types.ts';
import { api, type GeneratorItem } from '../lib/api.ts';

interface Props {
  project: ProjectRecord;
  onRefreshOverview: () => void;
}

const STUDIO_TABS = [
  ['systems', 'Systems'],
  ['animation', 'Animation'],
  ['vfx', 'VFX'],
  ['audio', 'Audio'],
  ['world', 'World'],
  ['npc', 'NPC'],
  ['ui', 'UI/UX'],
  ['assets', 'Assets'],
] as const;

export function StudiosView({ project, onRefreshOverview }: Props) {
  const [studio, setStudio] = useState<(typeof STUDIO_TABS)[number][0]>('systems');
  const [generators, setGenerators] = useState<GeneratorItem[]>([]);
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Mobile HUD simulator state
  const [hudOrientation, setHudOrientation] = useState<'landscape' | 'portrait'>('landscape');
  const [handedness, setHandedness] = useState<'right' | 'left'>('right');
  const [hudOpacity, setHudOpacity] = useState(0.92);
  const [showInteractPrompt, setShowInteractPrompt] = useState(true);

  // Asset import form
  const [assetPath, setAssetPath] = useState('assets/data/lore_notes.json');
  const [assetName, setAssetName] = useState('Lore Notes');
  const [assetLicense, setAssetLicense] = useState('CC0-1.0');
  const [assetSource, setAssetSource] = useState('user-import');
  const [assetContent, setAssetContent] = useState('{\n  "title": "Relay Outpost Log",\n  "entries": []\n}');

  const load = async () => {
    try {
      const [gRes, aRes] = await Promise.all([api.getGenerators(), api.getAssets(project.id)]);
      setGenerators(gRes.generators);
      setAssets(aRes.assets);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load studios.');
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  const handleGenerate = async (genId: string, options?: Record<string, unknown>) => {
    setBusyId(genId);
    setMessage(null);
    setError(null);
    try {
      const res = await api.runGenerator(project.id, genId, options);
      setMessage(`${res.summary} Saved to ${res.filePath} (by ${res.agentId}).`);
      await load();
      onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Generator failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleImportAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setError(null);
    try {
      const res = await api.importAsset(project.id, {
        path: assetPath.trim(),
        name: assetName.trim(),
        category: 'data',
        content: assetContent,
        source: assetSource.trim(),
        license: assetLicense.trim(),
        tags: ['imported', project.engine],
      });
      setMessage(`Imported and validated ${res.asset.path} (license: ${res.asset.license}).`);
      await load();
      onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Asset import failed.');
    }
  };

  const filtered = generators.filter((g) => g.studio === studio);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-[#F1F5F9]">Game Development Studios</h1>
        <p className="text-xs text-[#94A3B8] mt-0.5">
          Generates real integrated scripts and resource configs into <span className="font-mono">workspace/{project.id}/</span>. No fabricated binaries.
        </p>
      </div>

      {/* Horizontal scrollable studio tabs for mobile ergonomics */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {STUDIO_TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setStudio(key)}
            className={`min-h-[40px] px-3.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
              studio === key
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

      {studio === 'audio' && (
        <p className="text-xs text-[#94A3B8] bg-[#0E121A] border border-white/[0.06] rounded-2xl p-4">
          Audio Studio honesty notice: No local sound-synthesis model is installed in this environment. Generate the mixer bus &amp; cue sheet config below, then import licensed <span className="font-mono">.ogg/.wav/.mp3</span> files and record their source and license.
        </p>
      )}

      {studio !== 'assets' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((item) => (
            <div key={item.id} className="bg-[#0E121A] border border-white/[0.06] rounded-2xl p-5 flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <div className="text-sm font-semibold text-[#F1F5F9]">{item.name}</div>
                <p className="text-xs text-[#94A3B8] leading-relaxed">{item.description}</p>
                <p className="text-xs font-mono text-amber-400/90 pt-1">{item.outputNote}</p>
              </div>
              <button
                type="button"
                disabled={busyId === item.id}
                onClick={() =>
                  void handleGenerate(
                    item.id,
                    item.id === 'ui-adaptive-hud'
                      ? { orientation: hudOrientation, handedness, opacity: hudOpacity }
                      : undefined
                  )
                }
                className="min-h-[44px] px-4 py-2 text-xs font-medium bg-amber-500 hover:bg-amber-400 text-[#090C11] rounded-lg flex items-center justify-center gap-2 disabled:opacity-50 self-start"
              >
                <Wand2 className="w-3.5 h-3.5" />
                {busyId === item.id ? 'Generating...' : 'Generate into Workspace'}
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Interactive Mobile Adaptive UI Preview Simulator inside UI/UX studio */}
      {studio === 'ui' && (
        <div className="bg-[#0E121A] border border-white/[0.06] rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#F1F5F9]">
              <Smartphone className="w-4 h-4 text-amber-400" />
              Adaptive Mobile HUD Preview Simulator
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setHudOrientation(hudOrientation === 'landscape' ? 'portrait' : 'landscape')}
                className="min-h-[36px] px-3 bg-[#131823] border border-white/[0.08] rounded-lg text-[#F1F5F9]"
              >
                {hudOrientation === 'landscape' ? 'Landscape' : 'Portrait'}
              </button>
              <button
                type="button"
                onClick={() => setHandedness(handedness === 'right' ? 'left' : 'right')}
                className="min-h-[36px] px-3 bg-[#131823] border border-white/[0.08] rounded-lg text-[#F1F5F9]"
              >
                {handedness === 'right' ? 'Right-handed' : 'Left-handed'}
              </button>
              <button
                type="button"
                onClick={() => setShowInteractPrompt(!showInteractPrompt)}
                className="min-h-[36px] px-3 bg-[#131823] border border-white/[0.08] rounded-lg text-[#F1F5F9]"
              >
                {showInteractPrompt ? 'Target in range' : 'No target'}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs text-[#94A3B8]">
            <label htmlFor="hud-opacity">HUD opacity</label>
            <input
              id="hud-opacity"
              type="range"
              min="0.4"
              max="1"
              step="0.05"
              value={hudOpacity}
              onChange={(e) => setHudOpacity(Number(e.target.value))}
              className="accent-amber-500"
            />
            <span className="font-mono tabular-nums text-[#F1F5F9]">{Math.round(hudOpacity * 100)}%</span>
          </div>

          <div className="flex justify-center py-2">
            <div
              className={`relative bg-[#090C11] border-2 border-white/[0.08] rounded-2xl p-4 transition-all ${
                hudOrientation === 'landscape' ? 'w-full max-w-xl h-56' : 'w-64 h-96'
              }`}
              style={{ opacity: hudOpacity }}
            >
              {/* Safe-area top status */}
              <div className="flex justify-between items-center text-[11px] font-mono text-[#94A3B8]">
                <span>Relays 1/3</span>
                <span>Pause</span>
              </div>

              {/* Context-sensitive interaction prompt (only visible when target in range) */}
              {showInteractPrompt && (
                <div className="absolute bottom-14 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-lg bg-amber-500/20 border border-amber-500/60 text-[11px] text-amber-200 whitespace-nowrap">
                  Activate Relay (E)
                </div>
              )}

              {/* Touch joystick flips side based on left/right handedness */}
              <div
                className={`absolute bottom-4 w-14 h-14 rounded-full border border-[#334155] bg-[#131823]/70 flex items-center justify-center text-[10px] text-[#94A3B8] ${
                  handedness === 'right' ? 'left-4' : 'right-4'
                }`}
              >
                Move
              </div>
              <div
                className={`absolute bottom-4 w-12 h-12 rounded-full border border-amber-500/60 bg-amber-500/15 flex items-center justify-center text-[10px] text-amber-200 ${
                  handedness === 'right' ? 'right-4' : 'left-4'
                }`}
              >
                Act
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Assets Pipeline Tab */}
      {studio === 'assets' && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <form onSubmit={handleImportAsset} className="lg:col-span-2 bg-[#0E121A] border border-white/[0.06] rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[#F1F5F9] flex items-center gap-2">
              <PackagePlus className="w-4 h-4 text-amber-400" />
              Import &amp; Register Asset
            </h2>
            <input
              type="text"
              value={assetPath}
              onChange={(e) => setAssetPath(e.target.value)}
              placeholder="assets/data/file.json"
              aria-label="Asset workspace path"
              required
              className="w-full min-h-[40px] px-3 text-xs font-mono bg-[#090C11] border border-white/[0.08] rounded-lg text-[#F1F5F9]"
            />
            <input
              type="text"
              value={assetName}
              onChange={(e) => setAssetName(e.target.value)}
              placeholder="Display name"
              aria-label="Asset display name"
              required
              className="w-full min-h-[40px] px-3 text-xs bg-[#090C11] border border-white/[0.08] rounded-lg text-[#F1F5F9]"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={assetSource}
                onChange={(e) => setAssetSource(e.target.value)}
                placeholder="Source"
                aria-label="Asset source"
                className="w-full min-h-[40px] px-3 text-xs bg-[#090C11] border border-white/[0.08] rounded-lg text-[#F1F5F9]"
              />
              <input
                type="text"
                value={assetLicense}
                onChange={(e) => setAssetLicense(e.target.value)}
                placeholder="License"
                aria-label="Asset license"
                className="w-full min-h-[40px] px-3 text-xs bg-[#090C11] border border-white/[0.08] rounded-lg text-[#F1F5F9]"
              />
            </div>
            <textarea
              rows={5}
              value={assetContent}
              onChange={(e) => setAssetContent(e.target.value)}
              aria-label="Asset text or JSON payload"
              className="code-input w-full p-2.5 text-xs bg-[#090C11] border border-white/[0.08] rounded-lg text-[#F1F5F9]"
            />
            <button
              type="submit"
              className="w-full min-h-[44px] px-4 text-xs font-medium bg-amber-500 hover:bg-amber-400 text-[#090C11] rounded-lg"
            >
              Validate &amp; Register Asset
            </button>
          </form>

          <div className="lg:col-span-3 bg-[#0E121A] border border-white/[0.06] rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F1F5F9]">Registered Assets</h2>
              <span className="text-xs font-mono text-[#94A3B8] tabular-nums">{assets.length} tracked</span>
            </div>
            <div className="divide-y divide-white/[0.06]">
              {assets.length === 0 ? (
                <p className="text-xs text-[#94A3B8] py-4">No registered assets yet. Use any Studio generator or import form.</p>
              ) : (
                assets.map((a) => (
                  <div key={a.id} className="py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#F1F5F9] truncate">{a.name}</div>
                      <div className="text-xs font-mono text-[#94A3B8] truncate">
                        {a.path} · {a.category} · {a.sizeBytes} B
                      </div>
                    </div>
                    <div className="text-xs text-[#94A3B8] shrink-0 text-right">
                      <div>{a.license}</div>
                      <div className={a.validated ? 'text-emerald-400' : 'text-amber-400'}>
                        {a.validated ? 'Validated' : 'Unchecked'}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
