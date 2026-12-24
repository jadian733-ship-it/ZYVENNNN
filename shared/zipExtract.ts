/**
 * Zero-dependency secure ZIP extractor & file classifier.
 * Works identically in Node.js 22+ and modern browsers / Android WebView
 * using the standard Web DecompressionStream('deflate-raw') API.
 */

export interface ExtractedZipEntry {
  path: string;
  data: Uint8Array;
  size: number;
  compressedSize: number;
  method: number;
  kind: 'script' | 'scene' | 'shader' | 'model3d' | 'image' | 'audio' | 'config' | 'text' | 'binary';
  isText: boolean;
}

export interface ZipExtractResult {
  entries: ExtractedZipEntry[];
  skipped: Array<{ path: string; reason: string }>;
  totalBytes: number;
}

const MAX_FILES = 120;
const MAX_TOTAL_BYTES = 15 * 1024 * 1024;
const MAX_ENTRY_BYTES = 2 * 1024 * 1024;

const TEXT_EXTENSIONS = new Set([
  '.gd', '.tscn', '.tres', '.gf', '.gdshader', '.glsl', '.wgsl', '.godot',
  '.cfg', '.ini', '.json', '.md', '.txt', '.csv', '.xml', '.yaml', '.yml',
  '.ts', '.tsx', '.js', '.mjs', '.cjs', '.jsx', '.css', '.html', '.svg',
  '.cs', '.cpp', '.h', '.hpp', '.py', '.lua', '.rs', '.sh', '.obj', '.mtl', '.gltf',
]);

export function classifyAssetKind(filePath: string): ExtractedZipEntry['kind'] {
  const lower = filePath.toLowerCase();
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.')) : '';
  if (['.gd', '.ts', '.tsx', '.js', '.mjs', '.cs', '.cpp', '.h', '.py', '.lua', '.rs', '.sh'].includes(ext)) return 'script';
  if (['.tscn', '.tres'].includes(ext)) return 'scene';
  if (['.gf', '.gdshader', '.glsl', '.wgsl'].includes(ext)) return 'shader';
  if (['.glb', '.gltf', '.obj', '.mtl', '.fbx'].includes(ext)) return 'model3d';
  if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg'].includes(ext)) return 'image';
  if (['.wav', '.ogg', '.mp3', '.flac'].includes(ext)) return 'audio';
  if (['.godot', '.cfg', '.ini', '.json', '.toml', '.yaml', '.yml'].includes(ext) || lower.endsWith('project.godot')) return 'config';
  if (TEXT_EXTENSIONS.has(ext)) return 'text';
  return 'binary';
}

export function isTextFilePath(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.')) : '';
  return TEXT_EXTENSIONS.has(ext) || lower.endsWith('dockerfile') || lower.endsWith('makefile');
}

export function sanitizeArchivePath(raw: string): string | null {
  if (!raw || raw.includes('\0')) return null;
  const cleaned = raw.replace(/\\/g, '/').replace(/^\.\//, '');
  if (cleaned.startsWith('/') || /^[a-zA-Z]:/.test(cleaned)) return null;
  if (cleaned.endsWith('/')) return null; // directory entry
  const parts = cleaned.split('/').filter((p) => p.length > 0 && p !== '.');
  if (parts.length === 0) return null;
  if (parts.some((p) => p === '..')) return null;
  if (parts[0] === '__MACOSX' || parts[parts.length - 1] === '.DS_Store') return null;
  if (parts.some((p) => p === 'node_modules' || p === '.git' || p === '.godot')) return null;
  return parts.join('/');
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'undefined') {
    const stream = new DecompressionStream('deflate-raw');
    const writer = stream.writable.getWriter();
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    await writer.write(copy);
    await writer.close();
    const ab = await new Response(stream.readable).arrayBuffer();
    return new Uint8Array(ab);
  }
  throw new Error('ZIP deflate decompression is unavailable in this runtime.');
}

export async function extractZipBytes(zipBytes: Uint8Array): Promise<ZipExtractResult> {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const decoder = new TextDecoder('utf-8');

  // Locate End of Central Directory (EOCD) signature 0x06054b50 from end
  const minEocd = Math.max(0, zipBytes.length - 65557);
  let eocdOffset = -1;
  for (let i = zipBytes.length - 22; i >= minEocd; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP file (missing end-of-central-directory marker).');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  let pos = cdOffset;

  const entries: ExtractedZipEntry[] = [];
  const skipped: Array<{ path: string; reason: string }> = [];
  let totalBytes = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (pos + 46 > zipBytes.length || view.getUint32(pos, true) !== 0x02014b50) break;

    const method = view.getUint16(pos + 10, true);
    const compressedSize = view.getUint32(pos + 20, true);
    const uncompressedSize = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const externalAttr = view.getUint32(pos + 38, true);
    const localHeaderOffset = view.getUint32(pos + 42, true);
    const rawName = decoder.decode(zipBytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    // Skip Unix symlinks (mode 0120000)
    const unixMode = (externalAttr >>> 16) & 0o170000;
    if (unixMode === 0o120000) {
      skipped.push({ path: rawName, reason: 'symlink skipped' });
      continue;
    }

    const safePath = sanitizeArchivePath(rawName);
    if (!safePath) {
      if (!rawName.endsWith('/') && !rawName.startsWith('__MACOSX')) {
        skipped.push({ path: rawName, reason: 'unsafe or ignored path' });
      }
      continue;
    }

    if (entries.length >= MAX_FILES) {
      skipped.push({ path: safePath, reason: `max file limit (${MAX_FILES}) reached` });
      continue;
    }
    if (uncompressedSize > MAX_ENTRY_BYTES) {
      skipped.push({ path: safePath, reason: 'exceeds 2 MB per-file limit' });
      continue;
    }
    if (totalBytes + uncompressedSize > MAX_TOTAL_BYTES) {
      skipped.push({ path: safePath, reason: 'exceeds 15 MB total extraction limit' });
      continue;
    }

    if (localHeaderOffset + 30 > zipBytes.length || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      skipped.push({ path: safePath, reason: 'corrupt local header' });
      continue;
    }
    const lhNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lhExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zipBytes.length) {
      skipped.push({ path: safePath, reason: 'truncated entry payload' });
      continue;
    }

    const compressed = zipBytes.subarray(dataStart, dataEnd);
    let outBytes: Uint8Array;
    if (method === 0) {
      outBytes = compressed.slice();
    } else if (method === 8) {
      try {
        outBytes = await inflateRaw(compressed);
      } catch {
        skipped.push({ path: safePath, reason: 'failed deflate decompression' });
        continue;
      }
    } else {
      skipped.push({ path: safePath, reason: `unsupported compression method ${method}` });
      continue;
    }

    if (outBytes.byteLength > MAX_ENTRY_BYTES || totalBytes + outBytes.byteLength > MAX_TOTAL_BYTES) {
      skipped.push({ path: safePath, reason: 'decompressed size exceeds limit' });
      continue;
    }

    totalBytes += outBytes.byteLength;
    entries.push({
      path: safePath,
      data: outBytes,
      size: outBytes.byteLength,
      compressedSize,
      method,
      kind: classifyAssetKind(safePath),
      isText: isTextFilePath(safePath),
    });
  }

  return { entries, skipped, totalBytes };
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const cleaned = b64.includes(',') ? b64.split(',').pop() || '' : b64;
  const bin = atob(cleaned);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
