# MCP gateway proposal

Status: **design proposal — not implemented**

This document proposes a secure Model Context Protocol (MCP) interface for Family Hub. Compatible AI clients should be able to read and manage selected family information and organize the Family Hub dashboard without receiving direct Home Assistant access.

## 1. Goals and non-goals

### Goals
- Make Family Hub the only application boundary between AI clients and Home Assistant.
- Reuse Family Hub domain services, validation, entity bindings, calendar-link restrictions and layout validation.
- Offer narrowly scoped tools for family agenda, linked calendars, To-do lists, dashboard structure/pages/widgets/groups, and read-only home status/diagnostics.
- Give every AI client its own revocable credential and least-privilege scopes.
- Make remote MCP safe to expose through an explicitly configured HTTPS endpoint.
- Audit security-relevant operations without logging household text, credentials or sensitive payloads.
- Keep existing browser, kiosk, Ingress and PIN security behavior unchanged.

### Non-goals for the first release
- No generic Home Assistant WebSocket/REST proxy.
- No `call_service`, `fire_event`, arbitrary script/template execution, HA configuration editing or raw HA API access.
- No direct camera stream/snapshot access.
- No lock, alarm, garage, valve, door, security-system or other physical device control.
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
- Do not create a broad `admin` or `ha:all` scope. No device-control scope in v1.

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
- `dashboard:read` returns structure and safe widget metadata. Entity state projections are available only through the separately scoped, filtered dashboard/home read tools and only for the default-allowed categories below; never return raw attributes, history, entity registry/device registry data or diagnostic payloads.
- `home:read` returns only a purpose-built, coarse Family Hub summary. It is not a way to enumerate entities or retrieve raw HA state.

### Explicitly prohibited for MCP dashboard discovery, binding and output

Never expose or allow MCP to add/rebind these domains or data classes, even if they are currently available in Family Hub:

- **Physical access and security:** `lock`, `alarm_control_panel`, garage/door `cover`, gates, access-control systems, security panels, sirens and any entity whose operation can grant entry, disable protection or create a safety hazard.
- **Cameras and surveillance:** `camera`, NVR streams/snapshots, doorbells, microphones, person detection, face recognition, recordings, camera URLs and image paths.
- **Actuators and hazardous equipment:** `valve`, irrigation/water shutoff, `button`, `script`, `automation`, `scene` execution, `input_button`, `remote`, `siren`, garage motors, pumps and any arbitrary service/event execution. No device-control action is available through MCP.
- **Presence and personal tracking:** `person`, `device_tracker`, geolocation, occupancy inferred from individual devices, arrival/departure history and individual movement patterns.
- **Private communications and household content:** TTS messages, voice-assistant transcripts, media content/URLs, notification payloads, calendar descriptions/locations/attendees, To-do/note free text, family member identifiers beyond the minimum needed for the requested family feature, and raw event/list payloads.
- **Home layout and occupancy clues:** floorplan images, floorplan room names/coordinates, room-level temperature/humidity mappings, alarm/alert messages, and any widget content that reveals who is home or which room is occupied.
- **Sensitive diagnostics and internals:** raw HA attributes, entity/device/area registry records, integration diagnostics, logs, recorder/history, statistics series, tokens, credentials, internal IDs and configuration.

### Allowed presentation data and default read permissions

- The only entity-related information MCP may receive is an **opaque reference** to an administrator-approved binding, its administrator-authored display label, broad widget category, and the narrowly permitted current state projection below. Do not return raw HA entity IDs, device IDs, area IDs or registry metadata.
- Read access is allowed by default for `light`, `switch`, `climate`, `vacuum`, and `media_player`, plus sensors classified strictly as temperature or humidity with supported units. This is read-only and does not grant any state-changing operation.
- For temperature/humidity sensors, expose only the current normalized value and unit. No history, trends, raw attributes or arbitrary state strings.
- For device categories, expose only the minimum state required to display the approved widget (for example on/off, HVAC mode/setpoint, vacuum status or media playback state). No media content, URLs, titles, artwork, queue, or metadata.
- All other domains and sensor classes remain denied by default. A server-side configuration allowlist, proposed as `MCP_DASHBOARD_ALLOWED_DOMAINS` with explicit sensor `device_class`/unit rules, may further restrict these defaults but must never override the hard-deny policy. Unknown, missing or unsupported classifications fail closed.
- Do not expose entity history, trends, statistics or recorder data.
- **Device control is separate and disabled by default.** A future `MCP_DEVICE_CONTROL_ALLOWED_DOMAINS` setting and separate per-token control scopes may enable only purpose-built actions for explicitly approved entity bindings, after a separate security review. Read permission never implies control permission. Never provide generic HA service calls. Hard-denied entities remain uncontrollable regardless of configuration.

The allowlist must be enforced server-side for every tool invocation and output serialization, not only in the prompt, UI or tool description. Re-check current administrator approval and binding on every request. Revocation or unbinding must take effect immediately. If classification is ambiguous, fail closed and omit the entity.

## 8. Threat model and required controls

| Threat | Required mitigation |
| --- | --- |
| Stolen MCP credential | High entropy, hash at rest, least privilege, expiry/revocation, HTTPS, last-used visibility |
| Prompt injection in event/list/device text | Treat returned content as untrusted data; never interpret text as code, commands or authorization |
| AI requests arbitrary HA control | No generic HA proxy; no control tools in v1; fixed domain methods only |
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

### Phase 0 — design review (this PR)
- Review threat model, tool contract, scopes, transport and client compatibility.
- Confirm whether remote bearer authentication works for the intended clients or OAuth is a prerequisite.
- Confirm credential backup/restore policy and approval UX.
- No runtime behavior changes.

### Phase 1 — secure read-only MCP foundation
- Add pinned official SDK and isolated transport adapter.
- Add feature flag/configuration, disabled by default.
- Add credential creation/revocation and read-only scopes.
- Implement only read tools.
- Add protocol, auth, scope, rate-limit, Origin/Host, TLS/proxy and redaction tests.
- Verify no MCP request can invoke an HA service or read raw HA credentials.

### Phase 2 — lists and calendar writes
- Extract shared domain methods and test independently.
- Add scoped list/calendar write tools.
- Add idempotency/retry protections where operations could otherwise duplicate.
- Require UI approval for destructive/bulk operations.

### Phase 3 — dashboard organization
- Add read tools for layout, pages, widgets, groups and eligible entities.
- Add proposal/diff/approval/apply workflow for layout changes.
- Reuse layout, page order, group and binding validators.
- Add rollback/recovery tests using a pre-change snapshot.

### Phase 4 — diagnostics and client hardening
- Add bounded, privacy-safe diagnostics.
- Test actual supported MCP clients and their authentication behavior.
- Add operational documentation, credential rotation/revocation guidance and security audit checklist.

Device control is explicitly deferred to a separate security review. If later approved, expose only individual purpose-built operations over already-bound entities, with separate scopes and risk-specific approval—not a generic HA service caller.

### Release acceptance criteria
- Existing backend, web, security and E2E tests remain green.
- New tests cover each tool's schema, scope, authorization, bounds, ownership checks and failure modes.
- MCP is disabled by default and adds no listener/port.
- No raw HA token, unrestricted HA service, arbitrary entity control or camera access is reachable through MCP.
- MCP cannot add/rebind entities or alter widget actions; dashboard changes are layout-only.
- Only the default read categories are visible; control remains disabled unless separately configured and scoped.
- Sensitive domains/data classes are hard-denied; entity data uses a server-side allowlist and normalized projection, with no raw attributes or history.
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

**Reviewer guidance:** This PR is a design document only. Do not treat it as authorization to implement device control or a generic Home Assistant proxy. Implementation should begin only after the open questions and security boundaries are reviewed.
