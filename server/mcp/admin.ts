import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Db } from '../db.ts';
import { HttpError, readJson, sendJson } from '../http-util.ts';
import { createMcpCredential, listMcpCredentials, revokeMcpCredential } from './credentials.ts';

const COLLECTION = '/api/admin/mcp/credentials';
const ID_PATH = /^\/api\/admin\/mcp\/credentials\/([0-9a-f-]{36})$/i;

type RequireAdmin = (req: IncomingMessage) => void;

export function createMcpAdminRoute(db: Db, requireAdmin: RequireAdmin) {
  return async (req: IncomingMessage, res: ServerResponse, method: string, path: string): Promise<boolean> => {
    const match = ID_PATH.exec(path);
    if (path !== COLLECTION && !match) return false;
    requireAdmin(req);

    if (path === COLLECTION && method === 'GET') {
      sendJson(res, 200, { credentials: listMcpCredentials(db) });
      return true;
    }
    if (path === COLLECTION && method === 'POST') {
      const body = await readJson(req, 8 * 1024);
      if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new HttpError(400, 'invalid_body');
      const input = body as Record<string, unknown>;
      if (Object.keys(input).some((key) => !['name', 'scopes', 'expires_at'].includes(key))) throw new HttpError(400, 'invalid_body');
      if ('expires_at' in input && input.expires_at !== null && typeof input.expires_at !== 'string') throw new HttpError(400, 'invalid_expiry');
      try {
        const created = createMcpCredential(db, input.name, input.scopes, input.expires_at as string | null | undefined);
        sendJson(res, 201, created);
      } catch (error) {
        const code = error instanceof Error ? error.message : '';
        if (['invalid_name', 'invalid_scopes', 'invalid_expiry'].includes(code)) throw new HttpError(400, code);
        if (code === 'credential_limit') throw new HttpError(409, code);
        throw error;
      }
      return true;
    }
    if (match && method === 'DELETE') {
      if (!revokeMcpCredential(db, match[1]!)) throw new HttpError(404, 'not_found');
      sendJson(res, 200, { ok: true });
      return true;
    }
    throw new HttpError(405, 'method_not_allowed');
  };
}
