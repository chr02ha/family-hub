// HTTP routes for the family module (family, chores, points, rewards).
// SECURITY:
// - Kiosk (no login) may only read the board and tick/untick today's chores for a member who is
//   responsible today. Children have no PIN by design; taps are rate limited globally.
// - Everything that moves points by a parent decision (approve, reject, redeem) and every edit
//   needs an admin (PIN session or HA Ingress).
// - Reward actions call HA only through ha/allowlist.ts (scene.turn_on) and fire only allowlisted events.
// COMPLIANCE: responses carry member first names/nicknames to the family's own screens only.
// HA events carry the member's id and display name so the family can automate on them; nothing else.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Db } from './db.ts';
import type { HaClient } from './ha/client.ts';
import type { Logger } from './logger.ts';
import { checkServiceCall } from './ha/allowlist.ts';
import { HttpError, readJson, sendJson, windowLimiter } from './http-util.ts';
import { errorMessage } from './logger.ts';
import {
  FamilyError, approveCompletion, board, completeChore, createChore, createMember, createReward, deleteChore,
  deleteMember, deleteReward, getChore, getMember, getReward, listChores, listLedger, listMembers, memberHistory, listRewards,
  localDay, localHour, partOfDayAt, pendingApprovals, redeemReward, rejectCompletion, reorderTable, undoChore,
  updateChore, updateMember, updateReward, validateChore, validateMember, validateReward,
} from './family.ts';
import type { ReachedReward } from './family.ts';
import { readSettings } from './settings.ts';

export interface FamilyContext {
  db: Db;
  ha: HaClient | null;
  log: Logger;
  now: () => Date;
  requireAdmin: (req: IncomingMessage) => void;
  /** Settings changed from Home Assistant only. */
  requireFullAdmin: (req: IncomingMessage) => void;
  broadcast: (event: string, data: unknown) => void;
  /** Called after any change that affects points, chores left, streaks or approvals (MQTT state). */
  changed: () => void;
  /** A tick now waits for a parent (e.g. a phone notification). */
  onPending?: (choreTitle: string) => void;
}

const idOf = (m: RegExpExecArray): number => Number(m[1]);

export function createFamilyRoutes(ctx: FamilyContext) {
  const { db, ha, log } = ctx;
  const tapAllowed = windowLimiter(30, 10_000);

  const today = (): { day: string; part: ReturnType<typeof partOfDayAt> } => {
    const tz = readSettings(db).time_zone;
    const n = ctx.now();
    return { day: localDay(n, tz), part: partOfDayAt(localHour(n, tz)) };
  };

  const fire = (type: string, data: Record<string, unknown>): void => {
    if (!ha?.connected) return;
    ha.fireEvent(type, data).catch((e) => log.warn('ha event failed', { type, error: errorMessage(e) }));
  };

  const memberName = (id: number): string => getMember(db, id)?.name ?? String(id);

  // SECURITY: a child can tick and undo at will; side effects outside the board happen once per thing and day.
  let firedDay = '';
  const fired = new Set<string>();
  function firstToday(key: string): boolean {
    const { day } = today();
    if (day !== firedDay) {
      firedDay = day;
      fired.clear();
    }
    if (fired.has(key)) return false;
    fired.add(key);
    return true;
  }

  function afterPoints(reached: ReachedReward[]): void {
    for (const r of reached) {
      ctx.broadcast('celebrate', { member_id: r.member_id, reward_id: r.id, title: r.title, icon: r.icon });
      if (!firstToday(`reward:${r.id}:${r.member_id}`)) continue;
      fire('family_hub_reward_reached', { member_id: r.member_id, member: memberName(r.member_id), reward: r.title });
      if (r.action === 'scene' && r.scene_entity && ha?.connected) {
        const check = checkServiceCall({ service: `${r.scene_entity.split('.')[0]}.turn_on`, entity_id: r.scene_entity });
        if (check.ok) {
          ha.callService(check.domain, check.service, check.data, check.entityId).catch((e) =>
            log.warn('reward scene failed', { entity: r.scene_entity, error: errorMessage(e) }),
          );
        }
      }
    }
  }

  function notify(): void {
    ctx.broadcast('family', {});
    ctx.changed();
  }

  async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
    const b = await readJson(req);
    if (typeof b !== 'object' || b === null || Array.isArray(b)) throw new HttpError(400, 'invalid_body');
    return b as Record<string, unknown>;
  }

  function memberIdFrom(b: Record<string, unknown>): number {
    const id = b.member_id;
    if (typeof id !== 'number' || !Number.isInteger(id)) throw new HttpError(400, 'invalid_member');
    return id;
  }

  /** Runs domain code, mapping its errors to HTTP. */
  function run<T>(fn: () => T): T {
    try {
      return fn();
    } catch (e) {
      if (e instanceof FamilyError) throw new HttpError(e.status, e.message);
      if (e instanceof Error && e.message === 'too_many') throw new HttpError(409, 'too_many');
      throw e;
    }
  }

  function checked<T>(r: { ok: true; value: T } | { ok: false; error: string }): T {
    if (!r.ok) throw new HttpError(400, r.error);
    return r.value;
  }

  return async function route(req: IncomingMessage, res: ServerResponse, method: string, path: string, url: URL): Promise<boolean> {
    // ---- kiosk (public)
    if (method === 'GET' && path === '/api/family') {
      const t = today();
      const b = board(db, t.day, t.part);
      sendJson(res, 200, b);
      return true;
    }

    // Points history of one member: public like the board itself, read-only, last 50 rows.
    if (method === 'GET' && path === '/api/family/history') {
      const raw = url.searchParams.get('member_id') ?? '';
      if (!/^\d{1,9}$/.test(raw)) throw new HttpError(400, 'invalid_member');
      const h = memberHistory(db, Number(raw));
      if (!h) throw new HttpError(404, 'member_not_found');
      sendJson(res, 200, h);
      return true;
    }

    let m = /^\/api\/family\/chores\/(\d+)\/(complete|undo)$/.exec(path);
    if (m && method === 'POST') {
      const b = await body(req);
      const memberId = memberIdFrom(b);
      if (!tapAllowed()) throw new HttpError(429, 'rate_limited');
      const { day } = today();
      if (m[2] === 'complete') {
        const r = run(() => completeChore(db, idOf(m!), memberId, day));
        if (r.earned && firstToday(`chore:${r.completion.chore_id}:${memberId}`)) {
          const chore = getChore(db, r.completion.chore_id);
          fire('family_hub_chore_completed', { member_id: memberId, member: memberName(memberId), chore: chore?.title ?? '', points: r.earned + r.bonus });
        }
        afterPoints(r.reached);
        notify();
        if (r.completion.status === 'pending_approval' && firstToday(`pending:${r.completion.chore_id}:${memberId}`)) ctx.onPending?.(getChore(db, r.completion.chore_id)?.title ?? '');
        sendJson(res, 200, { status: r.completion.status, earned: r.earned, bonus: r.bonus });
      } else {
        run(() => undoChore(db, idOf(m!), memberId, day));
        notify();
        sendJson(res, 200, { ok: true });
      }
      return true;
    }

    if (!path.startsWith('/api/admin/')) return false;

    // ---- admin: approvals
    if (method === 'GET' && path === '/api/admin/approvals') {
      ctx.requireAdmin(req);
      sendJson(res, 200, { approvals: pendingApprovals(db) });
      return true;
    }
    m = /^\/api\/admin\/approvals\/(\d+)\/(approve|reject)$/.exec(path);
    if (m && method === 'POST') {
      ctx.requireAdmin(req);
      if (m[2] === 'approve') {
        const r = run(() => approveCompletion(db, idOf(m!)));
        const chore = getChore(db, r.completion.chore_id);
        fire('family_hub_chore_completed', { member_id: r.completion.member_id, member: memberName(r.completion.member_id), chore: chore?.title ?? '', points: r.earned });
        afterPoints(r.reached);
      } else {
        run(() => rejectCompletion(db, idOf(m!)));
      }
      notify();
      sendJson(res, 200, { ok: true });
      return true;
    }

    // ---- admin: everything for the editors in one call
    if (method === 'GET' && path === '/api/admin/family') {
      ctx.requireAdmin(req);
      sendJson(res, 200, { members: listMembers(db), chores: listChores(db), rewards: listRewards(db) });
      return true;
    }

    if (method === 'GET' && path === '/api/admin/ledger') {
      ctx.requireAdmin(req);
      const raw = url.searchParams.get('member_id');
      const memberId = raw === null ? null : Number(raw);
      if (memberId !== null && !Number.isInteger(memberId)) throw new HttpError(400, 'invalid_member');
      sendJson(res, 200, { ledger: listLedger(db, memberId) });
      return true;
    }

    // ---- admin: CRUD for members / chores / rewards
    m = /^\/api\/admin\/(members|chores|rewards)-order$/.exec(path);
    if (m && method === 'PUT') {
      ctx.requireAdmin(req);
      const ids = (await body(req)).ids;
      if (!Array.isArray(ids) || ids.length > 500 || !ids.every((i) => Number.isInteger(i))) throw new HttpError(400, 'invalid_ids');
      if (!reorderTable(db, m[1] as 'members' | 'chores' | 'rewards', ids as number[])) throw new HttpError(409, 'ids_mismatch');
      notify();
      sendJson(res, 200, { ok: true });
      return true;
    }

    m = /^\/api\/admin\/(members|chores|rewards)(?:\/(\d+))?(\/redeem)?$/.exec(path);
    if (!m) return false;
    const kind = m[1] as 'members' | 'chores' | 'rewards';
    const id = m[2] === undefined ? null : Number(m[2]);
    ctx.requireAdmin(req);
    // SECURITY: who is in the family is changed from Home Assistant only; a screen may edit a member.
    if (kind === 'members' && !m[3] && ((id === null && method === 'POST') || method === 'DELETE')) ctx.requireFullAdmin(req);

    if (m[3]) {
      if (kind !== 'rewards' || id === null || method !== 'POST') throw new HttpError(404, 'not_found');
      const r = run(() => redeemReward(db, id));
      fire('family_hub_reward_redeemed', { member_id: r.member_id, member: memberName(r.member_id), reward: r.title, cost: r.cost });
      ctx.broadcast('celebrate', { member_id: r.member_id, reward_id: r.id, title: r.title, icon: r.icon, redeemed: true });
      notify();
      sendJson(res, 200, r);
      return true;
    }

    if (id === null && method === 'POST') {
      const b = await body(req);
      const created = run(() => {
        if (kind === 'members') return createMember(db, checked(validateMember(b)));
        if (kind === 'chores') return createChore(db, checked(validateChore(db, b)), today().day);
        return createReward(db, checked(validateReward(db, b)));
      });
      notify();
      sendJson(res, 201, created);
      return true;
    }

    if (id !== null && method === 'PATCH') {
      const b = await body(req);
      const updated = run(() => {
        if (kind === 'members') {
          const base = getMember(db, id);
          return base ? updateMember(db, id, checked(validateMember(b, base))) : null;
        }
        if (kind === 'chores') {
          const base = getChore(db, id);
          return base ? updateChore(db, id, checked(validateChore(db, b, base))) : null;
        }
        const base = getReward(db, id);
        return base ? updateReward(db, id, checked(validateReward(db, b, base))) : null;
      });
      if (!updated) throw new HttpError(404, 'not_found');
      notify();
      sendJson(res, 200, updated);
      return true;
    }

    if (id !== null && method === 'DELETE') {
      const ok = kind === 'members' ? deleteMember(db, id) : kind === 'chores' ? deleteChore(db, id) : deleteReward(db, id);
      if (!ok) throw new HttpError(404, 'not_found');
      if (kind === 'members') log.info('member deleted', { member_id: id }); // COMPLIANCE: id only, never the name
      notify();
      sendJson(res, 200, { ok: true });
      return true;
    }

    throw new HttpError(405, 'method_not_allowed');
  };
}
