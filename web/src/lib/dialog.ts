// Keyboard behaviour of a modal dialog: focus moves into it, Tab stays inside, Escape closes the top one, and the
// focus goes back when it closes. Pass no `close` when the component handles Escape itself.
import type { Action } from 'svelte/action';

type Entry = { node: HTMLElement; close: (() => void) | undefined };
const open: Entry[] = [];

const FOCUSABLE = 'button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';

function onKey(e: KeyboardEvent): void {
  const top = open[open.length - 1];
  if (!top) return;
  if (e.key === 'Escape') {
    // An open dropdown inside the dialog closes first (it listens for Escape itself).
    if (!top.close || top.node.querySelector('[aria-expanded="true"][aria-haspopup]')) return;
    e.preventDefault();
    e.stopPropagation();
    top.close();
  } else if (e.key === 'Tab') {
    const items = [...top.node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => !x.matches(':disabled') && x.getClientRects().length > 0);
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return e.preventDefault();
    const at = document.activeElement;
    const outside = !top.node.contains(at);
    if (e.shiftKey && (outside || at === first || at === top.node)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (outside || at === last)) {
      e.preventDefault();
      first.focus();
    }
  }
}

export const dialog: Action<HTMLElement, (() => void) | undefined> = (node, close) => {
  const entry: Entry = { node, close };
  const before = document.activeElement;
  if (!open.length) window.addEventListener('keydown', onKey, true);
  open.push(entry);
  if (!node.hasAttribute('tabindex')) node.tabIndex = -1;
  // After a portal has moved the node to <body> (moving drops the focus).
  const wait = setTimeout(() => {
    if (!node.contains(document.activeElement)) node.focus({ preventScroll: true });
  });
  // The content can change under the focus (PIN pad, then the settings): keep it in the top dialog.
  const content = new MutationObserver(() => {
    if (open[open.length - 1] === entry && document.activeElement === document.body) node.focus({ preventScroll: true });
  });
  content.observe(node, { childList: true, subtree: true });
  return {
    update(next) {
      entry.close = next;
    },
    destroy() {
      clearTimeout(wait);
      content.disconnect();
      open.splice(open.indexOf(entry), 1);
      if (!open.length) window.removeEventListener('keydown', onKey, true);
      // Not back into a text field: on the wall that would bring up the on-screen keyboard.
      const lost = !document.activeElement || document.activeElement === document.body || node.contains(document.activeElement);
      if (lost && before instanceof HTMLElement && before.isConnected && !before.matches('input, textarea')) before.focus({ preventScroll: true });
    },
  };
};
