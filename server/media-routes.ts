// Cameras, cover art and radio presets.
// SECURITY: the browser never talks to Home Assistant. Pictures are fetched by the backend with its token from fixed HA
// paths (camera_proxy, camera_proxy_stream, media_player_proxy) for entities a parent put in a widget or chose for the
// NVR view (`isBound`); no
// URL or path ever comes from the browser. No redirects, size caps, image types checked by magic bytes, a shared
// snapshot cache (one HA request per camera per second however many screens look), a cap on live streams, and radio
// stations only from the parent-made preset list in the settings.
// COMPLIANCE: camera pictures can show people. They are passed through, never written to disk or logged; snapshots
// stay in memory for 1 s. By design, cameras put on the wall are visible to the whole home LAN like the rest of the
// wall; cameras not in a widget or the NVR list can never be fetched.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { HaClient } from './ha/client.ts';
import type { Logger } from './logger.ts';
import { errorMessage } from './logger.ts';
import { HttpError, SECURITY_HEADERS, readJson, sendJson, windowLimiter } from './http-util.ts';
import { sniffImage } from './plans.ts';
import { artKey } from './dashboard.ts';
import type { RadioPreset } from './settings.ts';

export interface MediaContext {
  ha: HaClient | null;
  log: Logger;
  restUrl: string;
  token: string;
  /** Entities in a device widget (or on a plan with a tap action). */
  isBound: (entityId: string) => boolean;
  /** Same global limiter as /api/control. */
  controlAllowed: () => boolean;
  radio: () => RadioPreset[];
}

const ENTITY = /^(camera|media_player)\.[a-z0-9_]+$/;
// 1 s: the NVR grids refresh every second.
const SNAPSHOT_TTL = 1_000;
const SNAPSHOT_WIDTHS = ['320', '640', '1280'];
const MAX_IMAGE = 5 * 1024 * 1024;
// The NVR view plays up to 4 cameras live per screen (a browser keeps 6 connections per
// server), so two screens plus a camera opened elsewhere fit.
const MAX_STREAMS = 10;
const STREAM_MAX_MS = 10 * 60_000;

export function createMediaRoutes(ctx: MediaContext) {
  const snapshots = new Map<string, { at: number; bytes: Uint8Array; mime: string }>();
  const inflight = new Map<string, Promise<{ bytes: Uint8Array; mime: string }>>();
  const arts = new Map<string, { key: string; bytes: Uint8Array; mime: string }>();
  // 900 HA fetches / min (cache misses only): the NVR grids refresh every camera every second.
  const pictureAllowed = windowLimiter(900, 60_000);
  let streams = 0;

  async function fetchImage(path: string): Promise<{ bytes: Uint8Array; mime: string }> {
    if (!ctx.restUrl || !ctx.ha?.connected) throw new HttpError(503, 'ha_unavailable');
    let r: Response;
    try {
      r = await fetch(`${ctx.restUrl}${path}`, { headers: { authorization: `Bearer ${ctx.token}` }, redirect: 'error', signal: AbortSignal.timeout(10_000) });
    } catch (e) {
      ctx.log.warn('picture fetch failed', { error: errorMessage(e) }); // COMPLIANCE: no path (it may carry a token)
      throw new HttpError(502, 'ha_error');
    }
    if (!r.ok || !r.body) throw new HttpError(502, 'ha_error');
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) {
      size += c.length;
      if (size > MAX_IMAGE) throw new HttpError(413, 'image_too_large');
      chunks.push(c);
    }
    const bytes = Buffer.concat(chunks);
    const mime = sniffImage(bytes);
    if (!mime) throw new HttpError(415, 'unsupported_image');
    return { bytes, mime };
  }

  const sendImage = (res: ServerResponse, img: { bytes: Uint8Array; mime: string }, cache: string): void => {
    res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': img.mime, 'cache-control': cache, 'content-length': String(img.bytes.length) });
    res.end(img.bytes);
  };

  function checkEntity(id: string, domain: 'camera' | 'media_player'): void {
    if (!ENTITY.test(id) || !id.startsWith(`${domain}.`)) throw new HttpError(400, 'invalid_entity');
    if (!ctx.isBound(id)) throw new HttpError(403, 'not_bound');
  }

  return async function route(req: IncomingMessage, res: ServerResponse, method: string, path: string): Promise<boolean> {
    let m = /^\/api\/camera\/([a-z_]+\.[a-z0-9_]+)\/(snapshot|stream)$/.exec(path);
    if (m && method === 'GET') {
      const id = m[1]!;
      checkEntity(id, 'camera');
      if (m[2] === 'snapshot') {
        // NVR: `?w=` asks HA for a smaller picture (camera_proxy `width`), from a fixed set only; the grids
        // use it, full size only on demand. One cache entry per camera and width.
        const wq = new URL(req.url ?? '', 'http://x').searchParams.get('w');
        if (wq !== null && !SNAPSHOT_WIDTHS.includes(wq)) throw new HttpError(400, 'invalid_width');
        const key = `${id}:${wq ?? ''}`;
        const hit = snapshots.get(key);
        if (hit && Date.now() - hit.at < SNAPSHOT_TTL) {
          sendImage(res, hit, 'no-store');
          return true;
        }
        let p = inflight.get(key);
        if (!p) {
          // SECURITY: the limit protects HA: only requests that reach it count (cached answers are free), so several
          // screens on one NVR grid do not lock each other out.
          if (!pictureAllowed()) throw new HttpError(429, 'rate_limited');
          p = fetchImage(`/api/camera_proxy/${id}${wq ? `?width=${wq}` : ''}`).finally(() => inflight.delete(key));
          inflight.set(key, p);
        }
        const img = await p;
        snapshots.set(key, { ...img, at: Date.now() });
        sendImage(res, img, 'no-store');
        return true;
      }
      // Live MJPEG, passed through while the full-screen view is open.
      if (streams >= MAX_STREAMS) throw new HttpError(429, 'too_many_streams');
      if (!ctx.restUrl || !ctx.ha?.connected) throw new HttpError(503, 'ha_unavailable');
      // SECURITY: the slot is taken before HA is asked (parallel requests cannot pass the cap) and every way out
      // gives it back, including a viewer that leaves early or stops reading.
      streams++;
      const abort = new AbortController();
      const stop = setTimeout(() => abort.abort(), STREAM_MAX_MS);
      let held = true;
      const done = (): void => {
        if (!held) return;
        held = false;
        streams--;
        clearTimeout(stop);
        abort.abort();
      };
      res.on('close', done);
      /** Resolves when the viewer can take more, or is gone, or the time cap hit. */
      const drained = (): Promise<void> =>
        new Promise((ok) => {
          const go = (): void => {
            res.off('drain', go);
            res.off('close', go);
            abort.signal.removeEventListener('abort', go);
            ok();
          };
          res.on('drain', go);
          res.on('close', go);
          abort.signal.addEventListener('abort', go);
          if (abort.signal.aborted || res.destroyed) go();
        });
      try {
        let r: Response;
        try {
          r = await fetch(`${ctx.restUrl}/api/camera_proxy_stream/${id}`, { headers: { authorization: `Bearer ${ctx.token}` }, redirect: 'error', signal: abort.signal });
        } catch (e) {
          if (res.destroyed) return true;
          ctx.log.warn('camera stream failed', { error: errorMessage(e) });
          throw new HttpError(502, 'ha_error');
        }
        const type = r.headers.get('content-type') ?? '';
        if (!r.ok || !r.body || !/^multipart\/x-mixed-replace;\s*boundary=[\w'()+,\-./:=? ]{1,70}$/i.test(type)) throw new HttpError(502, 'not_a_stream');
        res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': type, 'cache-control': 'no-store' });
        try {
          for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) {
            if (res.destroyed) break;
            if (!res.write(c)) await drained();
          }
        } catch {
          /* client left, HA ended or the time cap hit */
        }
        // A viewer that is not reading would keep the connection open forever.
        if (res.writableNeedDrain) res.destroy();
        else res.end();
      } finally {
        done();
      }
      return true;
    }

    m = /^\/api\/media\/([a-z_]+\.[a-z0-9_]+)\/art$/.exec(path);
    if (m && method === 'GET') {
      const id = m[1]!;
      checkEntity(id, 'media_player');
      if (!pictureAllowed()) throw new HttpError(429, 'rate_limited');
      const picture = ctx.ha?.states.get(id)?.attributes.entity_picture;
      const key = artKey(picture);
      if (!key || typeof picture !== 'string') throw new HttpError(404, 'no_art');
      const hit = arts.get(id);
      if (hit?.key === key) {
        sendImage(res, hit, 'private, max-age=600');
        return true;
      }
      const img = await fetchImage(picture);
      arts.set(id, { key, ...img });
      sendImage(res, img, 'private, max-age=600');
      return true;
    }

    if (path === '/api/media/radio' && method === 'POST') {
      const body = (await readJson(req)) as { entity_id?: unknown; preset?: unknown };
      if (typeof body !== 'object' || body === null || Object.keys(body).some((k) => k !== 'entity_id' && k !== 'preset')) throw new HttpError(400, 'invalid_body');
      const id = body.entity_id;
      if (typeof id !== 'string') throw new HttpError(400, 'invalid_entity');
      checkEntity(id, 'media_player');
      const list = ctx.radio();
      if (!Number.isInteger(body.preset) || (body.preset as number) < 0 || (body.preset as number) >= list.length) throw new HttpError(400, 'invalid_preset');
      if (!ctx.ha?.connected) throw new HttpError(503, 'ha_unavailable');
      if (!ctx.controlAllowed()) throw new HttpError(429, 'rate_limited');
      const preset = list[body.preset as number]!;
      try {
        // Music Assistant players: through Music Assistant as a radio item, so the stream is handled the same
        // on Cast, Sonos and DLNA speakers. SECURITY: the URL still comes only from the parent-made preset list.
        if (typeof ctx.ha.states.get(id)?.attributes.mass_player_type === 'string') {
          await ctx.ha.callService('music_assistant', 'play_media', { media_id: preset.url, media_type: 'radio' }, id);
        } else {
          await ctx.ha.callService('media_player', 'play_media', { media_content_id: preset.url, media_content_type: 'music' }, id);
        }
      } catch (e) {
        ctx.log.warn('radio failed', { entity: id, error: errorMessage(e) });
        throw new HttpError(502, 'ha_error');
      }
      ctx.log.info('radio', { entity: id, preset: preset.name });
      sendJson(res, 200, { ok: true });
      return true;
    }
    return false;
  };
}
