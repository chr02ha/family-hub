# Local responsive UI checks

Use this Playwright suite to check the Family Hub layout at the family's two target screen sizes, with and without the Home Assistant navigation area. It runs the built web app against the repository's local fake Home Assistant and isolated backend; it never connects to a real Home Assistant instance.

## Profiles

| Playwright project | App viewport | Emulation |
| --- | ---: | --- |
| `iphone16pro-no-menu` | 402 × 874 CSS px | Chromium mobile emulation, DPR 3, touch |
| `iphone16pro-ha-menu` | 402 × 818 CSS px | Same emulation with 56 px reserved below for the HA menu |
| `wall-1920x1200-no-menu` | 1920 × 1200 CSS px | Chromium, DPR 1, touch enabled |
| `wall-1920x1200-ha-menu` | 1864 × 1200 CSS px | Same emulation with 56 px reserved at the left for the HA sidebar |

The menu is a lightweight local shell fixture that reserves the expected space around an iframe. It does not load or reproduce the Home Assistant frontend. The iPhone profile uses Chromium device emulation, not iOS Safari or a physical iPhone. The wall profile enables Playwright touch input but does not validate a Raspberry Pi's GPU, browser build, or physical panel.

## Run

From the repository root, install dependencies and build the web application:

```sh
npm ci
cd web
npm ci
npm run check
npm run build
npx playwright install chromium
```

On a fresh Linux machine, install the browser's system dependencies too with `npx playwright install --with-deps chromium`.

Run the four UI profiles from `web/`:

```sh
npm run e2e:ui-audit
```

The suite starts the fake HA and two local Family Hub backends from `web/playwright.config.ts`. Its ports are bound to `127.0.0.1`; it creates temporary databases and synthetic photos under the operating system's temporary directory. No real HA credentials or household data are used.

## Results and coverage

Playwright writes one PNG screenshot and a JSON geometry/error summary per project under `web/test-results/ui-audit/`. A trace is saved for a failing test. The tests check that the app and primary navigation render, there is no horizontal document overflow, the phone navigation stays within its app viewport, switching to the last tab works, and there are no uncaught browser errors or failed requests.

Open the PNGs at their captured size when reviewing. The fixture data is intentionally sparse, so empty dashboard space is expected. Treat these checks as responsive smoke coverage; visual judgment and testing in the actual HA frontend, Safari, and on the target hardware remain separate follow-up checks.

## Regression test index

The main E2E suite is ordered so shared fixtures and setup run before feature-specific specs. Start with the narrow spec that owns the behavior, then run the full suite and the four-profile audit for UI changes.

| Behavior | Spec |
| --- | --- |
| App shell, page navigation, global mobile widgets | `web/e2e/18-mobile-global-widgets.spec.ts` |
| Home plan image sizing and spacing before device widgets | `web/e2e/19-mobile-plan-spacing.spec.ts` |
| Shared app quality rules and visual snapshots | `web/e2e/10-quality.spec.ts` |
| Responsive smoke profiles (viewport, overflow, navigation, browser errors) | `web/e2e/ui-audit.spec.ts` with `playwright.ui-audit.config.ts` |

On mobile, shared items such as the clock, weather and thought of the day belong on the first page only; navigation and editing tools remain available across pages. The plan spacing regression keeps the plan at its image ratio and checks that following device widgets do not inherit an oversized blank area.
