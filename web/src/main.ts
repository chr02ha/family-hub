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

/** False only when the server says so; any other trouble is left to the app's own retries. */
async function isPaired(): Promise<boolean> {
  try {
    const res = await fetch('./api/bootstrap');
    return res.status !== 401 || ((await res.json()) as { error?: string }).error !== 'pairing_required';
  } catch {
    return true;
  }
}

const target = document.getElementById('app')!;
const code = /^#pair=([A-Za-z0-9]{6})$/.exec(location.hash)?.[1];
if (code) mount(PairApprove, { target, props: { code: code.toUpperCase() } });
else if (await isPaired()) mount(App, { target });
else mount(Pairing, { target });
// A QR scanned while the app is already open changes only the hash.
window.addEventListener('hashchange', () => location.reload());
