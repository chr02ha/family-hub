// SECURITY: structured JSON logger. Any context key that looks sensitive is redacted so a
// token/PIN can never reach the Supervisor log by accident (no secrets in logs).
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const SENSITIVE = /token|pin|password|secret|authorization|cookie|credential/i;

export interface Logger {
  debug(msg: string, ctx?: Record<string, unknown>): void;
  info(msg: string, ctx?: Record<string, unknown>): void;
  warn(msg: string, ctx?: Record<string, unknown>): void;
  error(msg: string, ctx?: Record<string, unknown>): void;
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function createLogger(
  level: LogLevel,
  sink: (line: string) => void = (line) => console.log(line),
): Logger {
  const emit = (lvl: LogLevel, msg: string, ctx?: Record<string, unknown>): void => {
    if (ORDER[lvl] < ORDER[level]) return;
    const safe: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(ctx ?? {})) safe[k] = SENSITIVE.test(k) ? '[REDACTED]' : v;
    sink(JSON.stringify({ t: new Date().toISOString(), level: lvl, ...safe, msg }));
  };
  return {
    debug: (m, c) => emit('debug', m, c),
    info: (m, c) => emit('info', m, c),
    warn: (m, c) => emit('warn', m, c),
    error: (m, c) => emit('error', m, c),
  };
}
