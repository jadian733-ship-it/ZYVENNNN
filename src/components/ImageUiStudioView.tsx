import { useEffect, useState } from 'react';
import { CheckCircle2, Download, Image as ImageIcon, Layout, Sparkles } from 'lucide-react';
import type { ProjectRecord } from '../../shared/types.ts';
import { api, type UiPaletteItem } from '../lib/api.ts';
import { downloadFile } from '../lib/download.ts';

interface Props {
  activeProject: ProjectRecord | null;
  onRefreshOverview: () => void;
}

const IMAGE_STYLES = [
  { id: 'concept-banner', label: 'Concept Banner' },
  { id: 'seamless-texture', label: 'Seamless Texture' },
  { id: 'item-icon', label: 'Item Icon' },
  { id: 'ui-frame', label: 'UI Frame' },
  { id: 'environment-sky', label: 'Sky Horizon' },
] as const;

const UI_SCREENS = [
  { id: 'hud', label: 'Combat HUD' },
  { id: 'main-menu', label: 'Main Menu' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'dialogue', label: 'Dialogue Box' },
  { id: 'shop', label: 'Merchant Shop' },
  { id: 'pause', label: 'Pause Menu' },
] as const;

export function ImageUiStudioView({ activeProject, onRefreshOverview }: Props) {
  const [tab, setTab] = useState<'ui' | 'image'>('ui');

  // UI Designer state
  const [palettes, setPalettes] = useState<UiPaletteItem[]>([]);
  const [paletteId, setPaletteId] = useState('claude-warm');
  const [screenKind, setScreenKind] = useState<string>('hud');
  const [uiBusy, setUiBusy] = useState(false);
  const [uiResult, setUiResult] = useState<{ tscnPath: string; tresPath: string; htmlPreview: string } | null>(null);

  // Image Studio state
  const [imgPrompt, setImgPrompt] = useState('Sunlit solarpunk watchtower overlooking mossy valley');
  const [imgStyle, setImgStyle] = useState<(typeof IMAGE_STYLES)[number]['id']>('concept-banner');
  const [imgBusy, setImgBusy] = useState(false);
  const [imgResult, setImgResult] = useState<{ title: string; filePath: string; svgContent: string } | null>(null);

  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void api.getUiPalettes().then((r) => setPalettes(r.palettes)).catch(() => {});
  }, []);

  const handleDesignUi = async () => {
    if (!activeProject) return;
    setUiBusy(true);
    setNotice(null);
    try {
      const res = await api.designGameUi(activeProject.id, { screenKind, paletteId, injectIntoGame: true });
      setUiResult({ tscnPath: res.tscnPath, tresPath: res.tresPath, htmlPreview: res.htmlPreview });
      setNotice(`Designed ${screenKind} UI & saved to ${res.tscnPath}${screenKind === 'hud' ? ' (wired into scenes/HUD.tscn)' : ''}.`);
      onRefreshOverview();
    } finally {
      setUiBusy(false);
    }
  };

  const handleGenerateImage = async () => {
    if (!activeProject || !imgPrompt.trim()) return;
    setImgBusy(true);
    setNotice(null);
    try {
      const res = await api.generateImageAsset(activeProject.id, { prompt: imgPrompt.trim(), style: imgStyle });
      setImgResult({ title: res.title, filePath: res.filePath, svgContent: res.svgContent });
      setNotice(`Generated ${imgStyle} artwork -> ${res.filePath}`);
      onRefreshOverview();
    } finally {
      setImgBusy(false);
    }
  };

  const dl = (relPath: string) =>
    activeProject
      ? `/api/projects/${encodeURIComponent(activeProject.id)}/3d/file?path=${encodeURIComponent(relPath)}`
      : '#';

  return (
    <div className="space-y-5 animate-fade-up">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-editorial text-2xl font-normal text-[#F2EEE6]">UI Design &amp; Image Studio</h1>
          <p className="text-sm text-[#ABA396] mt-1">
            Craft cohesive Godot 4.8 game UI themes and procedural concept art, textures, and icons — saved straight into your project.
          </p>
        </div>

        <div className="inline-flex p-1 bg-[#171614] border border-[#F2EEE6]/[0.07] rounded-2xl shrink-0">
          <button
            type="button"
            onClick={() => setTab('ui')}
            className={`min-h-[34px] px-4 rounded-xl text-xs font-medium flex items-center gap-2 ${
              tab === 'ui' ? 'bg-[#D97757] text-[#1F1E1C]' : 'text-[#ABA396] hover:text-[#F2EEE6]'
            }`}
          >
            <Layout className="w-3.5 h-3.5" />
            <span>UI Designer</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('image')}
            className={`min-h-[34px] px-4 rounded-xl text-xs font-medium flex items-center gap-2 ${
              tab === 'image' ? 'bg-[#D97757] text-[#1F1E1C]' : 'text-[#ABA396] hover:text-[#F2EEE6]'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>Image Studio</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="bg-[#6BA38A]/10 border border-[#6BA38A]/30 rounded-2xl px-4 py-3 text-xs text-[#9FD5BA] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {tab === 'ui' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 bg-[#272522] border border-[#F2EEE6]/[0.07] rounded-2xl p-5 space-y-4">
            <div className="space-y-2">
              <div className="text-xs font-medium text-[#ABA396]">Screen Layout</div>
              <div className="grid grid-cols-2 gap-2">
                {UI_SCREENS.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setScreenKind(s.id)}
                    className={`min-h-[38px] px-3 rounded-xl text-xs font-medium border transition-colors ${
                      screenKind === s.id
                        ? 'bg-[#D97757]/15 border-[#D97757]/40 text-[#E59275]'
                        : 'bg-[#1F1E1C] border-[#F2EEE6]/[0.06] text-[#ABA396] hover:text-[#F2EEE6]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-[#ABA396]">Art Direction Palette</div>
              <div className="grid grid-cols-2 gap-2">
                {palettes.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPaletteId(p.id)}
                    className={`p-2.5 rounded-xl border text-left transition-colors ${
                      paletteId === p.id
                        ? 'border-[#D97757]/50 bg-[#D97757]/10'
                        : 'border-[#F2EEE6]/[0.06] bg-[#1F1E1C]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 mb-1">
                      <span className="w-3 h-3 rounded-full" style={{ background: p.bg, border: `1px solid ${p.border}` }} />
                      <span className="w-3 h-3 rounded-full" style={{ background: p.primary }} />
                      <span className="w-3 h-3 rounded-full" style={{ background: p.accent }} />
                    </div>
                    <div className="text-[11px] font-medium text-[#F2EEE6]">{p.name}</div>
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              disabled={!activeProject || uiBusy}
              onClick={() => void handleDesignUi()}
              className="w-full min-h-[42px] rounded-xl bg-[#D97757] hover:bg-[#C46345] disabled:opacity-40 text-[#1F1E1C] text-xs font-semibold flex items-center justify-center gap-2"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{uiBusy ? 'Designing...' : 'Design & Inject into Game'}</span>
            </button>
          </div>

          <div className="lg:col-span-7 bg-[#171614] border border-[#F2EEE6]/[0.08] rounded-2xl overflow-hidden flex flex-col min-h-[360px]">
            <div className="px-4 py-2.5 border-b border-[#F2EEE6]/[0.06] flex items-center justify-between">
              <span className="text-xs text-[#ABA396]">Live Godot 4.8 + Web Preview</span>
              {uiResult && activeProject && (
                <button
                  type="button"
                  onClick={() => void downloadFile(dl(uiResult.tscnPath), uiResult.tscnPath.split('/').pop() || 'ui.tscn').catch(() => {})}
                  className="text-xs text-[#E59275] hover:underline flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download .tscn</span>
                </button>
              )}
            </div>
            {uiResult ? (
              <iframe title="Designed UI Preview" sandbox="" srcDoc={uiResult.htmlPreview} className="flex-1 w-full border-0 min-h-[320px]" />
            ) : (
              <div className="flex-1 flex items-center justify-center p-8 text-xs text-[#7D766B]">
                Choose a screen layout and palette, then click Design &amp; Inject into Game to preview it live.
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'image' && (
        <div className="space-y-4">
          <div className="bg-[#272522] border border-[#F2EEE6]/[0.07] rounded-2xl p-4 flex flex-col md:flex-row gap-3">
            <input
              type="text"
              value={imgPrompt}
              onChange={(e) => setImgPrompt(e.target.value)}
              placeholder="Describe concept art, texture, icon, or skybox..."
              className="flex-1 min-h-[40px] px-3.5 bg-[#1F1E1C] border border-[#F2EEE6]/[0.08] rounded-xl text-sm text-[#F2EEE6]"
            />
            <select
              value={imgStyle}
              onChange={(e) => setImgStyle(e.target.value as (typeof IMAGE_STYLES)[number]['id'])}
              className="min-h-[40px] px-3 bg-[#1F1E1C] border border-[#F2EEE6]/[0.08] rounded-xl text-xs text-[#F2EEE6]"
            >
              {IMAGE_STYLES.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
            <button
              type="button"
              disabled={!activeProject || imgBusy}
              onClick={() => void handleGenerateImage()}
              className="min-h-[40px] px-4 rounded-xl bg-[#D97757] hover:bg-[#C46345] disabled:opacity-40 text-[#1F1E1C] text-xs font-semibold whitespace-nowrap"
            >
              {imgBusy ? 'Generating...' : 'Generate Image'}
            </button>
          </div>

          {imgResult && (
            <div className="bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-2xl overflow-hidden animate-pop-in">
              <img
                src={`data:image/svg+xml;utf8,${encodeURIComponent(imgResult.svgContent)}`}
                alt={imgResult.title}
                className="w-full max-h-[420px] object-cover bg-[#171614]"
              />
              <div className="p-4 flex items-center justify-between gap-2">
                <div className="text-xs text-[#ABA396] font-mono truncate">{imgResult.filePath}</div>
                {activeProject && (
                  <button
                    type="button"
                    onClick={() => void downloadFile(dl(imgResult.filePath), imgResult.filePath.split('/').pop() || 'art.svg').catch(() => {})}
                    className="min-h-[34px] px-3.5 rounded-xl bg-[#D97757] hover:bg-[#C46345] text-[#1F1E1C] text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download SVG</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
