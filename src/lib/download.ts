/**
 * Safe in-app file downloader for both Web and Capacitor Android WebView.
 * Always downloads via fetch() -> Blob -> temporary object URL instead of
 * navigating with <a href="/api/..."> so Android never hits a grey "Site unreachable" page.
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
    // Fall through to default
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

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  // Give Android WebView plenty of time to initiate the save stream before revoking
  window.setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 10000);

  return filename;
}
