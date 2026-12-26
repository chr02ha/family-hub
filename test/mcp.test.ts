import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDb, migrate } from '../server/db.ts';
import { authenticateMcpCredential, createMcpCredential, listMcpCredentials, revokeMcpCredential } from '../server/mcp/credentials.ts';
import { createBackup, restoreBackup } from '../server/backup.ts';

function database() {
  const db = openDb(':memory:');
  migrate(db);
  return db;
}

test('MCP credentials store only a hash and return the bearer token once', () => {
  const db = database();
  try {
    const created = createMcpCredential(db, 'ChatGPT', ['home:read', 'devices:read'], null, new Date('2026-12-26T10:00:00Z'));
    assert.match(created.token, /^fh_mcp_[A-Za-z0-9_-]{43}$/);
    const stored = db.prepare('SELECT token_hash, scopes_json FROM mcp_credentials WHERE id = ?').get(created.id) as { token_hash: string; scopes_json: string };
    assert.notEqual(stored.token_hash, created.token);
    assert.equal(stored.token_hash.length, 64);
    assert.deepEqual(JSON.parse(stored.scopes_json), ['home:read', 'devices:read']);
    assert.equal(authenticateMcpCredential(db, created.token, 'devices:read', new Date('2026-12-26T10:01:00Z'))?.id, created.id);
    assert.equal(authenticateMcpCredential(db, created.token, 'agenda:read'), null);
    assert.equal(listMcpCredentials(db)[0]?.name, 'ChatGPT');
    assert.equal(Date.parse(created.expires_at!), Date.parse('2027-03-26T10:00:00.000Z'));
    assert.equal(listMcpCredentials(db)[0] && 'token' in listMcpCredentials(db)[0]!, false);
  } finally { db.close(); }
});

test('MCP credentials reject invalid scopes, duplicate scopes and invalid expiry', () => {
  const db = database();
  try {
    assert.throws(() => createMcpCredential(db, 'AI', ['admin'], null), /invalid_scopes/);
    assert.throws(() => createMcpCredential(db, 'AI', ['home:read', 'home:read'], null), /invalid_scopes/);
    assert.throws(() => createMcpCredential(db, 'AI', ['home:read'], 'not-a-date'), /invalid_expiry/);
    assert.throws(() => createMcpCredential(db, 'AI', ['home:read'], '2026-12-25T00:00:00Z', new Date('2026-12-26T00:00:00Z')), /invalid_expiry/);
    assert.throws(() => createMcpCredential(db, '   ', ['home:read']), /invalid_name/);
    assert.throws(() => createMcpCredential(db, 'AI', ['home:read'], '2028-01-01T00:00:00Z', new Date('2026-12-26T00:00:00Z')), /invalid_expiry/);
  } finally { db.close(); }
});

test('MCP credentials expire and revocation takes effect immediately', () => {
  const db = database();
  try {
    const created = createMcpCredential(db, 'AI', ['home:read'], '2026-12-27T00:00:00Z', new Date('2026-12-26T00:00:00Z'));
    assert.equal(authenticateMcpCredential(db, created.token, undefined, new Date('2026-12-27T00:00:00Z')), null);
    assert.equal(revokeMcpCredential(db, created.id, new Date('2026-12-26T12:00:00Z')), true);
    assert.equal(authenticateMcpCredential(db, created.token), null);
    assert.equal(revokeMcpCredential(db, created.id), false);
  } finally { db.close(); }
});

test('restoring a Family Hub backup revokes MCP credentials and never exports them', () => {
  const db = database();
  const dir = mkdtempSync(join(tmpdir(), 'family-hub-mcp-'));
  try {
    const created = createMcpCredential(db, 'AI', ['home:read']);
    const backup = createBackup(db, dir);
    assert.equal(JSON.stringify(backup).includes(created.token), false);
    assert.equal(JSON.stringify(backup).includes('token_hash'), false);
    restoreBackup(db, dir, backup, new Date('2026-12-26T12:00:00Z'));
    assert.equal(authenticateMcpCredential(db, created.token), null);
    assert.ok(listMcpCredentials(db)[0]?.revoked_at);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
