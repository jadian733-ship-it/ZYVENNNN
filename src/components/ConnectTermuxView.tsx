import { useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Download,
  KeyRound,
  LogIn,
  LogOut,
  Smartphone,
  Terminal,
  Trash2,
} from 'lucide-react';
import type { CliTokenRecord } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { getPuterState, signInPuter, signOutPuter, type PuterBridgeState } from '../lib/puter.ts';

interface Props {
  activeProjectId?: string | null;
  onRefreshOverview: () => void;
}

export function ConnectTermuxView({ activeProjectId, onRefreshOverview }: Props) {
  const [tokens, setTokens] = useState<CliTokenRecord[]>([]);
  const [codes, setCodes] = useState<Array<{ code: string; label: string; expiresAt: string }>>([]);
  const [freshCode, setFreshCode] = useState<{ code: string; serverUrl: string } | null>(null);
  const [label, setLabel] = useState('Android Godot 4.8 / Termux');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pluginNotice, setPluginNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [puter, setPuter] = useState<PuterBridgeState>({ sdkLoaded: false, signedIn: false, username: null });
  const [puterBusy, setPuterBusy] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:3000';

  const loadAll = async () => {
    try {
      const [tRes, cRes] = await Promise.all([api.listCliTokens(), api.listPairingCodes()]);
      setTokens(tRes.tokens);
      setCodes(cRes.codes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load paired devices.');
    }
  };

  useEffect(() => {
    void loadAll();
    const timer = window.setTimeout(() => {
      void getPuterState().then(setPuter);
    }, 150);
    return () => window.clearTimeout(timer);
  }, []);

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setError('Clipboard unavailable — please copy manually.');
    }
  };

  const handleGenerateCode = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.createPairingCode(label.trim() || 'Mobile Device');
      setFreshCode({ code: res.code, serverUrl: res.serverUrl || origin });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create pairing code.');
    } finally {
      setBusy(false);
    }
  };

  const handleInstallPlugin = async () => {
    if (!activeProjectId) return;
    setPluginNotice(null);
    try {
      const res = await api.installGodotMobilePlugin(activeProjectId);
      setPluginNotice(`Installed ${res.installed.length} Godot 4.8 Mobile Sync files into your active project!`);
      onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to install plugin.');
    }
  };

  const handleRevoke = async (id: string) => {
    await api.revokeCliToken(id);
    await loadAll();
    onRefreshOverview();
  };

  const handlePuterSignIn = async () => {
    setPuterBusy(true);
    try {
      setPuter(await signInPuter());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Puter sign-in failed.');
    } finally {
      setPuterBusy(false);
    }
  };

  const installCmd = `curl -fsSL "${freshCode?.serverUrl || origin}/api/cli/install.sh" | sh`;
  const pairCmd = `zyven pair-code ${freshCode?.serverUrl || origin} ${freshCode?.code || 'ZYV-48K'}`;

  return (
    <div className="space-y-6 animate-fade-up max-w-4xl">
      <div>
        <h1 className="font-editorial text-2xl font-normal text-[#F2EEE6]">Godot 4.8 Mobile &amp; Termux Bridge</h1>
        <p className="text-sm text-[#ABA396] mt-1">
          One short 6-character code connects both Godot 4.8 on Android and Termux CLI to ZYVEN Studio.
        </p>
      </div>

      {error && (
        <div className="bg-[#C96B6B]/10 border border-[#C96B6B]/30 rounded-2xl px-4 py-3 text-xs text-[#EBA3A3]">
          {error}
        </div>
      )}
      {pluginNotice && (
        <div className="bg-[#6BA38A]/10 border border-[#6BA38A]/30 rounded-2xl px-4 py-3 text-xs text-[#9FD5BA]">
          {pluginNotice}
        </div>
      )}

      {/* Step 1: Easy 6-Character Pairing Code */}
      <div className="bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-[#D97757]/15 text-[#E59275] flex items-center justify-center">
            <KeyRound className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-[#F2EEE6]">Step 1 · Generate Easy 6-Char Pairing Code</h2>
            <p className="text-xs text-[#ABA396]">No long tokens to type on mobile keyboards. Expires in 15 minutes.</p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Device label"
            className="flex-1 min-h-[40px] px-3.5 bg-[#1F1E1C] border border-[#F2EEE6]/[0.08] rounded-xl text-sm text-[#F2EEE6]"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleGenerateCode()}
            className="min-h-[40px] px-5 rounded-xl bg-[#D97757] hover:bg-[#C46345] disabled:opacity-40 text-[#1F1E1C] text-xs font-semibold whitespace-nowrap"
          >
            {busy ? 'Creating...' : 'Create Pairing Code'}
          </button>
        </div>

        {freshCode && (
          <div className="bg-[#171614] border border-[#D97757]/35 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-[#ABA396]">Your Mobile Code</div>
              <div className="font-mono text-2xl font-semibold tracking-[0.2em] text-[#F2EEE6] mt-0.5">
                {freshCode.code}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void copyText('code', freshCode.code)}
              className="min-h-[36px] px-3.5 rounded-xl bg-[#272522] hover:bg-[#2E2C28] text-[#F2EEE6] text-xs font-medium flex items-center gap-1.5"
            >
              {copiedKey === 'code' ? <Check className="w-3.5 h-3.5 text-[#6BA38A]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedKey === 'code' ? 'Copied' : 'Copy Code'}</span>
            </button>
          </div>
        )}

        {codes.length > 0 && !freshCode && (
          <div className="flex flex-wrap gap-2">
            {codes.map((c) => (
              <span key={c.code} className="font-mono text-xs px-2.5 py-1 rounded-lg bg-[#171614] border border-[#F2EEE6]/[0.07] text-[#E59275]">
                {c.code}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Step 2: Godot 4.8 Mobile Sync Plugin + Easy Termux side-by-side */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Godot 4.8 Android */}
        <div className="bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-2xl p-5 space-y-3.5">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#6BA38A]/15 text-[#86C5A7] flex items-center justify-center">
              <Smartphone className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#F2EEE6]">Godot 4.8 on Android</h2>
              <p className="text-xs text-[#ABA396]">Pull scenes, scripts, shaders &amp; 3D GLBs straight into Godot.</p>
            </div>
          </div>

          <ol className="text-xs text-[#ABA396] space-y-1.5 list-decimal list-inside leading-relaxed">
            <li>Download the addon ZIP below (already bundled in new AI-created projects).</li>
            <li>Extract <code className="text-[#E6A28A]">addons/zyven_sync</code> into your Godot 4.8 project folder.</li>
            <li>Enable <strong className="text-[#F2EEE6]">ZYVEN AI Sync</strong> in Project Settings → Plugins.</li>
            <li>Paste your URL + 6-char code and tap <strong className="text-[#F2EEE6]">Pair → Pull AI Files</strong>.</li>
          </ol>

          <div className="flex flex-wrap gap-2 pt-1">
            <a
              href={`/api/godot/mobile-plugin.zip${activeProjectId ? `?projectId=${encodeURIComponent(activeProjectId)}` : ''}`}
              className="min-h-[36px] px-3.5 rounded-xl bg-[#6BA38A] hover:bg-[#5B9279] text-[#171614] text-xs font-semibold flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Plugin .ZIP</span>
            </a>
            {activeProjectId && (
              <button
                type="button"
                onClick={() => void handleInstallPlugin()}
                className="min-h-[36px] px-3.5 rounded-xl bg-[#1F1E1C] hover:bg-[#2E2C28] border border-[#F2EEE6]/[0.08] text-[#F2EEE6] text-xs font-medium"
              >
                Add to Active Project
              </button>
            )}
          </div>
        </div>

        {/* Termux One-Line Setup */}
        <div className="bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-2xl p-5 space-y-3.5">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#D97757]/15 text-[#E59275] flex items-center justify-center">
              <Terminal className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#F2EEE6]">One-Line Termux Setup</h2>
              <p className="text-xs text-[#ABA396]">Zero dependencies — installs the <code className="text-[#E6A28A]">zyven</code> CLI in seconds.</p>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-[11px] text-[#ABA396]">1. Install CLI in Termux:</div>
            <div className="bg-[#171614] rounded-xl p-2.5 flex items-center justify-between gap-2 border border-[#F2EEE6]/[0.06]">
              <code className="text-[11px] text-[#9FD5BA] truncate">{installCmd}</code>
              <button type="button" onClick={() => void copyText('install', installCmd)} className="text-[#ABA396] hover:text-white shrink-0">
                {copiedKey === 'install' ? <Check className="w-3.5 h-3.5 text-[#6BA38A]" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>

            <div className="text-[11px] text-[#ABA396]">2. Pair with your short code:</div>
            <div className="bg-[#171614] rounded-xl p-2.5 flex items-center justify-between gap-2 border border-[#F2EEE6]/[0.06]">
              <code className="text-[11px] text-[#E6A28A] truncate">{pairCmd}</code>
              <button type="button" onClick={() => void copyText('pair', pairCmd)} className="text-[#ABA396] hover:text-white shrink-0">
                {copiedKey === 'pair' ? <Check className="w-3.5 h-3.5 text-[#6BA38A]" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Paired Devices & Puter.js Account */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[#F2EEE6]">Paired Devices ({tokens.length})</h2>
          {tokens.length === 0 ? (
            <p className="text-xs text-[#7D766B]">No devices paired yet. Generate a 6-char code above to link your phone.</p>
          ) : (
            <div className="space-y-2">
              {tokens.map((t) => (
                <div key={t.id} className="bg-[#1F1E1C] rounded-xl p-3 flex items-center justify-between gap-2 border border-[#F2EEE6]/[0.05]">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[#F2EEE6] truncate">{t.label}</div>
                    <div className="text-[11px] font-mono text-[#7D766B]">{t.platform || 'mobile'} · {t.prefix}</div>
                  </div>
                  <button type="button" onClick={() => void handleRevoke(t.id)} aria-label="Revoke device" className="text-[#ABA396] hover:text-[#E08A8A]">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Cloud className="w-4 h-4 text-[#D97757]" />
            <h2 className="text-sm font-semibold text-[#F2EEE6]">Puter.js Cloud AI</h2>
          </div>
          <p className="text-xs text-[#ABA396]">
            {puter.signedIn ? `Signed in as ${puter.username}.` : 'Connect your free Puter account for extra browser-side AI models.'}
          </p>
          {puter.signedIn ? (
            <button
              type="button"
              onClick={() => {
                signOutPuter();
                setPuter((p) => ({ ...p, signedIn: false, username: null }));
              }}
              className="min-h-[36px] px-3.5 rounded-xl bg-[#1F1E1C] border border-[#F2EEE6]/[0.08] text-xs text-[#F2EEE6] flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out Puter</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={puterBusy}
              onClick={() => void handlePuterSignIn()}
              className="min-h-[36px] px-3.5 rounded-xl bg-[#D97757] hover:bg-[#C46345] text-[#1F1E1C] text-xs font-semibold flex items-center gap-1.5"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>{puterBusy ? 'Connecting...' : 'Sign in with Puter'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
