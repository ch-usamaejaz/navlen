// The open modal dialogs, the one on top last. The browser lets nothing outside the top one be
// clicked, so what must stay in reach, like the toast, moves into it.
import { computed, shallowReactive } from 'vue';

const open = shallowReactive([]);

export const topDialog = computed(() => open.at(-1) ?? null);

export function dialogOpened(el) {
  dialogClosed(el);
  open.push(el);
}

export function dialogClosed(el) {
  const i = open.indexOf(el);
  if (i >= 0) open.splice(i, 1);
}
