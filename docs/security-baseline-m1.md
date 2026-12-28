# Production security baseline — Milestones 1–2

Audit date: 2026-12-28  
Reviewed application ref: `main` at `6ca929109c41a04608e37c56c009e279647efc85`  
Scope: static source/configuration review only. This is not a penetration test, runtime AppArmor trace, or certification.

## Summary

Family Hub already has substantial application-layer controls: separate Ingress/direct actors, PIN-backed direct-screen administration, a full-admin boundary for high-impact settings, host validation intended to mitigate DNS rebinding, trusted-proxy checks based on the TCP peer, bounded JSON requests, security response headers, an HA service allowlist, and a separate MCP credential/scope model.

The remaining work is concentrated at the deployment boundary. The add-on currently runs as root, has no AppArmor profile, receives the Supervisor token when Home Assistant API access is enabled, requests MQTT service access, and mounts media and SSL paths. Minimum filesystem and network permissions must be measured before AppArmor enforcement.

## Findings

| ID | Severity | Observation | Action |
| --- | --- | --- | --- |
| FH-SEC-01 | High | Add-on runtime runs as root because `/data` is Supervisor-owned. | Test a dedicated UID/GID and ownership strategy on HAOS ARM64 and AMD64 before changing runtime identity. |
| FH-SEC-02 | High | No AppArmor profile exists in the add-on at the reviewed ref. | Derive a least-privilege profile from runtime access traces; enforce only after full HAOS regression tests. |
| FH-SEC-03 | High | `homeassistant_api: true` injects the Supervisor token. Application allowlists do not constrain what a compromised process could do with that token. | Inventory every HA command/service call; preserve server-side checks and document this residual trust boundary. |
| FH-SEC-04 | Medium | Direct HTTP kiosk port is published by default; HTTPS is optional. | Verify host validation, PIN lockout, CSRF, session expiry and HA-admin-only operations. Document trusted-LAN-only use. |
| FH-SEC-05 | Medium | MQTT service access is requested and credentials are obtained from Supervisor. | Verify optional/unavailable broker behavior and ensure credentials never enter logs. |
| FH-SEC-06 | Medium | Media and SSL mounts are read-only. | Preserve read-only access in AppArmor and verify photo/TLS paths. |
| FH-SEC-07 | Low | App and add-on have separate release pipelines. | Keep their checks independent and link each add-on release to an immutable app source tag/commit. |
| FH-SEC-08 | High | `POST /api/valve` can open any parent-bound valve from the direct kiosk path without an Admin/PIN check. The timer is process-local; `HomeService.stop()` clears pending close timers and explicitly leaves the valve in its current state. A restart while open can therefore cancel the automatic close. | Treat valve opening as a safety-sensitive operation: require an Admin session or explicit parent approval, and make the close deadline durable or close valves safely on shutdown/restart. Preserve an unauthenticated/low-friction close action if appropriate. |
| FH-SEC-09 | Medium | The direct wall control model intentionally allows control of parent-bound devices without a PIN. Generic `switch` entities may represent relays for safety-sensitive equipment. | Define which device classes are safe for wall control; add explicit deny rules or a parent-approved safety classification for sensitive bindings. MCP's safety policy does not automatically protect the separate wall-control API. |

## Existing controls observed

- Ingress identity uses the raw TCP peer, not a client-controlled ingress header.
- Direct-screen administrative actions require a parent PIN; high-impact settings have a separate full-admin check.
- Host validation addresses DNS rebinding; forwarded headers are trusted only from configured proxies.
- Mutating browser requests require a custom header; permissive CORS is not enabled.
- JSON request bodies are size-limited; security headers include CSP, no-sniff and no-referrer.
- HA service calls are intended to pass through a domain/service allowlist. The separate valve, TTS, speaker-group and room-cleaning routes use their own fixed handlers and must be audited individually.
- MCP is opt-in, uses per-client bearer credentials and scopes, and is not designed as a generic HA API proxy. Its deny rules do not govern direct wall routes.

These are source-level observations, not proof every route is correctly guarded. Route-by-route tests remain required.

## Sprint 1 gates

- [ ] Inventory every HA WebSocket command, REST request and service call; record caller, authorization boundary and validation.
- [ ] Inventory reads/writes to `/data`, `/media`, `/ssl`, `/tmp` and other filesystem paths.
- [ ] Test admin routes as direct unpaired screen, paired screen, PIN admin and HA Ingress admin.
- [ ] Add explicit authorization and restart-safety tests for valve opening/closing.
- [ ] Define wall-control allow/deny policy for generic switches and other safety-sensitive entities.
- [ ] Test MCP disabled-by-default, invalid/expired/revoked credentials, scope denial, Origin, HTTPS and rate limits.
- [ ] Test MQTT absent, unavailable, invalid credentials and reconnect behavior.
- [ ] Add regression tests for any missing authorization boundary found.

## Sprint 2 gates

- [ ] Capture runtime file/network access on HAOS ARM64 and AMD64 with photo frame and TLS enabled/disabled.
- [ ] Derive an AppArmor allowlist from observed accesses; deny unneeded files and capabilities.
- [ ] Test Ingress, direct kiosk, HA WebSocket, Supervisor MQTT, SQLite/WAL, backups, restore, media/cache and TLS.
- [ ] Verify no writes to media or SSL mounts and no unexplained AppArmor denials.
- [ ] Enable enforced AppArmor only after the complete regression pass on both architectures.
- [ ] Test non-root runtime separately, including upgrade of existing root-owned `/data`; do not combine this with the first AppArmor change.

## Limitations

This baseline does not claim a completed penetration test, Home Assistant security approval, or validated AppArmor policy. It does not change runtime identity, Supervisor permissions, published ports, or production behavior. Those changes require runtime evidence and regression tests.
