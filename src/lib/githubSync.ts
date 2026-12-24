/**
 * GitHub Repo Sync & Auto-Update client.
 * - Caches status for 5 min (and missing releases for 30 min) so launch checks never burn rate limit.
 * - Supports both fine-grained PATs (`Bearer`) and classic `ghp_` PATs (auto-fallback `token`).
 * - Gives exact honest diagnostics for 401 invalid token, 403 missing PAT permission, vs true rate limit.
 */

export interface GitHubSyncConfig {
  repo: string;
  branch: string;
  token: string;
  autoCheck: boolean;
}

export interface GitHubUpdateStatus {
  checkedAt: string;
  repo: string;
  branch: string;
  latestSha: string | null;
  syncedSha: string | null;
  latestMessage: string | null;
  latestDate: string | null;
  latestAuthor: string | null;
  updateAvailable: boolean;
  changedFiles: string[];
  releaseVersion: string | null;
  releaseApkUrl: string | null;
  actionsUrl: string;
  latestRunStatus: string | null;
  latestRunConclusion: string | null;
  error: string | null;
}

export const DEFAULT_GITHUB_REPO = 'jadian733-ship-it/ZYVENNNN';

const CONFIG_KEY = 'zyven_github_sync_config_v1';
const SYNCED_SHA_KEY = 'zyven_github_synced_sha_v1';
const LAST_STATUS_KEY = 'zyven_github_last_status_v1';
const DEFAULT_BRANCH_CACHE_KEY = 'zyven_github_default_branch_v1';
const NO_RELEASE_CACHE_KEY = 'zyven_github_no_release_v1';

const STATUS_CACHE_MS = 5 * 60 * 1000;
const NO_RELEASE_CACHE_MS = 30 * 60 * 1000;

function stripInvisible(raw: string): string {
  return raw.replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '').trim();
}

export function normalizeGitHubRepo(input: string): string {
  const cleaned = stripInvisible(input)
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/^github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/(tree|blob|actions|releases|commits)\/.*$/i, '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s+/g, '');
  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length >= 2) return `${parts[0]}/${parts[1]}`;
  return cleaned;
}

export function loadGitHubConfig(): GitHubSyncConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GitHubSyncConfig>;
      return {
        repo: normalizeGitHubRepo(String(parsed.repo ?? '')) || DEFAULT_GITHUB_REPO,
        branch: stripInvisible(String(parsed.branch ?? '')),
        token: stripInvisible(String(parsed.token ?? '')),
        autoCheck: Boolean(parsed.autoCheck ?? true),
      };
    }
  } catch {
    // Ignore malformed storage
  }
  return { repo: DEFAULT_GITHUB_REPO, branch: '', token: '', autoCheck: true };
}

export function saveGitHubConfig(cfg: GitHubSyncConfig): void {
  localStorage.setItem(
    CONFIG_KEY,
    JSON.stringify({
      repo: normalizeGitHubRepo(cfg.repo),
      branch: stripInvisible(cfg.branch),
      token: stripInvisible(cfg.token),
      autoCheck: Boolean(cfg.autoCheck),
    })
  );
}

export function getSyncedSha(): string | null {
  try {
    return localStorage.getItem(SYNCED_SHA_KEY) || null;
  } catch {
    return null;
  }
}

export function markShaSynced(sha: string): void {
  localStorage.setItem(SYNCED_SHA_KEY, sha);
  const prev = getLastGitHubStatus();
  if (prev) saveLastGitHubStatus({ ...prev, syncedSha: sha, updateAvailable: false });
}

export function getLastGitHubStatus(): GitHubUpdateStatus | null {
  try {
    const raw = localStorage.getItem(LAST_STATUS_KEY);
    return raw ? (JSON.parse(raw) as GitHubUpdateStatus) : null;
  } catch {
    return null;
  }
}

function saveLastGitHubStatus(status: GitHubUpdateStatus): void {
  try {
    localStorage.setItem(LAST_STATUS_KEY, JSON.stringify(status));
  } catch {
    // Ignore quota issues
  }
}

function getCachedBranch(repo: string): string | null {
  try {
    const raw = JSON.parse(localStorage.getItem(DEFAULT_BRANCH_CACHE_KEY) || '{}') as Record<string, string>;
    return raw[repo] || null;
  } catch {
    return null;
  }
}

function setCachedBranch(repo: string, branch: string): void {
  try {
    const raw = JSON.parse(localStorage.getItem(DEFAULT_BRANCH_CACHE_KEY) || '{}') as Record<string, string>;
    raw[repo] = branch;
    localStorage.setItem(DEFAULT_BRANCH_CACHE_KEY, JSON.stringify(raw));
  } catch {
    // Ignore
  }
}

function shouldSkipReleaseCheck(repo: string): boolean {
  try {
    const raw = JSON.parse(localStorage.getItem(NO_RELEASE_CACHE_KEY) || '{}') as Record<string, number>;
    return Boolean(raw[repo] && Date.now() - raw[repo] < NO_RELEASE_CACHE_MS);
  } catch {
    return false;
  }
}

function markNoRelease(repo: string): void {
  try {
    const raw = JSON.parse(localStorage.getItem(NO_RELEASE_CACHE_KEY) || '{}') as Record<string, number>;
    raw[repo] = Date.now();
    localStorage.setItem(NO_RELEASE_CACHE_KEY, JSON.stringify(raw));
  } catch {
    // Ignore
  }
}

async function ghFetch(url: string, token: string): Promise<Response> {
  const baseHeaders: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (!token) {
    return fetch(url, { headers: baseHeaders });
  }
  const first = await fetch(url, {
    headers: { ...baseHeaders, Authorization: `Bearer ${token}` },
  });
  // Classic ghp_ tokens occasionally require "token" scheme in older proxies
  if (first.status === 401 && /^ghp_/i.test(token)) {
    return fetch(url, {
      headers: { ...baseHeaders, Authorization: `token ${token}` },
    });
  }
  return first;
}

async function explainGitHubError(res: Response, repo: string, branch: string, hasToken: boolean): Promise<string> {
  let apiMsg = '';
  try {
    const body = (await res.json()) as { message?: string };
    if (body?.message) apiMsg = body.message;
  } catch {
    // Ignore
  }
  const remaining = res.headers.get('x-ratelimit-remaining');
  const resetEpoch = Number(res.headers.get('x-ratelimit-reset') || '0');
  const minsUntilReset = resetEpoch ? Math.max(1, Math.ceil((resetEpoch * 1000 - Date.now()) / 60000)) : null;

  if (res.status === 401) {
    return hasToken
      ? 'Your GitHub token was rejected (401). Double-check it wasn’t truncated, expired, or copied with extra spaces.'
      : `GitHub requires a token to read "${repo}".`;
  }
  if (res.status === 403 || res.status === 429) {
    if (remaining === '0' || /rate limit/i.test(apiMsg)) {
      const waitTxt = minsUntilReset ? ` Resets in ~${minsUntilReset} min.` : '';
      return hasToken
        ? `GitHub rate limit reached even with your token.${waitTxt} Wait briefly before checking again.`
        : `Public GitHub rate limit reached (60/hr).${waitTxt} Paste a GitHub token to raise it to 5,000/hr.`;
    }
    if (/resource not accessible/i.test(apiMsg)) {
      return `Your PAT doesn't have permission for "${repo}". Enable Contents (Read-only) & Actions (Read-only) on the token.`;
    }
    return `GitHub denied access (HTTP ${res.status})${apiMsg ? `: ${apiMsg}` : '.'}`;
  }
  if (res.status === 404) {
    return hasToken
      ? `Couldn't find "${repo}" (branch "${branch}"). Check repo spelling or make sure your PAT has access to this repository.`
      : `Repo "${repo}" or branch "${branch}" not found (add a token if private).`;
  }
  return `GitHub API returned HTTP ${res.status}${apiMsg ? `: ${apiMsg}` : '.'}`;
}

export async function checkGitHubForUpdates(
  cfgOverride?: GitHubSyncConfig,
  opts?: { force?: boolean }
): Promise<GitHubUpdateStatus> {
  const cfg = cfgOverride ?? loadGitHubConfig();
  const repo = normalizeGitHubRepo(cfg.repo);
  let branch = stripInvisible(cfg.branch);
  const token = stripInvisible(cfg.token);
  const syncedSha = getSyncedSha();
  const actionsUrl = repo ? `https://github.com/${repo}/actions` : 'https://github.com';

  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    return {
      checkedAt: new Date().toISOString(),
      repo,
      branch: branch || 'main',
      latestSha: null,
      syncedSha,
      latestMessage: null,
      latestDate: null,
      latestAuthor: null,
      updateAvailable: false,
      changedFiles: [],
      releaseVersion: null,
      releaseApkUrl: null,
      actionsUrl,
      latestRunStatus: null,
      latestRunConclusion: null,
      error: `Couldn't parse "${cfg.repo || '(empty)'}". Try owner/repo like ${DEFAULT_GITHUB_REPO}.`,
    };
  }

  // Return cached status on automatic launch checks to preserve API quota
  if (!opts?.force) {
    const cached = getLastGitHubStatus();
    if (
      cached &&
      !cached.error &&
      cached.repo.toLowerCase() === repo.toLowerCase() &&
      Date.now() - Date.parse(cached.checkedAt) < STATUS_CACHE_MS
    ) {
      return cached;
    }
  }

  try {
    let detectedDefaultBranch = getCachedBranch(repo) || '';
    if (!branch && !detectedDefaultBranch) {
      const repoRes = await ghFetch(`https://api.github.com/repos/${repo}`, token);
      if (!repoRes.ok) {
        throw new Error(await explainGitHubError(repoRes, repo, 'main', Boolean(token)));
      }
      const repoMeta = (await repoRes.json()) as { default_branch?: string };
      detectedDefaultBranch = repoMeta.default_branch || 'main';
      setCachedBranch(repo, detectedDefaultBranch);
    }

    if (!branch) branch = detectedDefaultBranch || 'main';

    let commitRes = await ghFetch(
      `https://api.github.com/repos/${repo}/commits/${encodeURIComponent(branch)}`,
      token
    );
    if (commitRes.status === 404 && !cfg.branch.trim() && branch !== 'master') {
      branch = 'master';
      commitRes = await ghFetch(`https://api.github.com/repos/${repo}/commits/master`, token);
    }
    if (!commitRes.ok) {
      throw new Error(await explainGitHubError(commitRes, repo, branch, Boolean(token)));
    }
    setCachedBranch(repo, branch);

    const commitData = (await commitRes.json()) as {
      sha?: string;
      commit?: { message?: string; author?: { name?: string; date?: string } };
      files?: Array<{ filename?: string }>;
    };

    const latestSha = commitData.sha ?? null;
    let changedFiles: string[] = (commitData.files ?? [])
      .map((f) => f.filename ?? '')
      .filter(Boolean)
      .slice(0, 12);

    // Only call compare when synced SHA actually differs (saves 1 request)
    if (syncedSha && latestSha && syncedSha !== latestSha) {
      try {
        const cmpRes = await ghFetch(
          `https://api.github.com/repos/${repo}/compare/${encodeURIComponent(syncedSha)}...${encodeURIComponent(latestSha)}`,
          token
        );
        if (cmpRes.ok) {
          const cmpData = (await cmpRes.json()) as { files?: Array<{ filename?: string }> };
          const files = (cmpData.files ?? []).map((f) => f.filename ?? '').filter(Boolean);
          if (files.length > 0) changedFiles = files.slice(0, 16);
        }
      } catch {
        // Keep single-commit files list
      }
    }

    // Optional release APK check (cached when 404 to prevent noisy errors & wasted quota)
    let releaseVersion: string | null = null;
    let releaseApkUrl: string | null = null;
    if (!shouldSkipReleaseCheck(repo) || opts?.force) {
      try {
        const relRes = await ghFetch(`https://api.github.com/repos/${repo}/releases/latest`, token);
        if (relRes.status === 404) {
          markNoRelease(repo);
        } else if (relRes.ok) {
          const rel = (await relRes.json()) as {
            tag_name?: string;
            html_url?: string;
            assets?: Array<{ name?: string; browser_download_url?: string }>;
          };
          releaseVersion = rel.tag_name ?? null;
          const apk = (rel.assets ?? []).find((a) => /\.apk$/i.test(a.name ?? ''));
          releaseApkUrl = apk?.browser_download_url ?? rel.html_url ?? null;
        }
      } catch {
        // Optional
      }
    }

    // Latest GitHub Actions build status
    let latestRunStatus: string | null = null;
    let latestRunConclusion: string | null = null;
    try {
      const runRes = await ghFetch(`https://api.github.com/repos/${repo}/actions/runs?per_page=1`, token);
      if (runRes.ok) {
        const runData = (await runRes.json()) as {
          workflow_runs?: Array<{ status?: string; conclusion?: string }>;
        };
        const r = runData.workflow_runs?.[0];
        if (r) {
          latestRunStatus = r.status ?? null;
          latestRunConclusion = r.conclusion ?? null;
        }
      }
    } catch {
      // Optional
    }

    const status: GitHubUpdateStatus = {
      checkedAt: new Date().toISOString(),
      repo,
      branch,
      latestSha,
      syncedSha,
      latestMessage: commitData.commit?.message?.split('\n')[0] ?? null,
      latestDate: commitData.commit?.author?.date ?? null,
      latestAuthor: commitData.commit?.author?.name ?? null,
      updateAvailable: Boolean(latestSha && (!syncedSha || syncedSha !== latestSha)),
      changedFiles,
      releaseVersion,
      releaseApkUrl,
      actionsUrl,
      latestRunStatus,
      latestRunConclusion,
      error: null,
    };
    saveLastGitHubStatus(status);
    return status;
  } catch (err) {
    const failed: GitHubUpdateStatus = {
      checkedAt: new Date().toISOString(),
      repo,
      branch: branch || 'main',
      latestSha: null,
      syncedSha,
      latestMessage: null,
      latestDate: null,
      latestAuthor: null,
      updateAvailable: false,
      changedFiles: [],
      releaseVersion: null,
      releaseApkUrl: null,
      actionsUrl,
      latestRunStatus: null,
      latestRunConclusion: null,
      error: err instanceof Error ? err.message : 'Unable to reach GitHub.',
    };
    saveLastGitHubStatus(failed);
    return failed;
  }
}
