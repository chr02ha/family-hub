// All URLs are RELATIVE ('./api/...') so the app works behind HA Ingress's dynamic prefix.
let adminToken: string | null = null;

export function setAdminToken(token: string | null): void {
  adminToken = token; // memory only: a page reload on the kiosk always asks for the PIN again
}

export function hasAdminToken(): boolean {
  return adminToken !== null;
}

// SECURITY: the server forgets sessions on idle timeout, PIN change or restart. When it refuses
// our token we drop it at once, so the UI never keeps showing admin screens it cannot use.
let onAdminExpired: () => void = () => {};
export function setAdminExpiredHandler(fn: () => void): void {
  onAdminExpired = fn;
}

let onUnpaired: () => void = () => {};
export function setUnpairedHandler(fn: () => void): void {
  onUnpaired = fn;
}

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(status: number, code: string, data: Record<string, unknown> = {}) {
    super(code);
    this.status = status;
    this.data = data;
  }
}

/** Admin file download (backup): returns the body and the file name from Content-Disposition. */
export async function apiDownload(path: string): Promise<{ blob: Blob; filename: string }> {
  const headers: Record<string, string> = {};
  if (adminToken) headers['x-admin-token'] = adminToken;
  const res = await fetch(`./api${path}`, { headers });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    throw new ApiError(res.status, String(data.error ?? 'error'), data);
  }
  const m = /filename="([A-Za-z0-9._-]+)"/.exec(res.headers.get('content-disposition') ?? '');
  return { blob: await res.blob(), filename: m?.[1] ?? 'family-hub-backup.json' };
}

export async function api<T>(path: string, init: { method?: string; body?: unknown; raw?: string } = {}): Promise<T> {
  const headers: Record<string, string> = { 'x-fh': '1' };
  if (init.body !== undefined || init.raw !== undefined) headers['content-type'] = 'application/json';
  if (adminToken) headers['x-admin-token'] = adminToken;
  const res = await fetch(`./api${path}`, {
    method: init.method ?? 'GET',
    headers,
    // `raw`: an already serialized JSON text (a restore file is sent as it was read, not parsed and re-encoded).
    body: init.raw !== undefined ? init.raw : init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    // This screen was removed (or never paired): switch straight into the pairing view without a reload loop.
    if (res.status === 401 && data.error === 'pairing_required') onUnpaired();
    if (res.status === 401 && data.error === 'admin_required' && adminToken) {
      adminToken = null;
      onAdminExpired();
    }
    throw new ApiError(res.status, String(data.error ?? 'error'), data);
  }
  return data as T;
}
