import { join } from 'node:path';
import { describeConfig, loadConfig } from './config.ts';
import { migrate, openDb } from './db.ts';
import { HaClient } from './ha/client.ts';
import { createApp } from './http.ts';
import type { PhotoFrame } from './photos.ts';
import { createLogger, errorMessage } from './logger.ts';
import type { Config } from './config.ts';
import { MqttClient } from './mqtt/client.ts';
import { FamilyMqtt, STATUS_TOPIC } from './mqtt/family-mqtt.ts';

const config = loadConfig();
const log = createLogger(config.logLevel);
log.info('starting family hub', describeConfig(config));

const db = openDb(join(config.dataDir, 'family-hub.db'));
const applied = migrate(db);
if (applied > 0) log.info('migrations applied', { count: applied });

let ha: HaClient | null = null;
if (config.ha.mode !== 'none') {
  ha = new HaClient({ url: config.ha.wsUrl, token: config.ha.token, log });
  ha.start();
} else {
  log.warn('no Home Assistant connection configured (set SUPERVISOR_TOKEN or HA_URL + HA_TOKEN)');
}

let familyMqtt: FamilyMqtt | null = null;
// photos.ts is the only importer of sharp (native binary). Loaded lazily so a missing / wrong-platform
// binary only disables the photo frame instead of stopping the whole hub.
async function loadFrame(): Promise<PhotoFrame | null> {
  if (!config.photosDir || !config.frameCacheDir) return null;
  try {
    const { PhotoFrame } = await import('./photos.ts');
    return new PhotoFrame(config.photosDir, config.frameCacheDir, log);
  } catch (e) {
    log.warn('photo frame disabled: sharp could not be loaded', { error: errorMessage(e) });
    return null;
  }
}
const frame = await loadFrame();
frame?.start().catch((e) => log.warn('photo frame start failed', { error: errorMessage(e) }));
const app = createApp({ config, db, ha, log, frame, onFamilyChange: () => familyMqtt?.changed() });

/** SECURITY: credentials are read once into memory; never logged, never stored in the DB. */
async function resolveMqtt(c: Config): Promise<Config['mqtt'] | null> {
  if (c.mqtt.mode === 'env') return c.mqtt;
  if (c.mqtt.mode !== 'supervisor') return null;
  try {
    const r = await fetch('http://supervisor/services/mqtt', { headers: { authorization: `Bearer ${c.ha.token}` } });
    if (!r.ok) {
      log.info('mqtt service not available from the Supervisor', { status: r.status });
      return null;
    }
    const d = ((await r.json()) as { data?: Record<string, unknown> }).data ?? {};
    if (typeof d.host !== 'string' || typeof d.port !== 'number') return null;
    return {
      mode: 'supervisor', host: d.host, port: d.port, tls: d.ssl === true,
      username: typeof d.username === 'string' ? d.username : undefined,
      password: typeof d.password === 'string' ? d.password : undefined,
    };
  } catch (e) {
    log.warn('mqtt service lookup failed', { error: errorMessage(e) });
    return null;
  }
}

void resolveMqtt(config).then((m) => {
  if (!m || closing) return;
  const client = new MqttClient({
    host: m.host, port: m.port, tls: m.tls, username: m.username, password: m.password,
    clientId: 'family_hub', will: { topic: STATUS_TOPIC, payload: 'offline', retain: true }, log,
  });
  familyMqtt = new FamilyMqtt({ db, log, client });
  familyMqtt.start();
});
app.server.listen(config.port, config.host, () => {
  log.info('listening', { port: config.port });
});
app.tlsServer?.listen(config.tls!.port, config.host, () => {
  log.info('listening (https)', { port: config.tls!.port });
});

let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  log.info('shutting down', { signal });
  ha?.stop();
  familyMqtt?.stop();
  await frame?.stop();
  await app.close();
  db.close();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
