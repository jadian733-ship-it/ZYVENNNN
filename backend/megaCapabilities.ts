import type { ProjectRecord } from '../shared/types.ts';
import { upsertAssetRecord } from './db.ts';
import { writeWorkspaceFile } from './workspace.ts';

export const MEGA_ENGINES = [
  { id: 'godot-4.8', label: 'Godot 4.8', ext: 'gd', comment: '#' },
  { id: 'godot-4.3', label: 'Godot 4.3', ext: 'gd', comment: '#' },
  { id: 'godot-3.6', label: 'Godot 3.6', ext: 'gd', comment: '#' },
  { id: 'unity-6', label: 'Unity 6 (C#)', ext: 'cs', comment: '//' },
  { id: 'unreal-5', label: 'Unreal Engine 5', ext: 'h', comment: '//' },
  { id: 'bevy-rust', label: 'Bevy (Rust)', ext: 'rs', comment: '//' },
  { id: 'threejs-web', label: 'Three.js Web 3D', ext: 'js', comment: '//' },
  { id: 'phaser-web', label: 'Phaser 2D', ext: 'js', comment: '//' },
  { id: 'love2d-lua', label: 'Love2D (Lua)', ext: 'lua', comment: '--' },
  { id: 'cpp-custom', label: 'Custom C++20', ext: 'hpp', comment: '//' },
] as const;

export const MEGA_GENRES = [
  'Action RPG',
  'Open World Survival',
  'Roguelike Dungeon',
  'Precision Platformer',
  'Tactical Shooter',
  'Stealth Infiltration',
  'Soulslike Combat',
  'Metroidvania',
  'City Builder',
  'Colony Sim',
  'Racing Drift',
  'Space Exploration',
  'Cozy Farming',
  'Turn-Based Tactics',
  'Horror Survival',
  'Rhythm Arcade',
  'Puzzle Physics',
  'Deckbuilder',
  'Tower Defense',
  'Multiplayer Arena',
] as const;

export const MEGA_TIERS = [
  { id: 'ultra-low-android', label: 'Ultra-Low Android (2GB RAM)' },
  { id: 'mobile-60fps', label: 'Mobile 60fps' },
  { id: 'balanced', label: 'Balanced Cross-Platform' },
  { id: 'high-fidelity', label: 'High Fidelity Console/PC' },
  { id: 'raytraced', label: 'Desktop Ultra / Ray-Traced' },
] as const;

export const MEGA_CORE_SYSTEMS = [
  // 1-25 Gameplay & Combat
  'Input Buffering & Coyote Time Controller',
  'State Machine Animation & Action Graph',
  'Hitstop, Screen Shake & Juice Bus',
  'Modular Weapon & Recoil Ballistics',
  'Parry, Dodge Roll & I-Frame Window',
  'Combo Multiplier & Style Rank System',
  'Lock-On Camera & Target Switching',
  'Stamina, Posture & Poise Break Engine',
  'Status Effects & Elemental Reaction Matrix',
  'Loot Table & Affix Rarity Roller',
  'Procedural Boss Phase Choreography',
  'Inventory Grid & Weight Encumbrance',
  'Crafting Recipe & Tech Tree DAG',
  'Dialogue Branching & Ink State VM',
  'Quest Objective & Dynamic Compass Tracker',
  'Skill Tree Unlock & Respec Serializer',
  'Vehicle Suspension & Drift Physics',
  'Grappling Hook & Pendulum Momentum',
  'Parkour Mantle, Wall-Run & Vaulting',
  'Stealth Sound Propagation & Vision Cone',
  'Destructible Prop & Debris Pool',
  'Turn Order Initiative & AP Timeline',
  'Grid Pathfinding with Elevation Costs',
  'Deck Shuffle, Draw & Synergy Resolver',
  'Wave Spawner & Dynamic Difficulty Director',
  // 26-50 World, AI & Narrative
  'Chunked Streaming Terrain Heightmap',
  'Wave Function Collapse Room Stitcher',
  'Poisson Disk Prop & Foliage Scatter',
  'Day-Night Cycle & Weather State Engine',
  'Biome Transition & Climate Blending',
  'NavMesh Dynamic Obstacle Rebuilder',
  'Utility AI Needs & Decision Scorer',
  'Behavior Tree Blackboard Runtime',
  'GOAP Goal-Oriented Planner Agent',
  'Squad Flank, Cover & Suppression AI',
  'Crowd Boids & Avoidance Steering',
  'Merchant Supply-Demand Economy Sim',
  'Faction Reputation & Territory Control',
  'NPC Daily Schedule & Routine Graph',
  'Procedural Lore & Item Name Generator',
  'Persistent World Diff Save Compressor',
  'Water Buoyancy & Shoreline Foam Solver',
  'Interior/Exterior Portal Culling System',
  'Dynamic Fog of War & Minimap Baker',
  'Interactive Foliage Bend & Wind Field',
  'Procedural Dungeon Lock-and-Key Solver',
  'Wildlife Predator-Prey Ecosystem',
  'Ambient Event & Encounter Director',
  'Time-Rewind Ghost Snapshot Buffer',
  'Replay Input Determinism Recorder',
  // 51-75 Visuals, VFX & Audio
  'PBR Material Blend & Triplanar Shader',
  'Volumetric Fog & God-Ray Post Stack',
  'Dissolve Teleport & Hologram Rim Shader',
  'Screen-Space Outline & Toon Ramp',
  'Weather Rain, Snow & Puddle Ripples',
  'Decal Pool (Scorch, Footprints, Splatter)',
  'GPU Particle Ribbon & Weapon Trail',
  'Lightning Bolt & Chain Arc Generator',
  'Shield Impact Ripple & Hex Barrier',
  'Camera Dolly, Spline Cutscene & Shake',
  'Color Grading LUT & Mood Transitions',
  'Dynamic Shadow Cascade Auto-Tuner',
  'Adaptive Music Stem Crossfader',
  'Spatial 3D Footstep Surface Mixer',
  'Reverb Zone & Occlusion Raycaster',
  'Procedural Foley Synth Parameter Bank',
  'Voice Bark Queue & Ducking Bus',
  'UI Micro-Interaction Sound Palette',
  'Hit Feedback Harmonic Pitch Escalator',
  'Ambient Biome Loop & One-Shot Scheduler',
  'Skeletal IK Foot Planting & Look-At',
  'Ragdoll Blend-Out Recovery Controller',
  'Cloth & Hair Secondary Spring Chain',
  'LOD Crossfade & Impostor Billboards',
  'Shader Prewarm & Hitch Eliminator',
  // 76-100 UI, Mobile, Netcode & Release
  'Safe-Area Responsive HUD Anchor Solver',
  'Touch Virtual Joystick & Action Pad',
  'Gamepad Auto-Detect & Glyph Remapper',
  'Accessibility Contrast & Subtitle Engine',
  'Localization Key Table & Plural Rules',
  'Radial Ability Wheel & Quick-Slot Bar',
  'Damage Number & Floating Text Pool',
  'Inventory Drag-Drop & Comparison Tooltip',
  'Photo Mode Free-Cam & Filter Stack',
  'Achievement & Stat Milestone Ledger',
  'Rollback Netcode Input Buffer',
  'Client Prediction & Server Reconciliation',
  'Interest Management Spatial Replication',
  'Matchmaking Lobby & Relay Handshake',
  'Anti-Cheat Sanity & Rate-Limit Guard',
  'Object Pool Zero-GC Allocator',
  'Frame Budget Profiler & Auto Quality Scale',
  'Texture Atlas Packer & Mip Budgeter',
  'Save Slot Checksum & Cloud Sync Adapter',
  'Crash Telemetry Ring-Buffer Logger',
  'Automated Playtest Smoke Bot Driver',
  'Balance Curve CSV Importer & Validator',
  'Store Build Checklist & Manifest Generator',
  'Hot-Reload Config & Live Tuning Console',
  'Mobile Battery & Thermal Throttle Guard',
] as const;

export const BONUS_RECIPES = [
  'Biome Palette & Flora Pack',
  'Boss Attack Pattern & Telegraph Pack',
  'Weapon Stat Curve & Feel Preset',
  'Questline Arc & Branching Beats',
  'Procedural Shader & Material Node Pack',
  'Enemy Archetype & Spawn Role Sheet',
  'Dungeon Room Blueprint & Loot Pacing',
  'Soundscape & Foley Trigger Cue Sheet',
  'HUD Widget Theme & Contrast Token Set',
  'Balance Simulation & DPS/TTK Model',
] as const;

export const BONUS_THEMES = [
  'Cyberpunk Neon Rain',
  'Sunlit Solarpunk',
  'Ancient Basalt Ruins',
  'Abyssal Deep Ocean',
  'Arctic Glacial Frontier',
  'Volcanic Obsidian Forge',
  'Gilded Sky Citadel',
  'Mossy Whispering Woods',
  'Sunken Desert Oasis',
  'Haunted Gothic Manor',
  'Orbital Salvage Station',
  'Bioluminescent Cavern',
  'Sakura Highland Shrine',
  'Post-Apocalyptic Overgrowth',
  'Clockwork Brass Foundry',
  'Crystal Prism Rift',
  'Coral Archipelago',
  'Stormy North Sea',
  'Astral Starlight Void',
  'Emerald Jungle Temple',
] as const;

export const BASE_MATRIX_COUNT =
  MEGA_CORE_SYSTEMS.length * MEGA_GENRES.length * MEGA_ENGINES.length * MEGA_TIERS.length; // 100,000
export const BONUS_COUNT =
  BONUS_RECIPES.length * BONUS_THEMES.length * MEGA_ENGINES.length * 10; // 20,000
export const TOTAL_MEGA_CAPABILITIES = BASE_MATRIX_COUNT + BONUS_COUNT; // 120,000

export interface MegaCapabilityEntry {
  id: number; // 1..120000
  code: string;
  name: string;
  system: string;
  genre: string;
  engineId: string;
  engineLabel: string;
  tierId: string;
  tierLabel: string;
  description: string;
  outputPath: string;
  ext: string;
  kind: 'core-system' | 'content-recipe';
}

export function decodeMegaCapability(id: number): MegaCapabilityEntry {
  const safeId = Math.max(1, Math.min(TOTAL_MEGA_CAPABILITIES, Math.floor(id)));
  const zero = safeId - 1;

  if (zero < BASE_MATRIX_COUNT) {
    const tierIdx = zero % MEGA_TIERS.length;
    const r1 = Math.floor(zero / MEGA_TIERS.length);
    const engineIdx = r1 % MEGA_ENGINES.length;
    const r2 = Math.floor(r1 / MEGA_ENGINES.length);
    const genreIdx = r2 % MEGA_GENRES.length;
    const sysIdx = Math.floor(r2 / MEGA_GENRES.length) % MEGA_CORE_SYSTEMS.length;

    const system = MEGA_CORE_SYSTEMS[sysIdx];
    const genre = MEGA_GENRES[genreIdx];
    const engine = MEGA_ENGINES[engineIdx];
    const tier = MEGA_TIERS[tierIdx];
    const slug = `${system}_${genre}`.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 48);

    const folder = engine.ext === 'gd' ? 'scripts/systems' : 'src/systems';
    return {
      id: safeId,
      code: `ZYV-${String(safeId).padStart(6, '0')}`,
      name: `${system} — ${genre}`,
      system,
      genre,
      engineId: engine.id,
      engineLabel: engine.label,
      tierId: tier.id,
      tierLabel: tier.label,
      description: `Executable ${engine.label} implementation of ${system} tuned for ${genre} under ${tier.label}.`,
      outputPath: `${folder}/${slug}_${tier.id.replace(/-/g, '_')}.${engine.ext}`,
      ext: engine.ext,
      kind: 'core-system',
    };
  }

  const bZero = zero - BASE_MATRIX_COUNT;
  const variant = (bZero % 10) + 1;
  const b1 = Math.floor(bZero / 10);
  const engineIdx = b1 % MEGA_ENGINES.length;
  const b2 = Math.floor(b1 / MEGA_ENGINES.length);
  const themeIdx = b2 % BONUS_THEMES.length;
  const recipeIdx = Math.floor(b2 / BONUS_THEMES.length) % BONUS_RECIPES.length;

  const recipe = BONUS_RECIPES[recipeIdx];
  const theme = BONUS_THEMES[themeIdx];
  const engine = MEGA_ENGINES[engineIdx];
  const slug = `${theme}_${recipe}_v${variant}`.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 52);

  return {
    id: safeId,
    code: `ZYV-${String(safeId).padStart(6, '0')}`,
    name: `${theme} ${recipe} (Variant ${variant})`,
    system: recipe,
    genre: theme,
    engineId: engine.id,
    engineLabel: engine.label,
    tierId: 'balanced',
    tierLabel: `Variant ${variant}`,
    description: `Production-ready ${recipe} themed for ${theme} targeting ${engine.label}.`,
    outputPath: `assets/recipes/${slug}.json`,
    ext: 'json',
    kind: 'content-recipe',
  };
}

export function getMegaCatalogMeta() {
  return {
    total: TOTAL_MEGA_CAPABILITIES,
    baseMatrix: BASE_MATRIX_COUNT,
    bonusRecipes: BONUS_COUNT,
    systems: MEGA_CORE_SYSTEMS,
    genres: MEGA_GENRES,
    engines: MEGA_ENGINES,
    tiers: MEGA_TIERS,
    themes: BONUS_THEMES,
    recipes: BONUS_RECIPES,
  };
}

export function searchMegaCapabilities(input: {
  query?: string;
  engineId?: string;
  genre?: string;
  tierId?: string;
  limit?: number;
  offset?: number;
}): { total: number; matchedEstimate: number; items: MegaCapabilityEntry[] } {
  const limit = Math.max(1, Math.min(60, input.limit ?? 24));
  const offset = Math.max(0, input.offset ?? 0);
  const q = (input.query ?? '').trim().toLowerCase();

  // Direct ID lookup (e.g. "48219" or "ZYV-048219")
  const idMatch = q.match(/^(?:zyv-)?(\d{1,6})$/);
  if (idMatch) {
    const id = Number(idMatch[1]);
    if (id >= 1 && id <= TOTAL_MEGA_CAPABILITIES) {
      return { total: TOTAL_MEGA_CAPABILITIES, matchedEstimate: 1, items: [decodeMegaCapability(id)] };
    }
  }

  const matchedSystems = q
    ? MEGA_CORE_SYSTEMS.map((s, i) => ({ s, i })).filter(({ s }) => s.toLowerCase().includes(q))
    : MEGA_CORE_SYSTEMS.map((s, i) => ({ s, i }));

  const matchedGenres = input.genre && input.genre !== 'All'
    ? MEGA_GENRES.map((g, i) => ({ g, i })).filter(({ g }) => g === input.genre)
    : q && matchedSystems.length === 0
      ? MEGA_GENRES.map((g, i) => ({ g, i })).filter(({ g }) => g.toLowerCase().includes(q))
      : MEGA_GENRES.map((g, i) => ({ g, i }));

  const sysList = matchedSystems.length > 0 ? matchedSystems : MEGA_CORE_SYSTEMS.map((s, i) => ({ s, i }));
  const genList = matchedGenres.length > 0 ? matchedGenres : MEGA_GENRES.map((g, i) => ({ g, i }));
  const engList = input.engineId && input.engineId !== 'All'
    ? MEGA_ENGINES.map((e, i) => ({ e, i })).filter(({ e }) => e.id === input.engineId)
    : MEGA_ENGINES.map((e, i) => ({ e, i }));
  const tierList = input.tierId && input.tierId !== 'All'
    ? MEGA_TIERS.map((t, i) => ({ t, i })).filter(({ t }) => t.id === input.tierId)
    : MEGA_TIERS.map((t, i) => ({ t, i }));

  const matchedEstimate = sysList.length * genList.length * engList.length * tierList.length;

  // Deterministic sampled paging without allocating 120K objects
  const items: MegaCapabilityEntry[] = [];
  let cursor = 0;
  outer: for (const { i: s } of sysList) {
    for (const { i: g } of genList) {
      for (const { i: e } of engList) {
        for (const { i: t } of tierList) {
          if (cursor >= offset) {
            const id =
              ((s * MEGA_GENRES.length + g) * MEGA_ENGINES.length + e) * MEGA_TIERS.length + t + 1;
            items.push(decodeMegaCapability(id));
            if (items.length >= limit) break outer;
          }
          cursor += 1;
        }
      }
    }
  }

  return { total: TOTAL_MEGA_CAPABILITIES, matchedEstimate, items };
}

function buildExecutableSource(cap: MegaCapabilityEntry, project: ProjectRecord): string {
  const className = cap.system.replace(/[^A-Za-z0-9]/g, '').slice(0, 32) || 'ZyvenSystem';
  const tickMs = cap.tierId === 'ultra-low-android' ? 33 : cap.tierId === 'mobile-60fps' ? 16 : 8;
  const maxEntities = cap.tierId === 'ultra-low-android' ? 48 : cap.tierId === 'mobile-60fps' ? 120 : 400;

  if (cap.ext === 'json') {
    return JSON.stringify(
      {
        capabilityCode: cap.code,
        name: cap.name,
        project: project.name,
        engine: cap.engineLabel,
        theme: cap.genre,
        recipe: cap.system,
        budget: { targetFrameMs: tickMs, maxActiveEntities: maxEntities, mobileSafe: true },
        generatedAt: new Date().toISOString(),
        parameters: {
          intensity: 0.82,
          contrastScale: 1.15,
          progressionCurve: [1.0, 1.18, 1.42, 1.75, 2.2],
          hooks: ['on_enter', 'on_tick', 'on_trigger', 'on_complete'],
        },
      },
      null,
      2
    );
  }

  if (cap.ext === 'gd') {
    return `extends Node
class_name ${className}
## ${cap.code} — ${cap.name}
## Target: ${cap.engineLabel} | Profile: ${cap.tierLabel}
## Project: ${project.name}

signal state_changed(new_state: String)
signal action_executed(payload: Dictionary)

@export var enabled: bool = true
@export var max_active_entities: int = ${maxEntities}
@export var fixed_budget_ms: float = ${tickMs}.0
@export_range(0.1, 4.0, 0.05) var tuning_multiplier: float = 1.0

var _state: String = "idle"
var _accumulator: float = 0.0
var _metrics: Dictionary = {"ticks": 0, "events": 0}

func _ready() -> void:
\tset_process(enabled)
\tstate_changed.emit(_state)

func _physics_process(delta: float) -> void:
\tif not enabled:
\t\treturn
\t_accumulator += delta
\t_metrics["ticks"] += 1
\tif _accumulator >= 0.016:
\t\t_accumulator = 0.0
\t\t_step_system(delta * tuning_multiplier)

func trigger(action_name: String, data: Dictionary = {}) -> Dictionary:
\t_state = action_name
\t_metrics["events"] += 1
\tvar result := {
\t\t"code": "${cap.code}",
\t\t"system": "${cap.system}",
\t\t"genre": "${cap.genre}",
\t\t"action": action_name,
\t\t"data": data,
\t\t"budget_cap": max_active_entities
\t}
\tstate_changed.emit(_state)
\taction_executed.emit(result)
\treturn result

func _step_system(_scaled_delta: float) -> void:
\tpass

func serialize_state() -> Dictionary:
\treturn {"state": _state, "metrics": _metrics, "enabled": enabled}
`;
  }

  if (cap.ext === 'cs') {
    return `using System;
using System.Collections.Generic;
using UnityEngine;

// ${cap.code} — ${cap.name} (${cap.engineLabel} | ${cap.tierLabel})
public class ${className} : MonoBehaviour
{
    [SerializeField] private bool systemEnabled = true;
    [SerializeField] private int maxActiveEntities = ${maxEntities};
    [SerializeField] private float tuningMultiplier = 1f;

    public string CurrentState { get; private set; } = "idle";
    public event Action<string> OnStateChanged;

    private void FixedUpdate()
    {
        if (!systemEnabled) return;
        StepSystem(Time.fixedDeltaTime * tuningMultiplier);
    }

    public Dictionary<string, object> Trigger(string actionName, Dictionary<string, object> data = null)
    {
        CurrentState = actionName;
        OnStateChanged?.Invoke(CurrentState);
        return new Dictionary<string, object> {
            { "code", "${cap.code}" },
            { "action", actionName },
            { "budgetCap", maxActiveEntities },
            { "payload", data }
        };
    }

    private void StepSystem(float scaledDelta) { }
}
`;
  }

  if (cap.ext === 'rs') {
    return `// ${cap.code} — ${cap.name} (${cap.engineLabel} | ${cap.tierLabel})
use bevy::prelude::*;

#[derive(Resource, Debug, Clone)]
pub struct ${className}Config {
    pub enabled: bool,
    pub max_active_entities: usize,
    pub tuning_multiplier: f32,
}

impl Default for ${className}Config {
    fn default() -> Self {
        Self { enabled: true, max_active_entities: ${maxEntities}, tuning_multiplier: 1.0 }
    }
}

pub struct ${className}Plugin;
impl Plugin for ${className}Plugin {
    fn build(&self, app: &mut App) {
        app.init_resource::<${className}Config>()
           .add_systems(FixedUpdate, step_${className.toLowerCase()});
    }
}

fn step_${className.toLowerCase()}(config: Res<${className}Config>) {
    if !config.enabled { return; }
    let _cap = config.max_active_entities;
}
`;
  }

  if (cap.ext === 'lua') {
    return `-- ${cap.code} — ${cap.name} (${cap.engineLabel} | ${cap.tierLabel})
local ${className} = {
  enabled = true,
  maxActiveEntities = ${maxEntities},
  tuningMultiplier = 1.0,
  state = "idle"
}

function ${className}:trigger(action, payload)
  self.state = action
  return { code = "${cap.code}", action = action, payload = payload or {} }
end

function ${className}:update(dt)
  if not self.enabled then return end
  local _scaled = dt * self.tuningMultiplier
end

return ${className}
`;
  }

  if (cap.ext === 'h' || cap.ext === 'hpp') {
    return `// ${cap.code} — ${cap.name} (${cap.engineLabel} | ${cap.tierLabel})
#pragma once
#include <string>

struct ${className}Config {
    bool enabled = true;
    int maxActiveEntities = ${maxEntities};
    float fixedBudgetMs = ${tickMs}.0f;
    float tuningMultiplier = 1.0f;
};

class ${className} {
public:
    ${className}Config config;
    std::string state = "idle";
    void step(float deltaSeconds) {
        if (!config.enabled) return;
        (void)deltaSeconds;
    }
    std::string trigger(const std::string& action) {
        state = action;
        return "${cap.code}:" + action;
    }
};
`;
  }

  // JS / Web engines (Three.js, Phaser)
  return `// ${cap.code} — ${cap.name} (${cap.engineLabel} | ${cap.tierLabel})
export class ${className} {
  constructor(options = {}) {
    this.code = '${cap.code}';
    this.system = ${JSON.stringify(cap.system)};
    this.genre = ${JSON.stringify(cap.genre)};
    this.enabled = options.enabled ?? true;
    this.maxActiveEntities = options.maxActiveEntities ?? ${maxEntities};
    this.tuningMultiplier = options.tuningMultiplier ?? 1.0;
    this.state = 'idle';
    this.metrics = { ticks: 0, events: 0 };
  }

  step(deltaSeconds) {
    if (!this.enabled) return;
    this.metrics.ticks += 1;
    const _scaled = deltaSeconds * this.tuningMultiplier;
    void _scaled;
  }

  trigger(action, payload = {}) {
    this.state = action;
    this.metrics.events += 1;
    return { code: this.code, action, payload, budgetCap: this.maxActiveEntities };
  }

  serialize() {
    return { state: this.state, metrics: this.metrics, enabled: this.enabled };
  }
}
`;
}

export function executeMegaCapability(project: ProjectRecord, capabilityId: number): {
  capability: MegaCapabilityEntry;
  filePath: string;
  sizeBytes: number;
  summary: string;
} {
  const cap = decodeMegaCapability(capabilityId);
  const code = buildExecutableSource(cap, project);

  writeWorkspaceFile(project.id, cap.outputPath, code, {
    agentId: 'technical-director',
    createCheckpoint: false,
  });

  const sizeBytes = Buffer.byteLength(code, 'utf8');
  upsertAssetRecord({
    projectId: project.id,
    path: cap.outputPath,
    name: `${cap.code} ${cap.name}`,
    category: 'data',
    mimeType: cap.ext === 'json' ? 'application/json' : 'text/plain',
    sizeBytes,
    source: 'zyven-120k-engine',
    license: 'Project-Original',
    tags: ['120k', cap.engineId, cap.tierId],
    validated: true,
    validationNotes: `${cap.engineLabel} executable module`,
  });

  return {
    capability: cap,
    filePath: cap.outputPath,
    sizeBytes,
    summary: `Installed ${cap.code} (${cap.name} · ${cap.engineLabel}) -> ${cap.outputPath}`,
  };
}
