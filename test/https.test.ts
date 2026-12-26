// HTTPS for direct clients: PIN and screen cookie never travel in clear; Ingress and health stay on HTTP.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../server/http.ts';
import { silentLog, startStack } from './helpers.ts';

function get(port: number, path: string, headers: Record<string, string> = {}, method = 'GET', body = ''): Promise<{ status: number; cookie: string; text: string }> {
  return new Promise((ok, fail) => {
    // Test-only self-signed certificate, made for this run.
    const req = request({ host: '127.0.0.1', port, path, method, headers, rejectUnauthorized: false }, (res) => {
      let text = '';
      res.on('data', (c) => (text += c));
      res.on('end', () => ok({ status: res.statusCode!, cookie: String(res.headers['set-cookie'] ?? ''), text }));
    });
    req.on('error', fail);
    req.end(body);
  });
}

test('https: direct clients use HTTPS (Secure cookie); plain HTTP only for Ingress and health; bad files fail closed', async () => {
  const s = await startStack();
  const dir = mkdtempSync(join(tmpdir(), 'fh-tls-'));
  const certFile = join(dir, 'cert.pem');
  const keyFile = join(dir, 'key.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', keyFile, '-out', certFile], { stdio: 'ignore' });
  const start = async (files: { certFile: string; keyFile: string }, trustIngress: boolean) => {
    const app = createApp({ config: { ...s.config, trustIngress, tls: { port: 0, ...files } }, db: s.db, ha: s.ha, log: silentLog });
    await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', r));
    if (app.tlsServer) await new Promise<void>((r) => app.tlsServer!.listen(0, '127.0.0.1', r));
    const port = (server: { address(): unknown }) => (server.address() as { port: number }).port;
    const close = async () => {
      app.tlsServer?.close();
      app.tlsServer?.closeAllConnections();
      await app.close();
    };
    return { app, http: `http://127.0.0.1:${port(app.server)}`, https: app.tlsServer ? port(app.tlsServer) : 0, close };
  };
  try {
    const lan = await start({ certFile, keyFile }, false);
    assert.equal((await fetch(`${lan.http}/api/health`)).status, 200);
    for (const path of ['/', '/api/bootstrap']) assert.equal((await fetch(`${lan.http}${path}`)).status, 403, path);
    assert.equal((await fetch(`${lan.http}/api/pair/start`, { method: 'POST', headers: { 'x-fh': '1' } })).status, 403);
    assert.equal((await get(lan.https, '/api/bootstrap')).status, 401, 'still needs pairing');
    const stale = await get(lan.https, '/api/bootstrap', { cookie: 'fh_screen=stale' });
    assert.equal(stale.status, 401);
    assert.equal(stale.cookie, 'fh_screen=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict; Secure');
    const paired = await get(lan.https, '/api/bootstrap', { cookie: s.screenCookie });
    assert.equal(paired.status, 200);
    assert.match(paired.cookie, /; Secure/);
    await lan.close();

    const ingress = await start({ certFile, keyFile }, true); // loopback plays the Supervisor
    assert.equal((await fetch(`${ingress.http}/api/bootstrap`)).status, 200);
    await ingress.close();

    const broken = await start({ certFile: join(dir, 'missing.pem'), keyFile }, false);
    assert.equal(broken.app.tlsServer, null);
    assert.equal((await fetch(`${broken.http}/api/bootstrap`, { headers: { cookie: s.screenCookie } })).status, 403);
    await broken.close();
  } finally {
    await s.stop();
  }
});
