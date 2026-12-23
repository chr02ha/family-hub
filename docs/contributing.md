# Contributor workflows

This guide collects the repeatable development steps. The system boundaries, security model, API, and database schema are
in [ARCHITECTURE.md](../ARCHITECTURE.md); UI rules are in [ui-components.md](ui-components.md), and the dedicated
responsive profiles are in [ui-testing.md](ui-testing.md).

## First local setup

Use Node.js 26 LTS and npm 12.2.3. Install the two lockfile-pinned dependency sets:

```sh
npm ci
cd web && npm ci && cd ..
```

Run the backend tests and the web type/accessibility checks before changing code:

```sh
npm test
cd web && npm run check && npm run build
```

## Run the application against fake Home Assistant

The fake HA is the default development target. Use a fresh random token per run; never put it in a tracked file:

```sh
export FAKE_HA_TOKEN="$(openssl rand -hex 16)"
FAKE_HA_CONTROL=1 npm run dev:fake-ha
```

In a second terminal, start the backend with the same token:

```sh
HA_URL=http://127.0.0.1:8123 HA_TOKEN="$FAKE_HA_TOKEN" HOST=127.0.0.1 DATA_DIR=./.dev/data \
  TRUST_INGRESS=true INGRESS_PEER=127.0.0.1 npm start
```

In a third terminal, start Vite with `cd web && npm run dev`, then open the URL printed by Vite (normally
`http://localhost:5173`). The ingress settings make this local browser an admin and permit first PIN setup. They are for
the isolated local fake only; never use `TRUST_INGRESS=true` on a directly exposed deployment. `FAKE_HA_CONTROL=1`
enables the fake's test control API and must only be used on loopback.

To exercise the wall/kiosk actor, start a second backend with a different `PORT`, `DATA_DIR`, and no ingress trust, then
point Vite's `API_TARGET` at it. This keeps the admin and kiosk databases isolated. For the photo frame, run
`npm run dev:photos` and set `PHOTOS_DIR` to the generated `.dev/photos` directory on the backend.

The app and fixtures use local test data. Do not point these commands at a real HA instance unless a task explicitly
requires an integration check and a separate test environment is available.

## Choose the narrowest useful check

| Change | First check | Broader check before review |
| --- | --- | --- |
| Backend logic | `node --experimental-strip-types --disable-warning=ExperimentalWarning --test test/<area>.test.ts` | `npm test` |
| Svelte or TypeScript | `cd web && npm run check` | `cd web && npm run build` |
| API, interaction, or responsive layout | focused spec, e.g. `cd web && npx playwright test e2e/04-plans.spec.ts` | `cd web && npx playwright test` and `npm run e2e:ui-audit` |
| UI appearance | `cd web && npx playwright test e2e/10-quality.spec.ts` | full E2E suite and review all changed screenshots |
| Copy or locale strings | compare `web/src/locales/ro.json` and `en.json` keys | `cd web && npm run check` plus relevant E2E coverage |
| Docs only | `git diff --check` and inspect links / commands | no application test is needed |

Playwright starts its own fake HA and backends. Its configured ports are 8223, 8199, and 8200; stop conflicting local
processes before running the suite. A failing trace and screenshots are written under `web/test-results/`.

## Make common changes safely

### Add a Home Assistant action

1. Define the smallest browser request and response shape in the relevant `server/*-routes.ts` module.
2. Check actor/admin requirements and validate every field server-side. Do not accept an arbitrary HA service name,
   entity, URL, or service data from the browser.
3. Add the action to the fixed service allowlist in `server/ha/allowlist.ts`, or give it a dedicated route with its own
   narrower checks if it needs server-only handling.
4. Add fake HA support in `dev/fake-ha.ts` and tests for success, invalid input, unauthorized access, and HA failure.
5. Expose only the minimal `EntityView` data the UI needs; never pass raw HA attributes or credentials to the browser.

See the security model and endpoint conventions in [ARCHITECTURE.md](../ARCHITECTURE.md#security-model).

### Add or change persisted data

Append a migration in `server/db.ts`. Migrations are expand-only: do not edit an applied migration or renumber existing
ones. Add tests for fresh databases, existing database upgrades, and any backup/restore behavior affected by the new
field. Store only the minimum household data and document its purpose with a `COMPLIANCE:` comment.

### Add user-facing text

Use `t()` and add the same key to `web/src/locales/ro.json` and `web/src/locales/en.json`. Use `tn()` for counted copy
with `.one`, `.few`, and `.other` variants. Format dates and numbers through the existing i18n helpers so family
language, timezone, and hour-cycle settings apply.

### Change appearance or interaction

Use the primitives and tokens in [ui-components.md](ui-components.md). Check touch target size, keyboard focus, reduced
motion, empty states, and Romanian text length. If the intended appearance changes, regenerate baselines from `web/`
with `npx playwright test --update-snapshots`, then inspect every PNG change. Do not update baselines to hide an
unintended layout difference.

## Pull request and merge routine

Use Conventional Commit prefixes (`feat:`, `fix:`, `test:`, `docs:`). Keep documentation-only edits as direct commits
to `main`; put executable code, test, or workflow changes in a PR. For a PR, describe the user-visible change, security
and data impact, and exact checks run. Resolve red CI before merge; a locally passing focused check does not replace a
failed required workflow. Review Playwright artifacts when E2E fails, and merge only after the PR checks validate the
current head commit.

For UI-only documentation, `git diff --check` plus a manual link and command review is sufficient. Do not run the full
test suite solely because Markdown changed.
