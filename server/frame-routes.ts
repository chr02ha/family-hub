// HTTP routes for the photo frame. Public: the wall shows it without login.
// SECURITY: images are served only by the random id of an already rendered slide (never a path from
// the request); rendering is rate limited globally so a LAN client cannot keep the Pi busy.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { HttpError, SECURITY_HEADERS, sendJson, windowLimiter } from './http-util.ts';
import type { PhotoFrame } from './photos.ts';

export function createFrameRoutes(frame: PhotoFrame | null, requireAdmin: (req: IncomingMessage) => void = () => { throw new HttpError(401, 'admin_required'); }) {
  const nextAllowed = windowLimiter(20, 60_000);
  return async function route(req: IncomingMessage, res: ServerResponse, method: string, path: string): Promise<boolean> {
    if (method === 'GET' && path === '/api/frame/next') {
      if (!frame || frame.count === 0) {
        sendJson(res, 200, { slide: null, count: 0 });
        return true;
      }
      if (!nextAllowed()) throw new HttpError(429, 'rate_limited');
      sendJson(res, 200, { slide: await frame.next(), count: frame.count });
      return true;
    }
    // Albums: first-level folders and their counts, for the Admin choice. COMPLIANCE: admin only (names can be personal).
    if (method === 'GET' && path === '/api/admin/frame/albums') {
      requireAdmin(req);
      sendJson(res, 200, { albums: frame?.albums() ?? [] });
      return true;
    }
    const m = /^\/api\/frame\/image\/([a-f0-9]{24})$/.exec(path);
    if (m && method === 'GET') {
      const file = frame?.file(m[1]!);
      if (!file) throw new HttpError(404, 'not_found');
      // Read whole (slides are small, resized): no descriptor can leak with a dropped connection.
      const image = await readFile(file).catch(() => null);
      if (!image) throw new HttpError(404, 'not_found');
      res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': 'image/jpeg', 'content-length': image.length, 'cache-control': 'private, max-age=3600' });
      res.end(image);
      return true;
    }
    return false;
  };
}
