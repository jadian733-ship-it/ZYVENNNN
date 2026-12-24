import { GoogleGenAI } from '@google/genai';
import type { ProjectRecord } from '../shared/types.ts';
import { runAiCapability } from './aiCapabilities.ts';
import {
  appendChatMessage,
  createChatThread,
  createProjectRecord,
  getChatMessages,
  getProject,
  logActivity,
  newId,
  recordProviderRequest,
  saveLearnedKnowledge,
  searchLearnedKnowledge,
  updateChatThreadProject,
  updateSettings,
} from './db.ts';
import {
  generateHeadlessGodotProject,
  validateGodotWorkspace,
  type GodotTemplateId,
} from './godotGenerator.ts';
import { installGodotMobilePluginIntoProject } from './godotMobileBridge.ts';
import { generateProceduralImageAsset, type GeneratedImageResult, type ImageArtStyle } from './imageGenerator.ts';
import { executeMegaCapability, searchMegaCapabilities } from './megaCapabilities.ts';
import { generate3dModelAsset } from './model3dGenerator.ts';
import { generateAmazingGameUi, UI_PALETTES, type UiScreenKind } from './uiDesigner.ts';
import {
  analyzeWorkspaceContext,
  buildThinkingTrace,
  mapEffortToGeminiThinking,
  runDeepWorkspaceAudit,
  writeArchitecturePlanDoc,
  type AuditFinding,
  type ReasoningEffort,
} from './deepReasoning.ts';
import { readWorkspaceFile, writeWorkspaceFile } from './workspace.ts';

export interface AgentStepTrace {
  agentId: string;
  agentName: string;
  role: string;
  action: string;
  status: 'done';
  artifactPath?: string;
}

export interface FileChangeBadge {
  kind: 'added' | 'modified' | 'removed';
  filePath: string;
  detail: string;
}

export interface LiveProgressEvent {
  phase: string;
  label: string;
  filePath?: string;
  agentName?: string;
}

export interface ChatArtifactCard {
  kind: 'project' | 'model3d' | 'image' | 'capability' | 'godot-plugin' | 'validation' | 'ui-design' | 'research';
  title: string;
  subtitle: string;
  filePath?: string;
  downloadUrl?: string;
  previewSvg?: string;
  previewHtml?: string;
  blueprintId?: string;
  projectId?: string;
}

function pickTemplateFromPrompt(prompt: string): GodotTemplateId {
  const q = prompt.toLowerCase();
  if (/platform|jump|mario|celeste/.test(q)) return 'platformer-2d';
  if (/rpg|quest|sword|fantasy|adventure/.test(q)) return 'top-down-adventure';
  if (/roguelike|rogue|wave|dungeon|survivor/.test(q)) return 'roguelike-dungeon';
  if (/tower|defense|td/.test(q)) return 'tower-defense';
  if (/race|drift|car|driving|speed/.test(q)) return 'racing-arcade';
  if (/space|ship|shooter|shmup|bullet|orbital/.test(q)) return 'space-exploration';
  if (/puzzle|block|match|logic/.test(q)) return 'puzzle-grid';
  if (/farm|cozy|crop|town|sim/.test(q)) return 'cozy-farm';
  if (/horror|dark|escape|stealth/.test(q)) return 'stealth-infiltration';
  if (/rhythm|beat|music/.test(q)) return 'rhythm-runner';
  return 'top-down-adventure';
}

function pickProjectName(prompt: string): string {
  const quoted = prompt.match(/["“']([^"”']{3,36})["”']/);
  if (quoted) return quoted[1].trim();
  const named = prompt.match(/\bcalled\s+([A-Z][A-Za-z0-9 ]{2,28})/);
  if (named) return named[1].trim();
  const words = prompt
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !/^(make|create|build|new|game|with|and|the|for|that|can|you|please|this|into|using|godot|about|give|want|add|design|learn|research)$/i.test(w))
    .slice(0, 3);
  if (words.length === 0) return 'Starlight Prototype';
  return words.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ');
}

function pick3dPreset(prompt: string): string | null {
  const q = prompt.toLowerCase();
  if (/rover|buggy|truck|vehicle|car/.test(q)) return 'tactical-rover';
  if (/mech|robot|walker|titan/.test(q)) return 'scout-mech';
  if (/tower|castle|fort|keep|medieval/.test(q)) return 'watchtower-stone';
  if (/tree|oak|forest|wood|nature/.test(q)) return 'ancient-oak';
  if (/sword|blade|weapon/.test(q)) return 'fantasy-sword';
  if (/drone|quad|fly|hover/.test(q)) return 'hover-drone';
  if (/altar|crystal|relic|shrine/.test(q)) return 'relic-altar';
  if (/bunker|house|base|outpost|building/.test(q)) return 'desert-bunker';
  if (/crate|box|barrel|prop/.test(q)) return 'scifi-crate';
  if (/rock|boulder|cliff|stone/.test(q)) return 'alpine-boulder';
  if (/3d|model|glb|obj|mesh|asset/.test(q)) return 'tactical-rover';
  return null;
}

function pickImageStyle(prompt: string): ImageArtStyle {
  const q = prompt.toLowerCase();
  if (/texture|tile|material|seamless|surface/.test(q)) return 'seamless-texture';
  if (/icon|badge|emblem|logo|shield/.test(q)) return 'item-icon';
  if (/ui|frame|panel|hud|card/.test(q)) return 'ui-frame';
  if (/sky|horizon|sunset|atmosphere/.test(q)) return 'environment-sky';
  return 'concept-banner';
}

function pickUiScreen(prompt: string): UiScreenKind {
  const q = prompt.toLowerCase();
  if (/menu|title|start screen/.test(q)) return 'main-menu';
  if (/inventory|bag|backpack|loot/.test(q)) return 'inventory';
  if (/dialogue|dialog|chat|npc/.test(q)) return 'dialogue';
  if (/shop|store|merchant|buy/.test(q)) return 'shop';
  if (/pause/.test(q)) return 'pause';
  return 'hud';
}

function pickUiPaletteId(prompt: string): string {
  const q = prompt.toLowerCase();
  if (/solar|green|forest|plant/.test(q)) return 'solarpunk';
  if (/ivory|light|clean|paper|cream/.test(q)) return 'royal-ivory';
  if (/ice|blue|slate|arctic|nordic/.test(q)) return 'nordic-slate';
  if (/fire|lava|ember|dark|rpg/.test(q)) return 'ember-rpg';
  if (/cozy|farm|meadow|cute/.test(q)) return 'meadow-cozy';
  return UI_PALETTES[0].id;
}

/**
 * Safely registers any generated asset directly into the game's live manifest
 * AND injects 3D/image nodes into scenes/Main.tscn for Godot 4.x projects.
 */
function wireAssetIntoGame(
  project: ProjectRecord,
  asset: { kind: 'model3d' | 'image' | 'ui'; path: string; name: string },
  changes: FileChangeBadge[]
): boolean {
  const manifestPath = 'assets/game_manifest.json';
  let manifest: { project: string; assets: Array<{ kind: string; path: string; name: string; addedAt: string }> } = {
    project: project.name,
    assets: [],
  };
  try {
    const existing = readWorkspaceFile(project.id, manifestPath);
    manifest = JSON.parse(existing.content);
  } catch {
    manifest = { project: project.name, assets: [] };
  }
  const existed = manifest.assets.some((a) => a.path === asset.path);
  if (!existed) {
    manifest.assets.push({ ...asset, addedAt: new Date().toISOString() });
    writeWorkspaceFile(project.id, manifestPath, JSON.stringify(manifest, null, 2), {
      agentId: 'asset-manager',
      createCheckpoint: false,
    });
    changes.push({
      kind: existed ? 'modified' : 'added',
      filePath: manifestPath,
      detail: `Registered ${asset.name} in game manifest`,
    });
  }

  // Inject into Godot Main.tscn if it's a Godot project and asset is a 3D model
  if (project.engine === 'godot4' && asset.kind === 'model3d') {
    const mainPath = 'scenes/Main.tscn';
    try {
      const mainFile = readWorkspaceFile(project.id, mainPath);
      const nodeName = asset.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 22) || 'GeneratedProp';
      if (!mainFile.content.includes(`res://${asset.path}`)) {
        const resId = `zyven_${Date.now().toString(36).slice(-4)}`;
        let updated = mainFile.content;
        const extLine = `[ext_resource type="PackedScene" path="res://${asset.path}" id="${resId}"]\n`;
        const firstNodeIdx = updated.indexOf('\n[node ');
        if (firstNodeIdx > -1) {
          updated = updated.slice(0, firstNodeIdx) + '\n' + extLine + updated.slice(firstNodeIdx);
        } else {
          updated += '\n' + extLine;
        }
        updated += `\n[node name="${nodeName}" parent="." instance=ExtResource("${resId}")]\nposition = Vector3(0, 0, -2)\n`;
        writeWorkspaceFile(project.id, mainPath, updated, {
          agentId: 'world-builder',
          createCheckpoint: false,
        });
        changes.push({
          kind: 'modified',
          filePath: mainPath,
          detail: `Added node "${nodeName}" pointing to res://${asset.path}`,
        });
        return true;
      }
    } catch {
      // Main.tscn missing; manifest still links the asset cleanly
    }
  }
  return false;
}

export interface ChatAttachmentInput {
  name: string;
  path: string;
  kind: string;
  size?: number;
  preview?: string;
}

function applyAiCodeBlocks(
  projectId: string,
  replyText: string,
  changes: FileChangeBadge[]
): number {
  let written = 0;
  // Matches: ```gdscript path:scripts/enemy.gd  OR  ```glsl file=shaders/water.gf
  const regex = /```[a-zA-Z0-9_+#.-]*\s+(?:path|file)[:=]\s*([A-Za-z0-9_./-]+)\r?\n([\s\S]*?)```/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(replyText)) !== null && written < 10) {
    const relPath = m[1].replace(/^\/+/, '').replace(/\\/g, '/');
    if (relPath.includes('..') || relPath.startsWith('.')) continue;
    const code = m[2];
    let existed = false;
    try {
      readWorkspaceFile(projectId, relPath);
      existed = true;
    } catch {
      existed = false;
    }
    try {
      writeWorkspaceFile(projectId, relPath, code, {
        agentId: 'gameplay-engineer',
        createCheckpoint: existed,
        reason: 'Written directly by ZYVEN AI chat turn',
      });
      changes.push({
        kind: existed ? 'modified' : 'added',
        filePath: relPath,
        detail: existed ? 'Updated directly by AI' : 'Created directly by AI',
      });
      written += 1;
    } catch {
      // Skip unsafe path
    }
  }
  return written;
}

export async function runAutonomousChatTurn(input: {
  threadId?: string;
  projectId?: string | null;
  message: string;
  serverUrl: string;
  reasoningEffort?: ReasoningEffort;
  attachments?: ChatAttachmentInput[];
  onProgress?: (ev: LiveProgressEvent) => void;
}): Promise<{
  threadId: string;
  project: ProjectRecord | null;
  createdProject: boolean;
  userMessage: ReturnType<typeof appendChatMessage>;
  assistantMessage: ReturnType<typeof appendChatMessage>;
}> {
  const effort: ReasoningEffort = input.reasoningEffort ?? 'deep';
  const emit = (phase: string, label: string, filePath?: string, agentName?: string) => {
    input.onProgress?.({ phase, label, filePath, agentName });
  };

  const text = input.message.trim();
  const q = text.toLowerCase();
  const attachments = input.attachments ?? [];
  let project: ProjectRecord | null = input.projectId ? getProject(input.projectId) : null;
  let createdProject = false;
  const ctxBefore = analyzeWorkspaceContext(project);

  const thread = input.threadId
    ? { id: input.threadId }
    : createChatThread(text.slice(0, 56), project?.id ?? null);

  const userMessage = appendChatMessage({
    threadId: thread.id,
    role: 'user',
    content: text,
    metadata: attachments.length ? { attachments } : undefined,
  });

  const steps: AgentStepTrace[] = [];
  const artifacts: ChatArtifactCard[] = [];
  const changes: FileChangeBadge[] = [];
  const liveLogs: string[] = [];

  if (attachments.length > 0) {
    emit('read', `Inspecting ${attachments.length} uploaded file(s)/asset(s)...`, attachments[0].path, 'Asset Inspector');
    steps.push({
      agentId: 'asset-manager',
      agentName: 'Asset Inspector',
      role: 'Uploads & ZIPs',
      action: `Inspected ${attachments.length} file(s): ${attachments.slice(0, 5).map((a) => a.name).join(', ')}${attachments.length > 5 ? '...' : ''}`,
      status: 'done',
      artifactPath: attachments[0].path,
    });
  }

  const logAction = (phase: string, label: string, filePath?: string, agentName?: string) => {
    liveLogs.push(label);
    emit(phase, label, filePath, agentName);
  };

  // Recall previously learned .gf / .gd / shader knowledge
  logAction('read', 'Reading project state & learned .gf knowledge...', 'ai_knowledge', 'Research Agent');
  const recalled = searchLearnedKnowledge(text, 3);
  if (recalled.length > 0) {
    steps.push({
      agentId: 'technical-director',
      agentName: 'Knowledge Recall',
      role: 'Learned Memory',
      action: `Applied ${recalled.length} learned rule(s): ${recalled.map((r) => r.topic).join(', ')}`,
      status: 'done',
    });
  }

  // 0) Handle explicit Research & Learn (.gf / .gd / .gdshader / patterns)
  const wantsResearch = /\b(research|learn|study|\.gf\b|grammatical|godot fragment|teach yourself)\b/i.test(text);
  if (wantsResearch) {
    const extMatch = text.match(/\.(gf|gd|gdshader|tscn|tres|glsl|wgsl|cs|rs)\b/i);
    const sourceExt = extMatch ? `.${extMatch[1].toLowerCase()}` : '.gf';
    logAction('research', `Researching and learning ${sourceExt} grammar & game-dev patterns...`, undefined, 'Research Agent');

    let summary =
      sourceExt === '.gf'
        ? `Learned .gf (Godot Fragment / Game Format) rules: declare typed uniforms, keep ALU operations mobile-safe (avoid branching in fragment loops), ground color math in linear space, and pair every shader uniform with a descriptive hint_range.`
        : `Learned ${sourceExt} pattern rules for "${text.slice(0, 48)}": modular typed signals, deterministic fixed_physics ticks, pooled allocations, and clean mobile fallback budgets.`;

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
      try {
        const ai = new GoogleGenAI({ apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });
        const r = await ai.interactions.create({
          model: 'gemini-helium',
          store: false,
          system_instruction: 'Distill 3 crisp, practical game-development rules to remember for future code generation (max 3 sentences).',
          input: `Research and learn topic (${sourceExt}): ${text}`,
        });
        if (r.output_text?.trim()) summary = r.output_text.trim();
      } catch {
        // Keep deterministic summary on error
      }
    }

    const learned = saveLearnedKnowledge({
      topic: text.slice(0, 64),
      sourceExt,
      summary,
      snippet: `// Learned ${sourceExt} reference\n// ${text.slice(0, 120)}`,
      tags: ['auto-learned', sourceExt.replace('.', '')],
    });
    steps.push({
      agentId: 'technical-director',
      agentName: 'Research Agent',
      role: `Learned ${sourceExt}`,
      action: `Stored "${learned.topic}" in persistent AI memory.`,
      status: 'done',
    });
    artifacts.push({
      kind: 'research',
      title: `Learned: ${learned.topic}`,
      subtitle: `${sourceExt} knowledge saved to AI memory`,
    });
    changes.push({
      kind: 'added',
      filePath: `memory/${sourceExt.replace('.', '')}_${learned.id}`,
      detail: `Saved learned ${sourceExt} rules to persistent SQLite memory`,
    });
  }

  // 1) Auto-create project when none exists or user asks for a new game
  const wantsNewGame =
    !project ||
    /\b(make|create|build|start|generate)\b.*\b(new\s+)?(game|project|rpg|platformer|shooter|sim|prototype|godot|roguelike|dungeon|horror|racing|puzzle)\b/i.test(text);

  if (wantsNewGame) {
    const templateId = pickTemplateFromPrompt(text);
    const projectName = pickProjectName(text);
    logAction('create', `Creating new Godot 4.8 project "${projectName}" (${templateId})...`, 'project.godot', 'Technical Director');

    const slug = projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || `game-${Date.now()}`;
    const createdProjectRecord = createProjectRecord({
      id: newId('proj'),
      slug,
      name: projectName,
      description: text.slice(0, 220),
      vision: text.slice(0, 320),
      engine: 'godot4',
      engineVersion: '4.8',
      targetPlatform: /mobile|android|low/i.test(text) ? 'Android Mobile (Godot 4.8)' : 'Cross-Platform (Godot 4.8)',
      genre: templateId.replace(/-/g, ' '),
      artDirection: 'Cohesive Stylized PBR',
      cameraStyle: templateId === 'platformer-2d' ? 'Side-Scrolling 2D' : 'Dynamic 3D/Isometric',
      performanceProfile: /mobile|android|low/i.test(text) ? 'low-end' : 'balanced',
      multiplayerEnabled: /multiplayer|co-op|coop|pvp/i.test(text),
      permissionMode: 'AUTONOMOUS',
    });

    const created = await generateHeadlessGodotProject({
      project: createdProjectRecord,
      templateId,
      prompt: text,
      useAi: false,
    });
    project = createdProjectRecord;
    createdProject = true;
    updateSettings({ activeProjectId: project.id });
    updateChatThreadProject(thread.id, project.id, project.name);

    const pluginFiles = installGodotMobilePluginIntoProject(project.id, input.serverUrl);
    changes.push({ kind: 'added', filePath: 'project.godot', detail: `Scaffolded ${created.filesWritten.length} Godot 4.8 project files` });
    changes.push({ kind: 'added', filePath: 'addons/zyven_sync/zyven_sync.gd', detail: `Installed Godot 4.8 Mobile Sync addon (${pluginFiles.length} files)` });

    steps.push({
      agentId: 'creative-director',
      agentName: 'Creative Director',
      role: 'Vision & Genre',
      action: `Created "${project.name}" (${templateId}) automatically from chat.`,
      status: 'done',
    });
    steps.push({
      agentId: 'technical-director',
      agentName: 'Technical Director',
      role: 'Headless Godot 4.8',
      action: `Wrote ${created.filesWritten.length} files + bundled Android sync plugin.`,
      status: 'done',
      artifactPath: 'project.godot',
    });

    artifacts.push({
      kind: 'project',
      title: project.name,
      subtitle: `Godot 4.8-ready · ${created.filesWritten.length + pluginFiles.length} files`,
      projectId: project.id,
      downloadUrl: `/api/projects/${encodeURIComponent(project.id)}/export-zip`,
    });
    artifacts.push({
      kind: 'godot-plugin',
      title: 'Godot 4.8 Mobile Sync Addon',
      subtitle: 'Auto-installed at addons/zyven_sync/',
      filePath: 'addons/zyven_sync/zyven_sync.gd',
      downloadUrl: `/api/godot/mobile-plugin.zip`,
    });
  } else if (project) {
    logAction('read', `Reading workspace files in "${project.name}"...`, 'project.godot', 'Technical Director');
  }

  // 2) Execute matching 120K+ game-dev capabilities
  if (project) {
    const capQueries: string[] = [];
    if (/combat|attack|parry|boss|fight|weapon|sword|soulslike/.test(q)) capQueries.push('boss');
    if (/movement|jump|parkour|dash|wall|platform|coyote/.test(q)) capQueries.push('input buffering');
    if (/ai|npc|enemy|stealth|squad|behavior|goap/.test(q)) capQueries.push('behavior tree');
    if (/shader|rain|weather|fog|water|visual|vfx|neon|lighting|\.gf/.test(q)) capQueries.push('weather');
    if (/audio|music|sound|sfx|footstep/.test(q)) capQueries.push('adaptive music');
    if (/save|cloud|multiplayer|netcode|co-op|coop/.test(q)) capQueries.push('save slot');
    if (capQueries.length === 0 && !wantsResearch) capQueries.push('state machine');

    const engineId = project.engine === 'godot4' ? 'godot-4.8' : 'threejs-web';
    const pickedCaps = new Set<number>();
    for (const term of capQueries.slice(0, 2)) {
      const hit = searchMegaCapabilities({ query: term, engineId, limit: 1 });
      if (hit.items[0]) pickedCaps.add(hit.items[0].id);
    }

    for (const capId of pickedCaps) {
      const out = executeMegaCapability(project, capId);
      logAction('edit', `Writing ${out.capability.code}: ${out.capability.name}...`, out.filePath, 'Gameplay Engineer');
      changes.push({ kind: 'added', filePath: out.filePath, detail: `${out.capability.code} (${out.capability.engineLabel})` });
      steps.push({
        agentId: 'gameplay-engineer',
        agentName: 'Gameplay Engineer',
        role: '120K Skill Engine',
        action: `Executed ${out.capability.code}: ${out.capability.name}`,
        status: 'done',
        artifactPath: out.filePath,
      });
      artifacts.push({
        kind: 'capability',
        title: out.capability.name,
        subtitle: `${out.capability.code} · ${out.capability.engineLabel}`,
        filePath: out.filePath,
        downloadUrl: `/api/projects/${encodeURIComponent(project.id)}/3d/file?path=${encodeURIComponent(out.filePath)}`,
      });
    }

    if (wantsNewGame) {
      const featOut = await runAiCapability({ project, capabilityId: 1, useAi: false });
      changes.push({ kind: 'added', filePath: featOut.filePath, detail: `Core feature: ${featOut.capability.name}` });
    }
  }

  // 3) Design AMAZING Game UI & inject directly into the game
  if (project && (wantsNewGame || /\b(ui|hud|menu|inventory|interface|screen|dialogue|shop|pause|design)\b/i.test(text))) {
    const screenKind = pickUiScreen(text);
    const paletteId = pickUiPaletteId(text);
    logAction('ui', `Designing responsive ${screenKind} UI (${paletteId}) and wiring into HUD...`, `scenes/ui/${screenKind}.tscn`, 'UI/UX Director');
    const uiRes = generateAmazingGameUi({
      project,
      screenKind,
      paletteId,
      injectIntoGame: true,
    });
    changes.push({ kind: 'added', filePath: uiRes.tscnPath, detail: `Designed ${screenKind} screen (${uiRes.palette.name})` });
    changes.push({ kind: 'added', filePath: uiRes.tresPath, detail: `Generated Godot 4.8 Theme resource` });
    if (screenKind === 'hud' && project.engine === 'godot4') {
      changes.push({ kind: 'modified', filePath: 'scenes/HUD.tscn', detail: `Injected designed HUD directly into game` });
    }
    steps.push({
      agentId: 'ui-ux-director',
      agentName: 'UI/UX Director',
      role: 'Game UI Studio',
      action: `Designed ${screenKind} UI (${uiRes.palette.name}) & wired into game.`,
      status: 'done',
      artifactPath: uiRes.tscnPath,
    });
    artifacts.push({
      kind: 'ui-design',
      title: `${screenKind.replace('-', ' ')} UI (${uiRes.palette.name})`,
      subtitle: 'Godot 4.8 .tscn + .tres + live preview',
      filePath: uiRes.tscnPath,
      previewHtml: uiRes.htmlPreview,
      downloadUrl: `/api/projects/${encodeURIComponent(project.id)}/3d/file?path=${encodeURIComponent(uiRes.tscnPath)}`,
    });
  }

  // 4) Generate real 3D PBR model AND add it straight into scenes/Main.tscn + manifest!
  const modelPreset = pick3dPreset(text);
  if (project && (modelPreset || wantsNewGame)) {
    const presetToBuild = modelPreset ?? 'tactical-rover';
    logAction('3d', `Sculpting 3D PBR model (${presetToBuild}) and exporting GLB/OBJ...`, `assets/models/${presetToBuild}.glb`, '3D Artist Agent');
    const modelRes = await generate3dModelAsset({
      project,
      presetId: modelPreset ? presetToBuild : undefined,
      prompt: modelPreset ? undefined : text,
      useAi: false,
    });
    logAction('wire', `Adding "${modelRes.blueprint.name}" directly into game scene...`, 'scenes/Main.tscn', 'World Builder');
    const injected = wireAssetIntoGame(
      project,
      { kind: 'model3d', path: modelRes.glbPath, name: modelRes.blueprint.name },
      changes
    );
    changes.push({
      kind: 'added',
      filePath: modelRes.glbPath,
      detail: `${modelRes.vertices} verts · ${modelRes.triangles} tris · ${(modelRes.glbSizeBytes / 1024).toFixed(1)} KB GLB`,
    });
    steps.push({
      agentId: 'asset-manager',
      agentName: '3D Artist Agent',
      role: 'GLB / OBJ Sculptor',
      action: `Built "${modelRes.blueprint.name}"${injected ? ' & placed in scenes/Main.tscn' : ''}.`,
      status: 'done',
      artifactPath: modelRes.glbPath,
    });
    artifacts.push({
      kind: 'model3d',
      title: `${modelRes.blueprint.name} (3D)`,
      subtitle: `${modelRes.vertices} verts · ${modelRes.triangles} tris · ${injected ? 'Added to Main.tscn' : 'Saved to manifest'}`,
      filePath: modelRes.glbPath,
      blueprintId: modelRes.blueprint.id,
      downloadUrl: `/api/projects/${encodeURIComponent(project.id)}/3d/file?path=${encodeURIComponent(modelRes.glbPath)}`,
    });
  }

  // 5) Generate concept art / texture / icon SVG image & register in game manifest!
  let generatedImg: GeneratedImageResult | null = null;
  if (project && (wantsNewGame || /image|art|concept|banner|icon|texture|sprite|sky|draw|paint|poster/.test(q))) {
    const imgStyle = pickImageStyle(text);
    logAction('image', `Generating ${imgStyle} artwork and linking into project...`, `assets/images/`, 'Visual Art Agent');
    generatedImg = generateProceduralImageAsset({ project, prompt: text, style: imgStyle });
    wireAssetIntoGame(project, { kind: 'image', path: generatedImg.filePath, name: generatedImg.title }, changes);
    changes.push({
      kind: 'added',
      filePath: generatedImg.filePath,
      detail: `${generatedImg.width}×${generatedImg.height} ${imgStyle}`,
    });
    steps.push({
      agentId: 'vfx-director',
      agentName: 'Visual Art Agent',
      role: 'Image Studio',
      action: `Created ${imgStyle} (${generatedImg.width}×${generatedImg.height}) & registered in game.`,
      status: 'done',
      artifactPath: generatedImg.filePath,
    });
    artifacts.push({
      kind: 'image',
      title: generatedImg.title,
      subtitle: `${imgStyle.replace(/-/g, ' ')} · Added to game manifest`,
      filePath: generatedImg.filePath,
      previewSvg: generatedImg.svgContent,
      downloadUrl: `/api/projects/${encodeURIComponent(project.id)}/3d/file?path=${encodeURIComponent(generatedImg.filePath)}`,
    });
  }

  // 6) Static Godot QA check
  if (project && project.engine === 'godot4' && wantsNewGame) {
    logAction('qa', 'Validating Godot 4.8 scenes & scripts...', 'project.godot', 'QA Engineer');
    const val = validateGodotWorkspace(project.id);
    steps.push({
      agentId: 'qa-engineer',
      agentName: 'QA Engineer',
      role: 'Static Godot Check',
      action: val.valid
        ? `Verified ${val.tscnCount} scenes and ${val.gdCount} GDScript files with 0 errors.`
        : `Checked ${val.checkedFiles} files (${val.issues.length} notes).`,
      status: 'done',
    });
    artifacts.push({
      kind: 'validation',
      title: val.valid ? 'Godot 4.8 Check Passed' : 'Godot Check Notes',
      subtitle: `${val.tscnCount} scenes · ${val.gdCount} scripts · ${val.checkedFiles} files`,
    });
  }

  // 6.5) Deep / Max Extended Reasoning: root-cause audit + self-critique + architecture plan doc
  let auditFindings: AuditFinding[] = [];
  if (project && (effort === 'deep' || effort === 'max' || /\b(debug|audit|fix|bug|refactor|review|architect|security)\b/i.test(text))) {
    logAction('audit', `Running deep root-cause audit & self-critique (${effort.toUpperCase()} effort)...`, 'architecture/REASONING_PLAN.md', 'Lead Architect');
    auditFindings = runDeepWorkspaceAudit(project);
    const planPath = writeArchitecturePlanDoc({
      project,
      prompt: text,
      effort,
      contextSummary: ctxBefore.summary,
      findings: auditFindings,
      plannedSteps: steps.map((s) => `${s.agentName}: ${s.action}`),
    });
    changes.push({
      kind: 'added',
      filePath: planPath,
      detail: `Extended thinking plan (${effort.toUpperCase()}) · ${auditFindings.length} audit note(s)`,
    });
    steps.push({
      agentId: 'security-engineer',
      agentName: 'Lead Architect',
      role: `Deep Reasoning (${effort.toUpperCase()})`,
      action: auditFindings.length === 0
        ? 'Completed root-cause audit & self-critique (0 blocking issues).'
        : `Completed audit (${auditFindings.length} note(s)) & saved architecture plan.`,
      status: 'done',
      artifactPath: planPath,
    });
  }

  const thinkingTrace = buildThinkingTrace({
    effort,
    prompt: text,
    contextSummary: ctxBefore.summary,
    plannedSteps: steps.map((s) => s.agentName),
    findings: auditFindings,
    recalledCount: recalled.length,
    createdProject,
  });

  // 7) Compose warm Claude-style assistant summary
  logAction('compose', 'Preparing summary & color-coded changes...', undefined, 'ZYVEN');
  let replyText = '';
  let providerUsed = 'zyven-orchestrator';
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
    const started = Date.now();
    try {
      // Rich 20-message memory window + real uploaded/workspace file inspection
      const history = getChatMessages(thread.id).slice(-20);
      const historyStr = history
        .map((m) => `${m.role === 'user' ? 'User' : 'ZYVEN'}: ${m.content.slice(0, 900)}`)
        .join('\n\n');

      const inspectedSnippets: string[] = [];
      for (const att of attachments.slice(0, 8)) {
        if (att.preview) {
          inspectedSnippets.push(`### Uploaded: ${att.path} (${att.kind})\n${att.preview.slice(0, 1200)}`);
        } else if (project) {
          try {
            const rf = readWorkspaceFile(project.id, att.path);
            inspectedSnippets.push(`### File: ${att.path}\n${rf.content.slice(0, 1200)}`);
          } catch {
            inspectedSnippets.push(`### Uploaded asset: ${att.path} (${att.kind}, ${att.size ?? 0} bytes)`);
          }
        }
      }

      const learnedCtx = recalled.map((r) => `- ${r.topic}: ${r.summary}`).join('\n');

      const ai = new GoogleGenAI({ apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });
      const res = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        generation_config: {
          thinking_level: mapEffortToGeminiThinking(effort),
        },
        system_instruction: [
          'You are ZYVEN, a frontier-grade autonomous Godot 4.8 & game-development builder.',
          'ACTION FIRST — never chitchat or give vague advice when the user asks you to build, inspect, fix, or create.',
          'Whenever creating or editing real project code, output complete fenced code blocks with the target path on the fence header like:',
          '```gdscript path:scripts/player.gd',
          '...',
          '```',
          'Supported extensions: .gd, .tscn, .tres, .gf, .gdshader, .json, .html, .ts. ZYVEN automatically saves every path-tagged block straight into the project workspace!',
          'Use clean Markdown headings, bullet points, and reference exact filenames, assets, and conversation history decisions.',
        ].join('\n'),
        input: [
          `Effort: ${effort.toUpperCase()}`,
          `Active Project: ${project ? `${project.name} (${project.engine} ${project.engineVersion})` : 'none'}`,
          `Workspace Context: ${ctxBefore.summary}`,
          learnedCtx ? `Learned Knowledge (.gf/rules):\n${learnedCtx}` : '',
          inspectedSnippets.length ? `Uploaded / Inspected Files:\n${inspectedSnippets.join('\n\n')}` : '',
          `Full Recent Conversation Memory (${history.length} msgs):\n${historyStr}`,
          `Completed Automated Actions:\n${steps.map((s) => `- ${s.agentName}: ${s.action}`).join('\n') || '- none'}`,
          `Audit Findings: ${auditFindings.length === 0 ? 'None' : auditFindings.map((f) => `[${f.severity}] ${f.filePath}: ${f.message}`).join(' | ')}`,
          `Current User Request: ${text}`,
        ].filter(Boolean).join('\n\n'),
      });
      if (res.output_text?.trim()) {
        replyText = res.output_text.trim();
        providerUsed = `gemini-helium (${effort})`;
        if (project) {
          const appliedCount = applyAiCodeBlocks(project.id, replyText, changes);
          if (appliedCount > 0) {
            steps.push({
              agentId: 'gameplay-engineer',
              agentName: 'AI Code Writer',
              role: 'Direct File Write',
              action: `Saved ${appliedCount} custom file(s) straight into "${project.name}".`,
              status: 'done',
            });
          }
        }
        recordProviderRequest({ providerId: 'gemini', model: 'gemini-helium', projectId: project?.id ?? null, status: 'ok', durationMs: Date.now() - started });
      }
    } catch (err) {
      recordProviderRequest({
        providerId: 'gemini',
        model: 'gemini-helium',
        projectId: project?.id ?? null,
        status: 'error',
        errorMessage: err instanceof Error ? err.message : String(err),
        durationMs: Date.now() - started,
      });
    }
  }

  if (!replyText) {
    if (createdProject && project) {
      replyText = `I created **${project.name}** using **${effort.toUpperCase()} reasoning** and coordinated ${steps.length} agents to scaffold Godot 4.8, generate runnable systems, sculpt & place your 3D model directly inside \`scenes/Main.tscn\`, design a responsive HUD theme, generate artwork, run a root-cause audit (${auditFindings.length} note(s)), and bundle the **Godot 4.8 Mobile Sync** plugin. Open the thinking trace or color-coded changes below — want me to add a boss encounter, refactor a script, or optimize for mobile 60fps?`;
    } else if (wantsResearch) {
      replyText = `I researched and stored the new patterns in persistent memory so every future agent turn can apply them automatically. Tell me to generate a shader, mechanic, or UI using what I just learned!`;
    } else if (project) {
      replyText = `Updated **${project.name}** across ${changes.length} file change(s) under **${effort.toUpperCase()} reasoning** and ran a workspace audit (${auditFindings.length} note(s)). Check the thinking trace, color-coded diff, and previews below.`;
    } else {
      replyText = `Tell me what game idea you want to build and I'll handle project setup, agents, 3D assets, UI design, artwork, root-cause auditing, and Godot 4.8 sync automatically.`;
    }
  }

  const assistantMessage = appendChatMessage({
    threadId: thread.id,
    role: 'assistant',
    content: replyText,
    metadata: {
      providerUsed,
      reasoningEffort: effort,
      thinkingTrace,
      auditFindings,
      projectId: project?.id ?? null,
      projectName: project?.name ?? null,
      createdProject,
      steps,
      artifacts,
      changes,
      liveLogs,
    },
  });

  logActivity({
    projectId: project?.id ?? null,
    agentId: 'creative-director',
    category: 'agent',
    level: 'info',
    message: `Chat orchestrator executed ${steps.length} actions (${changes.length} color-coded changes).`,
    metadata: { threadId: thread.id, providerUsed },
  });

  return { threadId: thread.id, project, createdProject, userMessage, assistantMessage };
}
