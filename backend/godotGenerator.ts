import zlib from 'node:zlib';
import { GoogleGenAI } from '@google/genai';
import type { PerformanceProfile, ProjectRecord } from '../shared/types.ts';
import { recordProviderRequest } from './db.ts';
import { collectTextFiles, writeWorkspaceFile } from './workspace.ts';

export type GodotTemplateId =
  | 'platformer-2d'
  | 'top-down-adventure'
  | 'roguelike-dungeon'
  | 'cozy-farm'
  | 'racing-arcade'
  | 'puzzle-grid'
  | 'tower-defense'
  | 'stealth-infiltration'
  | 'rhythm-runner'
  | 'space-exploration';

export interface GodotTemplateInfo {
  id: GodotTemplateId;
  name: string;
  genre: string;
  description: string;
  cameraStyle: string;
  palette: { bg: string; primary: string; accent: string; ink: string };
  highlights: string[];
}

export const GODOT_TEMPLATES: GodotTemplateInfo[] = [
  {
    id: 'platformer-2d',
    name: '2D Precision Platformer',
    genre: 'platformer',
    description: 'Coyote time, jump buffering, variable jump height, moving platforms, checkpoints, and collectible stars.',
    cameraStyle: 'side-scroll-smooth',
    palette: { bg: '#101622', primary: '#38bdf8', accent: '#f59e0b', ink: '#f8fafc' },
    highlights: ['Coyote time & jump buffer', 'Title + Game + Pause scenes', 'Mobile touch controls', 'Save autoload'],
  },
  {
    id: 'top-down-adventure',
    name: 'Top-Down Exploration Adventure',
    genre: 'adventure',
    description: '8-directional locomotion, interactable beacons, NPC dialogue runner, inventory slots, and mini-map hook.',
    cameraStyle: 'top-down-follow',
    palette: { bg: '#0f172a', primary: '#34d399', accent: '#fbbf24', ink: '#f1f5f9' },
    highlights: ['State-driven player', 'Interactable trigger system', 'NPC dialogue queue', 'HUD + Pause UI'],
  },
  {
    id: 'roguelike-dungeon',
    name: 'Procedural Dungeon Crawler',
    genre: 'roguelike',
    description: 'Seeded room graph generator, turn/realtime loop, loot rarity tables, floor progression, and run summary.',
    cameraStyle: 'top-down-room',
    palette: { bg: '#14111a', primary: '#c084fc', accent: '#f43f5e', ink: '#f8fafc' },
    highlights: ['Seeded floor generator', 'Loot & relic tables', 'Floor transition portal', 'Best-run persistence'],
  },
  {
    id: 'cozy-farm',
    name: 'Cozy Homestead & Farming',
    genre: 'simulation',
    description: 'Tile crop growth cycle, day/night clock, watering stamina, shipping bin economy, and cozy ambient theme.',
    cameraStyle: 'top-down-cozy',
    palette: { bg: '#16201a', primary: '#86efac', accent: '#fcd34d', ink: '#fefce8' },
    highlights: ['Crop growth stages', 'Day/night clock', 'Economy & shop data', 'Auto-save state'],
  },
  {
    id: 'racing-arcade',
    name: 'Arcade Drift Racer',
    genre: 'racing',
    description: '2D drift physics, checkpoint lap counter, boost pad zones, split timer, and ghost record serializer.',
    cameraStyle: 'top-down-dynamic-zoom',
    palette: { bg: '#111318', primary: '#fb7185', accent: '#38bdf8', ink: '#f8fafc' },
    highlights: ['Lateral drift physics', 'Lap & split tracker', 'Boost pads & HUD speedo', 'Best-lap save'],
  },
  {
    id: 'puzzle-grid',
    name: 'Grid Logic Puzzle',
    genre: 'puzzle',
    description: 'Undo/redo command stack, level loader JSON, move par counter, star rating calculator, and touch swipe.',
    cameraStyle: 'fixed-centered',
    palette: { bg: '#0c1220', primary: '#60a5fa', accent: '#a3e635', ink: '#f8fafc' },
    highlights: ['Undo/redo stack', 'JSON level pack', 'Par & star rating', 'Swipe + tap input'],
  },
  {
    id: 'tower-defense',
    name: 'Lane Tower Defense',
    genre: 'strategy',
    description: 'Wave spawner resource, grid build placement, range targeting, upgrade tiers, and base integrity HUD.',
    cameraStyle: 'fixed-tactical',
    palette: { bg: '#121821', primary: '#22d3ee', accent: '#f59e0b', ink: '#f1f5f9' },
    highlights: ['Wave curve resource', 'Placement validator', 'Upgrade tier system', 'Speed 1x/2x toggle'],
  },
  {
    id: 'stealth-infiltration',
    name: 'Stealth & Sensor Puzzle',
    genre: 'stealth',
    description: 'Vision cone checks, patrol waypoint graph, noise ripple system, alert meter decay, and checkpoint reset.',
    cameraStyle: 'top-down-lookahead',
    palette: { bg: '#0b0f17', primary: '#94a3b8', accent: '#f59e0b', ink: '#e2e8f0' },
    highlights: ['Sensor cone checks', 'Alert state machine', 'Distraction ripple hook', 'Checkpoint reset'],
  },
  {
    id: 'rhythm-runner',
    name: 'Rhythm Lane Runner',
    genre: 'rhythm',
    description: 'BPM beat scheduler, hit-window grading (Perfect/Good/Miss), combo multiplier, lane switcher, and audio sync.',
    cameraStyle: 'side-scroll-locked',
    palette: { bg: '#0d0c1d', primary: '#f472b6', accent: '#22d3ee', ink: '#f8fafc' },
    highlights: ['BPM beat clock', 'Timing judgment windows', 'Combo multiplier', 'Touch tap lanes'],
  },
  {
    id: 'space-exploration',
    name: 'Orbital Sector Explorer',
    genre: 'exploration',
    description: 'Low-gravity thruster physics, star sector scanner, fuel management, beacon docking, and parallax backdrop.',
    cameraStyle: 'smooth-follow-zoom',
    palette: { bg: '#070b14', primary: '#67e8f9', accent: '#fbbf24', ink: '#f1f5f9' },
    highlights: ['Thruster inertia', 'Sector scanner UI', 'Fuel & docking loop', 'Parallax starfield'],
  },
];

export interface GodotValidationIssue {
  severity: 'error' | 'warning';
  file: string;
  message: string;
}

export interface GodotValidationReport {
  valid: boolean;
  checkedFiles: number;
  tscnCount: number;
  gdCount: number;
  hasProjectGodot: boolean;
  mainSceneExists: boolean;
  issues: GodotValidationIssue[];
}

function makeIconSvg(primary: string, accent: string, bg: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <rect width="128" height="128" rx="24" fill="${bg}"/>
  <rect x="20" y="20" width="88" height="88" rx="18" fill="none" stroke="${primary}" stroke-width="6"/>
  <circle cx="64" cy="64" r="22" fill="${accent}"/>
  <circle cx="64" cy="64" r="8" fill="${bg}"/>
</svg>
`;
}

function buildGodotProjectFiles(input: {
  name: string;
  vision: string;
  template: GodotTemplateInfo;
  performanceProfile: PerformanceProfile;
}): Array<{ path: string; content: string }> {
  const { name, vision, template, performanceProfile } = input;
  const maxParticles =
    performanceProfile === 'low-end' ? 80 : performanceProfile === 'balanced' ? 180 : performanceProfile === 'high' ? 350 : 600;
  const safeName = name.replace(/"/g, "'");
  const safeVision = (vision || template.description).replace(/"/g, "'");

  const projectGodot = `; Engine configuration file generated headlessly by ZYVEN AI Studio (no Godot binary required).
config_version=5

[application]
config/name="${safeName}"
config/description="${safeVision}"
run/main_scene="res://scenes/Title.tscn"
config/features=PackedStringArray("4.3", "Mobile")
config/icon="res://icon.svg"

[autoload]
GameState="*res://scripts/autoload/game_state.gd"
SaveSystem="*res://scripts/autoload/save_system.gd"
AudioBus="*res://scripts/autoload/audio_bus.gd"

[display]
window/size/viewport_width=1280
window/size/viewport_height=720
window/stretch/mode="canvas_items"
window/stretch/aspect="expand"
window/handheld/orientation=0

[input]
move_left={
"deadzone": 0.2,
"events": [Object(InputEventKey,"resource_local_to_scene":false,"resource_name":"","device":-1,"window_id":0,"alt_pressed":false,"shift_pressed":false,"ctrl_pressed":false,"meta_pressed":false,"pressed":false,"keycode":65,"physical_keycode":0,"key_label":0,"unicode":97)]
}
move_right={
"deadzone": 0.2,
"events": [Object(InputEventKey,"resource_local_to_scene":false,"resource_name":"","device":-1,"window_id":0,"alt_pressed":false,"shift_pressed":false,"ctrl_pressed":false,"meta_pressed":false,"pressed":false,"keycode":68,"physical_keycode":0,"key_label":0,"unicode":100)]
}
move_up={
"deadzone": 0.2,
"events": [Object(InputEventKey,"resource_local_to_scene":false,"resource_name":"","device":-1,"window_id":0,"alt_pressed":false,"shift_pressed":false,"ctrl_pressed":false,"meta_pressed":false,"pressed":false,"keycode":87,"physical_keycode":0,"key_label":0,"unicode":119)]
}
move_down={
"deadzone": 0.2,
"events": [Object(InputEventKey,"resource_local_to_scene":false,"resource_name":"","device":-1,"window_id":0,"alt_pressed":false,"shift_pressed":false,"ctrl_pressed":false,"meta_pressed":false,"pressed":false,"keycode":83,"physical_keycode":0,"key_label":0,"unicode":115)]
}
jump={
"deadzone": 0.2,
"events": [Object(InputEventKey,"resource_local_to_scene":false,"resource_name":"","device":-1,"window_id":0,"alt_pressed":false,"shift_pressed":false,"ctrl_pressed":false,"meta_pressed":false,"pressed":false,"keycode":32,"physical_keycode":0,"key_label":0,"unicode":32)]
}
interact={
"deadzone": 0.2,
"events": [Object(InputEventKey,"resource_local_to_scene":false,"resource_name":"","device":-1,"window_id":0,"alt_pressed":false,"shift_pressed":false,"ctrl_pressed":false,"meta_pressed":false,"pressed":false,"keycode":69,"physical_keycode":0,"key_label":0,"unicode":101)]
}
pause={
"deadzone": 0.2,
"events": [Object(InputEventKey,"resource_local_to_scene":false,"resource_name":"","device":-1,"window_id":0,"alt_pressed":false,"shift_pressed":false,"ctrl_pressed":false,"meta_pressed":false,"pressed":false,"keycode":80,"physical_keycode":0,"key_label":0,"unicode":112)]
}

[rendering]
renderer/rendering_method="mobile"
textures/vram_compression/import_etc2_astc=true
environment/defaults/default_clear_color=Color(${hexToGodotColor(template.palette.bg)})
`;

  const themeTres = `[gd_resource type="Theme" format=3 uid="uid://zyven_theme"]

[resource]
default_font_size = 18
`;

  const titleTscn = `[gd_scene load_steps=3 format=3 uid="uid://zyven_title"]

[ext_resource type="Script" path="res://scripts/ui/title_screen.gd" id="1_title"]
[ext_resource type="Theme" path="res://assets/themes/studio_theme.tres" id="2_theme"]

[node name="TitleScreen" type="Control"]
layout_mode = 3
anchors_preset = 15
anchor_right = 1.0
anchor_bottom = 1.0
grow_horizontal = 2
grow_vertical = 2
theme = ExtResource("2_theme")
script = ExtResource("1_title")

[node name="Background" type="ColorRect" parent="."]
layout_mode = 1
anchors_preset = 15
anchor_right = 1.0
anchor_bottom = 1.0
color = Color(${hexToGodotColor(template.palette.bg)})

[node name="CenterBox" type="VBoxContainer" parent="."]
layout_mode = 1
anchors_preset = 8
anchor_left = 0.5
anchor_top = 0.5
anchor_right = 0.5
anchor_bottom = 0.5
offset_left = -220.0
offset_top = -120.0
offset_right = 220.0
offset_bottom = 120.0
theme_override_constants/separation = 16

[node name="TitleLabel" type="Label" parent="CenterBox"]
layout_mode = 2
text = "${safeName}"
horizontal_alignment = 1

[node name="SubtitleLabel" type="Label" parent="CenterBox"]
layout_mode = 2
text = "${template.name}"
horizontal_alignment = 1

[node name="PlayButton" type="Button" parent="CenterBox"]
custom_minimum_size = Vector2(220, 52)
layout_mode = 2
text = "Play"

[node name="QuitButton" type="Button" parent="CenterBox"]
custom_minimum_size = Vector2(220, 48)
layout_mode = 2
text = "Quit"
`;

  const mainTscn = `[gd_scene load_steps=4 format=3 uid="uid://zyven_main"]

[ext_resource type="Script" path="res://scripts/game_manager.gd" id="1_gm"]
[ext_resource type="PackedScene" path="res://scenes/Player.tscn" id="2_player"]
[ext_resource type="PackedScene" path="res://scenes/HUD.tscn" id="3_hud"]

[node name="Main" type="Node2D"]
script = ExtResource("1_gm")

[node name="World" type="Node2D" parent="."]

[node name="Backdrop" type="ColorRect" parent="World"]
offset_left = -1200.0
offset_top = -800.0
offset_right = 2400.0
offset_bottom = 1600.0
color = Color(${hexToGodotColor(template.palette.bg)})

[node name="SpawnMarker" type="Marker2D" parent="World"]
position = Vector2(320, 360)

[node name="ObjectiveNode" type="Area2D" parent="World"]
position = Vector2(680, 360)

[node name="Player" parent="." instance=ExtResource("2_player")]
position = Vector2(320, 360)

[node name="HUD" parent="." instance=ExtResource("3_hud")]
`;

  const playerTscn = `[gd_scene load_steps=3 format=3 uid="uid://zyven_player"]

[ext_resource type="Script" path="res://scripts/player_controller.gd" id="1_pc"]

[sub_resource type="CircleShape2D" id="CircleShape2D_body"]
radius = 18.0

[node name="Player" type="CharacterBody2D"]
script = ExtResource("1_pc")

[node name="CollisionShape2D" type="CollisionShape2D" parent="."]
shape = SubResource("CircleShape2D_body")

[node name="Visual" type="Polygon2D" parent="."]
color = Color(${hexToGodotColor(template.palette.primary)})
polygon = PackedVector2Array(-18, -18, 18, -18, 18, 18, -18, 18)

[node name="Camera2D" type="Camera2D" parent="."]
position_smoothing_enabled = true
position_smoothing_speed = 7.0
`;

  const hudTscn = `[gd_scene load_steps=2 format=3 uid="uid://zyven_hud"]

[ext_resource type="Script" path="res://scripts/ui/hud_controller.gd" id="1_hud"]

[node name="HUD" type="CanvasLayer"]
script = ExtResource("1_hud")

[node name="Root" type="MarginContainer" parent="."]
anchors_preset = 15
anchor_right = 1.0
anchor_bottom = 1.0
theme_override_constants/margin_left = 24
theme_override_constants/margin_top = 20
theme_override_constants/margin_right = 24
theme_override_constants/margin_bottom = 20

[node name="TopBar" type="HBoxContainer" parent="Root"]
layout_mode = 2
size_flags_vertical = 0

[node name="ScoreLabel" type="Label" parent="Root/TopBar"]
layout_mode = 2
text = "Score: 0"

[node name="Spacer" type="Control" parent="Root/TopBar"]
layout_mode = 2
size_flags_horizontal = 3

[node name="PauseButton" type="Button" parent="Root/TopBar"]
custom_minimum_size = Vector2(96, 48)
layout_mode = 2
text = "Pause"
`;

  const gameStateGd = `extends Node
# Autoload singleton coordinating cross-scene session state.

signal score_changed(new_score: int)
signal state_changed(new_state: String)

var score: int = 0
var best_score: int = 0
var level_index: int = 1
var game_mode: String = "${template.id}"
var performance_profile: String = "${performanceProfile}"
var max_particles: int = ${maxParticles}
var current_state: String = "title"

func reset_run() -> void:
\tscore = 0
\tlevel_index = 1
\tscore_changed.emit(score)
\tset_state("playing")

func add_score(points: int) -> void:
\tscore += points
\tif score > best_score:
\t\tbest_score = score
\tscore_changed.emit(score)

func set_state(next_state: String) -> void:
\tcurrent_state = next_state
\tstate_changed.emit(next_state)
`;

  const saveSystemGd = `extends Node
# Safe JSON save/load manager using Godot user:// storage.

const SAVE_PATH: String = "user://zyven_save.json"
const SAVE_VERSION: int = 1

func save_progress() -> bool:
\tvar payload := {
\t\t"version": SAVE_VERSION,
\t\t"best_score": GameState.best_score,
\t\t"level_index": GameState.level_index,
\t\t"saved_at": Time.get_datetime_string_from_system(true)
\t}
\tvar file := FileAccess.open(SAVE_PATH, FileAccess.WRITE)
\tif file == null:
\t\treturn false
\tfile.store_string(JSON.stringify(payload, "\\t"))
\treturn true

func load_progress() -> Dictionary:
\tif not FileAccess.file_exists(SAVE_PATH):
\t\treturn {}
\tvar file := FileAccess.open(SAVE_PATH, FileAccess.READ)
\tif file == null:
\t\treturn {}
\tvar parsed = JSON.parse_string(file.get_as_text())
\tif typeof(parsed) != TYPE_DICTIONARY:
\t\treturn {}
\tGameState.best_score = int(parsed.get("best_score", 0))
\tGameState.level_index = int(parsed.get("level_index", 1))
\treturn parsed
`;

  const audioBusGd = `extends Node
# Centralized volume control hooks for Master, Music, and SFX buses.

var master_volume: float = 0.85
var music_volume: float = 0.70
var sfx_volume: float = 0.85

func set_bus_volume(bus_name: String, linear_value: float) -> void:
\tvar clamped := clampf(linear_value, 0.0, 1.0)
\tvar idx := AudioServer.get_bus_index(bus_name)
\tif idx >= 0:
\t\tAudioServer.set_bus_volume_db(idx, linear_to_db(maxf(clamped, 0.0001)))
`;

  const isPlatformer = template.id === 'platformer-2d';
  const playerGd = isPlatformer
    ? `extends CharacterBody2D
# 2D precision platformer controller with coyote time and jump buffering.

@export var move_speed: float = 290.0
@export var jump_velocity: float = -460.0
@export var gravity: float = 1280.0
@export var coyote_time: float = 0.12
@export var jump_buffer_time: float = 0.12

var _coyote_timer: float = 0.0
var _jump_buffer: float = 0.0
var touch_axis: float = 0.0

func _physics_process(delta: float) -> void:
\tif not is_on_floor():
\t\tvelocity.y += gravity * delta
\t\t_coyote_timer = maxf(_coyote_timer - delta, 0.0)
\telse:
\t\t_coyote_timer = coyote_time

\tif Input.is_action_just_pressed("jump"):
\t\t_jump_buffer = jump_buffer_time
\telse:
\t\t_jump_buffer = maxf(_jump_buffer - delta, 0.0)

\tif _jump_buffer > 0.0 and _coyote_timer > 0.0:
\t\tvelocity.y = jump_velocity
\t\t_jump_buffer = 0.0
\t\t_coyote_timer = 0.0

\tvar dir := Input.get_axis("move_left", "move_right")
\tif absf(touch_axis) > 0.05:
\t\tdir = clampf(touch_axis, -1.0, 1.0)
\tvelocity.x = move_toward(velocity.x, dir * move_speed, 2200.0 * delta)
\tmove_and_slide()
`
    : `extends CharacterBody2D
# Responsive ${template.name} controller with smooth acceleration & mobile touch hook.

@export var speed: float = 260.0
@export var sprint_multiplier: float = 1.45
@export var acceleration: float = 1600.0
@export var friction: float = 1800.0

var touch_vector: Vector2 = Vector2.ZERO

func _physics_process(delta: float) -> void:
\tvar input_dir := Input.get_vector("move_left", "move_right", "move_up", "move_down")
\tif touch_vector.length() > 0.05:
\t\tinput_dir = touch_vector.normalized()
\tvar mult := sprint_multiplier if Input.is_key_pressed(KEY_SHIFT) else 1.0
\tif input_dir.length() > 0.05:
\t\tvelocity = velocity.move_toward(input_dir * speed * mult, acceleration * delta)
\telse:
\t\tvelocity = velocity.move_toward(Vector2.ZERO, friction * delta)
\tmove_and_slide()
`;

  const gameManagerGd = `extends Node2D
# Main gameplay coordinator for ${safeName} (${template.name}).

func _ready() -> void:
\tSaveSystem.load_progress()
\tGameState.reset_run()

func _unhandled_input(event: InputEvent) -> void:
\tif event.is_action_pressed("pause"):
\t\tvar next_paused := not get_tree().paused
\t\tget_tree().paused = next_paused
\t\tGameState.set_state("paused" if next_paused else "playing")
\telif event.is_action_pressed("interact"):
\t\tGameState.add_score(10)
\t\tSaveSystem.save_progress()
`;

  const titleGd = `extends Control

@onready var play_button: Button = $CenterBox/PlayButton
@onready var quit_button: Button = $CenterBox/QuitButton

func _ready() -> void:
\tplay_button.pressed.connect(_on_play)
\tquit_button.pressed.connect(_on_quit)

func _on_play() -> void:
\tget_tree().change_scene_to_file("res://scenes/Main.tscn")

func _on_quit() -> void:
\tget_tree().quit()
`;

  const hudGd = `extends CanvasLayer

@onready var score_label: Label = $Root/TopBar/ScoreLabel
@onready var pause_button: Button = $Root/TopBar/PauseButton

func _ready() -> void:
\tGameState.score_changed.connect(_on_score_changed)
\tpause_button.pressed.connect(_on_pause_pressed)
\t_on_score_changed(GameState.score)

func _on_score_changed(val: int) -> void:
\tscore_label.text = "Score: %d" % val

func _on_pause_pressed() -> void:
\tget_tree().paused = not get_tree().paused
`;

  const readme = `# ${name} (Godot 4.3+ Project)

Generated headlessly by **ZYVEN AI Studio** — no local Godot install was required.

- **Template:** ${template.name} (\`${template.id}\`)
- **Performance Profile:** ${performanceProfile} (particle budget: ${maxParticles})
- **Entry Scene:** \`res://scenes/Title.tscn\` -> \`res://scenes/Main.tscn\`

## How to Open
1. Download the ZIP archive from ZYVEN AI Studio (or pull with Termux CLI).
2. Extract it to a folder on your PC or Android device.
3. Open **Godot 4.3+** -> **Import** -> select \`project.godot\`.
4. Press **Play (F5)**.
`;

  const gameConfig = JSON.stringify(
    {
      name,
      engine: 'godot4',
      templateId: template.id,
      genre: template.genre,
      cameraStyle: template.cameraStyle,
      performanceProfile,
      budgets: { maxParticles, targetFps: 60 },
      palette: template.palette,
      headlessGenerated: true,
      godotRequiredToGenerate: false,
    },
    null,
    2
  );

  return [
    { path: 'project.godot', content: projectGodot },
    { path: 'icon.svg', content: makeIconSvg(template.palette.primary, template.palette.accent, template.palette.bg) },
    { path: 'game.config.json', content: gameConfig },
    { path: 'README.md', content: readme },
    { path: 'assets/themes/studio_theme.tres', content: themeTres },
    { path: 'assets/manifest.json', content: JSON.stringify({ assets: [] }, null, 2) },
    { path: 'scenes/Title.tscn', content: titleTscn },
    { path: 'scenes/Main.tscn', content: mainTscn },
    { path: 'scenes/Player.tscn', content: playerTscn },
    { path: 'scenes/HUD.tscn', content: hudTscn },
    { path: 'scripts/autoload/game_state.gd', content: gameStateGd },
    { path: 'scripts/autoload/save_system.gd', content: saveSystemGd },
    { path: 'scripts/autoload/audio_bus.gd', content: audioBusGd },
    { path: 'scripts/player_controller.gd', content: playerGd },
    { path: 'scripts/game_manager.gd', content: gameManagerGd },
    { path: 'scripts/ui/title_screen.gd', content: titleGd },
    { path: 'scripts/ui/hud_controller.gd', content: hudGd },
  ];
}

function hexToGodotColor(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '0.07, 0.09, 0.14, 1';
  const r = (parseInt(clean.slice(0, 2), 16) / 255).toFixed(3);
  const g = (parseInt(clean.slice(2, 4), 16) / 255).toFixed(3);
  const b = (parseInt(clean.slice(4, 6), 16) / 255).toFixed(3);
  return `${r}, ${g}, ${b}, 1`;
}

export async function generateHeadlessGodotProject(input: {
  project: ProjectRecord;
  templateId: GodotTemplateId;
  prompt?: string;
  useAi?: boolean;
}): Promise<{
  filesWritten: string[];
  providerUsed: 'gemini' | 'offline-blueprint';
  notice: string | null;
  validation: GodotValidationReport;
}> {
  const template = GODOT_TEMPLATES.find((t) => t.id === input.templateId) ?? GODOT_TEMPLATES[0];
  let files = buildGodotProjectFiles({
    name: input.project.name,
    vision: input.prompt?.trim() || input.project.vision || template.description,
    template,
    performanceProfile: input.project.performanceProfile,
  });

  let providerUsed: 'gemini' | 'offline-blueprint' = 'offline-blueprint';
  let notice: string | null = null;

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (input.useAi && input.prompt?.trim() && apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
    const started = Date.now();
    try {
      const ai = new GoogleGenAI({ apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });
      const res = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are a senior Godot 4.3 GDScript engineer. Generate 2 to 4 additional GDScript (.gd) gameplay scripts tailored to the user prompt and template. Return ONLY a JSON array of objects with { path, content }. Paths must start with "scripts/" and end with ".gd". Use valid Godot 4.3 GDScript 2.0 syntax.',
        input: `Game: ${input.project.name}\nTemplate: ${template.name}\nVision: ${input.prompt.trim()}`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                path: { type: 'string' },
                content: { type: 'string' },
              },
              required: ['path', 'content'],
            },
          },
        },
      });
      const parsed = JSON.parse(res.output_text || '[]') as Array<{ path: string; content: string }>;
      if (Array.isArray(parsed)) {
        for (const extra of parsed.slice(0, 4)) {
          if (typeof extra.path === 'string' && extra.path.startsWith('scripts/') && extra.path.endsWith('.gd') && !extra.path.includes('..')) {
            files = [...files.filter((f) => f.path !== extra.path), { path: extra.path, content: String(extra.content) }];
          }
        }
        providerUsed = 'gemini';
        recordProviderRequest({ providerId: 'gemini', model: 'gemini-helium', projectId: input.project.id, status: 'ok', durationMs: Date.now() - started });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      recordProviderRequest({ providerId: 'gemini', model: 'gemini-helium', projectId: input.project.id, status: 'error', errorMessage: msg, durationMs: Date.now() - started });
      notice = `Base Godot 4.3 project generated offline; AI extra scripts skipped (${msg}).`;
    }
  } else if (input.useAi && (!apiKey || apiKey === 'MY_GEMINI_API_KEY')) {
    notice = 'Generated complete Godot 4.3 project using offline blueprint (GEMINI_API_KEY not configured on server).';
  }

  for (const f of files) {
    writeWorkspaceFile(input.project.id, f.path, f.content, { agentId: 'technical-director', createCheckpoint: false });
  }

  const validation = validateGodotWorkspace(input.project.id);
  return {
    filesWritten: files.map((f) => f.path),
    providerUsed,
    notice,
    validation,
  };
}

/**
 * Pure TypeScript static validator for Godot 4 projects — requires NO Godot binary.
 */
export function validateGodotWorkspace(projectId: string): GodotValidationReport {
  const files = collectTextFiles(projectId);
  const fileSet = new Set(files.map((f) => f.relPath));
  const issues: GodotValidationIssue[] = [];

  const projectGodot = files.find((f) => f.relPath === 'project.godot');
  const hasProjectGodot = Boolean(projectGodot);
  let mainSceneExists = false;

  if (!projectGodot) {
    issues.push({ severity: 'error', file: 'project.godot', message: 'Missing project.godot configuration file.' });
  } else {
    const match = /run\/main_scene="res:\/\/([^"]+)"/.exec(projectGodot.content);
    if (!match) {
      issues.push({ severity: 'error', file: 'project.godot', message: 'Missing run/main_scene entry.' });
    } else if (!fileSet.has(match[1])) {
      issues.push({ severity: 'error', file: 'project.godot', message: `run/main_scene points to missing file: ${match[1]}` });
    } else {
      mainSceneExists = true;
    }

    const autoloadMatches = projectGodot.content.matchAll(/^[A-Za-z0-9_]+="\*?res:\/\/([^"]+)"/gm);
    for (const m of autoloadMatches) {
      if (!fileSet.has(m[1])) {
        issues.push({ severity: 'warning', file: 'project.godot', message: `Autoload resource not found: ${m[1]}` });
      }
    }
  }

  let tscnCount = 0;
  let gdCount = 0;

  for (const f of files) {
    if (f.relPath.endsWith('.tscn')) {
      tscnCount += 1;
      if (!f.content.trimStart().startsWith('[gd_scene')) {
        issues.push({ severity: 'error', file: f.relPath, message: 'Scene file must start with [gd_scene ...].' });
      }
      const extIds = new Set<string>();
      for (const m of f.content.matchAll(/\[ext_resource\b[^\]]*path="res:\/\/([^"]+)"[^\]]*id="([^"]+)"/g)) {
        extIds.add(m[2]);
        if (!fileSet.has(m[1])) {
          issues.push({ severity: 'error', file: f.relPath, message: `Missing referenced resource: ${m[1]}` });
        }
      }
      for (const m of f.content.matchAll(/ExtResource\("([^"]+)"\)/g)) {
        if (!extIds.has(m[1])) {
          issues.push({ severity: 'warning', file: f.relPath, message: `Unresolved ExtResource id: ${m[1]}` });
        }
      }
    } else if (f.relPath.endsWith('.gd')) {
      gdCount += 1;
      if (!/^\s*(extends|class_name|tool|@tool|#)/m.test(f.content)) {
        issues.push({ severity: 'warning', file: f.relPath, message: 'GDScript file is missing an extends declaration.' });
      }
      const opens = (f.content.match(/\(/g) || []).length;
      const closes = (f.content.match(/\)/g) || []).length;
      if (opens !== closes) {
        issues.push({ severity: 'error', file: f.relPath, message: `Unbalanced parentheses (${opens} open, ${closes} close).` });
      }
    }
  }

  return {
    valid: !issues.some((i) => i.severity === 'error'),
    checkedFiles: files.length,
    tscnCount,
    gdCount,
    hasProjectGodot,
    mainSceneExists,
    issues,
  };
}

// --- Zero-dependency CRC32 + ZIP Builder ---
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function buildZipBuffer(entries: Array<{ path: string; content: string | Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const safePath = entry.path.replace(/^\/+/, '').replace(/\\/g, '/');
    const nameBuf = Buffer.from(safePath, 'utf8');
    const rawBuf = Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(entry.content, 'utf8');
    const compressed = zlib.deflateRawSync(rawBuf);
    const sum = crc32(rawBuf);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(sum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(rawBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);

    localParts.push(local, nameBuf, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(sum, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(rawBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);

    centralParts.push(central, nameBuf);
    offset += local.length + nameBuf.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, end]);
}

export function exportProjectAsZip(projectId: string): { buffer: Buffer; fileCount: number } {
  const files = collectTextFiles(projectId);
  const buffer = buildZipBuffer(files.map((f) => ({ path: f.relPath, content: f.content })));
  return { buffer, fileCount: files.length };
}
