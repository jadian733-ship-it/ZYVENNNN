import type { AgentProfile, PermissionMode, TaskRecord } from '../shared/types.ts';

export const AGENT_ROSTER: AgentProfile[] = [
  {
    id: 'creative-director',
    name: 'Creative Director',
    role: 'Vision, style consistency & quality review',
    department: 'direction',
    summary: 'Evaluates the game against the user vision, identifies missing loops, style mismatches, and ranks findings by impact.',
    capabilities: ['vision-review', 'task-planning', 'quality-critique', 'ux-consistency'],
    defaultTools: ['workspace.read', 'workspace.search', 'qa.run', 'memory.write'],
  },
  {
    id: 'technical-director',
    name: 'Technical Director',
    role: 'Architecture, engine constraints & integration',
    department: 'direction',
    summary: 'Owns modular system boundaries, engine selection, dependency ordering, and cross-agent integration reviews.',
    capabilities: ['architecture', 'engine-adapter', 'code-review', 'dependency-graph'],
    defaultTools: ['workspace.read', 'workspace.write', 'engine.validate', 'memory.write'],
  },
  {
    id: 'gameplay-engineer',
    name: 'Gameplay Engineer',
    role: 'Core rules, state loops & game systems',
    department: 'engineering',
    summary: 'Implements core gameplay loops, scoring, interactions, inventory, objectives, and save/load flows.',
    capabilities: ['systems-gen', 'core-loop', 'save-load', 'input-mapping'],
    defaultTools: ['workspace.read', 'workspace.write', 'generator.system'],
  },
  {
    id: 'movement-engineer',
    name: 'Movement Engineer',
    role: 'Generic locomotion, state transitions & controls',
    department: 'engineering',
    summary: 'Builds genre-appropriate locomotion state machines with buffering, touch/controller support, and surface feedback.',
    capabilities: ['locomotion', 'input-buffering', 'touch-controls', 'camera-response'],
    defaultTools: ['workspace.read', 'workspace.write', 'generator.system'],
  },
  {
    id: 'animation-director',
    name: 'Animation Director',
    role: 'State machines, timelines & animation events',
    department: 'content',
    summary: 'Configures character, object, environment, and UI animation graphs and connects events to gameplay.',
    capabilities: ['animation-timeline', 'blend-trees', 'animation-events'],
    defaultTools: ['workspace.read', 'workspace.write', 'generator.animation'],
  },
  {
    id: 'vfx-director',
    name: 'VFX Director',
    role: 'Particles, shaders & mobile budgets',
    department: 'content',
    summary: 'Builds particle pools, weather/ambient effects, emission settings, and enforces mobile overdraw budgets.',
    capabilities: ['particles', 'shaders', 'vfx-budget', 'quality-presets'],
    defaultTools: ['workspace.read', 'workspace.write', 'generator.vfx'],
  },
  {
    id: 'audio-director',
    name: 'Audio Director',
    role: 'Spatial cues, mixing & sound licensing',
    department: 'content',
    summary: 'Manages SFX, music, ambient cues, mixer buses, randomized variations, and license metadata.',
    capabilities: ['audio-mixer', 'spatial-cues', 'license-tracking'],
    defaultTools: ['workspace.read', 'workspace.write', 'generator.audio'],
  },
  {
    id: 'world-builder',
    name: 'World Builder',
    role: 'Scenes, modular layout & navigation regions',
    department: 'content',
    summary: 'Constructs scene hierarchies, spawn points, boundaries, lighting budgets, and level structure.',
    capabilities: ['scene-builder', 'navigation', 'level-streaming'],
    defaultTools: ['workspace.read', 'workspace.write', 'generator.world'],
  },
  {
    id: 'npc-engineer',
    name: 'NPC Intelligence Engineer',
    role: 'AI state machines, routines & distance budgets',
    department: 'engineering',
    summary: 'Implements NPC perception, schedules, dialogue hooks, and distance-based simulation budgets.',
    capabilities: ['npc-fsm', 'perception', 'schedules', 'lod-simulation'],
    defaultTools: ['workspace.read', 'workspace.write', 'generator.npc'],
  },
  {
    id: 'ui-ux-director',
    name: 'UI/UX Director',
    role: 'Adaptive HUD, safe areas & accessibility',
    department: 'content',
    summary: 'Designs context-sensitive HUDs, pause/settings menus, left/right-handed touch layouts, and safe-area compliance.',
    capabilities: ['adaptive-hud', 'mobile-layout', 'accessibility', 'menus'],
    defaultTools: ['workspace.read', 'workspace.write', 'generator.ui'],
  },
  {
    id: 'asset-manager',
    name: 'Asset Manager',
    role: 'Asset manifest, validation & broken refs',
    department: 'content',
    summary: 'Catalogs imported assets, validates formats, detects duplicates and broken references, and records licenses.',
    capabilities: ['asset-validation', 'ref-checking', 'duplicate-detection'],
    defaultTools: ['workspace.read', 'asset.register', 'qa.run'],
  },
  {
    id: 'performance-engineer',
    name: 'Performance Engineer',
    role: 'Device profiles, memory & draw-call limits',
    department: 'quality',
    summary: 'Evaluates CPU/memory/storage budgets across low-end, balanced, and high device profiles for Android.',
    capabilities: ['profiling', 'device-profiles', 'memory-bounds'],
    defaultTools: ['workspace.read', 'env.diagnostics', 'qa.run'],
  },
  {
    id: 'qa-engineer',
    name: 'QA Engineer',
    role: 'Automated validation & honest test reporting',
    department: 'quality',
    summary: 'Runs structure, syntax, scene, reference, and runtime checks with honest passed/failed/blocked/not_tested labels.',
    capabilities: ['qa-validation', 'syntax-check', 'regression-check'],
    defaultTools: ['workspace.read', 'qa.run', 'engine.validate'],
  },
  {
    id: 'security-engineer',
    name: 'Security Engineer',
    role: 'Sandbox boundaries, secrets & MCP trust gates',
    department: 'quality',
    summary: 'Audits project boundaries, secret redaction, dependency safety, and MCP least-privilege policies.',
    capabilities: ['boundary-audit', 'secret-scan', 'mcp-policy'],
    defaultTools: ['workspace.read', 'security.scan', 'mcp.audit'],
  },
  {
    id: 'release-manager',
    name: 'Release Manager',
    role: 'Packaging checks, changelog & release reports',
    department: 'quality',
    summary: 'Verifies export templates, versions builds, tracks real artifacts, and documents missing Termux dependencies.',
    capabilities: ['build-checks', 'changelog', 'artifact-tracking'],
    defaultTools: ['workspace.read', 'build.run', 'env.diagnostics'],
  },
];

export const PERMISSION_MODE_DETAILS: Record<
  PermissionMode,
  { label: string; summary: string; autoApproveWorkspaceWrites: boolean; autoApproveSafeTools: boolean }
> = {
  ASSISTED: {
    label: 'Assisted',
    summary: 'Inspects and plans freely. Requests user approval before significant file writes or external MCP tool calls.',
    autoApproveWorkspaceWrites: false,
    autoApproveSafeTools: false,
  },
  AUTONOMOUS: {
    label: 'Autonomous',
    summary: 'Creates and edits files and runs approved tools inside the authorized workspace. Asks before destructive or external actions.',
    autoApproveWorkspaceWrites: true,
    autoApproveSafeTools: true,
  },
  DIRECTOR: {
    label: 'Director',
    summary: 'Coordinates agents and selects creative/technical implementation details within workspace boundaries and spending/security gates.',
    autoApproveWorkspaceWrites: true,
    autoApproveSafeTools: true,
  },
};

export function getAgentById(id: string): AgentProfile | undefined {
  return AGENT_ROSTER.find((a) => a.id === id);
}

/**
 * Returns queued tasks whose dependencies are all completed.
 */
export function getReadyTasks(tasks: TaskRecord[]): TaskRecord[] {
  const completedIds = new Set(tasks.filter((t) => t.status === 'completed').map((t) => t.id));
  return tasks.filter(
    (t) => t.status === 'queued' && t.dependsOn.every((depId) => completedIds.has(depId))
  );
}

/**
 * Detects file-edit conflicts between active (queued/running/paused/waiting_approval) tasks.
 */
export function detectFileConflicts(tasks: TaskRecord[]): Array<{ file: string; taskIds: string[]; taskTitles: string[] }> {
  const active = tasks.filter((t) =>
    t.status === 'running' || t.status === 'queued' || t.status === 'waiting_approval'
  );
  const byFile = new Map<string, TaskRecord[]>();
  for (const task of active) {
    for (const file of task.targetFiles) {
      const normalized = file.replace(/^\/+/, '');
      const list = byFile.get(normalized) ?? [];
      list.push(task);
      byFile.set(normalized, list);
    }
  }
  const conflicts: Array<{ file: string; taskIds: string[]; taskTitles: string[] }> = [];
  for (const [file, list] of byFile.entries()) {
    if (list.length > 1) {
      conflicts.push({
        file,
        taskIds: list.map((t) => t.id),
        taskTitles: list.map((t) => t.title),
      });
    }
  }
  return conflicts;
}

/**
 * Detects cycles in a task dependency graph using DFS coloring.
 */
export function hasDependencyCycle(tasks: Array<{ id: string; dependsOn: string[] }>): boolean {
  const map = new Map<string, string[]>();
  for (const t of tasks) map.set(t.id, t.dependsOn);
  const state = new Map<string, 0 | 1 | 2>();

  const dfs = (id: string): boolean => {
    const s = state.get(id) ?? 0;
    if (s === 1) return true;
    if (s === 2) return false;
    state.set(id, 1);
    for (const dep of map.get(id) ?? []) {
      if (map.has(dep) && dfs(dep)) return true;
    }
    state.set(id, 2);
    return false;
  };

  for (const t of tasks) {
    if (dfs(t.id)) return true;
  }
  return false;
}
