# UI components and rules

The design system of Family Hub. Before writing a new control, use one of these. The e2e quality gate
(`web/e2e/10-quality.spec.ts`) enforces the rules.

## Design principles

The wall and the tablet are used by the whole family: **a child must be able to use every everyday screen**.

- **Simple.** One obvious action per thing; no settings or technical words on everyday screens.
- **Intuitive.** Familiar icons (play, pause, stop, home) instead of sentences; the current state is visible at once.
- **Compact.** A control takes only the room it needs, so a sheet fits without scrolling where possible. Common
  commands are icon-only round buttons in one row (with `aria-label` and `title`); a choice with more than four
  options is a `Select`, not a row or column of buttons. Compact never means under the touch sizes below.

## Tokens (`src/styles/tokens.css`, shared by every palette)

| Group | Tokens | Rule |
|---|---|---|
| Text | `--fs-xs` 16 px, `--fs-sm` 18, `--fs-md` 22, `--fs-lg` 28, `--fs-xl` 40, `--fs-2xl` 64 | No `font-size` in rem outside the scale. The exceptions are display digits (clock, big values); these may use container units, floored with `max(var(--fs-xs), …)`. Nothing under `--fs-xs` on the wall. Values read at a glance (state, time, count) use at least `--fs-sm`. |
| Targets | `--tap-sm` 45 px (edit chrome, secondary round buttons), `--tap` 58 px (every control), `--tap-md` 70 px, `--tap-lg` 77 px (main tiles, tool buttons) | Never under `--tap-sm`; at least 8 px between neighbouring targets outside edit mode. |
| Spacing | `--sp-1` 0.4rem, `--sp-2` 0.8rem, `--sp-3` 1.2rem, `--sp-4` 2rem | New code uses these. |
| Radii | `--r-sm` controls, `--r-md` cards and tiles, `--r-lg` sheets and the hero; `50%` circles | No other radius (post-its and bars keep their deliberate small corners). |
| Colour | `--wall`, `--paper`, `--card`, `--ink`, `--ink-soft`, `--hero` / `--on-hero`, `--lit` / `--on-lit`, `--accent`, `--danger`, `--ok`, `--rule`, `--scrim`, `--shadow*` | No hex in components. A device that is on is filled with `--lit` (text `--on-lit`) and says so in words; a chosen option is ink-filled; never colour alone. Text is at least 4.5:1. |
| Layers | `--z-nav` < `--z-sheet` < `--z-toast` < `--z-frame` < `--z-keyboard` | No other `z-index` above 3. |

## Primitives

| Primitive | Where | Use for |
|---|---|---|
| `.fh-btn` (`.primary`, `.danger`) | `forms.css` | Every text button in sheets and Admin |
| `.fh-seg` | `forms.css` | 2-4 exclusive choices; the chosen one is ink-filled |
| `.fh-sw` | `forms.css` | On / off |
| `.fh-srow` + `.fh-lbl` (`<small>` hint) | `forms.css` | One setting per row (Admin, widget sheet) |
| `.fh-round`, `.sort-handle` | `forms.css` | Round icon buttons; the one drag grip |
| `.block-title` | `base.css` | Widget title (serif italic) |
| Card title | `--fs-md` bold ink | Name on every tile (device, thermostat, chart, rich tile) |
| `.sr-only` | `base.css` | Text for screen readers only (page `h1`, action hints) |
| `Select` (`search` for entity lists) | component | Every dropdown (touch list, filter field for long lists) |
| `SheetFrame` | component | Every dialog: centred without a fractional translate, scrim, close, `editOnly` |
| `EmptyState` | component | Every empty block: icon, one line, optional "Add" button (turns edit mode on) |
| `ItemEdit` (`cover`, `inline`, corner) | component | Edit mode: the whole item opens its editor (`cover`) or a pencil |
| `TitleButton` → `BlockTitleSheet` | component | The widget pencil: title, settings, hide |
| `DatePicker`, `TimePicker` | component | Never native date / time inputs |
| `Keyboard` | component | The on-screen keyboard on the wall |
| `MdiIcon` / `Icon` | component | Curated icons only (`lib/mdi.ts`) |
| `use:longpress` + `openHistory` | `lib/longpress.ts`, `lib/moreinfo.svelte.ts` | Long press = history; never the only way in |

## Behaviour rules

- **Labels.** The accessible name starts with the visible text (WCAG 2.5.3). Icon-only buttons have an `aria-label`.
  Scrolling lists are focusable and named.
- **Focus.** One focus ring for every interactive role (`base.css`, ink colour; dark surfaces set `--focus`).
- **Edit mode.** At most a grip and one edit target per item. Arrange mode makes the contents `inert`.
- **Empty states.** An empty global block (no alerts, no thought) gives its room to its neighbours; it shows again
  while arranging.
- **Times.** Through `i18n.svelte.ts` only (`formatTime`, `formatHour`, `formatDateTimeShort`, `clockParts`): family
  language, hour cycle, time zone, upper-case day period.
- **Strings.** Every string goes through `t()`, in `ro.json` and `en.json` together.

## Checks

- `web/e2e/10-quality.spec.ts`: axe WCAG 2.2 AA (serious / critical fail), targets ≥ 44 px and text ≥ 16 px on every page,
  in edit mode and in Admin; screenshot baselines of the four pages (kiosk). After an intended visual change, regenerate
  the baselines with the whole suite: `npx playwright test --update-snapshots`.
- `tools/ui-perf.mjs`: the speed budget. The real numbers need the Pi (see the file).
