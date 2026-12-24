import { useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  GitBranch,
  KeyRound,
  LogIn,
  LogOut,
  RefreshCw,
  Server,
  Smartphone,
  Terminal,
  Trash2,
  Wifi,
} from 'lucide-react';
import type { CliTokenRecord } from '../../shared/types.ts';
import { getRemoteServerUrl, setRemoteServerUrl, shouldUseStandaloneAndroidEngine } from '../lib/androidLocalEngine.ts';
import { api } from '../lib/api.ts';
import {
  checkGitHubForUpdates,
  getLastGitHubStatus,
  loadGitHubConfig,
  markShaSynced,
  saveGitHubConfig,
  type GitHubUpdateStatus,
} from '../lib/githubSync.ts';
import {
  getPuterState,
  getSavedPuterToken,
  signInPuter,
  signInPuterWithToken,
  signOutPuter,
  type PuterBridgeState,
} from '../lib/puter.ts';

interface Props {
  activeProjectId?: string | null;
  onRefreshOverview: () => void;
  onUpdateStatus?: (available: boolean) => void;
}

export function ConnectTermuxView({ activeProjectId, onRefreshOverview, onUpdateStatus }: Props) {
  const [tokens, setTokens] = useState<CliTokenRecord[]>([]);
  const [codes, setCodes] = useState<Array<{ code: string; label: string; expiresAt: string }>>([]);
  const [freshCode, setFreshCode] = useState<{ code: string; serverUrl: string } | null>(null);
  const [label, setLabel] = useState('Android Godot 4.8 / Termux');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pluginNotice, setPluginNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Server connection switcher (essential for Android APK -> Termux / PC bridge)
  const isStandalone = shouldUseStandaloneAndroidEngine();
  const [serverInput, setServerInput] = useState(() => getRemoteServerUrl() || '');
  const [serverStatus, setServerStatus] = useState<string | null>(null);
  const [testingServer, setTestingServer] = useState(false);

  // Puter auth + backup token login
  const [puter, setPuter] = useState<PuterBridgeState>({ sdkLoaded: false, signedIn: false, username: null, authMethod: null });
  const [puterToken, setPuterToken] = useState(() => getSavedPuterToken());
  const [puterBusy, setPuterBusy] = useState(false);
  const [puterNotice, setPuterNotice] = useState<string | null>(null);

  // GitHub Auto-Update & Repo Sync
  const initialGh = loadGitHubConfig();
  const [ghRepo, setGhRepo] = useState(initialGh.repo);
  const [ghBranch, setGhBranch] = useState(initialGh.branch);
  const [ghToken, setGhToken] = useState(initialGh.token);
  const [ghAuto, setGhAuto] = useState(initialGh.autoCheck);
  const [ghBusy, setGhBusy] = useState(false);
  const [ghStatus, setGhStatus] = useState<GitHubUpdateStatus | null>(() => getLastGitHubStatus());

  const activeServerUrl =
    getRemoteServerUrl() ||
    (typeof window !== 'undefined' && window.location.protocol.startsWith('http')
      ? window.location.origin
      : 'http://127.0.0.1:3000');

  const loadAll = async () => {
    try {
      const [tRes, cRes] = await Promise.all([api.listCliTokens(), api.listPairingCodes()]);
      setTokens(Array.isArray(tRes.tokens) ? tRes.tokens : []);
      setCodes(Array.isArray(cRes.codes) ? cRes.codes : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load paired devices.');
    }
  };

  useEffect(() => {
    void loadAll();
    const timer = window.setTimeout(() => {
      void getPuterState().then(setPuter);
    }, 100);
    return () => window.clearTimeout(timer);
  }, []);

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      setError('Clipboard unavailable — please copy manually.');
    }
  };

  const handleTestServer = async () => {
    const target = serverInput.trim().replace(/\/+$/, '');
    if (!target) {
      setRemoteServerUrl('');
      setServerStatus('Switched to On-Device Offline Mode.');
      onRefreshOverview();
      return;
    }
    setTestingServer(true);
    setServerStatus(null);
    setError(null);
    try {
      const res = await fetch(`${target}/api/health`, { method: 'GET' });
      if (!res.ok) throw new Error(`Server returned HTTP ${res.status}`);
      setRemoteServerUrl(target);
      setServerStatus(`Connected to ${target}. All Termux & Godot routes now point to your server.`);
      await loadAll();
      onRefreshOverview();
    } catch (err) {
      setError(
        `Could not reach ${target}. Make sure ZYVEN is running in Termux/PC on the same Wi-Fi (and use http://127.0.0.1:3000 if Termux is on this phone).`
      );
      if (err instanceof Error) setServerStatus(`Check failed: ${err.message}`);
    } finally {
      setTestingServer(false);
    }
  };

  const handleGenerateCode = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.createPairingCode(label.trim() || 'Mobile Device');
      setFreshCode({ code: res.code, serverUrl: res.serverUrl || activeServerUrl });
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
    setError(null);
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
    setError(null);
    setPuterNotice(null);
    try {
      const next = await signInPuter();
      setPuter(next);
      setPuterNotice(`Signed in as ${next.username}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Puter popup failed — try the backup Auth Token login below.');
    } finally {
      setPuterBusy(false);
    }
  };

  const handlePuterTokenLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPuterBusy(true);
    setError(null);
    setPuterNotice(null);
    try {
      const next = await signInPuterWithToken(puterToken);
      setPuter(next);
      setPuterNotice(`Connected via backup Auth Token as ${next.username}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid Puter token.');
    } finally {
      setPuterBusy(false);
    }
  };

  const handleCheckGitHub = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cfg = { repo: ghRepo, branch: ghBranch || 'main', token: ghToken, autoCheck: ghAuto };
    saveGitHubConfig(cfg);
    setGhBusy(true);
    setError(null);
    try {
      const status = await checkGitHubForUpdates(cfg);
      setGhStatus(status);
      onUpdateStatus?.(status.updateAvailable);
    } finally {
      setGhBusy(false);
    }
  };

  const handleMarkSynced = () => {
    if (!ghStatus?.latestSha) return;
    markShaSynced(ghStatus.latestSha);
    setGhStatus((prev) => (prev ? { ...prev, syncedSha: prev.latestSha, updateAvailable: false } : prev));
    onUpdateStatus?.(false);
  };

  const installCmd = `curl -fsSL "${freshCode?.serverUrl || activeServerUrl}/api/cli/install.sh" | sh`;
  const pairCmd = `zyven pair-code ${freshCode?.serverUrl || activeServerUrl} ${freshCode?.code || 'ZYV-48K'}`;

  return (
    <div className="space-y-5 max-w-4xl">
      <div>
        <h1 className="font-editorial text-2xl font-normal text-[#F2EEE6]">Mobile, Sync &amp; Updates</h1>
        <p className="text-sm text-[#ABA396] mt-1">
          Connect Godot 4.8 &amp; Termux, sign into Puter with popup or backup token, and keep your app synced with GitHub.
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

      {/* GitHub Repo Auto-Update & Sync */}
      <div className="bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-2xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#D97757]/15 text-[#E59275] flex items-center justify-center shrink-0">
              <GitBranch className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#F2EEE6]">GitHub Repo Sync &amp; Auto-Update</h2>
              <p className="text-xs text-[#ABA396]">
                Detects file changes on your repo, checks Actions APK status, and links directly to the latest build.
              </p>
            </div>
          </div>
          {ghStatus?.updateAvailable && (
            <span className="px-2.5 py-1 rounded-full bg-[#D97757]/20 border border-[#D97757]/40 text-[#F0B099] text-[11px] font-semibold">
              Update Available
            </span>
          )}
        </div>

        <form onSubmit={(e) => void handleCheckGitHub(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <input
            type="text"
            value={ghRepo}
            onChange={(e) => setGhRepo(e.target.value)}
            placeholder="owner/repo (e.g. you/zyven)"
            className="sm:col-span-2 min-h-[40px] px-3.5 bg-[#1F1E1C] border border-[#F2EEE6]/[0.08] rounded-xl text-sm text-[#F2EEE6]"
          />
          <input
            type="text"
            value={ghBranch}
            onChange={(e) => setGhBranch(e.target.value)}
            placeholder="Branch (main)"
            className="min-h-[40px] px-3.5 bg-[#1F1E1C] border border-[#F2EEE6]/[0.08] rounded-xl text-sm text-[#F2EEE6]"
          />
          <input
            type="password"
            value={ghToken}
            onChange={(e) => setGhToken(e.target.value)}
            placeholder="Optional GitHub token (for private repos)"
            className="sm:col-span-2 min-h-[40px] px-3.5 bg-[#1F1E1C] border border-[#F2EEE6]/[0.08] rounded-xl text-sm text-[#F2EEE6]"
          />
          <button
            type="submit"
            disabled={ghBusy}
            className="min-h-[40px] px-4 rounded-xl bg-[#D97757] hover:bg-[#C46345] active:scale-[0.98] disabled:opacity-40 text-[#1F1E1C] text-xs font-semibold flex items-center justify-center gap-1.5 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${ghBusy ? 'animate-spin' : ''}`} />
            <span>{ghBusy ? 'Checking...' : 'Check & Sync Repo'}</span>
          </button>
        </form>

        <label className="inline-flex items-center gap-2 text-xs text-[#ABA396] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={ghAuto}
            onChange={(e) => {
              const checked = e.target.checked;
              setGhAuto(checked);
              saveGitHubConfig({ repo: ghRepo, branch: ghBranch || 'main', token: ghToken, autoCheck: checked });
            }}
            className="accent-[#D97757]"
          />
          <span>Auto-check GitHub for changes when app opens</span>
        </label>

        {ghStatus && (
          <div className="bg-[#171614] border border-[#F2EEE6]/[0.07] rounded-2xl p-4 space-y-2.5 text-xs">
            {ghStatus.error ? (
              <div className="text-[#EBA3A3]">{ghStatus.error}</div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-[#F2EEE6]">
                      {ghStatus.updateAvailable ? 'New repo changes found' : 'App is synced with repo'}
                    </span>
                    <span className="font-mono text-[#7D766B] ml-2">
                      {ghStatus.latestSha?.slice(0, 7)}
                    </span>
                  </div>
                  {ghStatus.latestRunStatus && (
                    <span className="text-[11px] text-[#ABA396]">
                      APK Build: <strong className="text-[#F2EEE6]">{ghStatus.latestRunConclusion || ghStatus.latestRunStatus}</strong>
                    </span>
                  )}
                </div>
                {ghStatus.latestMessage && (
                  <p className="text-[#ABA396]">{ghStatus.latestMessage}</p>
                )}
                {ghStatus.changedFiles.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {ghStatus.changedFiles.slice(0, 8).map((fp) => (
                      <span key={fp} className="font-mono text-[10px] px-2 py-0.5 rounded-md bg-[#272522] text-[#E6A28A] border border-[#F2EEE6]/[0.06]">
                        {fp}
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  {ghStatus.releaseApkUrl && (
                    <a
                      href={ghStatus.releaseApkUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="min-h-[34px] px-3.5 rounded-xl bg-[#6BA38A] hover:bg-[#5B9279] text-[#171614] text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download Latest APK {ghStatus.releaseVersion ? `(${ghStatus.releaseVersion})` : ''}</span>
                    </a>
                  )}
                  <a
                    href={ghStatus.actionsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="min-h-[34px] px-3.5 rounded-xl bg-[#272522] hover:bg-[#2E2C28] border border-[#F2EEE6]/[0.08] text-[#F2EEE6] text-xs font-medium flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open Actions Builds</span>
                  </a>
                  {ghStatus.updateAvailable && ghStatus.latestSha && (
                    <button
                      type="button"
                      onClick={handleMarkSynced}
                      className="min-h-[34px] px-3.5 rounded-xl bg-[#1F1E1C] hover:bg-[#2E2C28] border border-[#F2EEE6]/[0.08] text-[#9FD5BA] text-xs font-medium"
                    >
                      Mark Synced
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Android APK -> Termux / PC Server URL Switcher */}
      <div className="bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-2xl p-5 space-y-3.5">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-[#6BA38A]/15 text-[#86C5A7] flex items-center justify-center shrink-0">
            <Server className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-[#F2EEE6]">
              Termux / Local Server Bridge {isStandalone ? '(Standalone App Mode)' : ''}
            </h2>
            <p className="text-xs text-[#ABA396]">
              Leave blank to run 100% offline on-device, or enter your Termux URL (<code className="text-[#E6A28A]">http://127.0.0.1:3000</code>) to sync live.
            </p>
          </div>
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="url"
            value={serverInput}
            onChange={(e) => setServerInput(e.target.value)}
            placeholder="http://127.0.0.1:3000 (leave blank for offline mode)"
            className="flex-1 min-h-[40px] px-3.5 bg-[#1F1E1C] border border-[#F2EEE6]/[0.08] rounded-xl text-sm text-[#F2EEE6]"
          />
          <button
            type="button"
            disabled={testingServer}
            onClick={() => void handleTestServer()}
            className="min-h-[40px] px-4 rounded-xl bg-[#6BA38A] hover:bg-[#5B9279] active:scale-[0.98] text-[#171614] text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition"
          >
            <Wifi className="w-3.5 h-3.5" />
            <span>{testingServer ? 'Testing...' : serverInput.trim() ? 'Test & Connect' : 'Use Offline Mode'}</span>
          </button>
        </div>
        {serverStatus && (
          <div className="text-xs text-[#9FD5BA] bg-[#6BA38A]/10 border border-[#6BA38A]/25 rounded-xl px-3 py-2">
            {serverStatus}
          </div>
        )}
      </div>

      {/* Step 1: Easy 6-Character Pairing Code */}
      <div className="bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-[#D97757]/15 text-[#E59275] flex items-center justify-center">
            <KeyRound className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-[#F2EEE6]">Generate 6-Char Mobile Pairing Code</h2>
            <p className="text-xs text-[#ABA396]">Connects both Godot 4.8 on Android and Termux CLI cleanly. Expires in 15 minutes.</p>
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
            className="min-h-[40px] px-5 rounded-xl bg-[#D97757] hover:bg-[#C46345] active:scale-[0.98] disabled:opacity-40 text-[#1F1E1C] text-xs font-semibold whitespace-nowrap transition"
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
              className="min-h-[36px] px-3.5 rounded-xl bg-[#272522] hover:bg-[#2E2C28] active:scale-[0.98] text-[#F2EEE6] text-xs font-medium flex items-center gap-1.5"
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

      {/* Godot 4.8 Mobile Sync Plugin + Termux One-Line Setup */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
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
            <li>Download the addon ZIP below.</li>
            <li>Extract <code className="text-[#E6A28A]">addons/zyven_sync</code> into your Godot 4.8 project folder.</li>
            <li>Enable <strong className="text-[#F2EEE6]">ZYVEN AI Sync</strong> in Project Settings → Plugins.</li>
            <li>Paste your Termux URL + 6-char code and tap <strong className="text-[#F2EEE6]">Pair</strong>.</li>
          </ol>

          <div className="flex flex-wrap gap-2 pt-1">
            <a
              href={`/api/godot/mobile-plugin.zip${activeProjectId ? `?projectId=${encodeURIComponent(activeProjectId)}` : ''}`}
              className="min-h-[36px] px-3.5 rounded-xl bg-[#6BA38A] hover:bg-[#5B9279] active:scale-[0.98] text-[#171614] text-xs font-semibold flex items-center gap-1.5 transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Plugin .ZIP</span>
            </a>
            {activeProjectId && (
              <button
                type="button"
                onClick={() => void handleInstallPlugin()}
                className="min-h-[36px] px-3.5 rounded-xl bg-[#1F1E1C] hover:bg-[#2E2C28] active:scale-[0.98] border border-[#F2EEE6]/[0.08] text-[#F2EEE6] text-xs font-medium transition"
              >
                Add to Active Project
              </button>
            )}
          </div>
        </div>

        <div className="bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-2xl p-5 space-y-3.5">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#D97757]/15 text-[#E59275] flex items-center justify-center">
              <Terminal className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#F2EEE6]">One-Line Termux Setup</h2>
              <p className="text-xs text-[#ABA396]">Installs the zero-dependency <code className="text-[#E6A28A]">zyven</code> CLI in Termux.</p>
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

      {/* Paired Devices & Puter.js (Popup + Backup Token Login) */}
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

        <div className="bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-2xl p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cloud className="w-4 h-4 text-[#D97757]" />
              <h2 className="text-sm font-semibold text-[#F2EEE6]">Puter.js Cloud AI</h2>
            </div>
            {puter.signedIn && (
              <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#6BA38A]/15 text-[#9FD5BA]">
                {puter.authMethod === 'token' ? 'Token' : 'Connected'}
              </span>
            )}
          </div>

          <p className="text-xs text-[#ABA396]">
            {puter.signedIn
              ? `Signed in as ${puter.username}.`
              : 'Use popup sign-in, or paste a backup Puter Auth Token if popups are blocked on Android.'}
          </p>

          {puterNotice && (
            <div className="text-xs text-[#9FD5BA] bg-[#6BA38A]/10 border border-[#6BA38A]/25 rounded-xl px-3 py-2">
              {puterNotice}
            </div>
          )}

          {puter.signedIn ? (
            <button
              type="button"
              onClick={() => {
                signOutPuter();
                setPuterToken('');
                setPuterNotice(null);
                setPuter((p) => ({ ...p, signedIn: false, username: null, authMethod: null }));
              }}
              className="min-h-[36px] px-3.5 rounded-xl bg-[#1F1E1C] hover:bg-[#2E2C28] active:scale-[0.98] border border-[#F2EEE6]/[0.08] text-xs text-[#F2EEE6] flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out / Clear Token</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={puterBusy}
              onClick={() => void handlePuterSignIn()}
              className="min-h-[36px] px-3.5 rounded-xl bg-[#D97757] hover:bg-[#C46345] active:scale-[0.98] text-[#1F1E1C] text-xs font-semibold flex items-center gap-1.5 transition"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>{puterBusy ? 'Connecting...' : 'Sign in with Puter Popup'}</span>
            </button>
          )}

          {/* Backup Auth Token Login */}
          <form onSubmit={(e) => void handlePuterTokenLogin(e)} className="pt-2 border-t border-[#F2EEE6]/[0.06] space-y-2">
            <label className="block text-[11px] font-medium text-[#ABA396]">Backup Login · Puter Auth Token</label>
            <div className="flex gap-2">
              <input
                type="password"
                value={puterToken}
                onChange={(e) => setPuterToken(e.target.value)}
                placeholder="Paste Puter auth token..."
                className="flex-1 min-h-[38px] px-3 bg-[#1F1E1C] border border-[#F2EEE6]/[0.08] rounded-xl text-xs text-[#F2EEE6]"
              />
              <button
                type="submit"
                disabled={puterBusy || puterToken.trim().length < 12}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#2E2C28] hover:bg-[#3A3732] active:scale-[0.98] disabled:opacity-40 text-[#F2EEE6] text-xs font-medium whitespace-nowrap transition"
              >
                Use Token
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
