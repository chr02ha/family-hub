# MCP gateway proposal

Status: **implemented in consolidated PR #33 — review and release pending**

This document proposes a secure Model Context Protocol (MCP) interface for Family Hub. Compatible AI clients should be able to read and manage selected family information and organize the Family Hub dashboard without receiving direct Home Assistant access.

## 1. Goals and non-goals

### Goals
- Make Family Hub the only application boundary between AI clients and Home Assistant.
- Reuse Family Hub domain services, validation, entity bindings, calendar-link restrictions and layout validation.
- Offer narrowly scoped tools for family agenda, linked calendars, To-do lists, dashboard structure/pages/widgets/groups, filtered home/device status, and explicitly authorized device control.
- Give every AI client its own revocable credential and least-privilege scopes.
- Make remote MCP safe to expose through an explicitly configured HTTPS endpoint.
- Audit security-relevant operations without logging household text, credentials or sensitive payloads.
- Keep existing browser, kiosk, Ingress and PIN security behavior unchanged.

### Non-goals for the first release
- No generic Home Assistant WebSocket/REST proxy.
- No `call_service`, `fire_event`, arbitrary script/template execution, HA configuration editing or raw HA API access.
- No direct camera stream/snapshot access.
- No control of locks, alarms, garage/door access, valves, irrigation, cameras, security systems or other hard-denied/safety-critical equipment, regardless of deployment configuration.
- No arbitrary Lovelace YAML/configuration editing.
- No autonomous bulk deletion or unreviewed destructive changes.
- No custom OAuth-like protocol. OAuth 2.1 is a separate standards-based phase if required by target-client compatibility.

## 2. Trust boundary and request flow

```
AI client
   | HTTPS + dedicated bearer credential
   v
Family Hub MCP endpoint (/mcp)
   | credential lookup / revocation / scope check
   | per-token limits / strict schemas / audit metadata
   v
Family Hub domain services
   | agenda / calendar / To-do
   | dashboard layout / groups
   | filtered HA state / diagnostics
   v
Existing backend-owned HA connection and token
   v
Home Assistant
```

Security invariants:
1. The HA token remains exclusively in backend configuration and is never returned to MCP clients.
2. MCP handlers call purpose-built Family Hub services. They must not call HA services directly from arbitrary tool arguments.
3. Every tool has an explicit scope and strict input/output schema; unknown fields are rejected.
4. Entity, calendar, list, member and widget IDs are checked against current Family Hub configuration and domain state.
5. MCP does not inherit Ingress authentication, kiosk pairing cookies, browser PIN sessions or admin sessions.
6. MCP does not weaken existing CSRF, Host, DNS-rebinding, proxy-trust or actor-identification protections.
7. No browser-only/kiosk-only endpoint becomes callable merely because a caller has an MCP credential.
8. The endpoint fails closed when credentials, permissions, HA connectivity or required services are unavailable.

## 3. Transport and deployment

### Proposed transport
Use the official MCP TypeScript SDK and **Streamable HTTP**, mounted at a dedicated path such as `/mcp`. Start with stateless request handling; do not create long-lived per-client sessions unless a concrete protocol feature requires them.

Pin the SDK to an exact reviewed version. This is a deliberate, isolated dependency exception to the current backend preference for Node built-ins only. Keep protocol code in `server/mcp/`; do not spread MCP logic into the existing HTTP router or domain services.

Before implementation, verify the chosen SDK version's supported Node runtime, transport API, security guidance and license. Add protocol tests for initialize, tool discovery, tool calls, malformed messages, unsupported methods and transport errors.

### Network exposure
- Disabled by default.
- Bind to the existing Family Hub HTTP server; do not open a second listener or port.
- Require HTTPS for remote clients. Plain HTTP must not accept remote MCP credentials.
- Permit only configured host names and trusted proxy arrangements already understood by Family Hub.
- Validate `Origin` when present; reject unexpected origins and malformed Host values. Origin is not authentication.
- Trust forwarded headers only when the TCP peer is in the existing `TRUST_PROXY` allowlist.
- Apply body limits, execution timeouts, concurrency limits and per-token rate limits.
- Do not enable permissive CORS; MCP is not a browser-facing public API.

A local STDIO launcher may be considered later. It is not required for the initial remote gateway and must not spawn a shell or accept arbitrary command arguments.

### Client compatibility
The initial remote transport uses dedicated bearer credentials. Before release, test the actual target clients (including ChatGPT if intended) for their supported remote MCP authentication flow. If a target requires OAuth 2.1, add a standards-based authorization layer as a separate reviewed phase; do not weaken authentication to accommodate a client.

## 4. Credentials, scopes and lifecycle

Create a separate MCP credential store. A credential is independent of the admin PIN, screen pairing secret, Ingress identity and HA token.

Each credential has a random high-entropy secret, non-secret display name and stable ID, cryptographic hash at rest, explicit scopes, created/last-used timestamps, optional expiry and revocation state.

- Show the raw secret once at creation; never retrieve or display it again.
- Support revoke/rotate without restarting Family Hub.
- Never put secrets in URLs, query strings, logs, audit records, error messages or browser local storage.
- Default to read-only scopes. Write scopes must be explicitly enabled by an administrator.
- Do not create a broad `admin` or `ha:all` scope. Device control uses a separate `devices:control` scope and is never granted by default.

Suggested scopes:

| Scope | Permission |
| --- | --- |
| `agenda:read` | Read agenda and linked calendar events |
| `agenda:write` | Create/update/delete events, subject to calendar feature checks |
| `lists:read` | Read supported family To-do lists and notes |
| `lists:write` | Add/update/complete/remove items in supported lists |
| `dashboard:read` | Read pages, layout, widgets, groups and eligible entities |
| `dashboard:write` | Propose and apply validated dashboard/group changes |
| `home:read` | Read filtered Family Hub overview and selected diagnostics |
| `devices:read` | Read the narrowly filtered, configured set of approved device states |
| `devices:control` | Invoke only purpose-built actions on individually approved and configured device bindings; never generic HA services |

Use append-only SQLite migrations for credential and audit metadata. Decide backup/restore behavior explicitly: either credential hashes survive restore by design, or credentials are excluded and all clients must be re-provisioned. Revoked credentials must never become active after restore.

## 5. Initial tool contract

Tool names and schemas are versioned public API. Prefer stable, task-oriented tools over generic CRUD or pass-through methods. Keep results bounded and return structured content with stable machine-readable error codes.

### Read tools

| Tool | Scope | Purpose |
| --- | --- | --- |
| `get_family_agenda` | `agenda:read` | Read a bounded date range of combined agenda |
| `list_calendar_events` | `agenda:read` | Read events only from linked calendars |
| `list_todo_lists` | `lists:read` | List supported Family Hub list types and safe metadata |
| `get_todo_items` | `lists:read` | Read items from a supported list |
| `get_dashboard_structure` | `dashboard:read` | Read page order, layout and visible widgets |
| `list_dashboard_widgets` | `dashboard:read` | List known widgets, plans and device groups |
| `list_available_entities` | `dashboard:read` | Return only opaque references and administrator-approved labels/categories for existing approved bindings; never raw HA entity IDs or states |
| `get_home_overview` | `home:read` | Return filtered Family Hub view, not raw HA states |
| `get_device_states` | `devices:read` | Read current normalized state for administrator-configured Family Hub bindings in the deployment read allowlist; the binding itself is the explicit read approval |
| `get_system_health` | `home:read` | Return coarse service/connection health and safe diagnostics |

### Write tools

| Tool | Scope | Purpose and constraints |
| --- | --- | --- |
| `add_todo_item` | `lists:write` | Add bounded text to a supported list; no arbitrary HA service/list identifiers |
| `update_todo_item` | `lists:write` | Update a current item after verifying list ownership |
| `complete_todo_item` | `lists:write` | Complete/reopen a current item |
| `remove_todo_item` | `lists:write` | Remove a current item; explicit write scope and audit |
| `create_calendar_event` | `agenda:write` | Existing event validation, member routing and linked writable calendars |
| `update_calendar_event` | `agenda:write` | Verify event UID/recurrence against a linked calendar before update |
| `delete_calendar_event` | `agenda:write` | Verify event identity and writable calendar; audit deletion |
| `propose_dashboard_changes` | `dashboard:write` | Propose layout-only changes to existing approved widgets/groups; cannot create or change HA entity bindings |
| `get_dashboard_change` | `dashboard:write` | Read status of a pending proposal |
| `apply_dashboard_changes` | `dashboard:write` | Apply only a proposal approved in the Family Hub admin UI |
| `set_light_state` | `devices:control` | Turn an explicitly approved light on/off or set supported brightness; no arbitrary service data |
| `set_switch_state` | `devices:control` | Turn an explicitly approved, non-sensitive switch on/off; hard-denied equipment remains excluded |
| `set_climate_target` | `devices:control` | Change an approved climate temperature setpoint only within the configured comfort band; no mode, preset, fan or swing changes |
| `set_vacuum_state` | `devices:control` | Start/pause/return an explicitly approved vacuum using fixed actions |
| `set_media_player_state` | `devices:control` | Play/pause/stop only; no volume changes, media search, selection, URLs or content access |

Avoid a generic `update_dashboard(json)` tool. Dashboard changes must pass existing layout validators, custom-page rules and group membership checks. MCP may reorder, resize, rename or hide existing approved widgets/groups, but may not add an entity, change an entity binding, change an entity's tap/action behavior, or enable a new data source. The proposal is shown in the admin UI as a human-readable before/after diff. Applying it requires a short-lived, single-use approval issued by the Family Hub UI; a model-generated tool call alone is not human approval. Adding or rebinding an entity remains an administrator-only action in the Family Hub UI.

For ordinary list/calendar writes, an administrator can explicitly grant the relevant write scope. For destructive or bulk operations, require separate Family Hub UI approval rather than relying on the AI client to claim user approval.

## 6. Reuse existing domain logic

The implementation should first extract or expose service methods where current behavior is embedded inside HTTP route closures. MCP handlers must call the same domain layer as existing REST routes, not duplicate business rules.

Reuse:
- `AgendaService`, `TodoService`, `validateEvent`, `validateNote`, `targetCalendar`, calendar feature flags and linked-calendar checks;
- current list-kind mapping and item ownership checks in `TodoService`;
- `validateLayout`, `validatePagesOrder`, page/block allowlists, `validateGroup`, plan and binding validation;
- `entityView` or a deliberately narrower read model rather than raw HA state attributes;
- existing logging redaction and safe error handling.

If a service cannot safely support MCP without reaching into route-local state, refactor it behind a small typed domain service and add tests before exposing it.

## 7. Data minimization and privacy

- Return only fields required for the task. Do not expose raw HA attributes, registry internals, credentials, camera URLs, image paths or unrelated household data.
- Bound date ranges, list lengths, text lengths, result sizes and pagination.
- Omit event descriptions by default; expose them only if a concrete use case and privacy review justify it.
- Never include PINs, HA tokens, MCP secrets, pairing secrets or session cookies in tool output.
- Never log todo/note text, event titles/descriptions, family member names or full tool arguments. Audit only credential ID, tool name, scope, timestamp, outcome, resource type/opaque ID and coarse change summary.
- Document that AI providers may process tool results under their own data-handling terms; Family Hub cannot control downstream retention.

## 7.1 Dashboard entity and data exposure policy

This policy is stricter than the Family Hub UI's general Home Assistant entity picker. The picker is not an MCP authorization list. **Deny by default, except for the narrow read-only defaults explicitly listed below.** An entity being present in HA, offered by the picker, or already bound elsewhere does not make it eligible for MCP dashboard exposure.

### What MCP may change

- MCP dashboard tools are layout-only: reorder, resize, rename or hide already-existing widgets and groups.
- MCP cannot create bindings, add entities, replace entity IDs, or change tap actions. Read access and device-control access are separate permissions; the default-allowed read categories do not grant control.
- An administrator must add/rebind entities and choose their presentation in the Family Hub UI. This is a separate, explicit approval boundary.
- `dashboard:read` returns structure and safe widget metadata. Device state projections are returned only through `devices:read` and the filtered `home:read` summary, according to deployment allowlists and per-entity read approval; never return raw attributes, history, entity registry/device registry data or diagnostic payloads.
- `home:read` returns only a purpose-built, coarse Family Hub summary. It is not a way to enumerate entities or retrieve raw HA state.

### Explicitly prohibited for MCP dashboard discovery, binding and output

Never expose or allow MCP to add/rebind these domains or data classes, even if they are currently available in Family Hub:

- **Physical access and security:** `lock`, `alarm_control_panel`, garage/door `cover`, gates, access-control systems, security panels, sirens and any entity whose operation can grant entry, disable protection or create a safety hazard. These exclusions are non-overridable by deployment configuration.
- **Cameras and surveillance:** `camera`, NVR streams/snapshots, doorbells, microphones, person detection, face recognition, recordings, camera URLs and image paths. These exclusions are non-overridable by deployment configuration.
- **Actuators and hazardous equipment:** `valve`, irrigation/water shutoff, `button`, `script`, `automation`, `scene` execution, `input_button`, `remote`, `siren`, garage motors, pumps and any arbitrary service/event execution. These exclusions are non-overridable by deployment configuration.
- **Presence and personal tracking:** `person`, `device_tracker`, geolocation, occupancy inferred from individual devices, arrival/departure history and individual movement patterns.
- **Private communications and household content:** TTS messages, voice-assistant transcripts, media content/URLs, notification payloads, calendar descriptions/locations/attendees, To-do/note free text, family member identifiers beyond the minimum needed for the requested family feature, and raw event/list payloads.
- **Home layout and occupancy clues:** floorplan images, floorplan room names/coordinates, room-level temperature/humidity mappings, alarm/alert messages, and any widget content that reveals who is home or which room is occupied.
- **Sensitive diagnostics and internals:** raw HA attributes, entity/device/area registry records, integration diagnostics, logs, recorder/history, statistics series, tokens, credentials, internal IDs and configuration.

### Allowed presentation data and default read permissions

- The only entity-related information MCP may receive is an **opaque reference** to a binding explicitly added by an administrator in the Family Hub UI (this is the per-entity read approval), its administrator-authored display label, broad widget category, and the narrowly permitted current state projection below. Do not return raw HA entity IDs, device IDs, area IDs or registry metadata.
- Read access is allowed by default for `light`, `switch`, `climate`, `vacuum`, and `media_player`, plus sensors classified strictly as temperature or humidity with supported units, but only when an administrator has explicitly added the entity as a Family Hub binding and the deployment read allowlist permits its domain. The binding is the read approval. This is read-only and does not grant any state-changing operation.
- For temperature/humidity sensors, expose only the current normalized value and unit. No history, trends, raw attributes or arbitrary state strings.
- For device categories, expose only the minimum state required to display the approved widget (for example on/off, HVAC mode/setpoint, vacuum status or media playback state). For media players, do not expose media content, URLs, titles, artwork, queue or metadata.
- Configuration defaults: `MCP_DASHBOARD_ALLOWED_DOMAINS` permits `light`, `switch`, `climate`, `vacuum`, `media_player`, plus sensor `device_class` values `temperature` and `humidity` with supported units. `MCP_DEVICE_CONTROL_ALLOWED_DOMAINS` defaults to an empty list. Each deployment may add or remove otherwise eligible, non-sensitive read/control categories through these settings, subject to the supported purpose-built tools and explicit per-entity administrator approval. For reads, that approval is the administrator-created Family Hub binding; for control, a separate `mcp_device_bindings.approved` decision is additionally required. These are restrictive allowlists, not HA proxies; they can never override the hard-deny policy. Sensor exposure remains limited to temperature and humidity in v1; energy/power sensors are excluded. Unknown, missing or unsupported classifications fail closed.
- Do not expose entity history, trends, statistics or recorder data.
- **Device control is available as an opt-in capability, disabled by default.** A server-side `MCP_DEVICE_CONTROL_ALLOWED_DOMAINS` setting and a separate `devices:control` scope must both permit the operation; each target must also have a separate per-binding `mcp_device_bindings.approved` approval from an administrator. A Family Hub binding authorizes eligible read projections only; it does not authorize control. Conversely, the control approval is not needed to read a binding. Expose only purpose-built actions with fixed schemas—never generic HA service calls. Hard-denied entities remain uncontrollable regardless of configuration.

- **Every controllable binding also requires an explicit, domain-matched safety classification.** The classification is stored in `mcp_device_bindings.safety_class`, separately from the mutable Home Assistant entity ID and display label. New and migrated bindings default to `unclassified`; an old approval cannot bypass this check. Supported control classes are `lighting` for `light`, `verified_safe_switch` for `switch`, and the matching `climate`, `vacuum`, or `media_player` class. `safety_critical` and `unclassified` can never be approved. A generic switch/relay is therefore blocked until an administrator has physically verified that it is not connected to a pump, valve, irrigation, water shutoff, access-control, alarm, or other safety-critical load and explicitly classifies it as `verified_safe_switch`. Changing a class revokes the existing approval; the administrator must approve it again. The server checks the class on every state-changing call. HA `device_class` safety metadata is also hard-denied for known hazardous classes. Name matching remains defense-in-depth only and is never the authorization decision.
- Climate setpoint changes must stay within a per-binding comfort target configured by the administrator. Proposed defaults: maximum offset ±3 °C from that baseline. Configuration may lower this offset but may never raise it above a hard ceiling of ±4 °C. Clamp and validate server-side on every call; do not allow MCP to modify the baseline or safety ceiling. If no baseline is configured for a climate binding, deny setpoint changes. Reject unsupported modes, out-of-range values and rapid repeated changes; audit the requested and applied bounded action without logging unrelated state.

The read allowlist and administrator-created Family Hub binding must be enforced server-side for every read and output serialization, not only in the prompt, UI or tool description. The separate per-binding control approval, domain allowlist and `devices:control` scope must be re-checked for every state-changing call. Unbinding revokes read access immediately; revoking the control approval revokes control immediately without necessarily removing read access. If classification is ambiguous, fail closed and omit the entity.

## 8. Threat model and required controls

| Threat | Required mitigation |
| --- | --- |
| Stolen MCP credential | High entropy, hash at rest, least privilege, expiry/revocation, HTTPS, last-used visibility |
| Prompt injection in event/list/device text | Treat returned content as untrusted data; never interpret text as code, commands or authorization |
| AI requests arbitrary HA control | No generic HA proxy; separate opt-in control scope/config; fixed purpose-built methods only; per-entity approval |
| Cross-client privilege escalation | Scope check on every invocation; never trust client-supplied identity |
| Entity/calendar/list ID guessing | Resolve IDs server-side against Family Hub allowlists and ownership |
| CSRF / browser-origin abuse | Bearer auth, strict Origin/Host handling, no permissive CORS, no cookie-based MCP auth |
| Reverse-proxy spoofing | Reuse trusted-proxy IP boundary; ignore forwarded identity from untrusted peers |
| Resource exhaustion | Per-token/global limits, bounded body/results, timeouts, concurrency caps |
| Sensitive data leakage | Narrow output schemas, redacted logs, generic errors, no raw HA payloads |
| Unsafe dashboard reconfiguration | Layout-only proposals; entity bindings and actions remain admin-UI-only; human-reviewed pending proposal and one-time approval |
| Sensitive entity/data exposure | Deny-by-default entity-ID allowlist, typed value projection, no raw states/attributes/history, per-request authorization and immediate revocation |
| Dependency/supply-chain risk | Official SDK, exact version pin, license review, lockfile, audit and protocol tests |

## 9. Implementation phases and acceptance gates

### Phase 0 — design and threat model
- Completed: threat model, scopes, transport boundaries, data minimization, hard-deny categories and approval policy are documented.

### Phase 1 — secure MCP foundation and read tools
- Implemented: official SDK pinned to exact versions, stateless Streamable HTTP on the existing listener, opt-in feature flag, dedicated per-client credentials, admin lifecycle UI, read-only tools, per-token rate limiting, Origin/TLS/trusted-proxy checks and metadata-only audit.
- Tests cover credential lifecycle, scope isolation, transport security, read projections and restore behavior.

### Phase 2 — scoped list and calendar writes
- Implemented: add one shopping item, add one family note, create a family-wide calendar event and update a referenced event in the upcoming 14-day window.
- List text is never read back through MCP; destructive list operations and calendar deletion are not exposed. No bulk operations are available.

### Phase 3 — dashboard organization
- Implemented: opaque references, layout-only proposals for existing group names/styles, binding labels/sizes, group/widget visibility and complete group/widget ordering, with 15-minute expiry, Admin review, single-use apply and live dashboard broadcast.
- Deliberate current limits: no new bindings, entity rebinding, widget actions, data-source changes, page creation/deletion or page-order mutation. Hiding is reversible and affects rendering only.

### Phase 4 — opt-in device control
- Implemented: purpose-built light, switch, climate, vacuum and media-player tools, requiring the client scope, deployment domain allowlist and per-binding Admin approval.
- Climate requires an Admin-set baseline; default offset is ±3 °C and the server-enforced hard ceiling is ±4 °C. Media exposes playback state/actions only; no volume, content selection or metadata.
- Hard-denied access, security, camera, irrigation, valve, pump, presence and other sensitive categories remain excluded regardless of config.

### Remaining release gates
- Complete CI and E2E validation on the consolidated PR.
- Independent security review and compatibility testing with the intended MCP clients.
- Merge the add-on configuration in the separate `family-hub-addon` repository; a GitHub PR cannot span repositories.

### Release acceptance criteria
- Existing backend, web, security and E2E tests remain green.
- New tests cover each tool's schema, scope, authorization, bounds, ownership checks and failure modes.
- MCP is disabled by default and adds no listener/port.
- No raw HA token, unrestricted HA service or camera access is reachable through MCP.
- MCP cannot add/rebind entities or alter widget actions; dashboard changes are layout-only.
- Read and control permissions are independent; control is disabled by default and requires both deployment config and a per-token scope.
- Climate changes are clamped to the administrator-defined comfort band and never exceed ±4 °C from the configured baseline.
- Sensitive domains/data classes are hard-denied; entity data uses a server-side allowlist and normalized projection, with no raw attributes or history. Every control binding has a domain-matched, explicit safety class; generic relays default to unclassified, and old approvals are revoked on migration.
- Credential hashes are never exposed; revocation takes effect immediately.
- Remote access requires HTTPS and respects trusted-proxy boundaries.
- Audit logs contain no household free text or secrets.
- Dashboard mutations cannot be applied without valid Family Hub UI approval.
- Documentation explains exposure, authentication, scopes, revocation, backups and client setup.

## 10. Questions for reviewer

1. Is Streamable HTTP with stateless request handling the right first transport for intended MCP clients?
2. Is dedicated bearer authentication acceptable for the first client, or is OAuth 2.1 required in v1?
3. Should credential hashes survive Family Hub backup/restore, or should restore revoke all MCP credentials?
4. Is the human approval flow for dashboard changes sufficiently clear and secure?
5. Are list/calendar write scopes appropriate, or should all writes require Family Hub UI approval initially?
6. Are there additional privacy constraints on calendar, To-do and home overview data?
7. Should MCP be opt-in only for standalone Docker and add-on installs, with an explicit HTTPS warning and setup check?

---

**Reviewer guidance:** This PR is a design document only. Device control is proposed as opt-in, tightly scoped functionality—not as authorization for a generic Home Assistant proxy. Implementation should begin only after the open questions and security boundaries are reviewed.
