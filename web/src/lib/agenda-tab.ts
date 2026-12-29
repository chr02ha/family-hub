import { t } from './i18n.svelte';
import { moduleOn } from './store.svelte';

/** The label of the Admin tab that holds the calendars: "Family" while the family module is on, else "Agenda". */
export const agendaTabLabel = (): string => t(moduleOn('family') ? 'admin.tabFamily' : 'admin.tabAgenda');
