/**
 * Cross-platform file downloader for Web AND Capacitor Android APK.
 *
 * Inside Android WebView, `<a download href="blob:...">` is silently ignored.
 * On native Capacitor Android we write bytes with @capacitor/filesystem and
 * immediately open @capacitor/share so the user can save directly to Files,
 * Downloads, Google Drive, or open in Godot 4.8!
 */

export function filenameFromUrl(url: string, fallback = 'download.bin'): string {
  try {
    const parsed = new URL(url, window.location.origin || 'http://localhost');
    const pathParam = parsed.searchParams.get('path');
    if (pathParam) {
      const leaf = pathParam.split('/').pop()?.trim();
      if (leaf) return leaf;
    }
    const lastSeg = parsed.pathname.split('/').filter(Boolean).pop()?.trim();
    if (lastSeg && lastSeg.includes('.')) return decodeURIComponent(lastSeg);
  } catch {
    // Fall through
  }
  return fallback;
}

function parseContentDispositionFilename(header: string | null): string | null {
  if (!header) return null;
  const utf8 = header.match(/filename\*=UTF-8''([^;\s]+)/i);
  if (utf8?.[1]) {
    try {
      return decodeURIComponent(utf8[1].replace(/["']/g, ''));
    } catch {
      return utf8[1].replace(/["']/g, '');
    }
  }
  const simple = header.match(/filename="?([^";]+)"?/i);
  return simple?.[1]?.trim() || null;
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = () => reject(new Error('Failed to encode file for saving.'));
    reader.readAsDataURL(blob);
  });
}

interface CapacitorBridge {
  isNativePlatform?: () => boolean;
  Plugins?: {
    Filesystem?: {
      writeFile: (opts: { path: string; data: string; directory: string; recursive?: boolean }) => Promise<{ uri: string }>;
    };
    Share?: {
      share: (opts: { title?: string; text?: string; url?: string; files?: string[]; dialogTitle?: string }) => Promise<void>;
    };
  };
}

function getCap(): CapacitorBridge | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { Capacitor?: CapacitorBridge }).Capacitor ?? null;
}

export async function saveBlobCrossPlatform(blob: Blob, filename: string): Promise<string> {
  const safeName = filename.replace(/[^A-Za-z0-9._-]/g, '_') || 'zyven-file.bin';
  const cap = getCap();

  // Native Android Capacitor save + share sheet
  if (cap?.isNativePlatform?.() && cap.Plugins?.Filesystem) {
    const base64 = await blobToBase64(blob);
    let savedUri = '';
    // Try Documents first (visible in Android Files app), then Cache for sharing
    try {
      const out = await cap.Plugins.Filesystem.writeFile({
        path: `ZYVEN/${safeName}`,
        data: base64,
        directory: 'DOCUMENTS',
        recursive: true,
      });
      savedUri = out.uri;
    } catch {
      const out = await cap.Plugins.Filesystem.writeFile({
        path: safeName,
        data: base64,
        directory: 'CACHE',
        recursive: true,
      });
      savedUri = out.uri;
    }

    if (cap.Plugins.Share && savedUri) {
      try {
        await cap.Plugins.Share.share({
          title: safeName,
          url: savedUri,
          files: [savedUri],
          dialogTitle: `Save or open ${safeName}`,
        });
      } catch {
        // User dismissed share sheet — file is still saved in Documents/ZYVEN
      }
    }
    return safeName;
  }

  // Standard Web browser download
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = safeName;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  window.setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 15000);

  return safeName;
}

export async function downloadFile(url: string, fallbackFilename?: string): Promise<string> {
  if (!url || url === '#') {
    throw new Error('No file available to download yet.');
  }

  const res = await fetch(url, { method: 'GET' });
  if (!res.ok) {
    let msg = `Download failed (HTTP ${res.status})`;
    try {
      const text = await res.text();
      const parsed = JSON.parse(text) as { error?: { message?: string } };
      if (parsed?.error?.message) msg = parsed.error.message;
    } catch {
      // Keep HTTP error
    }
    throw new Error(msg);
  }

  const blob = await res.blob();
  const filename =
    parseContentDispositionFilename(res.headers.get('Content-Disposition')) ||
    fallbackFilename ||
    filenameFromUrl(url, 'zyven-export.zip');

  return saveBlobCrossPlatform(blob, filename);
}

export async function downloadTextContent(content: string, filename: string, mime = 'text/plain;charset=utf-8'): Promise<string> {
  return saveBlobCrossPlatform(new Blob([content], { type: mime }), filename);
}
