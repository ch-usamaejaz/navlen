<script setup>
// Navlen's icons: one drawn set on a 20px grid, with round ends like the route (docs/design.md).
// Decorative by default; give `label` when the icon is the only thing that names a control.
import { computed } from 'vue';

const props = defineProps({
  name: { type: String, required: true },
  size: { type: [Number, String], default: 20 },
  label: { type: String, default: '' },
});

// [path, stroke width]; a filled icon has no width.
const ICONS = {
  arrow: ['M10 2 16.7 17.500 10 14 3.300 17.500z'], // the mark: where you are and where you are heading
  menu: ['M4 6h12M4 10h12M4 14h12', 1.9],
  night: ['M16 11.800A6.500 6.500 0 0 1 8.200 4a6.500 6.500 0 1 0 7.800 7.800z', 1.9],
  day: ['M10 6.600a3.400 3.400 0 1 0 0 6.800a3.400 3.400 0 1 0 0-6.800M10 2.200v1.300M10 16.500v1.300M2.200 10h1.300M16.500 10h1.300M4.500 4.500l.9.9M14.600 14.600l.9.9M4.500 15.500l.9-.9M14.600 5.400l.9-.9', 1.9],
  locate: ['M10 3.500 15.500 16 10 13.300 4.500 16z', 1.9],
  plus: ['M10 4.500v11M4.500 10h11', 1.9],
  minus: ['M4.500 10h11', 1.9],
  back: ['M12.500 4 6.500 10l6 6', 2.2],
  close: ['M4.500 4.500l11 11M15.500 4.500l-11 11', 2.2],
  tick: ['M4 10.600l4 4 8-9.300', 2.4],
  external: ['M11.500 3.500h5v5M16.500 3.500 9.500 10.500M14 12v4.500H3.500V6H8', 1.9],
  up: ['M10 17.500V4M4.200 9.600 10 3.600l5.800 6', 2.8],
  turn: ['M5 17.500V11a3.500 3.500 0 0 1 3.500-3.500H16M12 3.500l4.200 4L12 11.500', 2.6],
  pen: ['M4 16l.9-3.800 8.100-8.100a2.050 2.050 0 0 1 2.900 2.900l-8.100 8.100zM11.500 5.600l2.900 2.900', 2.2],
  flag: ['M6.500 17V3.500M6.500 4h8.500l-2.200 3.200L15 10.500H6.500', 1.9],
};
const icon = computed(() => ICONS[props.name] ?? ['']);
</script>

<template>
  <svg class="icon" :width="size" :height="size" viewBox="0 0 20 20" :fill="icon[1] ? 'none' : 'currentColor'" :stroke="icon[1] ? 'currentColor' : 'none'" :stroke-width="icon[1]"
    stroke-linecap="round" stroke-linejoin="round" :role="label ? 'img' : undefined" :aria-label="label || undefined"
    :aria-hidden="label ? undefined : 'true'" focusable="false"><path :d="icon[0]" /></svg>
</template>
