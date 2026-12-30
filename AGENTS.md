# Contributor briefing

Read this first at the start of a coding session. Use the linked source document instead of re-deriving a subsystem from code.

## Find the right reference

| Work | Start here |
| --- | --- |
| Overall design, API, database, security boundaries | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Local setup, fake Home Assistant, safe change patterns, CI workflow | [docs/contributing.md](docs/contributing.md) |
| Install, backups, recovery, troubleshooting | [docs/operations.md](docs/operations.md) |
| Runtime, dependency updates, and security maintenance | [docs/maintenance-security.md](docs/maintenance-security.md) |
| UI tokens, components, accessibility | [docs/ui-components.md](docs/ui-components.md) |
| Responsive profiles and local visual audit | [docs/ui-testing.md](docs/ui-testing.md) |
| App tags and Home Assistant add-on update flow | [docs/release-process.md](docs/release-process.md) |

## High-value invariants

- **UI: simple, intuitive, compact**, easy to use on a tablet even by a child: icon buttons for common commands,
  dropdowns for long choices, no wasted space. See [design principles](docs/ui-components.md#design-principles).
- The browser talks only to the Family Hub backend. The backend owns the HA token, validates every request, and exposes only the fixed service allowlist or narrower purpose-built routes.
- Never send raw HA attributes or credentials to the browser. Preserve actor checks, entity binding checks, input bounds, CSRF and host checks.
- Keep `translations/en.json` and `translations/ro.json` in sync (other languages: [translations/README.md](translations/README.md)). Use the existing translation and date/time helpers.
- Backend TypeScript runs through Node's built-in type stripping. Keep to its supported syntax; use `import type` and `.ts` import extensions.
- Database migrations are append-only. Never edit or renumber an applied migration.
- Treat the app tag as the app version source. The add-on has a separate manifest version that must be synced before Supervisor can offer the new version.
- On mobile, shared/global widgets appear on the first page only; the navigation remains available on every page. The mobile navigation uses icons without labels.
- On Home, plan image sizing and following device-widget spacing are covered by `web/e2e/19-mobile-plan-spacing.spec.ts`. Shared-widget page behavior is covered by `web/e2e/18-mobile-global-widgets.spec.ts`.

## Fast command map

Run from the repository root unless shown otherwise:

| Goal | Command |
| --- | --- |
| Backend tests | `npm test` |
| Svelte/type checks | `cd web && npm run check` |
| Production web build | `cd web && npm run build` |
| One browser regression | `cd web && npx playwright test e2e/<spec>.spec.ts` |
| Main E2E suite | `cd web && npx playwright test` |
| Four responsive UI profiles | `cd web && npm run e2e:ui-audit` |
| Markdown-only hygiene | `git diff --check`, then review relative links and commands |

Playwright runs against local fake HA with temporary isolated databases and generated photos. The four UI profiles do not emulate real HA chrome, iOS Safari, or Raspberry Pi hardware; see [docs/ui-testing.md](docs/ui-testing.md). Do not run application tests solely for Markdown edits.

## Change and merge routine

Follow [docs/contributing.md](docs/contributing.md): use the narrowest relevant check, put executable code/tests/workflows in a PR, wait for required CI on the current PR head, then merge after validation. Documentation-only changes can be committed directly to `main`.

Keep this file short and navigational. Put subsystem details in the linked canonical document, not duplicated here.
