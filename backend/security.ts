import path from 'node:path';
import type { DiffLine } from '../shared/types.ts';

const SECRET_KEY_RE = /(api[_-]?key|token|secret|password|authorization|credential|private[_-]?key|cookie)/i;
const INLINE_SECRET_RE =
  /\b(AIza[0-9A-Za-z\-_]{20,}|sk-[0-9A-Za-z\-_]{20,}|ghp_[0-9A-Za-z]{20,}|Bearer\s+[0-9A-Za-z\-_.]{12,})\b/g;

export const ALLOWED_STDIO_COMMANDS = new Set([
  'node',
  'npx',
  'tsx',
  'python',
  'python3',
  'uvx',
]);

/**
 * Resolves a user-supplied relative path strictly within `baseDir`.
 * Blocks null bytes, absolute paths, and `..` traversal outside `baseDir`.
 */
export function resolveSafeWorkspacePath(baseDir: string, relativePath: string): string {
  if (typeof relativePath !== 'string') {
    throw new Error('Path must be a string.');
  }
  if (relativePath.includes('\0')) {
    throw new Error('Null bytes are not allowed in paths.');
  }
  const normalizedBase = path.resolve(baseDir);
  const trimmed = relativePath.trim();
  if (!trimmed || trimmed === '.' || trimmed === '/') {
    return normalizedBase;
  }
  if (path.isAbsolute(trimmed)) {
    throw new Error('Absolute paths are not allowed inside the workspace.');
  }
  const resolved = path.resolve(normalizedBase, trimmed);
  if (resolved !== normalizedBase && !resolved.startsWith(normalizedBase + path.sep)) {
    throw new Error(`Path escapes authorized workspace boundary: ${relativePath}`);
  }
  return resolved;
}

/**
 * Converts an absolute workspace file path back to a POSIX relative path.
 */
export function toRelativeWorkspacePath(baseDir: string, absolutePath: string): string {
  const normalizedBase = path.resolve(baseDir);
  const rel = path.relative(normalizedBase, path.resolve(absolutePath));
  return rel.split(path.sep).join('/');
}

/**
 * Validates that a project ID or slug contains only safe characters.
 */
export function isSafeIdentifier(value: string): boolean {
  return /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(value);
}

/**
 * Redacts sensitive tokens, keys, and credential fields from strings or objects.
 */
export function redactSecrets(input: unknown, depth = 0): unknown {
  if (depth > 6) return '[Truncated]';
  if (typeof input === 'string') {
    return input.replace(INLINE_SECRET_RE, '[REDACTED]');
  }
  if (Array.isArray(input)) {
    return input.map((item) => redactSecrets(item, depth + 1));
  }
  if (input && typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (SECRET_KEY_RE.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSecrets(v, depth + 1);
      }
    }
    return out;
  }
  return input;
}

/**
 * Truncates serialized payloads for low-memory Android/Termux safety.
 */
export function boundText(text: string, maxBytes: number): string {
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text;
  const slice = Buffer.from(text, 'utf8').subarray(0, Math.max(64, maxBytes - 48)).toString('utf8');
  return `${slice}\n...[truncated to ${maxBytes} bytes]`;
}

/**
 * Checks whether an IPv4 hostname is private, loopback, or link-local metadata.
 */
function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower === '::1' || lower === '[::1]' || lower.endsWith('.local')) {
    return true;
  }
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a === 127 || a === 10 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

/**
 * Validates outbound HTTP/HTTPS endpoints (for remote MCP servers).
 * Blocks non-HTTP(S) schemes and private/loopback/metadata hosts unless explicitly allowed.
 */
export function validateExternalUrl(rawUrl: string, allowLoopback = false): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Disallowed URL scheme: ${parsed.protocol}. Only http: and https: are permitted.`);
  }
  const host = parsed.hostname;
  const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  if (isPrivateOrLoopbackHost(host) && !(allowLoopback && isLoopback)) {
    throw new Error(`Disallowed private or loopback host: ${host}`);
  }
  return parsed;
}

/**
 * Validates a local STDIO MCP server command (base binary name only, no shell chaining).
 */
export function validateStdioCommand(command: string, args: string[]): { command: string; args: string[] } {
  const trimmed = command.trim();
  const base = path.basename(trimmed);
  if (!ALLOWED_STDIO_COMMANDS.has(base)) {
    throw new Error(
      `STDIO command "${base}" is not in the allowed runtime list (${Array.from(ALLOWED_STDIO_COMMANDS).join(', ')}).`
    );
  }
  if (trimmed.includes(' ') || /[;&|`$<>]/.test(trimmed)) {
    throw new Error('STDIO command must be a single executable without shell metacharacters.');
  }
  for (const arg of args) {
    if (typeof arg !== 'string' || arg.includes('\0')) {
      throw new Error('Invalid argument passed to STDIO command.');
    }
  }
  return { command: trimmed, args };
}

/**
 * Computes a clean unified-style line diff between old and new text.
 * Uses bounded LCS matrix so large files never stall low-memory devices.
 */
export function computeLineDiff(oldText: string, newText: string): DiffLine[] {
  const a = oldText === '' ? [] : oldText.split('\n');
  const b = newText === '' ? [] : newText.split('\n');

  if (a.length * b.length > 160_000) {
    // Bounded fallback for very large files
    const lines: DiffLine[] = [];
    const maxLen = Math.max(a.length, b.length);
    for (let i = 0; i < maxLen; i++) {
      if (i < a.length && i < b.length && a[i] === b[i]) {
        lines.push({ type: 'context', oldLine: i + 1, newLine: i + 1, text: a[i] });
      } else {
        if (i < a.length) lines.push({ type: 'remove', oldLine: i + 1, newLine: null, text: a[i] });
        if (i < b.length) lines.push({ type: 'add', oldLine: null, newLine: i + 1, text: b[i] });
      }
    }
    return lines;
  }

  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ type: 'context', oldLine: i + 1, newLine: j + 1, text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: 'remove', oldLine: i + 1, newLine: null, text: a[i] });
      i++;
    } else {
      out.push({ type: 'add', oldLine: null, newLine: j + 1, text: b[j] });
      j++;
    }
  }
  while (i < m) {
    out.push({ type: 'remove', oldLine: i + 1, newLine: null, text: a[i] });
    i++;
  }
  while (j < n) {
    out.push({ type: 'add', oldLine: null, newLine: j + 1, text: b[j] });
    j++;
  }
  return out;
}

/**
 * Scans workspace source text for common accidentally embedded secret patterns.
 */
export function scanForSecrets(content: string): Array<{ pattern: string; line: number }> {
  const findings: Array<{ pattern: string; line: number }> = [];
  const checks: Array<{ label: string; re: RegExp }> = [
    { label: 'Google API key pattern', re: /AIza[0-9A-Za-z\-_]{30,}/ },
    { label: 'OpenAI/secret key pattern', re: /sk-[0-9A-Za-z\-_]{24,}/ },
    { label: 'GitHub token pattern', re: /ghp_[0-9A-Za-z]{30,}/ },
    { label: 'Hardcoded private key header', re: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  ];
  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    for (const check of checks) {
      if (check.re.test(lines[i])) {
        findings.push({ pattern: check.label, line: i + 1 });
      }
    }
  }
  return findings;
}
