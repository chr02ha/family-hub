// Moves an element to <body> while it is mounted. Used by sheets opened from inside a grid block
// (free layout): a block scrolls and has its own place in the paint order, so a sheet left
// inside it could be drawn under the next block. Svelte still owns the node (events, removal).
import type { Action } from 'svelte/action';

export const portal: Action<HTMLElement> = (node) => {
  document.body.appendChild(node);
  return {
    destroy() {
      node.remove();
    },
  };
};
