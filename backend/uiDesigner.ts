import type { ProjectRecord } from '../shared/types.ts';
import { upsertAssetRecord } from './db.ts';
import { writeWorkspaceFile } from './workspace.ts';

export type UiScreenKind = 'hud' | 'main-menu' | 'inventory' | 'dialogue' | 'shop' | 'pause';

export interface UiPalette {
  id: string;
  name: string;
  bg: string;
  panel: string;
  border: string;
  primary: string;
  accent: string;
  text: string;
  muted: string;
  radius: number;
}

export const UI_PALETTES: UiPalette[] = [
  { id: 'claude-warm', name: 'Warm Terracotta', bg: '#1F1E1C', panel: '#2A2825', border: '#454039', primary: '#D97757', accent: '#6BA38A', text: '#F2EEE6', muted: '#ABA396', radius: 14 },
  { id: 'solarpunk', name: 'Sunlit Solarpunk', bg: '#13201B', panel: '#1D3128', border: '#355446', primary: '#5EB890', accent: '#E8B85C', text: '#F1F5EE', muted: '#9DB5A8', radius: 16 },
  { id: 'royal-ivory', name: 'Editorial Ivory', bg: '#F7F3EC', panel: '#FFFFFF', border: '#DED6C8', primary: '#C45B3A', accent: '#2C5E50', text: '#1D1B18', muted: '#6E665B', radius: 12 },
  { id: 'nordic-slate', name: 'Nordic Slate', bg: '#141920', panel: '#1E2530', border: '#334054', primary: '#6B9AC4', accent: '#E0A458', text: '#EEF2F6', muted: '#93A2B7', radius: 10 },
  { id: 'ember-rpg', name: 'Obsidian Ember', bg: '#181312', panel: '#261E1C', border: '#4B3630', primary: '#E07A47', accent: '#F0C987', text: '#F7EFE8', muted: '#B6A298', radius: 12 },
  { id: 'meadow-cozy', name: 'Cozy Meadow', bg: '#212922', panel: '#2D382F', border: '#4B5E4E', primary: '#A7C957', accent: '#F2CC8F', text: '#F6F4EA', muted: '#B2BDAE', radius: 20 },
];

export interface DesignedUiResult {
  screenKind: UiScreenKind;
  palette: UiPalette;
  tscnPath: string;
  tresPath: string;
  htmlPath: string;
  htmlPreview: string;
  elements: Array<{ id: string; label: string; kind: 'bar' | 'button' | 'panel' | 'badge' | 'text'; value?: string }>;
}

function getScreenElements(kind: UiScreenKind, gameTitle: string): DesignedUiResult['elements'] {
  switch (kind) {
    case 'main-menu':
      return [
        { id: 'title', label: gameTitle, kind: 'text' },
        { id: 'play', label: 'Start Adventure', kind: 'button' },
        { id: 'continue', label: 'Continue Save', kind: 'button' },
        { id: 'settings', label: 'Settings & Controls', kind: 'button' },
      ];
    case 'inventory':
      return [
        { id: 'bag', label: 'Backpack Slots', kind: 'panel', value: '12 / 24' },
        { id: 'gold', label: 'Coins', kind: 'badge', value: '1,240' },
        { id: 'equip', label: 'Equip Selected', kind: 'button' },
        { id: 'drop', label: 'Drop Item', kind: 'button' },
      ];
    case 'dialogue':
      return [
        { id: 'speaker', label: 'Archivist Sera', kind: 'badge' },
        { id: 'line', label: 'The beacon beyond the basalt ridge woke at dawn.', kind: 'text' },
        { id: 'opt1', label: 'Take me to the ridge', kind: 'button' },
        { id: 'opt2', label: 'Tell me about the relic', kind: 'button' },
      ];
    case 'shop':
      return [
        { id: 'header', label: 'Outpost Merchant', kind: 'text' },
        { id: 'coins', label: 'Balance', kind: 'badge', value: '1,240 G' },
        { id: 'item1', label: 'Storm Lantern · 220 G', kind: 'panel' },
        { id: 'buy', label: 'Purchase', kind: 'button' },
      ];
    case 'pause':
      return [
        { id: 'title', label: 'Paused', kind: 'text' },
        { id: 'resume', label: 'Resume Game', kind: 'button' },
        { id: 'save', label: 'Quick Save', kind: 'button' },
        { id: 'quit', label: 'Return to Title', kind: 'button' },
      ];
    case 'hud':
    default:
      return [
        { id: 'hp', label: 'Health', kind: 'bar', value: '84%' },
        { id: 'stamina', label: 'Stamina', kind: 'bar', value: '68%' },
        { id: 'quest', label: 'Objective: Reach the Relay', kind: 'badge' },
        { id: 'score', label: 'Relics', kind: 'badge', value: '3 / 5' },
        { id: 'action', label: 'Dash', kind: 'button' },
      ];
  }
}

export function buildUiPreviewHtml(title: string, kind: UiScreenKind, p: UiPalette, elements: DesignedUiResult['elements']): string {
  const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] || c));
  const bars = elements.filter((e) => e.kind === 'bar');
  const buttons = elements.filter((e) => e.kind === 'button');
  const badges = elements.filter((e) => e.kind === 'badge');
  const texts = elements.filter((e) => e.kind === 'text');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(title)} — ${esc(kind)}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    min-height: 100vh; display: flex; flex-direction: column; justify-content: space-between;
    padding: 20px; font-family: Inter, system-ui, sans-serif;
    background: radial-gradient(circle at 20% 20%, ${p.panel}, ${p.bg}); color: ${p.text};
  }
  .card { background: ${p.panel}ee; border: 1px solid ${p.border}; border-radius: ${p.radius}px; padding: 14px 16px; }
  .row { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
  .bar-track { height: 8px; border-radius: 99px; background: ${p.border}; overflow: hidden; margin-top: 6px; width: 170px; }
  .bar-fill { height: 100%; background: ${p.primary}; border-radius: 99px; }
  .badge { font-size: 12px; padding: 6px 12px; border-radius: 99px; border: 1px solid ${p.border}; background: ${p.bg}; color: ${p.muted}; }
  .btn { font-size: 13px; font-weight: 600; padding: 10px 18px; border-radius: ${Math.max(8, p.radius - 4)}px; border: none; background: ${p.primary}; color: ${p.bg === '#F7F3EC' ? '#fff' : '#1b1614'}; cursor: pointer; }
  .btn.alt { background: ${p.panel}; color: ${p.text}; border: 1px solid ${p.border}; }
  h1 { font-family: Georgia, serif; font-size: 28px; font-weight: 500; letter-spacing: -0.02em; }
  .meta { font-size: 11px; color: ${p.muted}; text-transform: uppercase; letter-spacing: 0.08em; }
</style>
</head>
<body>
  <div class="row">
    <div style="display:flex;gap:12px;flex-wrap:wrap;">
      ${bars.map((b, i) => `<div class="card"><div class="row"><span class="meta">${esc(b.label)}</span><span style="font-size:12px;font-weight:600">${esc(b.value || '100%')}</span></div><div class="bar-track"><div class="bar-fill" style="width:${esc(b.value || '80%')};background:${i === 0 ? p.primary : p.accent}"></div></div></div>`).join('')}
      ${texts.map((t) => `<div><h1>${esc(t.label)}</h1><div class="meta">${esc(kind.replace('-', ' '))}</div></div>`).join('')}
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      ${badges.map((b) => `<span class="badge">${esc(b.label)}${b.value ? ` · <strong style="color:${p.text}">${esc(b.value)}</strong>` : ''}</span>`).join('')}
    </div>
  </div>
  <div class="card row">
    <span class="meta">Safe-area responsive · ${esc(p.name)}</span>
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      ${buttons.map((b, i) => `<button class="btn ${i > 0 ? 'alt' : ''}">${esc(b.label)}</button>`).join('')}
    </div>
  </div>
</body>
</html>`;
}

export function generateAmazingGameUi(input: {
  project: ProjectRecord;
  screenKind?: UiScreenKind;
  paletteId?: string;
  injectIntoGame?: boolean;
}): DesignedUiResult {
  const screenKind: UiScreenKind = input.screenKind ?? 'hud';
  const palette = UI_PALETTES.find((p) => p.id === input.paletteId) ?? UI_PALETTES[0];
  const elements = getScreenElements(screenKind, input.project.name);

  const tresContent = `[gd_resource type="Theme" format=3]

[sub_resource type="StyleBoxFlat" id="StyleBoxFlat_panel"]
bg_color = Color("${palette.panel}")
border_width_left = 1
border_width_top = 1
border_width_right = 1
border_width_bottom = 1
border_color = Color("${palette.border}")
corner_radius_top_left = ${palette.radius}
corner_radius_top_right = ${palette.radius}
corner_radius_bottom_right = ${palette.radius}
corner_radius_bottom_left = ${palette.radius}
content_margin_left = 16.0
content_margin_top = 12.0
content_margin_right = 16.0
content_margin_bottom = 12.0

[sub_resource type="StyleBoxFlat" id="StyleBoxFlat_btn"]
bg_color = Color("${palette.primary}")
corner_radius_top_left = ${Math.max(8, palette.radius - 4)}
corner_radius_top_right = ${Math.max(8, palette.radius - 4)}
corner_radius_bottom_right = ${Math.max(8, palette.radius - 4)}
corner_radius_bottom_left = ${Math.max(8, palette.radius - 4)}
content_margin_left = 18.0
content_margin_top = 10.0
content_margin_right = 18.0
content_margin_bottom = 10.0

[resource]
default_font_size = 16
Button/styles/normal = SubResource("StyleBoxFlat_btn")
PanelContainer/styles/panel = SubResource("StyleBoxFlat_panel")
`;

  const tscnContent = `[gd_scene load_steps=2 format=3]

[ext_resource type="Theme" path="res://assets/themes/zyven_ui_${palette.id}.tres" id="1_theme"]

[node name="DesignedUI" type="CanvasLayer"]

[node name="SafeRoot" type="MarginContainer" parent="."]
anchors_preset = 15
anchor_right = 1.0
anchor_bottom = 1.0
offset_left = 20.0
offset_top = 20.0
offset_right = -20.0
offset_bottom = -20.0
theme = ExtResource("1_theme")

[node name="TopBar" type="HBoxContainer" parent="SafeRoot"]
layout_mode = 2
size_flags_vertical = 0

[node name="StatusPanel" type="PanelContainer" parent="SafeRoot/TopBar"]
layout_mode = 2

[node name="TitleLabel" type="Label" parent="SafeRoot/TopBar/StatusPanel"]
layout_mode = 2
text = "${input.project.name} — ${screenKind.toUpperCase()}"
`;

  const htmlPreview = buildUiPreviewHtml(input.project.name, screenKind, palette, elements);

  const tresPath = `assets/themes/zyven_ui_${palette.id}.tres`;
  const tscnPath = `scenes/ui/${screenKind.replace(/-/g, '_')}.tscn`;
  const htmlPath = `assets/ui/${screenKind.replace(/-/g, '_')}.preview.html`;

  writeWorkspaceFile(input.project.id, tresPath, tresContent, { agentId: 'ui-ux-director', createCheckpoint: false });
  writeWorkspaceFile(input.project.id, tscnPath, tscnContent, { agentId: 'ui-ux-director', createCheckpoint: false });
  writeWorkspaceFile(input.project.id, htmlPath, htmlPreview, { agentId: 'ui-ux-director', createCheckpoint: false });

  // Also inject into main HUD.tscn when requested & Godot project
  if (input.injectIntoGame !== false && input.project.engine === 'godot4' && screenKind === 'hud') {
    writeWorkspaceFile(input.project.id, 'scenes/HUD.tscn', tscnContent, { agentId: 'ui-ux-director', createCheckpoint: false });
  }

  upsertAssetRecord({
    projectId: input.project.id,
    path: tscnPath,
    name: `${screenKind} UI (${palette.name})`,
    category: 'ui',
    mimeType: 'text/plain',
    sizeBytes: Buffer.byteLength(tscnContent, 'utf8'),
    source: 'zyven-ui-designer',
    license: 'Project-Original',
    tags: ['ui', screenKind, palette.id],
    validated: true,
    validationNotes: 'Safe-area responsive Godot 4.8 + Web theme',
  });

  return { screenKind, palette, tscnPath, tresPath, htmlPath, htmlPreview, elements };
}
