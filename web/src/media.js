// What the code has to ask the browser, because CSS alone can't. Keep the widths in step with the styles.
import { ref } from 'vue';

function useMedia(query) {
  const list = window.matchMedia(query);
  const on = ref(list.matches);
  list.addEventListener('change', (e) => { on.value = e.matches; });
  return on;
}

/** Room for two panels beside each other: the list and a job. */
export const isWide = useMedia('(min-width: 1180px)');
/** A phone: the map is one street, and the panel a sheet at the bottom. */
export const isPhone = useMedia('(max-width: 719px)');
export const isStill = useMedia('(prefers-reduced-motion: reduce)');
