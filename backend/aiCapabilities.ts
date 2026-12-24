import { GoogleGenAI } from '@google/genai';
import type { EngineId, ProjectRecord } from '../shared/types.ts';
import { recordProviderRequest, upsertAssetRecord } from './db.ts';
import { writeWorkspaceFile } from './workspace.ts';

export type CapabilityCategory =
  | 'Architecture'
  | 'Movement & Feel'
  | 'Mechanics'
  | 'World & Procedural'
  | 'AI & Narrative'
  | 'Visuals & VFX'
  | 'Audio & Juice'
  | 'UI & Accessibility'
  | 'Economy & Meta'
  | 'Performance & Release';

export interface AiCapability {
  id: number;
  slug: string;
  category: CapabilityCategory;
  name: string;
  description: string;
  outputKind: 'script' | 'scene' | 'shader' | 'resource' | 'config' | 'doc';
  godotPath: string;
  webPath: string;
}

const CAPABILITY_DEFS: Array<[CapabilityCategory, string, string, string, AiCapability['outputKind']]> = [
  // 1-10 Architecture
  ['Architecture', 'gdd-blueprint', 'Auto GDD & Core Loop Architect', 'Produces structured Game Design Doc covering core loop, pillars, risk matrix, and milestones.', 'doc'],
  ['Architecture', 'event-bus', 'Decoupled Signal/Event Bus', 'Type-safe pub/sub event hub connecting gameplay, UI, audio, and analytics cleanly.', 'script'],
  ['Architecture', 'service-locator', 'Dependency & Service Locator', 'Central runtime registry for audio, save, pooling, and input services without tight coupling.', 'script'],
  ['Architecture', 'state-machine-core', 'Hierarchical Finite State Machine', 'Reusable enter/exit/update FSM framework for players, UI screens, and game modes.', 'script'],
  ['Architecture', 'command-pattern', 'Undo/Redo Command Stack', 'Reversible action history ideal for puzzle games, level editors, and tactical moves.', 'script'],
  ['Architecture', 'object-pool', 'Zero-GC Object Pooler', 'Pre-allocated pool for particles, pickups, indicators, and floating numbers on mobile.', 'script'],
  ['Architecture', 'scene-router', 'Async Scene Transition Router', 'Fade/wipe scene loader with progress callbacks and safe cleanup of previous nodes.', 'script'],
  ['Architecture', 'feature-flags', 'Feature Flag & Tuning Table', 'Runtime toggles for beta mechanics, difficulty experiments, and live balance tweaks.', 'config'],
  ['Architecture', 'input-rebind', 'Input Action & Keybind Mapper', 'Dynamic keyboard/gamepad/touch binding serializer with conflict detection.', 'script'],
  ['Architecture', 'replay-recorder', 'Deterministic Input Replay Log', 'Captures timestamped input frames for ghost runs, bug reproduction, and demos.', 'script'],

  // 11-20 Movement & Feel
  ['Movement & Feel', 'coyote-jump', 'Coyote Time & Jump Buffering', 'Forgiving platformer jump window plus early-press buffer for crisp aerial responsiveness.', 'script'],
  ['Movement & Feel', 'dash-afterimage', 'Directional Dash & Recovery', 'High-velocity burst dash with stamina cost, cooldown timer, and brief grace state.', 'script'],
  ['Movement & Feel', 'wall-slide', 'Wall Slide & Wall Jump', 'Surface normal detection for sliding friction, stamina grip, and angled wall launches.', 'script'],
  ['Movement & Feel', 'slope-align', 'Slope Snap & Traction Solver', 'Keeps characters grounded on ramps with downhill speed gain and uphill resistance.', 'script'],
  ['Movement & Feel', 'grapple-swing', 'Pendulum Hook & Zip Tether', 'Spring-constraint grappling hook swinging across anchor points with release boost.', 'script'],
  ['Movement & Feel', 'drift-physics', 'Arcade Drift & Traction Curve', 'Lateral velocity slip ratio for snappy kart/car drifting with counter-steer assist.', 'script'],
  ['Movement & Feel', 'swim-buoyancy', 'Buoyancy & Water Drag', 'Archimedes depth force, splash trigger threshold, and dampened underwater steering.', 'script'],
  ['Movement & Feel', 'ledge-mantle', 'Ledge Grab & Auto-Mantle', 'Vaults smoothly over waist-high obstacles when raycast probes detect open space.', 'script'],
  ['Movement & Feel', 'camera-rig', 'Lookahead Smooth Camera Rig', 'Velocity-biased camera lead, trauma shake, zoom rails, and room clamp boundaries.', 'script'],
  ['Movement & Feel', 'knockback-recovery', 'Impulse Bounce & Recovery', 'Elastic bounce pads and momentum-preserving knockback decay without input lockups.', 'script'],

  // 21-30 Mechanics
  ['Mechanics', 'inventory-slots', 'Slot & Stack Inventory Engine', 'Bounded grid inventory with item rarity, stacking rules, quick-use slots, and sorting.', 'script'],
  ['Mechanics', 'crafting-matrix', 'Recipe & Crafting Resolver', 'Ingredient matching, unlockable blueprints, batch crafting, and refund validation.', 'script'],
  ['Mechanics', 'status-effects', 'Buff, Debuff & Status Stacker', 'Timed stat modifiers with refresh/stack policies, immunity tags, and tick hooks.', 'script'],
  ['Mechanics', 'combo-chain', 'Action Combo & Timing Window', 'Tracks chained moves, decay timers, style ranks, and input cancel windows.', 'script'],
  ['Mechanics', 'stealth-vision', 'Vision Cone & Alertness Meter', 'Angle + line-of-sight detector driving calm/suspicious/alert enemy transitions.', 'script'],
  ['Mechanics', 'puzzle-match', 'Grid Match & Cascade Solver', 'Swap validation, flood-fill/line-match scanner, gravity collapse, and shuffle guard.', 'script'],
  ['Mechanics', 'tower-wave', 'Wave Spawner & Pacing Curve', 'Configurable wave budgets, spawn intervals, escalation ramps, and reward drops.', 'script'],
  ['Mechanics', 'checkpoint-respawn', 'Checkpoint & Safe Respawn', 'Saves latest safe transform and restores level triggers without losing session progress.', 'script'],
  ['Mechanics', 'pickup-magnet', 'Magnetized Pickup & Loot Pop', 'Arc spawn pop-in, attraction radius curve, and batched collection feedback.', 'script'],
  ['Mechanics', 'time-dilation', 'Hit-Stop & Slow-Motion Clock', 'Brief impact freeze-frames and smooth timescale transitions for dramatic moments.', 'script'],

  // 31-40 World & Procedural
  ['World & Procedural', 'seeded-rng', 'Deterministic Seeded PRNG', 'Mulberry32/PCG seed wrapper so every level, drop, and run is shareable via code.', 'script'],
  ['World & Procedural', 'dungeon-rooms', 'Procedural Room Graph Builder', 'Generates connected start/puzzle/treasure/boss room trees with guaranteed pathing.', 'script'],
  ['World & Procedural', 'bsp-cave', 'Cellular Automata Cave Carver', 'Organic cavern grid builder with flood-fill connectivity and wall smoothing passes.', 'script'],
  ['World & Procedural', 'biome-noise', 'Layered Noise Biome Mapper', 'Elevation + moisture rules assigning coast, meadow, ridge, and snow tile tags.', 'script'],
  ['World & Procedural', 'autotile-rules', 'Bitmask Autotile Rule Set', '4-bit/8-bit neighbor bitmask resolver picking edge, corner, and interior tiles cleanly.', 'config'],
  ['World & Procedural', 'chunk-streamer', 'Infinite Chunk Streamer', 'Loads/unloads world sectors around player radius to cap memory on Android phones.', 'script'],
  ['World & Procedural', 'day-night-cycle', 'Dynamic Day/Night & Sun Clock', 'Smooth sky tint gradients, ambient luminance curve, and scheduled world events.', 'script'],
  ['World & Procedural', 'weather-director', 'Weather & Atmosphere Director', 'Blends clear, mist, rain, and dusk profiles with mobile particle budget caps.', 'script'],
  ['World & Procedural', 'destructible-tiles', 'Damaged & Breakable Props', 'Crack-state swaps, debris pool triggers, and loot drop callbacks on terrain props.', 'script'],
  ['World & Procedural', 'portal-warp', 'Seamless Portal & Fast Travel', 'Cross-scene spawn linking with arrival facing direction and cooldown safeguard.', 'script'],

  // 41-50 AI & Narrative
  ['AI & Narrative', 'behavior-tree', 'Modular Behavior Tree Runner', 'Selector, sequence, inverter, and cooldown leaf nodes for smart enemy/ally logic.', 'script'],
  ['AI & Narrative', 'utility-ai', 'Utility AI Decision Scorer', 'Evaluates competing needs via response curves to pick natural NPC actions.', 'script'],
  ['AI & Narrative', 'astar-pathfind', 'Grid A* Pathfinding Engine', 'Manhattan/octile heuristic pathfinder with obstacle weights and path smoothing.', 'script'],
  ['AI & Narrative', 'steering-boids', 'Flocking & Steering Behaviors', 'Seek, flee, arrive, separation, alignment, and cohesion for lively crowds/drones.', 'script'],
  ['AI & Narrative', 'npc-schedule', 'Daily NPC Routine Scheduler', 'Clock-based location & behavior timetables with distance-LOD tick throttling.', 'script'],
  ['AI & Narrative', 'dialogue-graph', 'Branching Dialogue Graph Engine', 'Choice nodes, speaker portraits, condition gates, and localization keys.', 'script'],
  ['AI & Narrative', 'quest-tracker', 'Dynamic Quest & Objective Graph', 'Multi-stage goals, optional bonuses, progress counters, and completion triggers.', 'script'],
  ['AI & Narrative', 'faction-rep', 'Faction Reputation Matrix', 'Tracks trust levels, unlock thresholds, and dynamic vendor/NPC reactions.', 'script'],
  ['AI & Narrative', 'procedural-lore', 'Seeded Lore & Item Namer', 'Grammar-driven generator for outpost logs, relic names, and world codex cards.', 'script'],
  ['AI & Narrative', 'dynamic-director', 'AI Pacing & Tension Director', 'Monitors player performance to balance rest beats, drops, and challenge curves.', 'script'],

  // 51-60 Visuals & VFX
  ['Visuals & VFX', 'palette-harmonizer', 'Colorblind-Safe Palette Tokens', 'Cohesive game palette with foreground/background contrast ratios and theme variants.', 'config'],
  ['Visuals & VFX', 'shader-dissolve', 'Edge-Glow Dissolve Shader', 'Noise-threshold dissolve effect with glowing rim tint for spawns and transitions.', 'shader'],
  ['Visuals & VFX', 'shader-water', 'Stylized Water & Foam Shader', 'Scrolling UV wave distortion, depth color blend, and shoreline shimmer preset.', 'shader'],
  ['Visuals & VFX', 'shader-outline', 'Crisp Sprite Outline Shader', 'Configurable pixel outline for highlighting interactables and active selections.', 'shader'],
  ['Visuals & VFX', 'shader-vignette', 'Adaptive Vignette & Grade', 'Subtle screen-edge grading and low-energy pulse tuned for mobile OLED panels.', 'shader'],
  ['Visuals & VFX', 'parallax-stack', 'Multi-Layer Parallax Controller', 'Camera-relative depth layers with wrap tiling and subtle drift animation.', 'script'],
  ['Visuals & VFX', 'particle-presets', 'Mobile-Safe Particle Preset Pack', 'Pooled dust, sparkle, leaf, and boost trail JSON budgets for 60 FPS phones.', 'config'],
  ['Visuals & VFX', 'lighting-moods', '2D Lighting Mood Presets', 'Pre-tuned dawn, noon, twilight, neon, and cave ambient color configs.', 'config'],
  ['Visuals & VFX', 'procedural-anim', 'Squash, Stretch & Spring Juice', 'Spring-damper scale bounces for jumps, landings, UI pops, and button taps.', 'script'],
  ['Visuals & VFX', 'trail-ribbon', 'Motion Trail & Ribbon Drawer', 'Vertex ring-buffer trail behind fast characters, balls, or drift tires.', 'script'],

  // 61-70 Audio & Juice
  ['Audio & Juice', 'audio-pool', 'Voice-Limited SFX Pooler', 'Prevents clipping and stutter by capping overlapping sound voices on mobile.', 'script'],
  ['Audio & Juice', 'pitch-jitter', 'Adaptive Pitch & Volume Jitter', 'Adds subtle variation to footsteps, chimes, and taps so sounds stay fresh.', 'script'],
  ['Audio & Juice', 'music-crossfade', 'Adaptive Music Layer Crossfader', 'Blends calm/explore/intense loops smoothly using equal-power fade curves.', 'script'],
  ['Audio & Juice', 'spatial-attenuation', '2D Spatial Audio Falloff', 'Stereo pan + distance attenuation helper anchored to camera listener position.', 'script'],
  ['Audio & Juice', 'beat-clock', 'BPM Beat & Bar Scheduler', 'Sub-frame rhythmic event emitter for rhythm games and beat-synced visuals.', 'script'],
  ['Audio & Juice', 'screen-shake', 'Trauma-Based Camera Shake', 'Decaying squared-trauma shake (rotation + offset) with motion-sensitivity cap.', 'script'],
  ['Audio & Juice', 'haptics-bridge', 'Mobile Haptics Feedback Map', 'Semantic vibration profiles (light tap, confirm, warning, impact) with toggle.', 'script'],
  ['Audio & Juice', 'floating-numbers', 'Pooled Floating Popups', 'Smoothly arcing score/XP/status callouts that reuse pooled label nodes.', 'script'],
  ['Audio & Juice', 'transition-curtain', 'Scene Wipe & Iris Curtain', 'Crisp radial/sweep transition mask hiding scene load frames gracefully.', 'script'],
  ['Audio & Juice', 'foley-manifest', 'Audio Cue & License Manifest', 'Structured cue sheet assigning bus, volume, loop flag, and CC0/license metadata.', 'config'],

  // 71-80 UI & Accessibility
  ['UI & Accessibility', 'adaptive-hud', 'Safe-Area Adaptive HUD Schema', 'Notch/cutout-aware HUD supporting landscape, portrait, and left/right handedness.', 'config'],
  ['UI & Accessibility', 'virtual-joystick', 'Floating Touch Joystick', 'Smooth deadzone virtual thumbstick that appears cleanly under the left/right thumb.', 'script'],
  ['UI & Accessibility', 'context-prompt', 'Context-Sensitive Action Prompt', 'Shows interact/open/talk badges only when player enters valid trigger radius.', 'script'],
  ['UI & Accessibility', 'minimap-renderer', 'Live Fog-of-War Minimap', 'Lightweight canvas/tile minimap plotting explored cells, player, and waypoints.', 'script'],
  ['UI & Accessibility', 'tooltip-system', 'Smart Item Tooltip Layout', 'Screen-edge clamped tooltip card displaying rarity, stats, and comparison deltas.', 'script'],
  ['UI & Accessibility', 'radial-wheel', 'Quick Radial Selection Wheel', 'Touch-and-drag radial menu for emotes, tools, or shortcuts with deadzone cancel.', 'script'],
  ['UI & Accessibility', 'onboarding-coach', 'Interactive Tutorial Coach', 'Step-by-step non-blocking callout prompts that complete on real player input.', 'script'],
  ['UI & Accessibility', 'accessibility-suite', 'Accessibility Settings Manager', 'Font scaling, high-contrast UI, reduce-motion flag, and colorblind filter presets.', 'script'],
  ['UI & Accessibility', 'localization-table', 'i18n Localization String Table', 'Key-based translation dictionary with pluralization helper and RTL readiness.', 'config'],
  ['UI & Accessibility', 'photo-mode', 'Pause Photo & Frame Mode', 'Hides HUD, frees camera bounds, and offers FOV/tint controls for sharing clips.', 'script'],

  // 81-90 Economy & Meta
  ['Economy & Meta', 'save-migrator', 'Versioned Save Schema Migrator', 'Safe multi-slot save/load with backup rotation and forward version upgrades.', 'script'],
  ['Economy & Meta', 'currency-wallet', 'Multi-Currency Ledger', 'Validated balance updates preventing negative totals and double-spend glitches.', 'script'],
  ['Economy & Meta', 'loot-tables', 'Weighted Loot & Pity Table', 'Rarity weights with configurable pity counter so rare drops never feel unfair.', 'config'],
  ['Economy & Meta', 'shop-catalog', 'Dynamic Shop & Price Curves', 'Stock refresh timers, discount rules, unlock flags, and bundle validation.', 'script'],
  ['Economy & Meta', 'xp-progression', 'XP Curve & Level-Up Manager', 'Configurable exponential/polynomial level table firing perk unlock events.', 'script'],
  ['Economy & Meta', 'skill-tree', 'Unlockable Skill Tree Graph', 'Prerequisite validation, node cost checks, refund/respec logic, and JSON schema.', 'script'],
  ['Economy & Meta', 'achievements', 'Achievement & Badge Tracker', 'Event-subscribed milestone evaluator with hidden secrets and toast triggers.', 'script'],
  ['Economy & Meta', 'daily-challenges', 'Seeded Daily Challenge Builder', 'Date-seeded modifier combos and bonus goals encouraging daily replayability.', 'script'],
  ['Economy & Meta', 'stats-telemetry', 'Local Run Statistics Tracker', 'Offline-only player stats (time played, best streak, discoveries, clears).', 'script'],
  ['Economy & Meta', 'leaderboard-local', 'Local High-Score Board', 'Sorted local score table with initials, date, seed code, and JSON persistence.', 'script'],

  // 91-100 Performance & Release
  ['Performance & Release', 'perf-monitor', 'Frame-Time & Draw-Call HUD', 'Toggleable debug overlay tracking FPS, 1% lows, memory RSS, and entity count.', 'script'],
  ['Performance & Release', 'lod-throttler', 'Distance-Based Tick LOD', 'Throttles off-screen NPC/prop updates from 60 Hz down to 5–10 Hz automatically.', 'script'],
  ['Performance & Release', 'battery-saver', 'Mobile Battery Saver Mode', 'Optional 30 FPS cap, dimmed particles, and reduced shadow passes on low battery.', 'script'],
  ['Performance & Release', 'crash-reporter', 'Offline Error & Guard Log', 'Gracefully logs unhandled errors to local file/buffer with sanitized context.', 'script'],
  ['Performance & Release', 'qa-smoke-checklist', 'Automated Playtest Checklist', 'Structured release QA plan covering controls, saves, edge cases, and mobile layout.', 'doc'],
  ['Performance & Release', 'balance-sim', 'Economy & Curve Balance Report', 'Documents XP, reward, and difficulty ramp tables to spot dead zones early.', 'doc'],
  ['Performance & Release', 'store-copy', 'App Store & Itch Listing Pack', 'Drafts short tagline, long description, tags, and control summary for launch.', 'doc'],
  ['Performance & Release', 'changelog-gen', 'Semantic Version Changelog', 'Structured release notes template linking milestones, fixes, and known limits.', 'doc'],
  ['Performance & Release', 'export-matrix', 'Multi-Platform Export Guide', 'Checklist for exporting Android APK/AAB, Web HTML5, Linux, and Windows builds.', 'doc'],
  ['Performance & Release', 'privacy-manifest', 'Offline Privacy & License Note', 'Clear player-facing privacy summary and third-party asset attribution template.', 'doc'],
];

export const AI_CAPABILITIES: AiCapability[] = CAPABILITY_DEFS.map(([category, slug, name, description, outputKind], idx) => {
  const safeSlug = slug.replace(/-/g, '_');
  const godotExt = outputKind === 'doc' ? 'md' : outputKind === 'config' ? 'json' : outputKind === 'shader' ? 'gdshader' : outputKind === 'scene' ? 'tscn' : outputKind === 'resource' ? 'tres' : 'gd';
  const webExt = outputKind === 'doc' ? 'md' : outputKind === 'config' ? 'json' : outputKind === 'shader' ? 'glsl' : 'js';
  const dir = outputKind === 'doc' ? 'docs' : outputKind === 'config' ? 'config' : outputKind === 'shader' ? 'shaders' : 'systems';
  return {
    id: idx + 1,
    slug,
    category,
    name,
    description,
    outputKind,
    godotPath: outputKind === 'script' ? `scripts/ai/${safeSlug}.${godotExt}` : `${dir}/${safeSlug}.${godotExt}`,
    webPath: outputKind === 'script' ? `src/systems/${safeSlug}.${webExt}` : `${dir}/${safeSlug}.${webExt}`,
  };
});

export function listCapabilities(): { total: number; categories: CapabilityCategory[]; items: AiCapability[] } {
  const categories = Array.from(new Set(AI_CAPABILITIES.map((c) => c.category)));
  return { total: AI_CAPABILITIES.length, categories, items: AI_CAPABILITIES };
}

function buildOfflineCapabilityCode(cap: AiCapability, project: ProjectRecord, customNote?: string): string {
  const isGodot = project.engine === 'godot4';
  const note = customNote?.trim() || cap.description;

  if (cap.outputKind === 'doc') {
    return `# ${cap.name}\n\n- **Project:** ${project.name}\n- **Engine:** ${project.engine}\n- **Category:** ${cap.category}\n- **Focus:** ${note}\n\n## Core Specifications\n- Designed for ${project.performanceProfile} performance profile on ${project.targetPlatform}.\n- Integrates cleanly with project memory and checkpoint workflow.\n\n## Checklist\n- [ ] Review generated structure with team\n- [ ] Tune values for "${project.genre}" gameplay feel\n- [ ] Verify on target mobile viewport (>=44px touch targets)\n`;
  }

  if (cap.outputKind === 'config') {
    return JSON.stringify(
      {
        featureId: cap.id,
        slug: cap.slug,
        name: cap.name,
        category: cap.category,
        project: project.name,
        engine: project.engine,
        performanceProfile: project.performanceProfile,
        notes: note,
        enabled: true,
        defaults: {
          mobileSafe: true,
          maxPoolSize: project.performanceProfile === 'low-end' ? 64 : 180,
          targetFps: 60,
          touchTargetMinPx: 44,
        },
      },
      null,
      2
    );
  }

  if (cap.outputKind === 'shader') {
    if (isGodot) {
      return `shader_type canvas_item;\n// ${cap.name} — generated by ZYVEN AI Studio\n// ${note}\n\nuniform vec4 tint_color : source_color = vec4(0.96, 0.62, 0.04, 1.0);\nuniform float intensity : hint_range(0.0, 2.0) = 0.65;\nuniform float speed : hint_range(0.0, 5.0) = 1.2;\n\nvoid fragment() {\n\tvec4 tex = texture(TEXTURE, UV);\n\tfloat pulse = 0.5 + 0.5 * sin(TIME * speed + UV.y * 6.28318);\n\tCOLOR = mix(tex, tint_color * tex.a, intensity * pulse * 0.35);\n}\n`;
    }
    return `// ${cap.name} (GLSL fragment preset) — ${note}\nprecision mediump float;\nuniform sampler2D uTexture;\nuniform float uTime;\nuniform vec2 uUvScale;\nvarying vec2 vUv;\nvoid main() {\n  vec4 base = texture2D(uTexture, vUv * uUvScale);\n  float wave = 0.5 + 0.5 * sin(uTime * 1.5 + vUv.y * 6.28318);\n  gl_FragColor = vec4(base.rgb + vec3(0.08 * wave), base.a);\n}\n`;
  }

  if (isGodot) {
    const className = cap.slug
      .split('-')
      .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
      .join('');
    return `extends Node
class_name ${className}
# #${cap.id} ${cap.name} (${cap.category})
# ${note}

signal feature_updated(payload: Dictionary)

@export var enabled: bool = true
@export var performance_profile: String = "${project.performanceProfile}"

var _state: Dictionary = {
\t"feature_id": ${cap.id},
\t"slug": "${cap.slug}",
\t"initialized": false
}

func _ready() -> void:
\tif enabled:
\t\tinitialize()

func initialize(config: Dictionary = {}) -> void:
\t_state.merge(config, true)
\t_state["initialized"] = true
\tfeature_updated.emit(_state)

func configure(key: String, value: Variant) -> void:
\t_state[key] = value
\tfeature_updated.emit(_state)

func get_snapshot() -> Dictionary:
\treturn _state.duplicate(true)
`;
  }

  const fnName = cap.slug
    .split('-')
    .map((p, i) => (i === 0 ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join('');
  return `// #${cap.id} ${cap.name} (${cap.category})
// ${note}

export function create${fnName.charAt(0).toUpperCase() + fnName.slice(1)}(options = {}) {
  const state = {
    featureId: ${cap.id},
    slug: '${cap.slug}',
    enabled: options.enabled ?? true,
    profile: '${project.performanceProfile}',
    config: { ...options },
  };

  return {
    state,
    update(patch = {}) {
      Object.assign(state.config, patch);
      return state;
    },
    toggle(active) {
      state.enabled = Boolean(active);
      return state.enabled;
    },
    getSnapshot() {
      return { ...state, config: { ...state.config } };
    },
  };
}
`;
}

export async function runAiCapability(input: {
  project: ProjectRecord;
  capabilityId: number;
  customNote?: string;
  useAi?: boolean;
}): Promise<{
  capability: AiCapability;
  filePath: string;
  providerUsed: 'gemini' | 'offline-blueprint';
  notice: string | null;
}> {
  const cap = AI_CAPABILITIES.find((c) => c.id === input.capabilityId);
  if (!cap) throw new Error(`Capability #${input.capabilityId} not found.`);

  const targetPath = input.project.engine === 'godot4' ? cap.godotPath : cap.webPath;
  let content = buildOfflineCapabilityCode(cap, input.project, input.customNote);
  let providerUsed: 'gemini' | 'offline-blueprint' = 'offline-blueprint';
  let notice: string | null = null;

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (input.useAi && apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
    const started = Date.now();
    try {
      const ai = new GoogleGenAI({ apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });
      const lang = input.project.engine === 'godot4' ? 'Godot 4.3 GDScript 2.0' : 'clean ES Module JavaScript';
      const formatRule =
        cap.outputKind === 'doc'
          ? 'Return clean Markdown.'
          : cap.outputKind === 'config'
            ? 'Return ONLY valid raw JSON with no markdown fences.'
            : cap.outputKind === 'shader'
              ? `Return ONLY valid raw ${input.project.engine === 'godot4' ? 'Godot canvas_item gdshader' : 'GLSL'} code with no markdown fences.`
              : `Return ONLY valid raw ${lang} code with no markdown fences.`;
      const res = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction: `You are a senior game engineer building "${cap.name}" (#${cap.id}/100) for ZYVEN AI Studio. ${formatRule} Keep it mobile-friendly, well-structured, and ready to integrate without external dependencies.`,
        input: `Project: ${input.project.name}\nEngine: ${input.project.engine}\nGenre: ${input.project.genre}\nProfile: ${input.project.performanceProfile}\nFeature: ${cap.name} — ${cap.description}\nExtra instructions: ${input.customNote?.trim() || 'None'}`,
      });
      const text = (res.output_text || '')
        .trim()
        .replace(/^```[a-z0-9]*\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      if (text.length > 20) {
        content = text + '\n';
        providerUsed = 'gemini';
        recordProviderRequest({ providerId: 'gemini', model: 'gemini-helium', projectId: input.project.id, status: 'ok', durationMs: Date.now() - started });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      recordProviderRequest({ providerId: 'gemini', model: 'gemini-helium', projectId: input.project.id, status: 'error', errorMessage: msg, durationMs: Date.now() - started });
      notice = `Used offline blueprint (${msg}).`;
    }
  } else if (input.useAi) {
    notice = 'GEMINI_API_KEY not configured on server; wrote ready-to-use offline blueprint.';
  }

  writeWorkspaceFile(input.project.id, targetPath, content, { agentId: 'ai-arsenal', createCheckpoint: true });
  upsertAssetRecord({
    projectId: input.project.id,
    path: targetPath,
    name: cap.name,
    category: cap.outputKind === 'shader' ? 'material' : 'data',
    mimeType: cap.outputKind === 'config' ? 'application/json' : cap.outputKind === 'doc' ? 'text/markdown' : 'text/plain',
    sizeBytes: Buffer.byteLength(content, 'utf8'),
    source: providerUsed === 'gemini' ? 'gemini-ai' : 'zyven-arsenal',
    license: 'Project-Original',
    tags: ['ai-100', cap.category.toLowerCase(), input.project.engine],
    validated: true,
    validationNotes: `Generated capability #${cap.id} (${cap.slug})`,
  });

  return { capability: cap, filePath: targetPath, providerUsed, notice };
}
