import { expect, test } from '@playwright/test';
import { call, isKiosk } from './helpers';

test('mobile Home stacks two floor plans and device widgets without viewport-height gaps', async ({ page, request }, info) => {
  test.skip(isKiosk(info), 'phone layout is used through Ingress');
  const sources = (await (await request.get('./api/admin/plans/sources')).json()) as {
    dashboards: Array<{ url_path: string | null; title: string }>;
  };
  const hub = sources.dashboards.find((source) => source.title === 'GoogleHub');
  expect(hub?.url_path).toBeTruthy();

  const planIds: number[] = [];
  let groupId: number | null = null;
  try {
    for (const [card, name] of [[0, 'Mobile parter'], [1, 'Mobile etaj']] as const) {
      const response = await call(request, 'POST', '/admin/plans/import', { dashboard: hub!.url_path, card, name });
      expect(response.status()).toBe(201);
      planIds.push(((await response.json()) as { id: number }).id);
    }

    const groupResponse = await call(request, 'POST', '/admin/groups', { name: 'Widget mobil', style: 'tiles' });
    expect(groupResponse.status()).toBe(201);
    groupId = ((await groupResponse.json()) as { id: number }).id;
    const binding = await call(request, 'POST', '/admin/bindings', { entity_id: 'light.living', group: groupId });
    expect([201, 409]).toContain(binding.status());

    const dashboard = (await (await request.get('./api/dashboard')).json()) as {
      groups: Array<{ id: number }>;
      plans: Array<{ id: number }>;
    };
    const off = [
      ...dashboard.groups.filter((group) => group.id !== groupId).map((group) => `group:${group.id}`),
      ...dashboard.plans.filter((plan) => !planIds.includes(plan.id)).map((plan) => `plan:${plan.id}`),
    ];
    const layout = {
      global: {},
      off: { home: off },
      pages: {
        home: {
          [`plan:${planIds[0]}`]: [12, 2, 12, 16],
          [`plan:${planIds[1]}`]: [24, 2, 12, 16],
          [`group:${groupId}`]: [36, 2, 12, 16],
        },
      },
    };
    const settings = await call(request, 'PUT', '/settings', { modules: { family: true, agenda: true, notes: true, home: true, nvr: true }, layout });
    expect(settings.status()).toBe(200);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('./');
    await page.locator('nav.pages button.tabbtn').filter({ hasText: 'Casă' }).click();

    const plans = planIds.map((id) => page.locator(`[data-block="plan:${id}"]`));
    for (const plan of plans) await expect.poll(() => plan.locator('.stage img').evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
    const boxes = await Promise.all(plans.map((plan) => plan.locator('.planbox').boundingBox()));
    const images = await Promise.all(plans.map((plan) => plan.locator('.stage img').boundingBox()));
    for (let i = 0; i < plans.length; i++) {
      expect(boxes[i], `plan ${i + 1} should have a mobile-sized box`).not.toBeNull();
      expect(images[i], `plan ${i + 1} image should be present`).not.toBeNull();
      expect(boxes[i]!.height - images[i]!.height, `plan ${i + 1} should not reserve a blank viewport-sized area`).toBeLessThan(80);
    }

    // Turned sideways and back: each plan's block follows its image again.
    await page.setViewportSize({ width: 844, height: 390 });
    await page.setViewportSize({ width: 390, height: 844 });
    for (const plan of plans) {
      await expect.poll(async () => (await plan.locator('.planbox').boundingBox())!.height - (await plan.locator('.stage img').boundingBox())!.height).toBeLessThan(80);
    }

    const device = page.locator(`[data-block="group:${groupId}"]`);
    const secondPlan = await plans[1]!.boundingBox();
    const deviceBox = await device.boundingBox();
    expect(secondPlan).not.toBeNull();
    expect(deviceBox).not.toBeNull();
    expect(deviceBox!.y - (secondPlan!.y + secondPlan!.height), 'device widgets should follow the second plan with a normal gap').toBeLessThan(60);
  } finally {
    await call(request, 'PUT', '/settings', { layout: null });
    if (groupId !== null) await call(request, 'DELETE', `/admin/groups/${groupId}`);
    for (const id of planIds) await call(request, 'DELETE', `/admin/plans/${id}`);
  }
});
