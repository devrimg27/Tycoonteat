/**
 * Where the game API is. The web build talks to its own origin under /api (Vite proxies it in
 * development). The mobile app runs on its own web view origin, so its build names the API's full
 * address in VITE_API_URL (e.g. https://api.example.com/api).
 */

/** The API base for HTTP calls: VITE_API_URL without a trailing slash, or /api. */
export function apiBase(configured: string | undefined = import.meta.env['VITE_API_URL']): string {
  const value = configured?.trim() ?? '';
  return value === '' ? '/api' : value.replace(/\/+$/, '');
}

/** The live market WebSocket for an API base, from the page's location for a relative base. */
export function liveUrl(base: string, page: { protocol: string; host: string }): string {
  if (base.startsWith('/')) {
    const scheme = page.protocol === 'https:' ? 'wss' : 'ws';
    return `${scheme}://${page.host}${base}/market/live`;
  }
  return `${base.replace(/^http/, 'ws')}/market/live`;
}
