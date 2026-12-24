/**
 * GitHub Repo Sync & Auto-Update client.
 * Checks the configured GitHub repo for newer commits, changed files,
 * workflow runs, and APK releases so the app stays in sync with GitHub.
 */

export interface GitHubSyncConfig {
  repo: string; // "owner/repo"
  branch: string;
  token: string; // optional PAT for private repos / higher rate limit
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

const CONFIG_KEY = 'zyven_github_sync_config_v1';
const SYNCED_SHA_KEY = 'zyven_github_synced_sha_v1';
const LAST_STATUS_KEY = 'zyven_github_last_status_v1';

export function loadGitHubConfig(): GitHubSyncConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GitHubSyncConfig>;
      return {
        repo: String(parsed.repo ?? '').trim(),
        branch: String(parsed.branch ?? 'main').trim() || 'main',
        token: String(parsed.token ?? '').trim(),
        autoCheck: Boolean(parsed.autoCheck ?? true),
      };
    }
  } catch {
    // Ignore malformed storage
  }
  return { repo: '', branch: 'main', token: '', autoCheck: true };
}

export function saveGitHubConfig(cfg: GitHubSyncConfig): void {
  localStorage.setItem(CONFIG_KEY, JSON.stringify({
    repo: cfg.repo.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/^\/+|\/+$/g, ''),
    branch: cfg.branch.trim() || 'main',
    token: cfg.token.trim(),
    autoCheck: Boolean(cfg.autoCheck),
  }));
}

export function getSyncedSha(): string | null {
  return localStorage.getItem(SYNCED_SHA_KEY) || null;
}

export function markShaSynced(sha: string): void {
  localStorage.setItem(SYNCED_SHA_KEY, sha);
  const prev = getLastGitHubStatus();
  if (prev) {
    saveLastGitHubStatus({ ...prev, syncedSha: sha, updateAvailable: false });
  }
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

function normalizeRepo(input: string): string {
  return input
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
}

export async function checkGitHubForUpdates(cfgOverride?: GitHubSyncConfig): Promise<GitHubUpdateStatus> {
  const cfg = cfgOverride ?? loadGitHubConfig();
  const repo = normalizeRepo(cfg.repo);
  const branch = cfg.branch.trim() || 'main';
  const syncedSha = getSyncedSha();
  const actionsUrl = repo ? `https://github.com/${repo}/actions` : 'https://github.com';

  if (!/^[^/\s]+\/[^/\s]+$/.test(repo)) {
    return {
      checkedAt: new Date().toISOString(),
      repo,
      branch,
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
      error: 'Enter your repo in "owner/repo" format (e.g. yourname/zyven-studio).',
    };
  }

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
  };
  if (cfg.token.trim()) {
    headers.Authorization = `Bearer ${cfg.token.trim()}`;
  }

  try {
    const commitRes = await fetch(
      `https://api.github.com/repos/${repo}/commits/${encodeURIComponent(branch)}`,
      { headers }
    );
    if (!commitRes.ok) {
      throw new Error(
        commitRes.status === 404
          ? `Repo "${repo}" or branch "${branch}" not found (add a token if it's private).`
          : commitRes.status === 403
          ? 'GitHub API rate limit reached — add a GitHub token to continue.'
          : `GitHub API returned HTTP ${commitRes.status}.`
      );
    }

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

    // Compare against last synced SHA to list exact changed files across commits
    if (syncedSha && latestSha && syncedSha !== latestSha) {
      try {
        const cmpRes = await fetch(
          `https://api.github.com/repos/${repo}/compare/${encodeURIComponent(syncedSha)}...${encodeURIComponent(latestSha)}`,
          { headers }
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

    // Check latest release APK (optional — public/private)
    let releaseVersion: string | null = null;
    let releaseApkUrl: string | null = null;
    try {
      const relRes = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers });
      if (relRes.ok) {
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
      // No releases yet
    }

    // Check latest GitHub Actions run status
    let latestRunStatus: string | null = null;
    let latestRunConclusion: string | null = null;
    try {
      const runRes = await fetch(`https://api.github.com/repos/${repo}/actions/runs?per_page=1`, { headers });
      if (runRes.ok) {
        const runData = (await runRes.json()) as {
          workflow_runs?: Array<{ status?: string; conclusion?: string; html_url?: string }>;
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
      branch,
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
