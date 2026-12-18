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

mount(App, { target: document.getElementById('app')! });
