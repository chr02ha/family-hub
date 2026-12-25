<script lang="ts">
  // What an unpaired screen shows: a QR + code a parent approves. No family data is loaded here.
  import { onMount } from 'svelte';
  import { api } from '../lib/api';
  import { t } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';
  import QrCode from './QrCode.svelte';

  let code = $state('');
  let problem = $state(false);
  let expires = $state(0);
  let now = $state(Date.now());
  const left = $derived(Math.max(0, Math.ceil((expires - now) / 1000)));
  const link = $derived(code ? `${location.origin}${location.pathname}#pair=${code}` : '');

  onMount(() => {
    let secret = '';
    let timer: ReturnType<typeof setTimeout>;
    let gone = false;
    const step = async (): Promise<void> => {
      let wait = 2000;
      try {
        if (!secret) {
          const r = await api<{ code: string; secret: string; expires_in_s: number; language: 'ro' | 'en' }>('/pair/start', { method: 'POST', body: {} });
          app.settings.language = r.language;
          secret = r.secret;
          code = r.code;
          now = Date.now();
          expires = now + r.expires_in_s * 1000;
        } else {
          const r = await api<{ status: 'pending' | 'approved' | 'expired' }>('/pair/poll', { method: 'POST', body: { secret } });
          if (r.status === 'approved') return location.reload();
          if (r.status === 'expired') {
            secret = code = '';
            wait = 0;
          }
        }
        problem = false;
      } catch {
        problem = true;
        wait = 10_000;
      }
      if (!gone) timer = setTimeout(step, wait);
    };
    void step();
    const second = setInterval(() => (now = Date.now()), 1000);
    return () => {
      clearInterval(second);
      gone = true;
      clearTimeout(timer);
    };
  });
</script>

<main class="pairing">
  <h1>{t('pair.title')}</h1>
  {#if code}
    <div class="qr"><QrCode text={link} label={t('pair.qr')} /></div>
    <p class="code" data-testid="pair-code">{code.slice(0, 3)}-{code.slice(3)}</p>
    <p class="left">{t('pair.validFor', { time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` })}</p>
    <ol>
      <li>{t('pair.stepPhone')}</li>
      <li>{t('pair.stepHa')}</li>
    </ol>
  {/if}
  {#if problem}<p class="err" role="alert">{t('pair.unreachable')}</p>{/if}
</main>

<style>
  .pairing {
    box-sizing: border-box;
    height: 100dvh;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: safe center;
    gap: 1rem;
    padding: 1.2rem;
    text-align: center;
    color: var(--ink);
  }
  h1 {
    margin: 0;
    font-size: var(--fs-xl);
  }
  .qr {
    width: min(20rem, 70vw, 45vh);
    flex: none;
  }
  .code {
    margin: 0;
    font-size: var(--fs-2xl);
    font-weight: 700;
    letter-spacing: 0.12em;
  }
  .left {
    margin: 0;
    color: var(--ink-soft);
    font-size: var(--fs-xs);
  }
  ol {
    margin: 0;
    max-width: 34rem;
    text-align: left;
    color: var(--ink-soft);
    font-size: var(--fs-sm);
    line-height: 1.5;
  }
  .err {
    color: var(--danger);
    font-weight: 600;
  }
</style>
