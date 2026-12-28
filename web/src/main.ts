import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource/caveat/500.css'; // post-it handwriting (OFL-1.1, latin-ext covers the Romanian diacritics)
import '@fontsource-variable/figtree';
import './styles/tokens.css';
import './styles/base.css';
import './styles/forms.css';
import './styles/admin.css';
import { mount } from 'svelte';
import App from './App.svelte';
import PairApprove from './components/PairApprove.svelte';

// A QR scanned while the app is open changes only the hash.
window.addEventListener('hashchange', () => location.reload());

const target = document.getElementById('app')!;
const code = /^#pair=([A-Za-z0-9]{6})$/.exec(location.hash)?.[1];
if (code) mount(PairApprove, { target, props: { code: code.toUpperCase() } });
else {
  if (location.hash === '#unpaired') history.replaceState(null, '', location.pathname + location.search);
  mount(App, { target });
}
