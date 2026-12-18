// On-screen keyboard state. The wall screen (actor `direct`) has no physical keyboard: every text
// field opens this one. Ingress (phone/PC) uses the device's own keyboard.
export const kb = $state({
  target: null as HTMLInputElement | HTMLTextAreaElement | null,
  numeric: false,
});

/**
 * Text can be typed: Ingress has the device keyboard, the wall has the on-screen one. Kept as one
 * function so a future kiosk without the keyboard only changes this line.
 */
export function canType(): boolean {
  return true;
}

const TEXT_TYPES = new Set(['text', 'search', 'number', 'tel', '']);

export function wantsKeyboard(el: EventTarget | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (!(el instanceof HTMLInputElement)) return false;
  return TEXT_TYPES.has(el.getAttribute('type') ?? '') && !el.readOnly && !el.disabled;
}

/** Inserts text at the caret like real typing, and fires `input` so Svelte bindings update. */
export function typeInto(el: HTMLInputElement | HTMLTextAreaElement, text: string): void {
  const max = el.maxLength > 0 ? el.maxLength : Infinity;
  if (el instanceof HTMLInputElement && el.type === 'number') {
    if (el.value.length < max) el.value += text;
  } else {
    const s = el.selectionStart ?? el.value.length;
    const e = el.selectionEnd ?? s;
    if (el.value.length - (e - s) + text.length > max) return;
    el.setRangeText(text, s, e, 'end');
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export function backspace(el: HTMLInputElement | HTMLTextAreaElement): void {
  if (el instanceof HTMLInputElement && el.type === 'number') {
    el.value = el.value.slice(0, -1);
  } else {
    const s = el.selectionStart ?? el.value.length;
    const e = el.selectionEnd ?? s;
    if (s === e && s === 0) return;
    // Remove one whole code point (emoji / surrogate pairs) before the caret.
    const before = el.value.slice(0, s);
    const cut = s === e ? before.length - (Array.from(before).pop()?.length ?? 1) : s;
    el.setRangeText('', cut, e, 'end');
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
