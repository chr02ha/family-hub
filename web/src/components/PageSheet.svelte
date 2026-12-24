<script lang="ts">
  // Edit mode: create a page (id null) or rename / re-icon one; a page the family created can also be deleted.
  // COMPLIANCE: the name is a short tab title typed by the family (settings only, see lib/pages.svelte.ts).
  import { dialog } from '../lib/dialog';
  import { untrack } from 'svelte';
  import { t } from '../lib/i18n.svelte';
  import { portal } from '../lib/portal';
  import { NAME_MAX, PAGE_ICONS, createPage, deletePage, isCustom, pageIconKey, updatePage } from '../lib/pages.svelte';
  import { app } from '../lib/store.svelte';
  import { WIDGETS } from '../widgets/registry';

  let { id, onclose, oncreated }: { id: string | null; onclose: () => void; oncreated?: (id: string) => void } = $props();

  const builtin = $derived(id ? WIDGETS.find((w) => w.id === id) : undefined);
  const stored = untrack(() => (id ? app.settings.page_info.find((p) => p.id === id) : undefined));
  let name = $state(stored?.name ?? '');
  let icon = $state(untrack(() => (id ? pageIconKey(id) : 'heart')));
  let busy = $state(false);
  let error = $state('');
  let armed = $state(false);

  // A built-in page may keep its normal name (empty field); a new or custom page needs one.
  const needsName = $derived(!builtin);
  const valid = $derived([...name.trim()].length <= NAME_MAX && (!needsName || name.trim().length > 0));

  async function submit(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    if (!valid) {
      error = t('pages.nameNeeded', { n: NAME_MAX });
      return;
    }
    busy = true;
    if (id === null) {
      const created = await createPage(name, icon);
      busy = false;
      if (created) {
        onclose();
        oncreated?.(created);
      }
      return;
    }
    // A built-in page with its default icon keeps no icon entry.
    const iconOut = builtin && icon === pageIconKey(id) && !stored?.icon ? null : icon;
    const ok = await updatePage(id, name.trim() || null, iconOut);
    busy = false;
    if (ok) onclose();
  }

  async function reset(): Promise<void> {
    if (!id) return;
    busy = true;
    const ok = await updatePage(id, null, null);
    busy = false;
    if (ok) onclose();
  }

  async function remove(): Promise<void> {
    if (!id) return;
    if (!armed) {
      armed = true;
      setTimeout(() => (armed = false), 4000);
      return;
    }
    busy = true;
    const ok = await deletePage(id);
    busy = false;
    if (ok) onclose();
  }
</script>

<div use:portal>
  <div class="scrim" role="presentation" onclick={onclose}></div>
  <div class="sheet" role="dialog" aria-modal="true" use:dialog={onclose} aria-labelledby="page-title">
    <button type="button" class="fh-btn close" onclick={onclose} aria-label={t('admin.close')}>✕</button>
    <h2 id="page-title">{id === null ? t('pages.new') : t('pages.editTitle')}</h2>
    <form onsubmit={submit}>
      <label class="fh-label" for="page-name">{t('pages.name')}</label>
      <input id="page-name" class="fh-input" type="text" maxlength={NAME_MAX} autocomplete="off" bind:value={name}
        placeholder={builtin ? t(builtin.titleKey) : t('pages.namePlaceholder')} oninput={() => (error = '')} />
      {#if builtin}<p class="fh-note">{t('pages.defaultName', { name: t(builtin.titleKey) })}</p>{/if}
      {#if error}<p class="fh-err" role="alert">{error}</p>{/if}

      <p class="fh-label">{t('pages.icon')}</p>
      <div class="icons" role="group" aria-label={t('pages.icon')}>
        {#each Object.entries(PAGE_ICONS) as [key, path] (key)}
          <button type="button" class="ic" class:on={icon === key} aria-pressed={icon === key} aria-label={t(`pages.icons.${key}`)}
            title={t(`pages.icons.${key}`)} onclick={() => (icon = key)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={path} fill="currentColor" /></svg>
          </button>
        {/each}
      </div>

      <div class="actions">
        {#if id && isCustom(id)}
          <button type="button" class="fh-btn danger" class:armed onclick={remove} disabled={busy}>{armed ? t('pages.deleteSure') : t('pages.delete')}</button>
        {:else if builtin && stored}
          <button type="button" class="fh-btn" onclick={reset} disabled={busy}>{t('pages.reset')}</button>
        {/if}
        <span class="grow"></span>
        <button type="submit" class="fh-btn primary" disabled={busy}>{id === null ? t('pages.create') : t('pages.save')}</button>
      </div>
    </form>
  </div>
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    background: var(--scrim);
  }
  /* Centered with inset + margin auto (never a fractional translate). */
  .sheet {
    position: fixed;
    inset: 0;
    margin: auto;
    width: 46rem;
    max-width: calc(100vw - 2rem);
    height: fit-content;
    max-height: calc(100vh - 4rem);
    overflow-y: auto;
    padding: 2.4rem 2.6rem;
    border-radius: var(--r-lg);
    background: var(--paper);
    color: var(--ink);
    box-shadow: var(--shadow);
  }
  h2 {
    margin: 0 4rem 1.2rem 0;
    font-family: var(--font-serif);
    font-style: italic;
    font-weight: 400;
    font-size: var(--fs-xl); /* one sheet-title size everywhere */
    line-height: 1.1;
  }
  .close {
    position: absolute;
    top: 1rem;
    right: 1rem;
    border: 0;
  }
  form {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }
  .icons {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(4.4rem, 1fr));
    gap: 0.5rem;
  }
  .ic {
    height: var(--tap-md);
    display: grid;
    place-items: center;
    border: 0.12rem solid var(--rule);
    border-radius: var(--r-sm);
    background: var(--paper);
    color: var(--ink);
  }
  .ic svg {
    width: 2rem;
    height: 2rem;
  }
  .ic.on {
    border-color: var(--ink);
    background: var(--ink);
    color: var(--paper);
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    margin-top: 1rem;
  }
  .grow {
    flex: 1;
  }
</style>
