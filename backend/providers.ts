import { GoogleGenAI } from '@google/genai';
import type { ProjectRecord, ProviderStatus } from '../shared/types.ts';
import { getProviderStats, recordProviderRequest } from './db.ts';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export function listProviderStatuses(): ProviderStatus[] {
  const hasGemini = Boolean(getGeminiClient());
  const stats = getProviderStats();
  const geminiStats = stats.find((s) => s.providerId === 'gemini');
  const puterStats = stats.find((s) => s.providerId === 'puter');

  return [
    {
      id: 'gemini',
      name: 'Gemini API (Server Adapter)',
      kind: 'server-api',
      available: hasGemini,
      statusLabel: hasGemini ? 'Configured on server' : 'Not configured (GEMINI_API_KEY missing)',
      models: ['gemini-helium', 'gemini-3.5-flash-lite'],
      capabilities: ['structured-planning', 'creative-review', 'code-generation', 'json-schema'],
      lastError: geminiStats?.lastError ?? null,
      usageTracking: geminiStats
        ? `${geminiStats.total} requests logged (${geminiStats.succeeded} ok, ${geminiStats.failed} failed)`
        : 'No requests logged yet',
      notes: 'Uses @google/genai Interactions API server-side. Credits/billing balances are not exposed by this API.',
    },
    {
      id: 'puter',
      name: 'Puter.js (Browser AI)',
      kind: 'browser-bridge',
      available: true,
      statusLabel: 'Browser SDK ready (sign in via UI)',
      models: ['auto', 'openai/gpt-4o-mini', 'anthropic/claude-sonnet-4'],
      capabilities: ['browser-chat-adapter', 'structured-planning'],
      lastError: puterStats?.lastError ?? null,
      usageTracking: puterStats
        ? `${puterStats.total} browser requests logged (${puterStats.succeeded} ok, ${puterStats.failed} failed)`
        : 'Runs in browser via js.puter.com/v2/',
      notes: 'Client-side Puter.js v2 adapter. Sign in with your Puter account inside ZYVEN; balances are managed by Puter.',
    },
    {
      id: 'local-template',
      name: 'Local Deterministic Planner',
      kind: 'offline-deterministic',
      available: true,
      statusLabel: 'Available offline',
      models: ['rule-based-v1'],
      capabilities: ['dependency-task-plan', 'project-scaffolding', 'checklist-review'],
      lastError: null,
      usageTracking: 'Local zero-network execution',
      notes: 'Honest deterministic fallback when no LLM API key is configured. Clearly labeled in task summaries; never disguised as AI output.',
    },
  ];
}

export interface PlannedTaskDraft {
  title: string;
  description: string;
  ownerAgent: string;
  reviewerAgent: string;
  priority: 'critical' | 'high' | 'medium' | 'low';
  dependsOnIndexes: number[];
  targetFiles: string[];
  generatorId?: string;
}

export function buildDeterministicTaskPlan(project: ProjectRecord, goal: string): PlannedTaskDraft[] {
  const isGodot = project.engine === 'godot4';
  const ext = isGodot ? 'gd' : 'js';
  const dir = isGodot ? 'scripts' : 'src/systems';

  return [
    {
      title: 'Validate foundation & architecture boundaries',
      description: `Review workspace config and scene hierarchy for "${project.name}" against goal: ${goal}`,
      ownerAgent: 'technical-director',
      reviewerAgent: 'creative-director',
      priority: 'critical',
      dependsOnIndexes: [],
      targetFiles: [isGodot ? 'project.godot' : 'game.config.json'],
    },
    {
      title: 'Configure adaptive mobile HUD layout',
      description: 'Generate safe-area-aware, context-sensitive HUD layout with >=44px touch targets.',
      ownerAgent: 'ui-ux-director',
      reviewerAgent: 'creative-director',
      priority: 'high',
      dependsOnIndexes: [0],
      targetFiles: ['ui/hud.layout.json'],
      generatorId: 'ui-adaptive-hud',
    },
    {
      title: 'Generate locomotion animation state machine',
      description: 'Create idle/walk/sprint/jump/slide transition config and footstep event markers.',
      ownerAgent: 'animation-director',
      reviewerAgent: 'movement-engineer',
      priority: 'high',
      dependsOnIndexes: [0],
      targetFiles: ['assets/animations/locomotion.anim.json'],
      generatorId: 'anim-locomotion',
    },
    {
      title: 'Build NPC routine & distance-LOD simulation',
      description: 'Add patrol/interact simulation with distance-throttled update rates for mobile devices.',
      ownerAgent: 'npc-engineer',
      reviewerAgent: 'performance-engineer',
      priority: 'medium',
      dependsOnIndexes: [0],
      targetFiles: [`${dir}/npc_simulation.${ext}`],
      generatorId: 'npc-schedule',
    },
    {
      title: 'Add mobile-budgeted ambient VFX preset',
      description: `Create pooled particle config within the ${project.performanceProfile} budget.`,
      ownerAgent: 'vfx-director',
      reviewerAgent: 'performance-engineer',
      priority: 'medium',
      dependsOnIndexes: [2],
      targetFiles: ['assets/vfx/ambient_dust.vfx.json'],
      generatorId: 'vfx-ambient',
    },
    {
      title: 'Add audio mixer buses & license slots',
      description: 'Configure master/music/sfx/ambience/ui buses ready for real licensed audio imports.',
      ownerAgent: 'audio-director',
      reviewerAgent: 'asset-manager',
      priority: 'medium',
      dependsOnIndexes: [1],
      targetFiles: ['assets/audio/mixer.audio.json'],
      generatorId: 'audio-mixer',
    },
    {
      title: 'Run automated QA & security boundary scan',
      description: 'Validate configs, syntax, scene hierarchy, asset references, particle budget, and secrets.',
      ownerAgent: 'qa-engineer',
      reviewerAgent: 'security-engineer',
      priority: 'high',
      dependsOnIndexes: [1, 3, 4, 5],
      targetFiles: [],
    },
  ];
}

export async function generateTaskPlan(
  project: ProjectRecord,
  goal: string,
  preferredProvider: 'gemini' | 'puter' | 'local-template',
  allowFallback: boolean
): Promise<{
  providerUsed: 'gemini' | 'local-template';
  model: string;
  tasks: PlannedTaskDraft[];
  notice: string | null;
}> {
  if (preferredProvider === 'puter') {
    if (!allowFallback) {
      throw new Error('Puter.js runs client-side in the browser; trigger it from Agents & Tasks or enable fallback.');
    }
    return {
      providerUsed: 'local-template',
      model: 'rule-based-v1',
      tasks: buildDeterministicTaskPlan(project, goal),
      notice: 'Puter.js runs in the browser; server route used local deterministic planner instead.',
    };
  }
  if (preferredProvider === 'local-template') {
    return {
      providerUsed: 'local-template',
      model: 'rule-based-v1',
      tasks: buildDeterministicTaskPlan(project, goal),
      notice: 'Generated with local deterministic planner (no LLM API call made).',
    };
  }

  const ai = getGeminiClient();
  if (!ai) {
    if (!allowFallback) {
      throw new Error('GEMINI_API_KEY is not configured on the server and provider fallback is disabled.');
    }
    return {
      providerUsed: 'local-template',
      model: 'rule-based-v1',
      tasks: buildDeterministicTaskPlan(project, goal),
      notice: 'GEMINI_API_KEY is not configured on the server; used local deterministic planner instead.',
    };
  }

  const started = Date.now();
  const model = 'gemini-helium';
  try {
    const interaction = await ai.interactions.create({
      model,
      system_instruction:
        'You are the Technical Director of ZYVEN AI Studio. Produce a realistic, dependency-ordered game development task plan (4 to 7 tasks) strictly tailored to the project engine and target platform. Do NOT include real-world weapon operation tasks. Only reference valid agent IDs: creative-director, technical-director, gameplay-engineer, movement-engineer, animation-director, vfx-director, audio-director, world-builder, npc-engineer, ui-ux-director, asset-manager, performance-engineer, qa-engineer, security-engineer, release-manager. Optionally assign generatorId from: sys-inventory, sys-dialogue, sys-save-load, sys-quests, sys-weather, sys-accessibility, anim-locomotion, vfx-ambient, audio-mixer, world-sector, npc-schedule, ui-adaptive-hud.',
      input: `Project: ${project.name}\nEngine: ${project.engine}\nGenre: ${project.genre}\nPlatform: ${project.targetPlatform}\nProfile: ${project.performanceProfile}\nVision: ${project.vision}\nUser Goal: ${goal}`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              description: { type: 'string' },
              ownerAgent: { type: 'string' },
              reviewerAgent: { type: 'string' },
              priority: { type: 'string', enum: ['critical', 'high', 'medium', 'low'] },
              dependsOnIndexes: { type: 'array', items: { type: 'integer' } },
              targetFiles: { type: 'array', items: { type: 'string' } },
              generatorId: { type: 'string' },
            },
            required: ['title', 'description', 'ownerAgent', 'reviewerAgent', 'priority', 'dependsOnIndexes', 'targetFiles'],
          },
        },
      },
    });

    const text = interaction.output_text?.trim();
    if (!text) {
      throw new Error('Gemini API returned empty response.');
    }
    const parsed = JSON.parse(text) as PlannedTaskDraft[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      throw new Error('Gemini API returned invalid task array.');
    }

    recordProviderRequest({
      providerId: 'gemini',
      model,
      projectId: project.id,
      status: 'ok',
      durationMs: Date.now() - started,
    });

    return {
      providerUsed: 'gemini',
      model,
      tasks: parsed.slice(0, 8),
      notice: null,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    recordProviderRequest({
      providerId: 'gemini',
      model,
      projectId: project.id,
      status: 'error',
      errorMessage: msg,
      durationMs: Date.now() - started,
    });
    if (!allowFallback) {
      throw new Error(`Gemini provider failed: ${msg}`);
    }
    return {
      providerUsed: 'local-template',
      model: 'rule-based-v1',
      tasks: buildDeterministicTaskPlan(project, goal),
      notice: `Gemini provider error (${msg}); fell back to local deterministic planner.`,
    };
  }
}

export async function runCreativeDirectorReview(
  project: ProjectRecord,
  fileList: string[],
  qaSummary: { passed: number; failed: number; blocked: number; notTested: number } | null
): Promise<{ providerUsed: 'gemini' | 'local-template'; findings: Array<{ severity: string; title: string; detail: string; recommendation: string }>; notice: string | null }> {
  const ai = getGeminiClient();
  const deterministicFindings = () => {
    const findings: Array<{ severity: string; title: string; detail: string; recommendation: string }> = [];
    const hasHud = fileList.some((f) => f.includes('hud.layout.json'));
    const hasAnim = fileList.some((f) => f.endsWith('.anim.json'));
    const hasAudio = fileList.some((f) => f.endsWith('.audio.json'));
    const hasVfx = fileList.some((f) => f.endsWith('.vfx.json'));
    const hasSave = fileList.some((f) => f.includes('save_manager'));
    if (!hasHud) {
      findings.push({
        severity: 'high',
        title: 'Missing adaptive mobile HUD specification',
        detail: 'No ui/hud.layout.json exists in workspace yet.',
        recommendation: 'Run the Adaptive Mobile HUD Layout generator from Studios -> UI/UX.',
      });
    }
    if (!hasSave) {
      findings.push({
        severity: 'medium',
        title: 'No save/load system detected',
        detail: 'Players on Android benefit from persistent progress and pause recovery.',
        recommendation: 'Generate Save/Load & Checkpoint Manager from Studios -> Systems.',
      });
    }
    if (!hasAnim) {
      findings.push({
        severity: 'medium',
        title: 'Missing animation state machine config',
        detail: 'Locomotion transitions and footstep event hooks are not yet authored.',
        recommendation: 'Generate Locomotion State Machine from Studios -> Animation.',
      });
    }
    if (!hasVfx) {
      findings.push({
        severity: 'low',
        title: 'No VFX particle preset configured',
        detail: 'Ambient and landing feedback budgets are undefined.',
        recommendation: 'Create a mobile-budgeted particle preset in Studios -> VFX.',
      });
    }
    if (!hasAudio) {
      findings.push({
        severity: 'low',
        title: 'No audio mixer configuration present',
        detail: 'Sound buses and license tracking slots are not initialized.',
        recommendation: 'Initialize Audio Mixer & Cue Sheet in Studios -> Audio.',
      });
    }
    if (qaSummary && qaSummary.failed > 0) {
      findings.unshift({
        severity: 'critical',
        title: `${qaSummary.failed} QA check(s) failing`,
        detail: 'Latest automated QA run reported failures that should be resolved before release.',
        recommendation: 'Inspect QA & Builds view and fix flagged workspace files.',
      });
    }
    if (findings.length === 0) {
      findings.push({
        severity: 'info',
        title: 'Core studio resources are present',
        detail: `Inspected ${fileList.length} workspace files; HUD, save, animation, VFX, and audio configs exist.`,
        recommendation: 'Continue testing gameplay flow and bind real licensed assets.',
      });
    }
    return findings;
  };

  if (!ai) {
    return {
      providerUsed: 'local-template',
      findings: deterministicFindings(),
      notice: 'GEMINI_API_KEY is not configured; findings come from real workspace file inspection.',
    };
  }

  const started = Date.now();
  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are the Creative Director of ZYVEN AI Studio. Inspect the provided real file list and QA summary. Never invent files that are not listed. Return 3 to 5 concise, ranked findings.',
      input: `Project: ${project.name} (${project.engine}, ${project.genre}, ${project.performanceProfile})\nVision: ${project.vision}\nFiles: ${fileList.join(', ')}\nQA Summary: ${JSON.stringify(qaSummary)}`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              severity: { type: 'string', enum: ['critical', 'high', 'medium', 'low', 'info'] },
              title: { type: 'string' },
              detail: { type: 'string' },
              recommendation: { type: 'string' },
            },
            required: ['severity', 'title', 'detail', 'recommendation'],
          },
        },
      },
    });
    const text = interaction.output_text?.trim();
    if (!text) throw new Error('Empty model response');
    const findings = JSON.parse(text) as Array<{ severity: string; title: string; detail: string; recommendation: string }>;
    recordProviderRequest({
      providerId: 'gemini',
      model: 'gemini-helium',
      projectId: project.id,
      status: 'ok',
      durationMs: Date.now() - started,
    });
    return { providerUsed: 'gemini', findings, notice: null };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    recordProviderRequest({
      providerId: 'gemini',
      model: 'gemini-helium',
      projectId: project.id,
      status: 'error',
      errorMessage: msg,
      durationMs: Date.now() - started,
    });
    return {
      providerUsed: 'local-template',
      findings: deterministicFindings(),
      notice: `Gemini review unavailable (${msg}); showing real file-inspection findings.`,
    };
  }
}
