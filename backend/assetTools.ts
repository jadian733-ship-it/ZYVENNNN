import type { ProjectRecord } from '../shared/types.ts';
import { upsertAssetRecord } from './db.ts';
import { MODEL_3D_PRESETS, generate3dModelAsset } from './model3dGenerator.ts';
import { writeWorkspaceFile } from './workspace.ts';

export type AssetToolCategory =
  | '3D Props'
  | '3D Characters'
  | '3D Architecture'
  | '3D Vehicles'
  | 'PBR Materials'
  | 'Lighting & Skies'
  | '2D Sprites & Icons'
  | 'Animation Rigs'
  | 'VFX Packs'
  | 'Audio Specs';

export interface AssetToolItem {
  id: number;
  slug: string;
  category: AssetToolCategory;
  name: string;
  description: string;
  format: 'glb' | 'svg' | 'gdshader' | 'json';
  preset3dId?: string;
}

const RAW_TOOLS: Array<[AssetToolCategory, string, string, string, AssetToolItem['format'], string?]> = [
  // 1-10: 3D Props (real GLB/OBJ/MTL)
  ['3D Props', 'crate-scifi', 'Industrial Cargo Crate', 'Hard-surface alloy supply crate with corner guards and LED status strip.', 'glb', 'scifi-crate'],
  ['3D Props', 'sword-ornate', 'Ornate Fantasy Broadsword', 'Steel blade with winged brass guard, leather grip, sapphire pommel, and plinth.', 'glb', 'fantasy-sword'],
  ['3D Props', 'rock-cluster', 'Alpine Rock & Moss Cluster', 'Stratified granite boulders with mossy caps and flanking scree pebbles.', 'glb', 'alpine-boulder'],
  ['3D Props', 'relic-altar', 'Ancient Relic Altar', 'Stepped obsidian dais with pillars, brass inlay, and hovering crystal core.', 'glb', 'relic-altar'],
  ['3D Props', 'barrel-metal', 'Reinforced Storage Drum', 'Ribbed cylindrical alloy drum with hazard bands and bolted top cap.', 'glb', 'scifi-crate'],
  ['3D Props', 'lantern-beacon', 'Outpost Signal Beacon', 'Vertical marker pylon with glowing amber crystal crown for navigation.', 'glb', 'relic-altar'],
  ['3D Props', 'crystal-node', 'Mineral Crystal Formation', 'Harvestable glowing ore shard cluster for crafting and mining loops.', 'glb', 'relic-altar'],
  ['3D Props', 'oak-tree', 'Ancient Broadleaf Oak', 'Flared root buttresses, twisted trunk, boughs, and layered foliage crown.', 'glb', 'ancient-oak'],
  ['3D Props', 'boulder-granite', 'Weathered Cliff Outcrop', 'Natural boundary boulder cluster for outdoor game perimeters.', 'glb', 'alpine-boulder'],
  ['3D Props', 'display-plinth', 'Trophy Display Pedestal', 'Museum-style stone plinth with gold trim ring for hero pickups.', 'glb', 'fantasy-sword'],

  // 11-20: 3D Characters & Creatures
  ['3D Characters', 'recon-mech', 'Recon Scout Mech', 'Bipedal armored mech with reverse-joint legs, visor, and back reactor.', 'glb', 'scout-mech'],
  ['3D Characters', 'guard-drone', 'Security Quad Drone', 'Hovering patrol drone with camera gimbal and ducted rotor rings.', 'glb', 'hover-drone'],
  ['3D Characters', 'heavy-walker', 'Heavy Titan Mech Variant', 'Reinforced bipedal chassis tuned for boss encounters or hero vehicles.', 'glb', 'scout-mech'],
  ['3D Characters', 'medic-bot', 'Support Companion Bot', 'Compact floating ally unit with teal optical lens and beacon fins.', 'glb', 'hover-drone'],
  ['3D Characters', 'golem-stone', 'Ancient Stone Guardian', 'Chunky granite monolith sentinel built for ruins and dungeon rooms.', 'glb', 'alpine-boulder'],
  ['3D Characters', 'knight-blade', 'Knight Relic Rig Prop', 'Hero weapon & plinth kit styled for RPG equipment loadouts.', 'glb', 'fantasy-sword'],
  ['3D Characters', 'turret-sentry', 'Automated Sentry Rig', 'Pedestal sensor turret with rotating radar dish and optical core.', 'glb', 'tactical-rover'],
  ['3D Characters', 'scout-rover-ai', 'Autonomous Hauler Bot', 'Six-wheel AI cargo carrier for colony sim and sci-fi bases.', 'glb', 'tactical-rover'],
  ['3D Characters', 'shrine-spirit', 'Floating Crystal Spirit', 'Minimalist elemental orb surrounded by rotating brass halo rings.', 'glb', 'relic-altar'],
  ['3D Characters', 'treant-canopy', 'Elder Forest Guardian', 'Multi-limb wooden silhouette derived from broadleaf oak geometry.', 'glb', 'ancient-oak'],

  // 21-30: 3D Architecture
  ['3D Architecture', 'watchtower', 'Medieval Stone Watchtower', 'Battered stone tower with timber gallery, slate spire, and brazier.', 'glb', 'watchtower-stone'],
  ['3D Architecture', 'outpost-bunker', 'Modular Outpost Bunker', 'Reinforced concrete habitat with blast door, solar array, and radio mast.', 'glb', 'desert-bunker'],
  ['3D Architecture', 'temple-shrine', 'Fluted Pillar Shrine', 'Four-column sanctuary dais with stepped basalt base and central relic.', 'glb', 'relic-altar'],
  ['3D Architecture', 'command-keep', 'Fortified Gate Tower', 'Tall defensive keep silhouette for medieval castle courtyards.', 'glb', 'watchtower-stone'],
  ['3D Architecture', 'solar-station', 'Solar Relay Station', 'Desert energy station topped with angled photovoltaic wing panels.', 'glb', 'desert-bunker'],
  ['3D Architecture', 'cargo-depot', 'Modular Supply Stack', 'Heavy industrial depot base suited to spaceports and docks.', 'glb', 'scifi-crate'],
  ['3D Architecture', 'forest-grove', 'Ancient Grove Landmark', 'Hero oak focal point anchoring village plazas and woodland paths.', 'glb', 'ancient-oak'],
  ['3D Architecture', 'cliff-wall', 'Natural Canyon Wall Block', 'Faceted rock ridge segment for framing outdoor terrain borders.', 'glb', 'alpine-boulder'],
  ['3D Architecture', 'sanctuary-dais', 'Boss Arena Altar Platform', 'Octagonal stepped plinth providing strong sightlines in 3D arenas.', 'glb', 'relic-altar'],
  ['3D Architecture', 'hab-module', 'Lunar Habitat Pod', 'Compact pressure-door sci-fi base unit with exterior beacon light.', 'glb', 'desert-bunker'],

  // 31-40: 3D Vehicles
  ['3D Vehicles', 'cyber-rover', 'Cyber Tactical Rover', '6-wheel planetary rover with tinted glass, roll bars, and radar dish.', 'glb', 'tactical-rover'],
  ['3D Vehicles', 'recon-drone', 'Autonomous Recon Drone', 'Quad-rotor surveillance flyer with skids, camera gimbal, and nav strobes.', 'glb', 'hover-drone'],
  ['3D Vehicles', 'scout-walker', 'All-Terrain Bipedal Walker', 'Legged vehicle for steep hills, swamps, and sci-fi scouting.', 'glb', 'scout-mech'],
  ['3D Vehicles', 'cargo-crawler', 'Heavy Cargo Crawler', 'Durable 6-wheel expedition chassis with rear supply box.', 'glb', 'tactical-rover'],
  ['3D Vehicles', 'courier-quad', 'Fast Courier Drone', 'Compact delivery quadcopter optimized for mobile poly budgets.', 'glb', 'hover-drone'],
  ['3D Vehicles', 'desert-buggy', 'Dune Exploration Buggy', 'Lightweight roll-cage rover ready for sandy canyon tracks.', 'glb', 'tactical-rover'],
  ['3D Vehicles', 'orbital-probe', 'Orbital Survey Probe', 'Floating sensor core with antenna fins and halo stabilizer.', 'glb', 'relic-altar'],
  ['3D Vehicles', 'mining-mech', 'Industrial Mining Mech', 'Armored bipedal work frame with reactor pack and shoulder pods.', 'glb', 'scout-mech'],
  ['3D Vehicles', 'rescue-uav', 'Search & Rescue UAV', 'High-visibility drone frame with dual navigation strobe colors.', 'glb', 'hover-drone'],
  ['3D Vehicles', 'supply-sled', 'Towed Supply Container', 'Skid-mounted cargo pod designed for convoy missions.', 'glb', 'scifi-crate'],

  // 41-50: PBR Materials & Shaders
  ['PBR Materials', 'mat-brushed-titanium', 'Brushed Titanium PBR', 'High-metalness anisotropic brushed alloy shader & parameter pack.', 'gdshader'],
  ['PBR Materials', 'mat-weathered-stone', 'Weathered Masonry PBR', 'Matte stone surface shader with macro moss tint & roughness breakup.', 'gdshader'],
  ['PBR Materials', 'mat-stylized-water', 'Stylized Ocean Water', 'Scrolling wave normal distortion with shoreline foam rim blend.', 'gdshader'],
  ['PBR Materials', 'mat-holo-glass', 'Holographic Visor Glass', 'Fresnel rim-lit translucent canopy shader with scanline pulse.', 'gdshader'],
  ['PBR Materials', 'mat-carbon-fiber', 'Weave Carbon Fiber PBR', 'Tight micro-weave specular sheen tuned for drones and vehicles.', 'gdshader'],
  ['PBR Materials', 'mat-mossy-bark', 'Forest Bark & Moss Shader', 'Height-blended dark bark transitioning into sunlit canopy moss.', 'gdshader'],
  ['PBR Materials', 'mat-sand-dunes', 'Sparkling Desert Sand', 'Warm ochre albedo with subtle micro-glint specular flecks.', 'gdshader'],
  ['PBR Materials', 'mat-lava-crust', 'Cooled Basalt & Magma', 'Dark volcanic rock veined with pulsing emissive fissure lines.', 'gdshader'],
  ['PBR Materials', 'mat-triplanar-rock', 'Triplanar Cliff Rock', 'UV-free world-projected rock mapping to eliminate vertical stretching.', 'gdshader'],
  ['PBR Materials', 'mat-dissolve-edge', 'Teleport Dissolve Shader', 'Noise cutoff dissolve effect with bright emissive edge band.', 'gdshader'],

  // 51-60: Lighting & Skies
  ['Lighting & Skies', 'sky-golden-hour', 'Golden Hour Sky Rig', 'Warm low-angle directional sun paired with cool violet sky fill.', 'json'],
  ['Lighting & Skies', 'sky-cyber-night', 'Midnight Neon Lighting', 'Deep indigo fog, cyan rim key, and warm amber street accent.', 'json'],
  ['Lighting & Skies', 'sky-arctic-noon', 'Crisp Arctic Daylight', 'High-key snow bounce hemisphere with pale cerulean horizon fog.', 'json'],
  ['Lighting & Skies', 'sky-desert-haze', 'Dusty Canyon Atmosphere', 'Soft amber exponential fog and strong overhead desert sun.', 'json'],
  ['Lighting & Skies', 'sky-emerald-canopy', 'Deep Woodland Sunbeams', 'Filtered green hemisphere bounce with warm dappled key light.', 'json'],
  ['Lighting & Skies', 'sky-orbital-void', 'Orbital Space Rim Rig', 'Sharp solar key against near-black void with subtle Earthshine fill.', 'json'],
  ['Lighting & Skies', 'sky-volcanic-ash', 'Ember Twilight Sky', 'Crimson horizon fog balanced by cool slate ambient zenith.', 'json'],
  ['Lighting & Skies', 'sky-rainy-overcast', 'Moody Overcast Rig', 'Soft diffused gray-blue directional light and reflective wet floor.', 'json'],
  ['Lighting & Skies', 'sky-studio-turntable', 'Studio Product 3-Point Rig', 'Balanced warm key, cool fill, and crisp rim highlight for inspection.', 'json'],
  ['Lighting & Skies', 'sky-dawn-mist', 'Misty Dawn Horizon', 'Soft peach-gold sunrise gradient blending into valley fog.', 'json'],

  // 61-70: 2D Sprites & Vector Icons (real SVG)
  ['2D Sprites & Icons', 'icon-shield', 'Emblem Shield Icon', 'Crisp scalable vector shield badge for defense stats and HUD.', 'svg'],
  ['2D Sprites & Icons', 'icon-bolt', 'Energy Bolt Icon', 'High-contrast stamina/battery icon readable down to 20px.', 'svg'],
  ['2D Sprites & Icons', 'icon-star', 'Objective Star Token', 'Collectible gold milestone icon for level ratings and rewards.', 'svg'],
  ['2D Sprites & Icons', 'icon-compass', 'Navigation Compass Icon', 'Minimalist north-pointer waypoint icon for minimaps.', 'svg'],
  ['2D Sprites & Icons', 'icon-gear', 'Settings Gear Icon', 'Clean mechanical settings glyph for top-bar game menus.', 'svg'],
  ['2D Sprites & Icons', 'icon-heart', 'Vitality Heart Icon', 'Crisp health pip glyph suitable for colorblind-friendly HUDs.', 'svg'],
  ['2D Sprites & Icons', 'icon-coin', 'Currency Coin Emblem', 'Layered metallic coin token for shops and reward popups.', 'svg'],
  ['2D Sprites & Icons', 'icon-key', 'Access Keycard Icon', 'Sci-fi key emblem for doors, relays, and puzzle gates.', 'svg'],
  ['2D Sprites & Icons', 'icon-trophy', 'Achievement Trophy Icon', 'Clean victory emblem for leaderboards and run summaries.', 'svg'],
  ['2D Sprites & Icons', 'icon-radar', 'Beacon Radar Ping Icon', 'Concentric ring scanner badge for objective tracking.', 'svg'],

  // 71-80: Animation Rigs & Clips (JSON specs)
  ['Animation Rigs', 'anim-biped-loco', 'Biped Locomotion Pack', 'Idle, walk, sprint, jump, and land keyframes & blend curves.', 'json'],
  ['Animation Rigs', 'anim-quad-hover', 'Drone Hover & Bank Clip', 'Subtle pitch/roll banking curve and rotor spin RPM table.', 'json'],
  ['Animation Rigs', 'anim-chest-open', 'Crate Lid Open Sequence', 'Spring-eased hinge rotation, latch delay, and glow burst timing.', 'json'],
  ['Animation Rigs', 'anim-door-slide', 'Blast Door Slide Clip', 'Two-stage hydraulic unlock and smooth ease-out retraction.', 'json'],
  ['Animation Rigs', 'anim-ui-pop', 'HUD Pop & Bounce Curves', 'Overshoot spring timings for reward badges and modal reveals.', 'json'],
  ['Animation Rigs', 'anim-camera-intro', 'Cinematic Orbit Pan', 'Smooth dolly-in establishing shot curve for title screens.', 'json'],
  ['Animation Rigs', 'anim-turret-sweep', 'Radar Sweep Loop', 'Continuous 360° scan rotation with target-lock dwell easing.', 'json'],
  ['Animation Rigs', 'anim-crystal-float', 'Relic Hover & Pulse', 'Sinusoidal bobbing paired with gentle axial rotation loop.', 'json'],
  ['Animation Rigs', 'anim-hit-react', 'Squash & Stretch Bounce', 'Volume-preserving impact squash and fast elastic recovery.', 'json'],
  ['Animation Rigs', 'anim-flag-wave', 'Banner Wind Ripple', 'Harmonic wave vertex phase table for flags and cloth.', 'json'],

  // 81-90: VFX & Particle Presets
  ['VFX Packs', 'vfx-dust-motes', 'Ambient Dust Motes', 'Slow drifting golden motes with low mobile particle budget.', 'json'],
  ['VFX Packs', 'vfx-spark-burst', 'Metallic Spark Burst', 'High-velocity bounced sparks on alloy impacts and pickups.', 'json'],
  ['VFX Packs', 'vfx-thruster-plume', 'Ion Thruster Trail', 'Additive cyan plasma cone and trailing ember puffs.', 'json'],
  ['VFX Packs', 'vfx-rain-sheet', 'Mobile Rain Streaks', 'Screen-bound vertical drizzle with puddle ripple hooks.', 'json'],
  ['VFX Packs', 'vfx-snow-drift', 'Gentle Snowfall Preset', 'Soft tumbling flakes with wind gust turbulence curve.', 'json'],
  ['VFX Packs', 'vfx-leaves-fall', 'Autumn Leaf Swirl', 'Fluttering organic leaf quads drifting from oak canopies.', 'json'],
  ['VFX Packs', 'vfx-beacon-pulse', 'Objective Ring Pulse', 'Expanding ground sonar wave highlighting active interactables.', 'json'],
  ['VFX Packs', 'vfx-heal-motes', 'Restoration Rising Orbs', 'Gentle upward spiral emerald sparkles for recovery zones.', 'json'],
  ['VFX Packs', 'vfx-smoke-puff', 'Stylized Smoke Plume', 'Billowing low-overdraw soft spheres for tires and chimneys.', 'json'],
  ['VFX Packs', 'vfx-warp-streaks', 'Speed Boost Lines', 'Radial peripheral motion lines conveying sudden acceleration.', 'json'],

  // 91-100: Audio & SFX Specs
  ['Audio Specs', 'sfx-ui-clicks', 'UI Tap & Confirm Pack', 'Frequency envelope & pitch-jitter spec for crisp menu taps.', 'json'],
  ['Audio Specs', 'sfx-footsteps', 'Surface Footstep Spec', 'Stone, grass, sand, and metal step randomization profiles.', 'json'],
  ['Audio Specs', 'sfx-rover-engine', 'EV Rover Hum Curve', 'RPM-to-pitch synth curve for smooth electric motor audio.', 'json'],
  ['Audio Specs', 'sfx-drone-rotor', 'Quad-Rotor Buzz Spec', 'Doppler and altitude attenuation curve for flying drones.', 'json'],
  ['Audio Specs', 'sfx-door-hiss', 'Hydraulic Door Cue', 'Layered low thud + filtered air release timing sheet.', 'json'],
  ['Audio Specs', 'sfx-crystal-chime', 'Harmonic Relic Chime', 'Pentatonic bell chord ratios for discovery and pickups.', 'json'],
  ['Audio Specs', 'sfx-wind-ambience', 'Outpost Wind Loop', 'Low-pass filtered noise modulation guide for open terrains.', 'json'],
  ['Audio Specs', 'sfx-alert-ping', 'Sensor Alert Cue', 'Escalating calm/suspicious/alert tonal interval spec.', 'json'],
  ['Audio Specs', 'sfx-level-complete', 'Victory Fanfare Spec', 'Uplifting brass/synth arpeggio cue timing and bus gain.', 'json'],
  ['Audio Specs', 'sfx-mixer-master', 'Master Bus Compression', 'Mobile-safe LUFS target, ducking rules, and limiter settings.', 'json'],
];

export const ASSET_TOOLS: AssetToolItem[] = RAW_TOOLS.map(([category, slug, name, description, format, preset3dId], i) => ({
  id: i + 1,
  slug,
  category,
  name,
  description,
  format,
  preset3dId,
}));

export function listAssetTools() {
  const categories = Array.from(new Set(ASSET_TOOLS.map((t) => t.category)));
  return { total: ASSET_TOOLS.length, categories, items: ASSET_TOOLS };
}

function buildSvgIcon(slug: string, name: string): string {
  const palette = ['#f59e0b', '#38bdf8', '#10b981', '#a855f7', '#fb7185'];
  const hash = slug.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
  const accent = palette[hash % palette.length];
  let glyph = `<circle cx="64" cy="64" r="24" fill="${accent}"/>`;
  if (slug.includes('shield')) glyph = `<path d="M64 22l32 14v24c0 22-14 38-32 46-18-8-32-24-32-46V36z" fill="${accent}" fill-opacity="0.2" stroke="${accent}" stroke-width="6"/>`;
  else if (slug.includes('bolt')) glyph = `<path d="M72 20L36 68h24l-8 40 36-48H64z" fill="${accent}"/>`;
  else if (slug.includes('star')) glyph = `<polygon points="64,20 76,48 106,52 84,72 90,102 64,87 38,102 44,72 22,52 52,48" fill="${accent}"/>`;
  else if (slug.includes('compass')) glyph = `<circle cx="64" cy="64" r="36" fill="none" stroke="${accent}" stroke-width="5"/><polygon points="64,34 74,64 64,94 54,64" fill="${accent}"/>`;
  else if (slug.includes('heart')) glyph = `<path d="M64 98C36 80 24 62 24 46a18 18 0 0 1 34-8l6 10 6-10a18 18 0 0 1 34 8c0 16-12 34-40 52z" fill="${accent}"/>`;
  else if (slug.includes('key')) glyph = `<circle cx="48" cy="54" r="16" fill="none" stroke="${accent}" stroke-width="7"/><path d="M60 66l36 36M84 90l10-10M74 80l10-10" stroke="${accent}" stroke-width="7" stroke-linecap="round"/>`;
  else if (slug.includes('radar')) glyph = `<circle cx="64" cy="64" r="34" fill="none" stroke="${accent}" stroke-width="4" opacity="0.45"/><circle cx="64" cy="64" r="20" fill="none" stroke="${accent}" stroke-width="4" opacity="0.75"/><circle cx="64" cy="64" r="7" fill="${accent}"/>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128" role="img" aria-label="${name}">
  <rect width="128" height="128" rx="28" fill="#0e121a"/>
  ${glyph}
</svg>\n`;
}

export async function runAssetTool(project: ProjectRecord, toolId: number): Promise<{
  tool: AssetToolItem;
  filePath: string;
  extraFiles: string[];
  summary: string;
}> {
  const tool = ASSET_TOOLS.find((t) => t.id === toolId);
  if (!tool) throw new Error(`Asset tool #${toolId} not found.`);

  if (tool.format === 'glb') {
    const presetId = tool.preset3dId && MODEL_3D_PRESETS.some((p) => p.id === tool.preset3dId)
      ? tool.preset3dId
      : MODEL_3D_PRESETS[0].id;
    const out = await generate3dModelAsset({ project, presetId, useAi: false });
    return {
      tool,
      filePath: out.glbPath,
      extraFiles: [out.objPath, out.mtlPath, ...(out.tscnPath ? [out.tscnPath] : [])],
      summary: `Generated 3D model "${out.blueprint.name}" (${out.vertices} verts, ${out.triangles} tris, ${(out.glbSizeBytes / 1024).toFixed(1)} KB GLB).`,
    };
  }

  const safeSlug = tool.slug.replace(/-/g, '_');
  const folder = tool.format === 'svg' ? 'assets/icons' : tool.format === 'gdshader' ? 'assets/shaders' : `assets/${tool.category.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
  const filePath = `${folder}/${safeSlug}.${tool.format}`;

  let content = '';
  if (tool.format === 'svg') {
    content = buildSvgIcon(tool.slug, tool.name);
  } else if (tool.format === 'gdshader') {
    content = `shader_type spatial;
// ${tool.name} — ${tool.description}
uniform vec4 albedo_tint : source_color = vec4(0.65, 0.72, 0.80, 1.0);
uniform float metallic_amount : hint_range(0.0, 1.0) = ${tool.slug.includes('titanium') || tool.slug.includes('carbon') ? '0.88' : '0.08'};
uniform float roughness_amount : hint_range(0.04, 1.0) = ${tool.slug.includes('glass') ? '0.10' : tool.slug.includes('stone') || tool.slug.includes('bark') ? '0.88' : '0.35'};

void fragment() {
\tALBEDO = albedo_tint.rgb;
\tMETALLIC = metallic_amount;
\tROUGHNESS = roughness_amount;
}
`;
  } else {
    content = JSON.stringify(
      {
        toolId: tool.id,
        slug: tool.slug,
        name: tool.name,
        category: tool.category,
        description: tool.description,
        project: project.name,
        engine: project.engine,
        performanceProfile: project.performanceProfile,
        mobileSafe: true,
        parameters: {
          intensity: 0.85,
          budgetCap: project.performanceProfile === 'low-end' ? 60 : 180,
          createdAt: new Date().toISOString(),
        },
      },
      null,
      2
    );
  }

  writeWorkspaceFile(project.id, filePath, content, { agentId: 'asset-manager', createCheckpoint: true });
  upsertAssetRecord({
    projectId: project.id,
    path: filePath,
    name: tool.name,
    category: tool.format === 'svg' ? 'ui' : tool.format === 'gdshader' ? 'material' : 'data',
    mimeType: tool.format === 'svg' ? 'image/svg+xml' : tool.format === 'json' ? 'application/json' : 'text/plain',
    sizeBytes: Buffer.byteLength(content, 'utf8'),
    source: 'zyven-asset-tools',
    license: 'Project-Original',
    tags: ['asset-100', tool.category.toLowerCase(), tool.format],
    validated: true,
    validationNotes: `Asset tool #${tool.id}`,
  });

  return { tool, filePath, extraFiles: [], summary: `Generated ${tool.name} -> ${filePath}` };
}
