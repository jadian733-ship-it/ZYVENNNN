/**
 * Browser-side Puter.js adapter with backup Auth Token login.
 * Works both via standard Puter popup sign-in AND via a pasted Puter auth token
 * (ideal inside Android WebView / iframes where popup login is blocked).
 */

const PUTER_TOKEN_KEY = 'zyven_puter_auth_token_v1';
const PUTER_USER_KEY = 'zyven_puter_user_v1';

interface PuterUser {
  username?: string;
  email?: string;
}

interface PuterChatResponse {
  message?: { content?: string | Array<{ text?: string }> };
  text?: string;
  toString?: () => string;
}

interface PuterGlobal {
  setAuthToken?: (token: string) => void;
  auth?: {
    isSignedIn?: () => boolean;
    signIn?: () => Promise<unknown>;
    signOut?: () => void;
    getUser?: () => Promise<PuterUser>;
    setToken?: (token: string) => void;
  };
  ai?: {
    chat?: (prompt: string, options?: { model?: string; stream?: boolean }) => Promise<PuterChatResponse | string>;
    txt2img?: (prompt: string) => Promise<HTMLImageElement | { src?: string } | string>;
  };
}

function getPuter(): PuterGlobal | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { puter?: PuterGlobal };
  return w.puter ?? null;
}

function applyTokenToSdk(token: string): void {
  const puter = getPuter();
  if (!puter || !token) return;
  try {
    puter.setAuthToken?.(token);
  } catch {
    // Ignore SDK signature differences
  }
  try {
    puter.auth?.setToken?.(token);
  } catch {
    // Ignore
  }
  // Standard Puter.js localStorage token key fallback
  try {
    localStorage.setItem('puter.auth.token', token);
  } catch {
    // Ignore
  }
}

export interface PuterBridgeState {
  sdkLoaded: boolean;
  signedIn: boolean;
  username: string | null;
  authMethod?: 'popup' | 'token' | null;
}

export function getSavedPuterToken(): string {
  try {
    return localStorage.getItem(PUTER_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export async function getPuterState(): Promise<PuterBridgeState> {
  const puter = getPuter();
  const savedToken = getSavedPuterToken();
  const savedUser = typeof window !== 'undefined' ? localStorage.getItem(PUTER_USER_KEY) : null;

  if (savedToken) {
    applyTokenToSdk(savedToken);
  }

  if (!puter?.auth || !puter?.ai) {
    if (savedToken) {
      return {
        sdkLoaded: false,
        signedIn: true,
        username: savedUser || 'Puter Token User',
        authMethod: 'token',
      };
    }
    return { sdkLoaded: false, signedIn: false, username: null, authMethod: null };
  }

  const signedIn = Boolean(puter.auth.isSignedIn?.());
  if (signedIn) {
    try {
      const user = await puter.auth.getUser?.();
      const label = user?.username ?? user?.email ?? savedUser ?? 'Puter User';
      return {
        sdkLoaded: true,
        signedIn: true,
        username: label,
        authMethod: savedToken ? 'token' : 'popup',
      };
    } catch {
      return {
        sdkLoaded: true,
        signedIn: true,
        username: savedUser || 'Puter User',
        authMethod: savedToken ? 'token' : 'popup',
      };
    }
  }

  if (savedToken) {
    return {
      sdkLoaded: true,
      signedIn: true,
      username: savedUser || 'Puter Token User',
      authMethod: 'token',
    };
  }

  return { sdkLoaded: true, signedIn: false, username: null, authMethod: null };
}

export async function signInPuter(): Promise<PuterBridgeState> {
  const puter = getPuter();
  if (!puter?.auth?.signIn) {
    throw new Error('Puter.js SDK popup is unavailable here. Use the backup Auth Token login below.');
  }
  await puter.auth.signIn();
  return getPuterState();
}

export async function signInPuterWithToken(rawToken: string): Promise<PuterBridgeState> {
  const token = rawToken.trim();
  if (token.length < 12) {
    throw new Error('Please paste a valid Puter auth token (at least 12 characters).');
  }

  // Verify token directly against Puter whoami endpoint when reachable
  let verifiedName = 'Puter Token User';
  try {
    const resp = await fetch('https://api.puter.com/whoami', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (resp.status === 401 || resp.status === 403) {
      throw new Error('Puter rejected that auth token (401/403). Generate a fresh token and try again.');
    }
    if (resp.ok) {
      const data = (await resp.json()) as { username?: string; email?: string };
      verifiedName = data.username ?? data.email ?? verifiedName;
    }
  } catch (err) {
    if (err instanceof Error && /rejected that auth token/i.test(err.message)) {
      throw err;
    }
    // Network/CORS blocked — still store token locally for SDK use
  }

  localStorage.setItem(PUTER_TOKEN_KEY, token);
  localStorage.setItem(PUTER_USER_KEY, verifiedName);
  applyTokenToSdk(token);
  return getPuterState();
}

export function signOutPuter(): void {
  const puter = getPuter();
  puter?.auth?.signOut?.();
  try {
    localStorage.removeItem(PUTER_TOKEN_KEY);
    localStorage.removeItem(PUTER_USER_KEY);
    localStorage.removeItem('puter.auth.token');
  } catch {
    // Ignore
  }
}

export async function puterChat(prompt: string, model?: string): Promise<string> {
  const savedToken = getSavedPuterToken();
  if (savedToken) applyTokenToSdk(savedToken);

  const puter = getPuter();
  if (!puter?.ai?.chat) {
    throw new Error('Puter.js AI is unavailable in this browser.');
  }
  const opts = model && model !== 'auto' ? { model } : undefined;
  const resp = await puter.ai.chat(prompt, opts);
  if (typeof resp === 'string') return resp;
  if (typeof resp?.text === 'string') return resp.text;
  const content = resp?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((c) => c.text ?? '').join('');
  }
  return resp?.toString?.() ?? '';
}

export interface PuterTaskDraft {
  title: string;
  description: string;
  ownerAgent: string;
  reviewerAgent?: string;
  priority: 'critical' | 'high' | 'medium' | 'low';
  dependsOnIndexes: number[];
  targetFiles: string[];
}

export async function generatePlanWithPuter(input: {
  projectName: string;
  engine: string;
  genre: string;
  goal: string;
  model?: string;
}): Promise<PuterTaskDraft[]> {
  const prompt = [
    'You are the Technical Director of ZYVEN AI Studio.',
    'Respond ONLY with a valid JSON array (no markdown fences, no commentary) of 4 to 6 dependency-ordered game dev tasks.',
    'Each item must have: title, description, ownerAgent, reviewerAgent, priority ("critical"|"high"|"medium"|"low"), dependsOnIndexes (array of earlier 0-based task indexes), targetFiles (array of relative file paths).',
    'Valid ownerAgent IDs: creative-director, technical-director, gameplay-engineer, movement-engineer, animation-director, vfx-director, audio-director, world-builder, npc-engineer, ui-ux-director, asset-manager, performance-engineer, qa-engineer, security-engineer, release-manager.',
    'Do not include real-world weapon operation tasks.',
    `Project: ${input.projectName} | Engine: ${input.engine} | Genre: ${input.genre}`,
    `Goal: ${input.goal}`,
  ].join('\n');

  const raw = await puterChat(prompt, input.model);
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const parsed = JSON.parse(cleaned) as PuterTaskDraft[];
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('Puter AI returned an invalid task array.');
  }
  return parsed.slice(0, 8).map((item) => ({
    title: String(item.title ?? 'Untitled task').slice(0, 140),
    description: String(item.description ?? '').slice(0, 600),
    ownerAgent: String(item.ownerAgent ?? 'gameplay-engineer'),
    reviewerAgent: item.reviewerAgent ? String(item.reviewerAgent) : 'creative-director',
    priority: (['critical', 'high', 'medium', 'low'].includes(item.priority) ? item.priority : 'medium'),
    dependsOnIndexes: Array.isArray(item.dependsOnIndexes) ? item.dependsOnIndexes.map(Number).filter(Number.isFinite) : [],
    targetFiles: Array.isArray(item.targetFiles) ? item.targetFiles.map(String) : [],
  }));
}
