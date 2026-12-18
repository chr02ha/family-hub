// Widget registry. A widget = id + allowed sizes + component + the Admin tab that configures it + a small config
// schema. Pages list their blocks.
import type { Component } from 'svelte';
import AgendaBoard from '../components/AgendaBoard.svelte';
import FamilyBoard from '../components/FamilyBoard.svelte';
import NotesBoard from '../components/NotesBoard.svelte';
import { ag, type AgendaEvent, type Countdown } from '../lib/agenda.svelte';
import Home from '../components/Home.svelte';
import AdventBoard from '../components/AdventBoard.svelte';
import { dash } from '../lib/dashboard.svelte';
import { fam, type BoardMember } from '../lib/family.svelte';
import { app } from '../lib/store.svelte';
import { HOME_EXTRA, extraOn } from '../lib/home.svelte';

export type ParentWant = { kind: 'approvals' } | { kind: 'redeem'; member: BoardMember };

/** Every widget receives the same callbacks and uses what it needs. */
export interface WidgetProps {
  ondim: (entityId: string) => void;
  onadmin: () => void;
  onparent: (w: ParentWant) => void;
  /** Open an event; `null` = create one (asks for edit mode first). */
  onevent: (e: AgendaEvent | null) => void;
  /** Edit a countdown (edit mode); `null` = create one (asks for edit mode first). */
  oncountdown: (c: Countdown | null) => void;
}

export interface ConfigField {
  key: string;
  type: 'boolean' | 'number' | 'enum';
  options?: readonly string[];
  default: unknown;
}

export interface WidgetDef {
  id: string;
  titleKey: string;
  icon: string;
  sizes: ReadonlyArray<'full' | 'half'>;
  component: Component<WidgetProps>;
  adminTab: string | null;
  /** Shown in the switcher only when it has something to show (or nothing else does). */
  hasContent: () => boolean;
  /** Blocks of this page shown by default: the ones with something to show (ids from server/layout.ts PAGE_BLOCKS,
   *  `plan:<id>`, `group:<id>`). */
  blocks: () => string[];
  /** Every block this page has, with content or not (every widget can be added to any page): the
   *  "+" sheet lists these; an empty one placed by hand shows a hint. */
  all: () => string[];
  configSchema: readonly ConfigField[];
}

export const WIDGETS: readonly WidgetDef[] = [
  {
    id: 'family',
    titleKey: 'widget.family',
    icon: '⭐',
    sizes: ['full'],
    component: FamilyBoard as unknown as Component<WidgetProps>,
    adminTab: 'family',
    hasContent: () => (fam.board?.members.length ?? 0) > 0,
    blocks: () => ['family.members', ...(fam.board?.chores.some((c) => c.assign_mode === 'any_of') ? ['family.shared'] : [])],
    all: () => ['family.members', 'family.shared'],
    configSchema: [],
  },
  {
    id: 'agenda',
    titleKey: 'widget.agenda',
    icon: '📅',
    sizes: ['full'],
    component: AgendaBoard as unknown as Component<WidgetProps>,
    adminTab: 'agenda',
    // Always offered: events can now be added from the dashboard itself.
    hasContent: () => ag.agenda !== null,
    // The countdown block also shows in edit mode: it holds the "add" buttons.
    blocks: () => ['agenda.next', ...((ag.agenda?.countdowns.length ?? 0) > 0 || app.editing ? ['agenda.countdowns'] : []), 'agenda.columns'],
    all: () => ['agenda.next', 'agenda.countdowns', 'agenda.columns'],
    configSchema: [],
  },
  {
    id: 'notes',
    titleKey: 'widget.notes',
    icon: '🛒',
    sizes: ['full'],
    component: NotesBoard as unknown as Component<WidgetProps>,
    adminTab: 'agenda',
    hasContent: () => true, // the shopping list is filled from the dashboard
    blocks: () => ['notes.shopping', 'notes.postits'],
    all: () => ['notes.shopping', 'notes.postits'],
    configSchema: [],
  },
  {
    id: 'home',
    titleKey: 'widget.home',
    icon: '💡',
    sizes: ['full'],
    component: Home as unknown as Component<WidgetProps>,
    adminTab: 'devices',
    // Devices, floor plans and sensor charts on one page.
    hasContent: () => dash.groups.length > 0 || dash.plans.length > 0 || HOME_EXTRA.some(extraOn),
    blocks: homeBlocks,
    all: () => [...dash.groups.map((g) => `group:${g.id}`), ...dash.plans.map((p) => `plan:${p.id}`), ...HOME_EXTRA],
    configSchema: [],
  },
  {
    // Advent calendar: module `advent`, off by default; the page also hides outside its season (auto).
    id: 'advent',
    titleKey: 'widget.advent',
    icon: '🎁',
    sizes: ['full'],
    component: AdventBoard as unknown as Component<WidgetProps>,
    adminTab: null,
    hasContent: () => true,
    blocks: () => ['advent.calendar'],
    all: () => ['advent.calendar', 'advent.today'],
    configSchema: [],
  },
];

// Device widgets and floor plans, one block each.
function homeBlocks(): string[] {
  return [...dash.groups.map((g) => `group:${g.id}`), ...dash.plans.map((p) => `plan:${p.id}`), ...HOME_EXTRA.filter(extraOn)];
}

