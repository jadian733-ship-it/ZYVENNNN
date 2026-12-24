import type { ProjectRecord } from '../shared/types.ts';
import { upsertAssetRecord } from './db.ts';
import { writeWorkspaceFile } from './workspace.ts';

export type ImageArtStyle =
  | 'concept-banner'
  | 'seamless-texture'
  | 'item-icon'
  | 'ui-frame'
  | 'character-card'
  | 'environment-sky';

export interface GeneratedImageResult {
  id: string;
  title: string;
  style: ImageArtStyle;
  prompt: string;
  filePath: string;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  palette: string[];
  svgContent: string;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed: number) {
  let s = seed || 1337;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function pickPalette(prompt: string): string[] {
  const q = prompt.toLowerCase();
  if (/cyber|neon|night|rain|tokyo|city/.test(q)) return ['#0c1220', '#1d2d50', '#d97757', '#38bdf8', '#f8fafc'];
  if (/forest|nature|moss|oak|jungle|cozy|farm/.test(q)) return ['#13201b', '#234232', '#6ba38a', '#d4a373', '#f2eee6'];
  if (/lava|volcan|fire|forge|dungeon|hell/.test(q)) return ['#181010', '#3d1e1b', '#c2410c', '#f59e0b', '#fef3c7'];
  if (/snow|ice|arctic|glacial|winter/.test(q)) return ['#0f1c2e', '#1e3a5f', '#60a5fa', '#cbd5e1', '#f8fafc'];
  if (/desert|sand|canyon|dune|oasis|ruin/.test(q)) return ['#211a14', '#5c3f28', '#d97757', '#e9c46a', '#f7f1e3'];
  if (/space|orbital|sci-?fi|alien|star|galaxy/.test(q)) return ['#090c14', '#1f2340', '#7c6bd9', '#d97757', '#eef2ff'];
  return ['#1c1917', '#362f2a', '#d97757', '#8ab09d', '#f2eee6'];
}

function escapeXml(text: string): string {
  return text.replace(/[<>&'"]/g, (ch) => {
    if (ch === '<') return '&lt;';
    if (ch === '>') return '&gt;';
    if (ch === '&') return '&amp;';
    if (ch === '"') return '&quot;';
    return '&apos;';
  });
}

function buildSvgArtwork(prompt: string, style: ImageArtStyle, palette: string[]): { svg: string; width: number; height: number } {
  const rand = rng(hashSeed(`${style}:${prompt}`));
  const [bg, mid, accent, accent2, light] = palette;
  const label = escapeXml(prompt.slice(0, 44));

  if (style === 'seamless-texture') {
    const size = 512;
    const cells: string[] = [];
    for (let i = 0; i < 90; i++) {
      const x = Math.round(rand() * size);
      const y = Math.round(rand() * size);
      const w = Math.round(20 + rand() * 72);
      const h = Math.round(16 + rand() * 54);
      const op = (0.08 + rand() * 0.24).toFixed(2);
      const col = rand() > 0.5 ? mid : rand() > 0.7 ? accent : light;
      cells.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${col}" fill-opacity="${op}"/>`);
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">
  <rect width="${size}" height="${size}" fill="${bg}"/>
  <g>${cells.join('')}</g>
  <rect width="${size}" height="${size}" fill="none" stroke="${accent}" stroke-opacity="0.18" stroke-width="2"/>
</svg>`;
    return { svg, width: size, height: size };
  }

  if (style === 'item-icon') {
    const size = 512;
    const ring = `<circle cx="256" cy="256" r="156" fill="none" stroke="${accent}" stroke-width="10" stroke-opacity="0.45"/>`;
    const core = /sword|blade|weapon/.test(prompt.toLowerCase())
      ? `<polygon points="256,74 282,126 272,306 240,306 230,126" fill="${light}"/><rect x="196" y="302" width="120" height="22" rx="8" fill="${accent}"/><rect x="242" y="324" width="28" height="72" rx="8" fill="${mid}"/><circle cx="256" cy="408" r="18" fill="${accent2}"/>`
      : /shield|armor/.test(prompt.toLowerCase())
        ? `<path d="M256 92 L378 144 V246 C378 334 322 396 256 426 C190 396 134 334 134 246 V144 Z" fill="${mid}" stroke="${accent}" stroke-width="14"/><path d="M256 128 L340 164 V240 C340 306 298 354 256 380 Z" fill="${accent2}" fill-opacity="0.3"/>`
        : `<polygon points="256,96 364,218 320,382 192,382 148,218" fill="${mid}" stroke="${accent}" stroke-width="12"/><polygon points="256,144 316,222 288,332 224,332 196,222" fill="${accent2}" fill-opacity="0.72"/>`;

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">
  <defs><radialGradient id="g" cx="50%" cy="40%" r="65%"><stop offset="0%" stop-color="${mid}"/><stop offset="100%" stop-color="${bg}"/></radialGradient></defs>
  <rect width="${size}" height="${size}" rx="96" fill="url(#g)"/>
  ${ring}
  ${core}
</svg>`;
    return { svg, width: size, height: size };
  }

  // Landscape concept banner / environment sky / character card / ui frame
  const width = 1024;
  const height = 576;
  const ridgePoints = (baseY: number, amp: number, steps = 12) => {
    const pts: string[] = [`0,${height}`];
    for (let i = 0; i <= steps; i++) {
      const x = Math.round((i / steps) * width);
      const y = Math.round(baseY - Math.sin(i * 0.72) * amp * 0.45 - rand() * amp);
      pts.push(`${x},${y}`);
    }
    pts.push(`${width},${height}`);
    return pts.join(' ');
  };

  const stars = Array.from({ length: 42 }, () => {
    const cx = Math.round(rand() * width);
    const cy = Math.round(rand() * height * 0.48);
    const r = (0.8 + rand() * 2.1).toFixed(1);
    return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${light}" opacity="${(0.2 + rand() * 0.65).toFixed(2)}"/>`;
  }).join('');

  const sunX = Math.round(width * (0.28 + rand() * 0.44));
  const sunY = Math.round(height * (0.24 + rand() * 0.16));
  const sunR = Math.round(62 + rand() * 44);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <defs>
    <linearGradient id="sky" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="${bg}"/>
      <stop offset="56%" stop-color="${mid}"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0.72"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${light}" stop-opacity="0.95"/>
      <stop offset="45%" stop-color="${accent}" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="mist" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="${accent2}" stop-opacity="0"/>
      <stop offset="100%" stop-color="${bg}" stop-opacity="0.88"/>
    </linearGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#sky)"/>
  ${stars}
  <circle cx="${sunX}" cy="${sunY}" r="${sunR * 2.4}" fill="url(#glow)"/>
  <circle cx="${sunX}" cy="${sunY}" r="${sunR}" fill="${light}" fill-opacity="0.92"/>
  <polygon points="${ridgePoints(360, 110, 14)}" fill="${mid}" fill-opacity="0.78"/>
  <polygon points="${ridgePoints(430, 86, 16)}" fill="${bg}" fill-opacity="0.86"/>
  <polygon points="${ridgePoints(495, 58, 18)}" fill="#0d0c0b" fill-opacity="0.95"/>
  <rect y="360" width="${width}" height="216" fill="url(#mist)"/>
  ${style === 'ui-frame' ? `<rect x="28" y="28" width="${width - 56}" height="${height - 56}" rx="24" fill="none" stroke="${accent}" stroke-width="4" stroke-opacity="0.7"/>` : ''}
  <text x="48" y="${height - 46}" font-family="Georgia, serif" font-size="28" fill="${light}" fill-opacity="0.92">${label}</text>
  <text x="48" y="${height - 22}" font-family="sans-serif" font-size="13" letter-spacing="2" fill="${accent2}" fill-opacity="0.85">${escapeXml(style.replace(/-/g, ' ').toUpperCase())}</text>
</svg>`;
  return { svg, width, height };
}

export function generateProceduralImageAsset(input: {
  project: ProjectRecord;
  prompt: string;
  style?: ImageArtStyle;
}): GeneratedImageResult {
  const style: ImageArtStyle = input.style ?? 'concept-banner';
  const palette = pickPalette(input.prompt);
  const { svg, width, height } = buildSvgArtwork(input.prompt, style, palette);
  const slug = input.prompt.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32) || 'art';
  const filePath = `assets/images/${style}_${slug}.svg`;

  writeWorkspaceFile(input.project.id, filePath, svg, {
    agentId: 'asset-manager',
    createCheckpoint: false,
  });

  const sizeBytes = Buffer.byteLength(svg, 'utf8');
  upsertAssetRecord({
    projectId: input.project.id,
    path: filePath,
    name: `${input.prompt.slice(0, 36)} (${style})`,
    category: style === 'item-icon' || style === 'ui-frame' ? 'ui' : 'texture',
    mimeType: 'image/svg+xml',
    sizeBytes,
    source: 'zyven-image-studio',
    license: 'Project-Original',
    tags: ['image', style],
    validated: true,
    validationNotes: `${width}x${height} vector artwork`,
  });

  return {
    id: `img_${Date.now().toString(36)}`,
    title: input.prompt.slice(0, 48),
    style,
    prompt: input.prompt,
    filePath,
    mimeType: 'image/svg+xml',
    sizeBytes,
    width,
    height,
    palette,
    svgContent: svg,
  };
}
