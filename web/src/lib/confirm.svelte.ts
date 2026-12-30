// Two taps for anything destructive: the first tap arms one button (the caller shows "Sure?"), the second runs it.
// An armed button disarms by itself, so a forgotten tap never turns into a delete later.
export const DISARM_MS = 4000;

export class TwoTap {
  #key = $state<string | number | null>(null);
  #timer: ReturnType<typeof setTimeout> | undefined;

  is(key: string | number = 0): boolean {
    return this.#key === key;
  }
  /** True on the confirming tap; otherwise arms `key` (and disarms any other). */
  confirm(key: string | number = 0): boolean {
    const second = this.#key === key;
    this.reset();
    if (second) return true;
    this.#key = key;
    this.#timer = setTimeout(() => (this.#key = null), DISARM_MS);
    return false;
  }
  reset(): void {
    clearTimeout(this.#timer);
    this.#key = null;
  }
}
