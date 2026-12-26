// HTTPS for direct clients, with certificate files HA keeps renewing (e.g. Let's Encrypt in /ssl).
// SECURITY: fail closed. If the files cannot be read there is no HTTPS listener, and plain HTTP
// stays limited to Ingress; the log says why.
import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer, type Server } from 'node:https';
import { errorMessage, type Logger } from './logger.ts';

const RELOAD_MS = 12 * 3600_000;

export function createTlsServer(
  files: { certFile: string; keyFile: string },
  handle: (req: IncomingMessage, res: ServerResponse) => void,
  log: Logger,
): { server: Server; close: () => void } | null {
  const read = () => ({ cert: readFileSync(files.certFile), key: readFileSync(files.keyFile) });
  let server: Server;
  try {
    server = createServer(read(), handle);
  } catch (e) {
    log.error('https disabled: certificate or key cannot be used', { error: errorMessage(e) });
    return null;
  }
  const timer = setInterval(() => {
    try {
      server.setSecureContext(read());
    } catch (e) {
      log.warn('certificate reload failed', { error: errorMessage(e) }); // the old one stays in use
    }
  }, RELOAD_MS);
  timer.unref();
  return { server, close: () => clearInterval(timer) };
}
