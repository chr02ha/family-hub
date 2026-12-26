import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource/caveat/500.css'; // post-it handwriting (OFL-1.1, latin-ext covers the Romanian diacritics)
import '@fontsource-variable/figtree';
import './styles/tokens.css';
import './styles/base.css';
import './styles/forms.css';
import { mount } from 'svelte';
import App from './App.svelte';
import PairApprove from './components/PairApprove.svelte';
import Pairing from './components/Pairing.svelte';
import { seedBootstrap, type Bootstrap } from './lib/store.svelte';

/** Checks pairing once before mounting App, returning the bootstrap payload when allowed. */
async function probeBootstrap(): Promise<{ kind: 'paired'; data: Bootstrap } | { kind: 'unpaired' } | { kind: 'unknown' }> {
  try {
    const res = await fetch('./api/bootstrap');
    const data = (await res.json().catch(() => null)) as (Bootstrap & { error?: string }) | null;
    if (res.ok && data) return { kind: 'paired', data };
    if (res.status === 401 && data?.error === 'pairing_required') return { kind: 'unpaired' };
    return { kind: 'unknown' };
  } catch {
    return { kind: 'unknown' };
  }
}

// A QR scanned while the app is open, or api() finding this screen unpaired, changes only the hash.
window.addEventListener('hashchange', () => location.reload());

const target = document.getElementById('app')!;
const code = /^#pair=([A-Za-z0-9]{6})$/.exec(location.hash)?.[1];
if (code) mount(PairApprove, { target, props: { code: code.toUpperCase() } });
else {
  const boot = await probeBootstrap();
  if (boot.kind === 'unpaired') {
    mount(Pairing, { target });
  } else {
    if (boot.kind === 'paired') seedBootstrap(boot.data);
    if (location.hash === '#unpaired') history.replaceState(null, '', location.pathname + location.search);
    mount(App, { target });
  }
}
