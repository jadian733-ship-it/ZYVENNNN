/**
 * Browser-side Puter.js adapter.
 * Keeps Puter cleanly decoupled from ZYVEN's server orchestration.
 * Never fabricates responses or balances when Puter is offline or signed out.
 */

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
  auth?: {
    isSignedIn?: () => boolean;
    signIn?: () => Promise<unknown>;
    signOut?: () => void;
    getUser?: () => Promise<PuterUser>;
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

export interface PuterBridgeState {
  sdkLoaded: boolean;
  signedIn: boolean;
  username: string | null;
}

export async function getPuterState(): Promise<PuterBridgeState> {
  const puter = getPuter();
  if (!puter?.auth || !puter?.ai) {
    return { sdkLoaded: false, signedIn: false, username: null };
  }
  const signedIn = Boolean(puter.auth.isSignedIn?.());
  if (!signedIn) {
    return { sdkLoaded: true, signedIn: false, username: null };
  }
  try {
    const user = await puter.auth.getUser?.();
    return { sdkLoaded: true, signedIn: true, username: user?.username ?? user?.email ?? 'Puter User' };
  } catch {
    return { sdkLoaded: true, signedIn: true, username: 'Puter User' };
  }
}

export async function signInPuter(): Promise<PuterBridgeState> {
  const puter = getPuter();
  if (!puter?.auth?.signIn) {
    throw new Error('Puter.js SDK is not loaded in this browser (blocked or offline).');
  }
  await puter.auth.signIn();
  return getPuterState();
}

export function signOutPuter(): void {
  const puter = getPuter();
  puter?.auth?.signOut?.();
}

export async function puterChat(prompt: string, model?: string): Promise<string> {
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
