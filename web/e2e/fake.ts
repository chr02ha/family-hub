// Drives the fake HA from tests through its token-guarded /__fake/* control API.
import { expect, type APIRequestContext } from '@playwright/test';
import { PORTS } from '../playwright.config';

const base = `http://127.0.0.1:${PORTS.fakeHa}/__fake`;
const headers = (): Record<string, string> => ({ 'x-fake-ha-token': process.env.FH_E2E_TOKEN ?? '' });

export interface FakeCall {
  domain: string;
  service: string;
  data: Record<string, unknown>;
  entity_id?: string;
}

export const fakeHa = {
  async calls(request: APIRequestContext): Promise<FakeCall[]> {
    const r = await request.get(`${base}/calls`, { headers: headers() });
    expect(r.ok()).toBeTruthy();
    return ((await r.json()) as { calls: FakeCall[] }).calls;
  },
  async reset(request: APIRequestContext): Promise<void> {
    expect((await request.post(`${base}/reset`, { headers: headers() })).ok()).toBeTruthy();
  },
  async setState(request: APIRequestContext, entity_id: string, state: string, attributes?: Record<string, unknown>): Promise<void> {
    expect((await request.post(`${base}/state`, { headers: headers(), data: { entity_id, state, attributes } })).ok()).toBeTruthy();
  },
  async failNext(request: APIRequestContext, service: string, times = 1): Promise<void> {
    expect((await request.post(`${base}/fail`, { headers: headers(), data: { service, times } })).ok()).toBeTruthy();
  },
  /** HA To-do lists (entity -> items). */
  async todos(request: APIRequestContext): Promise<Record<string, Array<{ uid: string; summary: string; status: string }>>> {
    const r = await request.get(`${base}/todos`, { headers: headers() });
    expect(r.ok()).toBeTruthy();
    return r.json();
  },
  /** An item added from another HA client (the HA app). */
  async addTodo(request: APIRequestContext, entity_id: string, summary: string): Promise<void> {
    expect((await request.post(`${base}/todo`, { headers: headers(), data: { entity_id, summary } })).ok()).toBeTruthy();
  },
  /** Drops the backend's HA connection; with downMs, HA stays unreachable that long (like a restart). */
  async disconnect(request: APIRequestContext, downMs = 0): Promise<void> {
    expect((await request.post(`${base}/disconnect`, { headers: headers(), data: { down_ms: downMs } })).ok()).toBeTruthy();
  },
};
