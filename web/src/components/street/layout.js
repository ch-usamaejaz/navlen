// Where things are at street level: the guide on the left, the road beside it, then the paper. You read
// the letter and change it in the same place.
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';

export function useStreet() {
  const guide = ref(null); // the element
  const screen = reactive({ w: window.innerWidth, guide: 470, down: 0 }); // the window, where the guide ends and how far you have scrolled
  const isNarrow = computed(() => screen.w < 900);
  /** { road, sheet, width, next }, in pixels from the left. `next` is the next road, where there's room for it. */
  const at = computed(() => {
    if (isNarrow.value) return { road: 26, sheet: 50, width: screen.w - 60, next: null };
    const width = Math.min(screen.w - 494, Math.max(560, Math.min(860, screen.w - 724)));
    return { road: 396, sheet: 470, width, next: screen.w >= 1180 ? 470 + width + 76 : null };
  });
  const style = computed(() => ({ '--sheet-x': `${at.value.sheet}px`, '--sheet-w': `${at.value.width}px` }));

  const onResize = () => { screen.w = window.innerWidth; };
  const sizes = new ResizeObserver(([e]) => { screen.guide = 12 + e.target.offsetHeight; });
  watch(guide, (el, old) => {
    if (old) sizes.unobserve(old);
    if (el) sizes.observe(el);
  });
  onMounted(() => window.addEventListener('resize', onResize));
  onBeforeUnmount(() => {
    window.removeEventListener('resize', onResize);
    sizes.disconnect();
  });
  return { guide, screen, at, style };
}
