export function getBaseUrl(): string {
  const base = import.meta.env.BASE_URL || '/';
  return base.endsWith('/') ? base : `${base}/`;
}

export function syncedUrl(relPath = ''): string {
  const cleaned = String(relPath).replace(/^\/+/, '');
  return `${getBaseUrl()}synced-data/${cleaned}`;
}

export function fontUrl(fileName: string): string {
  const cleaned = String(fileName).replace(/^\/+/, '');
  return `${getBaseUrl()}fonts/${cleaned}`;
}

export function resolveAssetUrl(src: string): string {
  if (!src) return '';
  if (/^(https?:|data:|blob:)/i.test(src)) return src;
  const cleaned = src.replace(/^\.?\//, '');
  if (cleaned.startsWith('synced-data/')) {
    return `${getBaseUrl()}${cleaned}`;
  }
  return syncedUrl(cleaned);
}

/**
 * Ensure every pre-compiled <img src="synced-data/..."> inside chapter HTML
 * is explicitly anchored to import.meta.env.BASE_URL so it works reliably
 * regardless of trailing slashes or GitHub Pages subpaths.
 */
export function rewriteCompiledHtmlUrls(html: string): string {
  if (!html) return '';
  const prefix = syncedUrl('');
  return html.replace(/(src=["'])synced-data\//g, `$1${prefix}`);
}
