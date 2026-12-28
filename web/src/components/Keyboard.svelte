<script lang="ts">
  // On-screen keyboard for the wall: Romanian layout with its diacritics, symbols and numeric pads.
  // Opens on focus of any text field, keeps the field focused (keys never take focus) and sets
  // inputmode="none" so Chromium never shows its own keyboard.
  // SECURITY: keys only write into the focused field of this page; nothing is stored or logged.
  import { onDestroy, onMount } from 'svelte';
  import { backspace, kb, typeInto, wantsKeyboard } from '../lib/keyboard.svelte';
  import { t } from '../lib/i18n.svelte';

  const LETTERS = [
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p', 'ă'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'ș', 'ț'],
    ['z', 'x', 'c', 'v', 'b', 'n', 'm', 'â', 'î', '-'],
  ];
  const SYMBOLS = [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['@', '#', '€', '&', '(', ')', '/', ':', ';', '"'],
    ['%', '+', '=', '*', '\'', '?', '!', '_', '.'],
  ];
  const DIGITS = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['.', '0', '-']];

  let shift = $state(false);
  let symbols = $state(false);
  // A new-line key only for fields that keep line breaks (the post-it text).
  const multiline = $derived(!!kb.target?.hasAttribute('data-multiline'));

  function focusIn(e: FocusEvent): void {
    const el = e.target;
    if (!wantsKeyboard(el)) return;
    el.setAttribute('inputmode', 'none');
    kb.numeric = el instanceof HTMLInputElement && (el.type === 'number' || el.dataset.kb === 'numeric');
    kb.target = el;
    symbols = false;
    shift = el.value.length === 0 && !kb.numeric; // capital first letter, like a phone keyboard
    document.documentElement.classList.add('kb-open');
    requestAnimationFrame(() => el.scrollIntoView({ block: 'nearest' }));
  }
  function focusOut(): void {
    // Keys prevent focus loss, so a real blur means the user tapped elsewhere.
    setTimeout(() => {
      if (!wantsKeyboard(document.activeElement)) close();
    }, 0);
  }
  function close(): void {
    kb.target?.blur();
    kb.target = null;
    document.documentElement.classList.remove('kb-open');
  }
  onMount(() => {
    document.addEventListener('focusin', focusIn);
    document.addEventListener('focusout', focusOut);
  });
  onDestroy(() => {
    document.removeEventListener('focusin', focusIn);
    document.removeEventListener('focusout', focusOut);
    document.documentElement.classList.remove('kb-open');
  });

  function key(k: string): void {
    if (!kb.target) return;
    typeInto(kb.target, shift ? k.toLocaleUpperCase('ro') : k);
    shift = false;
  }
  const keep = (e: PointerEvent): void => e.preventDefault(); // keep focus (and the caret) in the field
</script>

{#if kb.target}
  <div class="kb" class:numeric={kb.numeric} role="group" aria-label={t('kb.label')}>
    {#if kb.numeric}
      {#each DIGITS as row}
        <div class="row">{#each row as k}<button type="button" onpointerdown={keep} onclick={() => key(k)}>{k}</button>{/each}</div>
      {/each}
      <div class="row">
        <button type="button" class="wide" onpointerdown={keep} onclick={() => kb.target && backspace(kb.target)} aria-label={t('kb.backspace')}>⌫</button>
        <button type="button" class="wide done" onpointerdown={keep} onclick={close}>{t('kb.done')}</button>
      </div>
    {:else}
      {#each symbols ? SYMBOLS : LETTERS as row, i}
        <div class="row">
          {#if i === 2 && !symbols}<button type="button" class="mod" class:on={shift} aria-pressed={shift} onpointerdown={keep} onclick={() => (shift = !shift)} aria-label={t('kb.shift')}>⇧</button>{/if}
          {#each row as k}<button type="button" onpointerdown={keep} onclick={() => key(k)}>{shift ? k.toLocaleUpperCase('ro') : k}</button>{/each}
          {#if i === 2}<button type="button" class="mod" onpointerdown={keep} onclick={() => kb.target && backspace(kb.target)} aria-label={t('kb.backspace')}>⌫</button>{/if}
        </div>
      {/each}
      <div class="row">
        <button type="button" class="mod" onpointerdown={keep} onclick={() => (symbols = !symbols)}>{symbols ? 'abc' : '?123'}</button>
        <button type="button" onpointerdown={keep} onclick={() => key(',')}>,</button>
        <button type="button" class="space" onpointerdown={keep} onclick={() => key(' ')} aria-label={t('kb.space')}></button>
        <button type="button" onpointerdown={keep} onclick={() => key('.')}>.</button>
        {#if multiline}
          <button type="button" class="mod" onpointerdown={keep} onclick={() => key('\n')} aria-label={t('kb.newline')} title={t('kb.newline')}>⏎</button>
        {/if}
        <button type="button" class="mod done" onpointerdown={keep} onclick={close}>{t('kb.done')}</button>
      </div>
    {/if}
  </div>
{/if}

<style>
  .kb {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: var(--z-keyboard);
    height: var(--kb-h);
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    padding: 0.9rem 1.2rem 1.2rem;
    background: var(--card);
    box-shadow: var(--shadow);
  }
  .kb.numeric {
    left: auto;
    width: 36rem;
  }
  .row {
    flex: 1;
    display: flex;
    justify-content: center;
    gap: 0.6rem;
  }
  button {
    flex: 1;
    max-width: 9rem;
    min-height: var(--tap);
    border: 0;
    border-radius: var(--r-sm);
    background: var(--paper);
    color: var(--ink);
    font-size: var(--fs-lg);
    font-weight: 600;
  }
  .numeric button {
    max-width: none;
  }
  .mod {
    max-width: 12rem;
    font-size: var(--fs-md);
    background: var(--rule);
  }
  .mod.on {
    background: var(--ink);
    color: var(--paper);
  }
  .space {
    flex: 5;
    max-width: none;
  }
  .wide {
    flex: 1.5;
  }
  .done {
    background: var(--ink);
    color: var(--paper);
    font-size: var(--fs-md);
    font-weight: 800;
  }
  button:active {
    transform: translateY(0.1rem);
    filter: brightness(0.92);
  }
</style>
