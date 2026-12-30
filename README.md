# Family Hub

A family dashboard for a wall-mounted touchscreen, backed by [Home Assistant](https://www.home-assistant.io/).
Designed for a 14" 1920x1200 screen in Chromium kiosk mode (for example on a Raspberry Pi 5), with a responsive layout
for phones through Home Assistant Ingress. UI in English and Romanian.

- **Family:** chores by part of day, points, streaks, rewards, parent approval with a PIN.
- **Agenda:** Home Assistant calendars per family member, "next up", countdowns.
- **Notes:** shopping list and post-its, both Home Assistant To-do lists.
- **Home:** device widgets (lights, switches, scenes, thermostats, media players, robot vacuums, cameras, sensors and
  charts), floor plans imported from picture-elements cards, energy and car widgets, alert rules.
- **Photo frame:** after some idle minutes, photos from a folder with clock, weather and pinned notes; also as a widget.
- **Cameras (NVR):** 1 to 8 cameras on screen, opened from the wall or by a doorbell button.
- **Layout:** every block moves and resizes on a free grid; custom pages; widgets can be added to any page.
- On-screen keyboard with Romanian diacritics, four palettes, advent calendar.

The browser never talks to Home Assistant: a small Node backend holds the only connection and token, exposes a fixed
allowlist of services and only for the entities you put on the screen. See [ARCHITECTURE.md](ARCHITECTURE.md).

## Install

### As a Home Assistant app (Supervisor)

Add the app repository [`chr02ha/family-hub-addon`](https://github.com/chr02ha/family-hub-addon) in Settings → Apps → App store →
⋮ → Repositories, then install **Family Hub**. The app builds this application from the matching `vMAJOR.MINOR.PATCH` release tag. See [the release and update process](docs/release-process.md) for maintainers.

### Standalone Docker

```bash
cp .env.example .env        # set HA_URL and a long-lived access token (HA_TOKEN)
docker compose up -d --build
```

### Pairing screens

A browser that opens the direct port sees only a QR code and a short code until a parent approves it: scan the QR with
a phone and enter the parent PIN, or type the code in Home Assistant under Settings → System → Screens (create the PIN
there first). Screens stay paired until removed from that list. Wrong PINs lock the address for 15 minutes after 10
tries, each lock twice as long (app options `pin_*`); HTTPS for the direct port is optional (`ssl`, or `SSL_CERT` +
`SSL_KEY` standalone). After updating from a version without pairing, every
existing wall screen or direct-access phone has to be paired once. Home Assistant Ingress needs no pairing.

Standalone: open `http://<host>:8099`. Without Ingress the first admin PIN cannot be created from the wall by design; run once with
`TRUST_INGRESS=true` and `INGRESS_PEER=<the IP of the machine you set it up from>` to create it, then remove both.

Settings with a large impact (backup and restore, paired screens, AI / MCP, modules, Home Assistant integrations,
cameras, floor plan import, alert rules, adding or removing family members) can only be changed from Home Assistant; a
screen with the PIN keeps the everyday ones. Without Ingress, set `SCREEN_ADMIN=true` to allow them from a screen with
the PIN too.

## Requirements

- A recent Home Assistant (developed against 2026.12): WebSocket API, `weather.get_forecasts`, To-do lists, Local Calendar.
- Node.js 26 LTS and npm 12.2.3 when run outside Docker (`node:sqlite`, TypeScript type stripping). See the [maintenance and security policy](docs/maintenance-security.md).
- Optional: an MQTT broker (Mosquitto) for the Home Assistant discovery sensors (points, chores left, approvals).

## Development

See [ARCHITECTURE.md](ARCHITECTURE.md#developing): a fake Home Assistant in `dev/` lets you run everything, including
the end-to-end tests, without a real installation. The four reusable responsive UI profiles and their limits are
documented in [docs/ui-testing.md](docs/ui-testing.md).

Contributor and operations runbooks are in [docs/contributing.md](docs/contributing.md) and
[docs/operations.md](docs/operations.md). The component rules are in [docs/ui-components.md](docs/ui-components.md).
Maintainer release steps are in [docs/release-process.md](docs/release-process.md); future coding sessions should start at [AGENTS.md](AGENTS.md).

## Translations

Family Hub speaks English and Romanian. To add a language, copy `translations/en.json` and translate it: see [translations/README.md](translations/README.md).

## Privacy

Family Hub stores first names or nicknames, chores and points, post-it looks, floor plans and settings in its own
SQLite database (`/data`, included in Home Assistant backups). Calendar events and notes stay in Home Assistant.
Photos are read from a folder you choose and never copied into `/data`.

## Licence

[MIT](LICENSE). Icons from [Material Design Icons](https://pictogrammers.com/library/mdi/) (Apache-2.0); fonts Figtree,
Barlow Condensed, Instrument Serif and Caveat (SIL Open Font License), bundled through `@fontsource`.
