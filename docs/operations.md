# Operations and recovery

This page covers routine deployment and recovery steps. The install commands also appear in the [README](../README.md);
the full environment variable list and actor/security details live in [ARCHITECTURE.md](../ARCHITECTURE.md).

## Standalone Docker

1. Create a Home Assistant long-lived access token for Family Hub and keep it private.
2. Copy `.env.example` to `.env`; set `HA_URL` and `HA_TOKEN`. `.env` is ignored by Git.
3. Start or update the service with `docker compose up -d --build`.
4. Open `http://<host>:8099` from a trusted LAN client and verify the dashboard loads.
5. Confirm the container health check is passing. It calls `/api/health` on loopback every 30 seconds.

The container exposes port 8099 and stores application data in the mounted `./data` directory. Back up that directory
before replacing the container. Avoid publishing the port to the public internet: wall controls are intentionally
available without a PIN to devices on the trusted LAN. Use firewall rules to restrict access to the household network.

For a first standalone install, the wall cannot create the first admin PIN. Follow the README's one-time setup using
`TRUST_INGRESS=true` and `INGRESS_PEER=<setup-client-IP>`, create the PIN from that client, then remove both settings
and recreate the container. Do not leave ingress trust enabled on a network-facing standalone service.

Settings with a large impact are reserved for Home Assistant Ingress. A standalone install that needs them from a screen
with the PIN sets `SCREEN_ADMIN=true` (off by default): anyone with the PIN can then change everything.

When running standalone Docker behind a LAN reverse proxy (such as nginx terminating HTTPS), list the proxy hostname in
`ALLOWED_HOSTS` and the proxy's IP address in `TRUST_PROXY` (comma-separated IP literals). Only requests arriving from a
listed proxy peer use `X-Forwarded-For` (right-to-left) for per-device PIN lockouts, pairing limits and screen
addresses, and `X-Forwarded-Proto: https` for the `Secure` flag on the screen cookie. Keep `INGRESS_PEER` distinct from
the reverse proxy IP whenever `TRUST_INGRESS` is enabled.

## Home Assistant add-on

Install and update the add-on through the repository listed in the README. The Supervisor provides the HA connection
and token. Keep `TRUST_INGRESS` enabled only in the Supervisor-fronted add-on environment, where the backend can verify
the peer address. Add-on packaging, release tags, and Supervisor options are maintained in the linked add-on
repository, not in this application repository. The tag-to-manifest sync and update detection sequence is documented in [release-process.md](release-process.md).

## Photos and MQTT

- For standalone Docker, mount the selected photo directory read-only at `/media/family-photos`, then set `PHOTOS_DIR`
  to that container path. The image files stay in the mounted folder and are not copied into the database.
- MQTT discovery is optional. Configure `MQTT_URL` and, when needed, `MQTT_USERNAME` / `MQTT_PASSWORD`; use `mqtts://`
  when the broker requires TLS. Do not include credentials in a tracked compose file.
- Keep the frame cache on a temporary path. Do not share one `FRAME_CACHE_DIR` between two backend instances.

## Backup and restore

Use Family Hub's Admin backup/restore flow from Home Assistant Ingress. The backup contains Family Hub's local
configuration and household records but excludes credentials, internal flags, and data held by Home Assistant (such as
calendar events and To-do items). Store backup files as private household data. Before a restore, export a fresh backup
of the current installation. The restore validates its content and applies it transactionally; if validation fails,
the existing database stays intact.

For standalone deployments, preserve the complete `./data` directory while the service is stopped, or use the Admin
backup flow in an ingress-enabled setup. Do not copy only the SQLite main file while the service is running because
SQLite uses WAL mode.

## Troubleshooting checklist

1. Check container logs for connection and startup errors. Tokens and PINs should not appear in logs; do not paste
   private logs into public issues without reviewing them.
2. Check `GET /api/health` from the host. A healthy response confirms the local HTTP process is running, not that HA
   is reachable.
3. Confirm `HA_URL` includes the scheme and HA port and that the token is current. For Supervisor installs, confirm
   the add-on has the expected Supervisor connection and options.
4. If the dashboard loads but HA data is unavailable, check backend-to-HA network access and HA logs. The browser
   connects only to Family Hub, so browser network tools should show app/API requests rather than direct HA calls.
5. If Admin access is refused, check whether the request is from Ingress or has an active PIN session. The initial PIN
   can only be created from a trusted Ingress request.
6. If images or charts are missing, check the selected entity's domain/features and whether it is bound to the relevant
   widget. Use `node tools/ha-probe.mjs` only against a suitable test HA when inspecting HA API shapes; this probe reads
   entity metadata and subscribes to state changes.

When reporting a problem, include app version/commit, deployment type, browser, steps to reproduce, approximate time,
and whether the health endpoint and HA connection work. Remove tokens, PINs, person names, calendar details, camera
URLs, and other household information first.
