Warning: truncated output (original token count: 8448)
Total output lines: 315

# Family Hub architecture

Reference for contributors: how the pieces fit, the security invariants every change must keep, the HTTP API and the
database. User documentation is in the add-on repository (`DOCS.md`).

## Overview

```
Dockerfile, docker-compose.yml   one image for the Home Assistant add-on and for standalone Docker
server/                          backend: Node.js 26 LTS built-ins only (+ `sharp`, imported only by server/photos.ts)
  main.ts                        wiring + graceful shutdown
  config.ts                      environment + /data/options.json -> Config (never logs the token)
  http.ts, http-util.ts          router, SSE hub, static files, security headers, CSRF + Host guard
  db.ts                          node:sqlite, WAL, expand-only migrations
  settings.ts                    public settings + secrets (`secret:*` keys), validation
  pin.ts                         scrypt PIN hash, login limiter, admin sessions (memory)
  dashboard.ts                   EntityView: the only entity shape a browser may see
  ha/                            Home Assistant WebSocket client, service allowlist, calendar, To-do, registry metadata
  mqtt/                          minimal MQTT 3.1.1 publisher for Home Assistant discovery
  *-routes.ts                    HTTP routes per domain (family, agenda, insights, frame, plans, home, media, advent)
dev/                             fake Home Assistant (WebSocket + REST), fake MQTT broker, test photo generator
test/                            backend tests (node:test)
web/                             Svelte 5 + Vite SPA, relative URLs (works under Home Assistant Ingress)
  src/components/                UI components
  src/lib/                       stores, API client, i18n, layout engine, gestures
  src/locales/                   ro.json, en.json (flat keys, identical key sets)
  src/styles/                    tokens.css (palettes and design tokens), base.css, forms.css
  e2e/                           Playwright end-to-end tests against the fake Home Assistant
tools/                           ha-probe.mjs (read-only check of a real HA), ui-perf.mjs (speed budget)
docs/ui-components.md            design tokens and UI primitives
```

Key design choices:

- **The browser never talks to Home Assistant.** The backend holds the single HA connection and token and pushes a
  filtered view to browsers over Server-Sent Events.
- **HA connection:** inside the add-on `ws://supervisor/core/websocket` with `SUPERVISOR_TOKEN`; standalone `HA_URL` +
  `HA_TOKEN` (long-lived access token).
- **Backend without npm dependencies** except `sharp` for the photo frame. TypeScript runs through Node type stripping:
  no enums, no namespaces, no constructor parameter properties, `import type` for types, `.ts` extensions in imports.
- **All frontend URLs are relative** (`./api/...`, Vite `base: './'`) because Ingress serves the app under
  `/api/hassio_ingress/<token>/`.
- **Appearance = style (code) + palette (data):** palettes are CSS-variable sets in `tokens.css`. The layout is designed
  at 1920x1200 where `1rem = 16px`; the root font size scales with the viewport (phones: `1rem = 12.5px`).
- **Layout:** a free 48 x 30 grid. Global blocks (clock, weather, thought of the day, alerts, tabs, tools) keep one place
  on every page; page blocks belong to a page and can be shown on other pages too (`layout.add`) or hidden
  (`layout.off`). Stored as the `layout` setting, validated in `server/layout.ts`, resolved in `web/src/lib/layout.svelte.ts`.

## Security model

These invariants are protected by tests (`test/security.test.ts` and the domain tests). Keep them.

## Database

SQLite in `/data/family-hub.db` (WAL), migrations in `server/db.ts`.

## HTTP API


- **Actors.** `ingress` = TCP peer equals `INGRESS_PEER` (default `172.30.32.2`, the Supervisor)
  and `TRUST_INGRESS` is on: treated as HA-authenticated admin, no PIN. `direct` = anyone else
  (the kiosk): admin actions need a PIN session. **Never trust `X-Ingress-Path` or any header for
  identity; only the socket peer.**
- **First PIN can only be created from `ingress`.** The kiosk can never set the first PIN.
- **PIN:** 4-8 digits, scrypt (N=16384) with salt, only the hash is stored (`secret:pin_hash`).
  Global login limiter: 5 failures -> 5 min lock (even the right PIN is refused while locked); the failure that
  starts the lock already answers 429 `locked` with `retry_after_s`.
  Attempts are **reserved before** the async scrypt check (`LoginLimiter.tryBegin/finish`), so at most
  5 PINs are ever verified per window even under a parallel burst (extra requests get 429 `busy`).
  Admin session token lives in browser memory only, sent as `X-Admin-Token`, 5 min idle timeout,
  max 5 sessions.
- **CSRF:** every non-GET request must carry `X-FH: 1`. The server never answers CORS preflights.
- **DNS rebinding:** `direct` requests are refused (403 `bad_host`) unless `Host` is an IP literal,
  `localhost`, a single-label name, `*.local`, `*.home.arpa` or listed in `allowed_hosts`
  (`ALLOWED_HOSTS` env / add-on option). `ingress` is exempt (the Supervisor may forward the user's
  public HA host name). Tests: `test/security.test.ts`.
- **HA service allowlist** (`ha/allowlist.ts`): only `light.turn_on/off/toggle` (brightness_pct 0-100,
  color_temp_kelvin, `rgb_color` = exactly 3 integers 0-255 on `turn_on`), `switch.*`, `climate.set_temperature` (5-35), `scene.turn_on`, `media_player.turn_on/turn_off/toggle`,
  `media_player.media_play_pause/media_play/media_pause/media_next_track/media_previous_track` (no data), `volume_set`
  (`volume_level` 0-1), `volume_mute` (boolean), `select_source` (1-100 chars, and `/api/control` checks it is in the
  entity's own `source_list`: 400 `unknown_source`); `vacuum.start/pause/stop/return_to_base/locate` (no data). **`media_player.play_media` is NOT callable
  through `/api/control`**: only `POST /api/media/radio` calls it, with a URL from the `radio_presets` setting (admin-made,
  http(s), no credentials) chosen by index, never a browser URL. **Cameras** (`camera.*`) have no service: their picture
  comes only through `GET /api/camera/<id>/snapshot|stream`, for cameras bound to a widget or in the `nvr_cameras` setting (403 `not_bound`;
  "liber pe perete", anyone at the wall / on the LAN sees them), fetched by the backend from HA `camera_proxy[_stream]`
  with the HA token (never sent to the browser), no redirects, 5 MB / image-sniffed snapshots (1 s shared cache, 900 / min),
  max 10 live streams, 10 min each. Media cover art: `GET /api/media/<id>/art` for bound players, only HA
  `/api/media_player_proxy/` pictures (the browser sees a short hash, never the HA access token). Unknown data
  keys and out-of-range values are refused. Also: `light.turn_on` `effect` (must be in
  the light's `effect_list`), `media_player.shuffle_set|repeat_set|select_sound_mode` (sound mode in the list),
  `vacuum.set_fan_speed` (in `fan_speed_list`), `script.turn_on` (no data: scripts are bound by a parent like scenes),
  `fan.turn_on|turn_off|toggle|set_percentage 0-100|set_preset_mode` (in `preset_modes`), `select.select_option` (only a
  camera's linked night-vision select, option in its list). **Server-only services** (never through `/api/control`, each
  behind its own route and checks): `valve.open_valve|close_valve` (`POST /api/valve`, bound valves, 1-60 min, the server
  closes it, and closes every valve it opened on shutdown), `media_player.join|unjoin` (bound players with the group feature),
  `tts.speak` (`POST /api/media/announce`: 1-6 bound players, 1-150 chars, engine = `announce_tts` setting, 6 / min),
  `music_assistant.play_media` (radio presets only), `dreame_vacuum.vacuum_clean_segment` (room ids that are on the
  vacuum's own map), `notify.mobile_app_*` (only the phones chosen in `notify_approvals`, fixed text without a child's name).
  Camera links (`ha_bindings.links`): privacy switch and night select must be on the camera's own HA device, the trigger
  any non-config binary sensor; they become controllable only through that link. Person entities are never sent to
  browsers. **No locks, alarms,
  garage doors, covers or automations unless explicitly decided and tested.** `POST /api/control` additionally requires the
  entity to be in `ha_bindings` **or on a floor plan with a tap action** (`tap != 'none'`; a plan vacuum also brings its map camera), and is rate
  limited (30 calls / 10 s, global). Sensors / binary sensors can be shown (row, plans) but have no service.
- **Browsers only get `EntityView`** (small per-kind summary), never raw HA attributes.
- **HA To-do (Notes page):** only the two lists chosen in the settings (or found: `todo.shopping_list` /
  "Shopping list", `todo.notite` / "Notițe") are read (`todo/item/list`, `todo/item/subscribe`) or written (fixed
  `todo.add_item|update_item|remove_item|remove_completed_items` services, `todo/item/move`); browsers send text and an
  HA uid that must be in the current list, never a list or a service. The **only HA configuration write** is the
  Local To-do config flow (REST `/api/config/config_entries/flow`, handler `local_todo`, fixed names "Notițe" and
  "Gândul zilei"), each at most once per process and only when that list is missing and not chosen in the settings
  (needs an admin token). "Gândul zilei" is then filled with `todo.add_item` from
  the fixed `QUOTES` only (never browser text), once ever (`internal:quotes_seeded`); an interrupted fill resumes only
  for a list Family Hub created (`internal:quotes_created`), skipping texts already there. The wall only reads it
  (`GET /api/quote`, text capped at 300 chars).
- **Advent calendar** (`advent-routes.ts`): the server alone decides the day (family time zone); doors not yet reached are sent without content to non-admins and refuse to open (409); the wall may only open doors of known calendars (rate limited); the scene / script is a parent's setting (offered entity) called through the allowlist without data.
- **Registry access** is limited to three read-only commands (area/device/entity list). **Lovelace access**
  (`HaClient.lovelace`) is two read-only commands (`lovelace/dashboards/list`, `lovelace/config`), admin only,
  used by the plan import; the config is untrusted data, parsed field by field (`plans.ts`).
- **Floor-plan images** are fetched by the backend only from `<HA base>/local/...` (path pattern, no `..`, no
  redirects, 10 MB cap, PNG/JPEG/WebP by magic bytes: **SVG refused**, it can carry script), stored as
  `DATA_DIR/plans/<random>.<ext>` (0600) and served with `nosniff` by plan id; never a URL from the dashboard.
- **The device picker and `POST /api/admin/bindings` only offer
  main entities** (one shared `offered` check in `http.ts`): hidden, disabled and
  `entity_category` config/diagnostic entities (Zigbee child lock, LED, calibration...) are excluded
  (400 `not_offered`).
- Responses carry CSP (`default-src 'self'` etc.), `nosniff`, `no-referrer`, `frame-ancestors 'self'`.
- Static server blocks path traversal. JSON bodies capped at 16 KB.
- **Backup / restore** (`backup.ts`): admin only; the file never holds secrets or internal flags; a restore is untrusted
  input checked table by table (known tables, current columns, plain values, settings through `validateSettingsPatch`,
  plan images sniffed, random names only) and applied in one transaction (nothing changes on any error). The UI offers it
  only on Ingress, so no file with personal data is left on the kiosk. HA-held data (notes, calendar, quotes) is not in it.
- Logs never contain tokens/PINs (logger redacts by key name; do not defeat it).


| Method + path | Who | Purpose |
|---|---|---|
| GET `/api/health` | public | liveness (used by Docker HEALTHCHECK and the watchdog) |
| GET `/api/bootstrap` | public | settings, HA status, actor, admin flag, pinSet |
| GET `/api/events` | public | SSE: `hello`, `ha`, `settings`, `weather`, `entity`, `bindings` |
| GET `…2448 tokens truncated…(bound, group feature; [] = unjoin) / `{entity_ids 1-6, message 1-150}` (409 `no_tts`) / `{entity_id, rooms}` (Dreame, ids on its map) |
| GET `/api/admin/home/unavailable|sources`, `/api/admin/home/companions/<camera>` | admin | silent entities on the wall (oldest first); event buttons + types, TTS engines, phones; a camera's privacy switches / night selects / trigger sensors |
| GET `/api/history?entity_id=&period=` | public (kiosk) | long press: one entity the wall shows (`visible` set: widgets, plans, rooms, energy / car; never cameras: 403 `not_visible`) → `{type: 'series', unit, period, step_s, kind, points}` for a number (statistics; raw history when HA has none and the period is ≤ 24 h) or `{type: 'states', period, changes: [{at ms, state ≤60, text: HA word|null}]}` (≤ 100, no repeats; 15m / 30m / 30d refused for words: 400 `invalid_period`); 400 `invalid_entity`, 429 (shared with the charts), 503 |
| GET `/api/advent` | public (kiosk) | module `advent` only (403 `module_off`): `{year, month, from, to, today, up_to, in_season, calendars: ids ([0] = shared), doors: [{day, reached, text|null, icon|null}], opened: {cal: days}}`; text / icon of a door not reached only for admins |
| POST `/api/advent/open` | public (kiosk) | `{day, member_id}` (only these keys): 400 `invalid_day` / `invalid_member`, 409 `not_yet`, 429; idempotent `{ok, opened}`; first opening = SSE `advent` + the setting's scene / script |
| PUT `/api/admin/advent/doors/:day` | admin | `{text: 1-200, one line|null, icon: emoji ≤16|null}` (400 `invalid_text` / `invalid_icon`) |
| GET `/api/alerts/history` | public | last 10 closed alerts (memory only) `{..., ended, how: ok|auto}` |
| POST `/api/admin/alert-rules/test` | admin | a draft rule (same validation, not stored) → `{found, value (plain, 80 chars), unit, matches}` |
| GET `/api/admin/frame/albums` | admin | `{albums: [{name, count}]}` first-level folders of the photos folder |
| GET `/api/stats/series?id=&period=` | public | one chart for `15m|30m` (HA history, 1 min steps), `1h|8h|12h` (5-minute statistics), `24h`, `7d|30d` (daily) → `{period, step_s, kind mean|change, points}`; 400 `invalid_id`/`invalid_period`, 404 not a chart, 429 (120/min), 503 |
| POST/PATCH/DELETE `/api/admin/plans/:id/rooms[/:roomId]` | admin | `{name 1-24, x, y, w, h (% of the image, w/h >= 2), temp_entity, hum_entity (sensor.*, offered)}`, max 20 per plan (409 `too_many`) |
| GET `/api/alerts`; POST `/api/alerts/:id/dismiss` | public (kiosk) | active alerts `{id, message, severity, since, show_on_frame}`; "OK" (30 taps / 10 s) |
| GET/POST `/api/admin/alert-rules`; PATCH/DELETE `/api/admin/alert-rules/:id` | admin | max 50 rules |

| GET `/api/plans/:id/image` | public | plan image (stored type, nosniff) |
| GET `/api/admin/plans/sources` | admin | HA dashboards with picture-elements cards `{url_path, title, cards:[{image, elements}]}` |
| POST `/api/admin/plans/import` | admin | `{dashboard, card, name}` -> 201 plan + `skipped/clamped/dropped`; 400 image not in /local/, 415 not PNG/JPEG/WebP, 404 dashboard/card, 409 `too_many` (6 plans) |
| PATCH/DELETE `/api/admin/plans/:id`; PUT `/api/admin/plans-order` | admin | rename / delete (image file too) / reorder |
| POST `/api/admin/plans/:id/items`; PATCH/DELETE `.../items/:itemId` | admin | `{entity_id (light, switch, media_player, scene, climate, sensor, binary_sensor, vacuum), kind icon|label, icon mdi:name|null, attribute (climate only), x, y 0-100, rotate -90|0|90|180, tap toggle|more|none (vacuum: more|none), style plain|chip}`; entity must be offered by the picker; max 150 items |

`GET /api/dashboard` also returns `plans` (`{id, name, image: ./api/plans/<id>/image, items}`) and an `EntityView`
for every plan entity; bindings carry `icon` (PATCH `/api/admin/bindings/:id {label?, icon?}`). Bindings and the
picker accept `media_player`, `sensor`, `binary_sensor` (views: `unit`, `device_class` only).

SSE adds `family` (reload the board), `celebrate` (`{member_id, title, icon, redeemed?}`), `agenda`, `notes`, `quote`
(the quotes list changed), `stats` (reload tiles), `stat` (one tile's live value), `alerts` (`{alerts}`).


Migrations are **expand-only**: never edit an applied migration, append a new one.
1 `settings(key, value JSON)` (also `secret:*` and `internal:*` rows, never returned by `readSettings`; e.g.
`internal:quotes_created` / `internal:quotes_seeded`);
2 `ha_bindings(id, page, entity_id, label, sort_order, created_at, UNIQUE(page, entity_id))`;
3 `members`, `chores`, `chore_assignees`, `chore_completions`, `point_ledger` (append-only: UPDATE/DELETE
triggers abort), `rewards`. Deleting a member cascades to assignees/completions/rewards; ledger rows keep
only the numeric id (audit without personal data).
4 `notes(kind note|shopping, text, pinned, done, done_at)` (bought items purged after 7 days),
`countdowns(title, icon, date, member_id ON DELETE SET NULL)`, `calendar_links(entity_id PK, member_id, sort_order)`.
5 `stat_tiles(entity_id UNIQUE, label, sort_order)`, `alert_rules(entity_id, condition state|above|below|attribute,
attribute, value, for_minutes 0-1440, message, severity info|warning|critical, auto_dismiss, show_on_frame, active)`.
Active alerts live in memory only (a restart re-evaluates them).
6 `countdowns.time` (HH:MM or NULL = midnight) and `countdowns.unit` (`days|hours|minutes|seconds`, default `days`).
7 `ha_bindings.icon`; `floorplans(name, image file, mime, sort_order)`, `floorplan_items(plan_id CASCADE, entity_id, kind,
icon, attribute, x, y, rotate, tap, style)`. COMPLIANCE: a plan shows the home's layout; the image is in `/data/plans`.
8 `todo_pins(uid)`: which HA notes are pinned on the photo frame (no text; pruned when the item leaves HA). The
old `notes` table (4) is no longer used (notes live in HA To-do lists).
9 `todo_looks(uid, color 1-6|NULL, fold 0/1|NULL, w 1-3, h 1-3)`: post-it look chosen in edit mode (no text; no row = automatic
1x1; pruned with the pins). Replaced by
10 `todo_note_looks(uid, color, fold, w 2-24|NULL, h 2-24|NULL)` (fine steps; rows of 9 copied, one old cell = 6 steps).
11 `ha_bindings.show_name`, `stat_tiles.show_name` (0/1, default 1): show the name on the wall.
12 `device_groups(id, name NULL|1-40, style tiles|icons, created_at)`, `ha_bindings.display` (NULL | 'chart'); bindings move
from page `main` to `g<id>` (`GROUPS_FROM_LEGACY_SQL`, also run on restore of an older backup): with plans all into g1 (icons);
without: devices g1, scenes g2, thermostats g3; `stat_tiles` copied as chart items into g4 (the table stays, unused).
`/api/stats` tiles and the `stat` SSE now carry binding ids.
14 `ha_bindings.links` (JSON `{privacy?, night?, trigger?}`, cameras only).
15 deletes the settings rows `presence` and `house_mode` (features removed; COMPLIANCE: person → member links).
16 deletes `appliances`, `batteries` and `internal:appliance_fired` (features removed).
17 `todo_note_looks.x` (0-99), `.y` (0-999): a post-it's top-left step in its block (NULL = automatic).
18 no schema change: the stored `layout` setting doubled (grid 24 x 15 -> 48 x 30); JS data step (`Migration.run`).
19 `advent_doors(day 1-31 PK, text 1-200|NULL = default, icon|NULL)`, `advent_opened(year, day, member_id (0 = shared), opened_at, PK(year, day, member_id))`.
COMPLIANCE: door texts are family-typed free text (in backups); openings keep the numeric member id and time only.
20 `ha_bindings.size` (`s|w|l`|NULL = automatic): an item's tile size in a device widget.
13 `ha_bindings.period` (chart period, NULL = 24 h), `ha_bindings.presets` (JSON, thermostat presets); `floorplan_rooms(id, plan_id
CASCADE, name, x, y, w, h, temp_entity, hum_entity, sort_order)` (in backups). COMPLIANCE: room names describe the home.
Calendar events are **not** stored: read from HA on demand (in-memory cache), description/location dropped.

## Developing

Requirements: Node.js 26 LTS and npm 12.2.3. Everything below runs against the fake Home Assistant in `dev/`, no real HA needed.

```bash
npm ci && (cd web && npm ci)
npm test                                         # backend tests
(cd web && npm run check && npm run build)       # svelte-check (0 errors, 0 warnings) + production bundle

# dev stack: fake HA on :8123, backend on :8099, Vite on :5173 (proxies /api to :8099)
export FAKE_HA_TOKEN=$(openssl rand -hex 16)     # random per start, never commit it
FAKE_HA_CONTROL=1 npm run dev:fake-ha &
HA_URL=http://127.0.0.1:8123 HA_TOKEN=$FAKE_HA_TOKEN HOST=127.0.0.1 DATA_DIR=./.dev/data \
  TRUST_INGRESS=true INGRESS_PEER=127.0.0.1 npm start &
(cd web && npm run dev)
npm run dev:photos                               # optional: generated test photos in .dev/photos (PHOTOS_DIR)
```

`TRUST_INGRESS=true INGRESS_PEER=127.0.0.1` makes the local browser count as Home Assistant Ingress (admin, can create
the first PIN). Start a second backend without them (other `PORT` and `DATA_DIR`, Vite with
`API_TARGET=http://127.0.0.1:<port>`) to see the wall (kiosk) behaviour.

End-to-end tests (Playwright Chromium, 1920x1200 and a phone, both actors; they start their own fake HA and backends on
ports 8223 / 8199 / 8200 with fresh databases):

```bash
cd web && npx playwright install chromium && npm run e2e
```

The locale files must have the same keys:

```bash
cd web && diff <(node -e "console.log(Object.keys(require('./src/locales/ro.json')).sort().join('\n'))") \
               <(node -e "console.log(Object.keys(require('./src/locales/en.json')).sort().join('\n'))")
```

Environment variables: `PORT` (8099), `HOST` (0.0.0.0), `DATA_DIR` (/data), `STATIC_DIR`, `LOG_LEVEL`,
`SUPERVISOR_TOKEN`, `HA_URL`, `HA_TOKEN`, `TRUST_INGRESS`, `INGRESS_PEER`, `ALLOWED_HOSTS`, `OPTIONS_FILE`, `MQTT_URL`
(`mqtt://` or `mqtts://`), `MQTT_USERNAME`, `MQTT_PASSWORD`, `PHOTOS_DIR` (/media/family-photos), `FRAME_CACHE_DIR`
(a temp folder, wiped at start: never share one between two backends). Fake HA: `FAKE_HA_TOKEN` (required),
`FAKE_HA_CONTROL=1` (enables its `/__fake/*` control API).

## Conventions

- Conventional Commit messages (`feat:`, `fix:`, `test:`, `docs:`).
- Security-relevant code carries a `SECURITY:` comment; code or tables that handle personal data carry a `COMPLIANCE:`
  comment saying what is stored and why. Store the minimum (first names or nicknames, no e-mail / phone / address).
- No secrets in code, database, logs or fixtures: tests generate random tokens at runtime; docs use placeholders such
  as `<YOUR_HA_TOKEN>`.
- Every new endpoint: validate input, check actor / admin, test the refusal cases first.
- Every new Home Assistant capability: extend `dev/fake-ha.ts` and the allowlist, with tests; keep browser-facing shapes
  minimal.
- Every user-visible string goes through `t()` (counted texts: `tn(key, n)` with `<key>.one|few|other`); add keys to
  both locale files. Dates and numbers through `Intl` with the family language and the `hour_cycle` setting.
- No hardcoded colours, sizes outside the tokens, or fractional translates for centring (blurry text); see
  `docs/ui-components.md`. Touch first: targets >= 44 px, no hover-only affordances, no long-press-only actions
  (exception: entering full screen), visible focus, `prefers-reduced-motion` respected.
- `web/e2e/10-quality.spec.ts` (axe, target and text sizes, page baselines) must stay green. After an intended visual
  change regenerate the baselines with the whole suite (`npx playwright test --update-snapshots`) and review the diff.

## Known limitations

- The kiosk port is unauthenticated for control: anyone on the LAN can operate the bound devices. Only bound,
  allowlisted, non-critical entities are reachable.
- Admin sessions and the login limiter live in memory: a restart logs everyone out.
- `TRUST_INGRESS` must stay off for anything that is not the Supervisor-fronted add-on.
- The container runs as root (the Supervisor mounts `/data` root-owned).
- Under Ingress, relative URLs need the page URL to end with `/` (the Supervisor guarantees it).
