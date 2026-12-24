import { useEffect, useRef, useState } from 'react';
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
import { downloadFile } from '../lib/download.ts';
import {
  DEFAULT_GITHUB_REPO,
  checkGitHubForUpdates,
  getLastGitHubStatus,
  loadGitHubConfig,
  markShaSynced,
  normalizeGitHubRepo,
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

type SyncTab = 'updates' | 'connect' | 'puter';

export function ConnectTermuxView({ activeProjectId, onRefreshOverview, onUpdateStatus }: Props) {
  const [activeTab, setActiveTab] = useState<SyncTab>('updates');
  const [tokens, setTokens] = useState<CliTokenRecord[]>([]);
  const [codes, setCodes] = useState<Array<{ code: string; label: string; expiresAt: string }>>([]);
  const [freshCode, setFreshCode] = useState<{ code: string; serverUrl: string } | null>(null);
  const [label, setLabel] = useState('Android Godot 4.8 / Termux');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [pluginNotice, setPluginNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isStandalone = shouldUseStandaloneAndroidEngine();
  const [serverInput, setServerInput] = useState(() => getRemoteServerUrl() || '');
  const [serverStatus, setServerStatus] = useState<string | null>(null);
  const [testingServer, setTestingServer] = useState(false);

  // Puter backup token login (live DOM ref avoids Android paste lag)
  const [puter, setPuter] = useState<PuterBridgeState>({ sdkLoaded: false, signedIn: false, username: null, authMethod: null });
  const [puterToken, setPuterToken] = useState(() => getSavedPuterToken());
  const tokenInputRef = useRef<HTMLInputElement | null>(null);
  const [puterBusy, setPuterBusy] = useState(false);
  const [puterNotice, setPuterNotice] = useState<string | null>(null);

  // GitHub Updater (live DOM ref for PAT avoids Android paste lag)
  const initialGh = loadGitHubConfig();
  const [ghRepo, setGhRepo] = useState(initialGh.repo || DEFAULT_GITHUB_REPO);
  const [ghBranch, setGhBranch] = useState(initialGh.branch || '');
  const [ghToken, setGhToken] = useState(initialGh.token);
  const ghTokenRef = useRef<HTMLInputElement | null>(null);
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
    } catch {
      // Keep UI usable offline
    }
  };

  useEffect(() => {
    void loadAll();
    const timer = window.setTimeout(() => {
      void getPuterState().then(setPuter);
    }, 80);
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

  const handleTestServer = async (overrideUrl?: string) => {
    const target = (overrideUrl ?? serverInput).trim().replace(/\/+$/, '');
    if (overrideUrl !== undefined) setServerInput(target);
    if (!target) {
      setRemoteServerUrl('');
      setServerStatus('Using On-Device Offline Mode.');
      setError(null);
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
      setServerStatus(`Connected to ${target}. Termux & Godot routes are now synced.`);
      await loadAll();
      onRefreshOverview();
    } catch (err) {
      setError(
        `Could not reach ${target}. Make sure ZYVEN is running in Termux/PC (same Wi-Fi, or http://127.0.0.1:3000 on this phone).`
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

  const handleDownloadPluginZip = async () => {
    setDownloadingZip(true);
    setError(null);
    setPluginNotice(null);
    try {
      const url = `/api/godot/mobile-plugin.zip${activeProjectId ? `?projectId=${encodeURIComponent(activeProjectId)}` : ''}`;
      const saved = await downloadFile(url, 'zyven_sync_godot_4_8_mobile.zip');
      setPluginNotice(
        isStandalone
          ? `Saved ${saved} via Android Files/Share (Documents/ZYVEN/). Extract addons/zyven_sync into your Godot 4.8 project.`
          : `Downloaded ${saved}. Extract addons/zyven_sync into your Godot 4.8 project folder.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not download plugin ZIP.');
    } finally {
      setDownloadingZip(false);
    }
  };

  const handleCopyPluginScript = async () => {
    setError(null);
    setPluginNotice(null);
    try {
      const url = `/api/godot/plugin-script${activeProjectId ? `?projectId=${encodeURIComponent(activeProjectId)}` : ''}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const script = await res.text();
      await navigator.clipboard.writeText(script);
      setCopiedKey('gdscript');
      setPluginNotice('Copied zyven_sync.gd to clipboard — paste it straight into addons/zyven_sync/zyven_sync.gd inside Godot 4.8!');
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not copy plugin script.');
    }
  };

  const handleInstallPlugin = async () => {
    if (!activeProjectId) return;
    setPluginNotice(null);
    setError(null);
    try {
      const res = await api.installGodotMobilePlugin(activeProjectId);
      setPluginNotice(`Added ${res.installed.length} Godot 4.8 Mobile Sync files into your active project.`);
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
      setError(err instanceof Error ? err.message : 'Puter popup failed — paste a backup Auth Token below.');
    } finally {
      setPuterBusy(false);
    }
  };

  const syncTokenValue = (val: string) => {
    setPuterToken(val);
    if (error && /token/i.test(error)) setError(null);
  };

  const handlePuterTokenLogin = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const raw = (tokenInputRef.current?.value ?? puterToken).replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '').trim();
    if (raw.length < 12) {
      setError('Paste your full Puter Auth Token (at least 12 characters).');
      return;
    }
    setPuterToken(raw);
    setPuterBusy(true);
    setError(null);
    setPuterNotice(null);
    try {
      const next = await signInPuterWithToken(raw);
      setPuter(next);
      setPuterNotice(`Connected via Auth Token as ${next.username}. Online AI chat is active.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid Puter token.');
    } finally {
      setPuterBusy(false);
    }
  };

  const handleCheckGitHub = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanedRepo = normalizeGitHubRepo(ghRepo) || DEFAULT_GITHUB_REPO;
    const liveToken = (ghTokenRef.current?.value ?? ghToken).replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '').trim();
    setGhRepo(cleanedRepo);
    setGhToken(liveToken);
    const cfg = { repo: cleanedRepo, branch: ghBranch.trim(), token: liveToken, autoCheck: ghAuto };
    saveGitHubConfig(cfg);
    setGhBusy(true);
    setError(null);
    try {
      const status = await checkGitHubForUpdates(cfg, { force: true });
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

  const pairBaseUrl = freshCode?.serverUrl || activeServerUrl;
  const activeCode = freshCode?.code || codes[0]?.code || 'ZYV-48K';
  const oneLineTermuxCmd = `curl -fsSL "${pairBaseUrl}/api/cli/install.sh" | sh && zyven pair-code "${pairBaseUrl}" ${activeCode}`;

  const tabs: Array<{ id: SyncTab; label: string; badge?: boolean; ok?: boolean }> = [
    { id: 'updates', label: 'Updates', badge: Boolean(ghStatus?.updateAvailable) },
    { id: 'connect', label: 'Termux & Godot' },
    { id: 'puter', label: 'Puter AI', ok: puter.signedIn },
  ];

  return (
    <div className="space-y-4 max-w-3xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-editorial text-2xl font-normal text-[#F2EEE6]">Connect &amp; Sync</h1>
          <p className="text-xs text-[#ABA396] mt-0.5">
            GitHub updates, one-paste Termux &amp; Godot 4.8 sync, and online Puter AI.
          </p>
        </div>

        <div className="inline-flex p-1 bg-[#171614] border border-[#F2EEE6]/[0.08] rounded-2xl shrink-0 self-start sm:self-auto">
          {tabs.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setActiveTab(t.id);
                  setError(null);
                }}
                className={`min-h-[34px] px-3.5 rounded-xl text-xs font-medium flex items-center gap-1.5 transition-all whitespace-nowrap ${
                  active ? 'bg-[#D97757] text-[#1F1E1C] shadow-sm' : 'text-[#ABA396] hover:text-[#F2EEE6]'
                }`}
              >
                <span>{t.label}</span>
                {t.badge && !active && <span className="w-2 h-2 rounded-full bg-[#D97757]" />}
                {t.ok && !active && <span className="w-2 h-2 rounded-full bg-[#6BA38A]" />}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="bg-[#C96B6B]/10 border border-[#C96B6B]/30 rounded-2xl px-4 py-3 text-xs text-[#EBA3A3] animate-fade-up">
          {error}
        </div>
      )}
      {pluginNotice && (
        <div className="bg-[#6BA38A]/10 border border-[#6BA38A]/30 rounded-2xl px-4 py-3 text-xs text-[#9FD5BA] animate-fade-up">
          {pluginNotice}
        </div>
      )}

      {/* TAB 1: GITHUB UPDATES */}
      {activeTab === 'updates' && (
        <div className="bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-2xl p-5 space-y-4 animate-fade-up">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#D97757]/15 text-[#E59275] flex items-center justify-center shrink-0">
                <GitBranch className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-[#F2EEE6]">GitHub Repo Updater</h2>
                <p className="text-xs text-[#ABA396]">
                  Cached automatically to avoid rate limits · supports classic &amp; fine-grained PATs.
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
              onInput={(e) => setGhRepo((e.target as HTMLInputElement).value)}
              placeholder={DEFAULT_GITHUB_REPO}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className="sm:col-span-2 min-h-[42px] px-3.5 bg-[#1F1E1C] border border-[#F2EEE6]/[0.08] rounded-xl text-sm text-[#F2EEE6]"
            />
            <input
              type="text"
              value={ghBranch}
              onChange={(e) => setGhBranch(e.target.value)}
              placeholder="Branch (auto)"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className="min-h-[42px] px-3.5 bg-[#1F1E1C] border border-[#F2EEE6]/[0.08] rounded-xl text-sm text-[#F2EEE6]"
            />
            <input
              ref={ghTokenRef}
              type="password"
              value={ghToken}
              onChange={(e) => setGhToken(e.target.value)}
              onInput={(e) => setGhToken((e.target as HTMLInputElement).value)}
              onPaste={() => {
                window.setTimeout(() => {
                  if (ghTokenRef.current) setGhToken(ghTokenRef.current.value);
                }, 15);
              }}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="GitHub PAT (ghp_... or github_pat_...)"
              className="sm:col-span-2 min-h-[42px] px-3.5 bg-[#1F1E1C] border border-[#F2EEE6]/[0.08] rounded-xl text-sm text-[#F2EEE6]"
            />
            <button
              type="submit"
              disabled={ghBusy}
              className="min-h-[42px] px-4 rounded-xl bg-[#D97757] hover:bg-[#C46345] active:scale-[0.98] disabled:opacity-40 text-[#1F1E1C] text-xs font-semibold flex items-center justify-center gap-1.5 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${ghBusy ? 'animate-spin' : ''}`} />
              <span>{ghBusy ? 'Checking...' : 'Check Updates'}</span>
            </button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8D867A]">
            <label className="inline-flex items-center gap-2 text-xs text-[#ABA396] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={ghAuto}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setGhAuto(checked);
                  saveGitHubConfig({ repo: ghRepo, branch: ghBranch, token: ghToken, autoCheck: checked });
                }}
                className="accent-[#D97757]"
              />
              <span>Auto-check on launch (cached 5 min)</span>
            </label>
            <span>Fine-grained PAT needs Contents + Actions (Read-only)</span>
          </div>

          {ghStatus && (
            <div className="bg-[#171614] border border-[#F2EEE6]/[0.07] rounded-2xl p-4 space-y-2.5 text-xs">
              {ghStatus.error ? (
                <div className="text-[#EBA3A3] leading-relaxed">{ghStatus.error}</div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-[#F2EEE6]">
                        {ghStatus.updateAvailable ? 'New changes detected' : 'Synced with latest commit'}
                      </span>
                      <span className="font-mono text-[#7D766B] ml-2">
                        {ghStatus.repo}@{ghStatus.branch} · {ghStatus.latestSha?.slice(0, 7)}
                      </span>
                    </div>
                    {ghStatus.latestRunStatus && (
                      <span className="text-[11px] text-[#ABA396]">
                        APK Build: <strong className="text-[#F2EEE6]">{ghStatus.latestRunConclusion || ghStatus.latestRunStatus}</strong>
                      </span>
                    )}
                  </div>
                  {ghStatus.latestMessage && <p className="text-[#ABA396]">{ghStatus.latestMessage}</p>}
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
                        <span>Get APK {ghStatus.releaseVersion ? `(${ghStatus.releaseVersion})` : ''}</span>
                      </a>
                    )}
                    <a
                      href={ghStatus.actionsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="min-h-[34px] px-3.5 rounded-xl bg-[#272522] hover:bg-[#2E2C28] border border-[#F2EEE6]/[0.08] text-[#F2EEE6] text-xs font-medium flex items-center gap-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open GitHub Builds</span>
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
      )}

      {/* TAB 2: TERMUX & GODOT */}
      {activeTab === 'connect' && (
        <div className="space-y-4 animate-fade-up">
          {/* Godot 4.8 Mobile Plugin */}
          <div className="bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#6BA38A]/15 text-[#86C5A7] flex items-center justify-center shrink-0">
                <Smartphone className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-[#F2EEE6]">Godot 4.8 Mobile Addon</h2>
                <p className="text-xs text-[#ABA396]">
                  Download the ZIP (saves via Android Files/Share) or copy <code className="text-[#E6A28A]">zyven_sync.gd</code> directly.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={downloadingZip}
                onClick={() => void handleDownloadPluginZip()}
                className="min-h-[38px] px-4 rounded-xl bg-[#6BA38A] hover:bg-[#5B9279] active:scale-[0.98] disabled:opacity-50 text-[#171614] text-xs font-semibold flex items-center gap-1.5 transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{downloadingZip ? 'Saving...' : 'Download Plugin .ZIP'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyPluginScript()}
                className="min-h-[38px] px-4 rounded-xl bg-[#1F1E1C] hover:bg-[#2E2C28] active:scale-[0.98] border border-[#F2EEE6]/[0.08] text-[#F2EEE6] text-xs font-medium flex items-center gap-1.5 transition"
              >
                {copiedKey === 'gdscript' ? <Check className="w-3.5 h-3.5 text-[#6BA38A]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'gdscript' ? 'Copied Script' : 'Copy zyven_sync.gd'}</span>
              </button>
              {activeProjectId && (
                <button
                  type="button"
                  onClick={() => void handleInstallPlugin()}
                  className="min-h-[38px] px-4 rounded-xl bg-[#1F1E1C] hover:bg-[#2E2C28] active:scale-[0.98] border border-[#F2EEE6]/[0.08] text-[#E59275] text-xs font-medium transition"
                >
                  Add to Active Project
                </button>
              )}
            </div>
          </div>

          {/* 1-Paste Termux Setup */}
          <div className="bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-[#E59275]" />
                <h2 className="text-sm font-semibold text-[#F2EEE6]">One-Paste Termux Setup</h2>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGenerateCode()}
                className="min-h-[32px] px-3 rounded-xl bg-[#D97757] hover:bg-[#C46345] active:scale-[0.98] disabled:opacity-40 text-[#1F1E1C] text-xs font-semibold flex items-center gap-1.5"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{busy ? 'Creating...' : freshCode ? `New Code (${freshCode.code})` : 'Generate 6-Char Code'}</span>
              </button>
            </div>
            <p className="text-xs text-[#ABA396]">
              Installs the zero-dependency <code className="text-[#E6A28A]">zyven</code> CLI AND pairs your phone in a single Termux command:
            </p>
            <div className="bg-[#171614] rounded-xl p-3 flex items-center justify-between gap-2 border border-[#F2EEE6]/[0.08]">
              <code className="text-[11px] text-[#9FD5BA] whitespace-nowrap overflow-x-auto leading-relaxed min-w-0 flex-1 py-0.5">{oneLineTermuxCmd}</code>
              <button
                type="button"
                onClick={() => void copyText('combo', oneLineTermuxCmd)}
                className="min-h-[32px] px-3 rounded-lg bg-[#272522] hover:bg-[#2E2C28] text-xs text-[#F2EEE6] flex items-center gap-1 shrink-0"
              >
                {copiedKey === 'combo' ? <Check className="w-3.5 h-3.5 text-[#6BA38A]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'combo' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="text-[11px] text-[#8D867A]">
              Tip: inside Termux run <code className="text-[#E6A28A]">pkg install nodejs-lts</code> once before pasting if Node isn’t installed yet.
            </div>
          </div>

          {/* Server Bridge + Quick Presets */}
          <div className="bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Server className="w-4 h-4 text-[#86C5A7]" />
                <h2 className="text-sm font-semibold text-[#F2EEE6]">
                  Termux / PC Server URL {isStandalone ? '(App Mode)' : ''}
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleTestServer('http://127.0.0.1:3000')}
                  className="px-2.5 py-1 rounded-lg bg-[#1F1E1C] hover:bg-[#2E2C28] border border-[#F2EEE6]/[0.08] text-[10px] text-[#9FD5BA]"
                >
                  This Phone (:3000)
                </button>
                <button
                  type="button"
                  onClick={() => void handleTestServer('')}
                  className="px-2.5 py-1 rounded-lg bg-[#1F1E1C] hover:bg-[#2E2C28] border border-[#F2EEE6]/[0.08] text-[10px] text-[#ABA396]"
                >
                  Offline Mode
                </button>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={serverInput}
                onChange={(e) => setServerInput(e.target.value)}
                placeholder="http://127.0.0.1:3000 or http://192.168.1.x:3000"
                className="flex-1 min-h-[40px] px-3 bg-[#1F1E1C] border border-[#F2EEE6]/[0.08] rounded-xl text-xs text-[#F2EEE6]"
              />
              <button
                type="button"
                disabled={testingServer}
                onClick={() => void handleTestServer()}
                className="min-h-[40px] px-4 rounded-xl bg-[#6BA38A] hover:bg-[#5B9279] active:scale-[0.98] text-[#171614] text-xs font-semibold flex items-center justify-center gap-1.5 transition shrink-0"
              >
                <Wifi className="w-3.5 h-3.5" />
                <span>{testingServer ? 'Testing...' : serverInput.trim() ? 'Test & Connect' : 'Use Offline'}</span>
              </button>
            </div>
            {serverStatus && (
              <div className="text-[11px] text-[#9FD5BA] bg-[#6BA38A]/10 border border-[#6BA38A]/25 rounded-xl px-3 py-2">
                {serverStatus}
              </div>
            )}
            {tokens.length > 0 && (
              <div className="pt-2 border-t border-[#F2EEE6]/[0.06] space-y-1.5">
                <div className="text-[11px] text-[#7D766B]">Paired Devices ({tokens.length})</div>
                {tokens.map((t) => (
                  <div key={t.id} className="bg-[#1F1E1C] rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0 text-xs text-[#F2EEE6] truncate">
                      {t.label} <span className="font-mono text-[#7D766B] ml-1">{t.prefix}</span>
                    </div>
                    <button type="button" onClick={() => void handleRevoke(t.id)} aria-label="Revoke device" className="text-[#ABA396] hover:text-[#E08A8A]">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Optional device label"
              className="w-full min-h-[36px] px-3 bg-[#1F1E1C] border border-[#F2EEE6]/[0.06] rounded-xl text-[11px] text-[#ABA396]"
            />
          </div>
        </div>
      )}

      {/* TAB 3: PUTER AI */}
      {activeTab === 'puter' && (
        <div className="bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-2xl p-5 space-y-4 animate-fade-up">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#D97757]/15 text-[#E59275] flex items-center justify-center shrink-0">
                <Cloud className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-[#F2EEE6]">Puter.js Cloud AI</h2>
                <p className="text-xs text-[#ABA396]">
                  {puter.signedIn
                    ? `Signed in as ${puter.username}. Live chat with 20-message memory is active.`
                    : 'Sign in with a popup, or paste your backup Puter Auth Token below.'}
                </p>
              </div>
            </div>
            {puter.signedIn && (
              <span className="text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-full bg-[#6BA38A]/15 text-[#9FD5BA] font-semibold">
                {puter.authMethod === 'token' ? 'Token Active' : 'Connected'}
              </span>
            )}
          </div>

          {puterNotice && (
            <div className="text-xs text-[#9FD5BA] bg-[#6BA38A]/10 border border-[#6BA38A]/25 rounded-xl px-3.5 py-2.5">
              {puterNotice}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {puter.signedIn ? (
              <button
                type="button"
                onClick={() => {
                  signOutPuter();
                  setPuterToken('');
                  if (tokenInputRef.current) tokenInputRef.current.value = '';
                  setPuterNotice(null);
                  setPuter((p) => ({ ...p, signedIn: false, username: null, authMethod: null }));
                }}
                className="min-h-[38px] px-4 rounded-xl bg-[#1F1E1C] hover:bg-[#2E2C28] active:scale-[0.98] border border-[#F2EEE6]/[0.08] text-xs text-[#F2EEE6] flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign out / Clear Token</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={puterBusy}
                onClick={() => void handlePuterSignIn()}
                className="min-h-[38px] px-4 rounded-xl bg-[#D97757] hover:bg-[#C46345] active:scale-[0.98] text-[#1F1E1C] text-xs font-semibold flex items-center gap-1.5 transition"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{puterBusy ? 'Connecting...' : 'Sign in with Popup'}</span>
              </button>
            )}
          </div>

          <form onSubmit={(e) => void handlePuterTokenLogin(e)} className="pt-3 border-t border-[#F2EEE6]/[0.06] space-y-2.5">
            <label htmlFor="puter-backup-token" className="block text-xs font-medium text-[#EAE4D9]">
              Backup Auth Token Login
            </label>
            <p className="text-[11px] text-[#8D867A]">
              Paste once and tap <strong className="text-[#F2EEE6]">Use Token</strong> — works even when popups are blocked on Android.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                ref={tokenInputRef}
                id="puter-backup-token"
                type="password"
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={puterToken}
                onChange={(e) => syncTokenValue(e.target.value)}
                onInput={(e) => syncTokenValue((e.target as HTMLInputElement).value)}
                onPaste={() => {
                  window.setTimeout(() => {
                    if (tokenInputRef.current) syncTokenValue(tokenInputRef.current.value);
                  }, 15);
                }}
                placeholder="Paste Puter auth token..."
                className="flex-1 min-h-[42px] px-3.5 bg-[#1F1E1C] border border-[#F2EEE6]/[0.08] rounded-xl text-sm text-[#F2EEE6]"
              />
              <button
                type="submit"
                disabled={puterBusy}
                className="min-h-[42px] px-5 rounded-xl bg-[#D97757] hover:bg-[#C46345] active:scale-[0.98] disabled:opacity-50 text-[#1F1E1C] text-xs font-semibold whitespace-nowrap transition"
              >
                {puterBusy ? 'Verifying...' : 'Use Token'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
