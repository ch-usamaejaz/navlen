<script setup>
// A company's logo, as its job board sends it, served by Navlen's own API. Without one: its first letter,
// in two colors that stay the same for that company.
import { computed, ref, watch } from 'vue';

const props = defineProps({
  job: { type: Object, required: true }, // { company, logo }
  size: { type: Number, default: null },
});

const PAIRS = [
  ['#0b3954', '#fff'], ['#e8e1d5', '#5a3c1c'], ['#2e7d5b', '#fff'], ['#f7b32b', '#2a1d00'], ['#e2e8f4', '#24408e'], ['#7a1f3d', '#fff'], ['#17181b', '#fff'], ['#cf3f27', '#fff'],
  ['#dcefe7', '#0e5a44'], ['#c9490a', '#fff'], ['#3a2f8f', '#fff'], ['#0c7474', '#fff'], ['#f4dede', '#8a1f2b'], ['#235789', '#fff'], ['#dfe3e6', '#1b2b34'], ['#8c2f86', '#fff'],
  ['#1b7340', '#fff'], ['#fbe6b8', '#7a4b00'], ['#0d1b2a', '#8ecae6'], ['#c1292e', '#fff'], ['#e5dcf6', '#4b2a99'], ['#02566b', '#fff'], ['#30343b', '#f6ae2d'], ['#d7ecf7', '#07567e'],
];
const name = computed(() => (props.job.company ?? '').trim());
const letter = computed(() => (/[\p{L}\p{N}]/u.exec(name.value)?.[0] ?? '?').toUpperCase());
const colors = computed(() => PAIRS[[...name.value.toLowerCase()].reduce((n, c) => (n * 31 + c.codePointAt(0)) % 9973, 7) % PAIRS.length]);

const broken = ref(false);
watch(() => props.job.logo, () => { broken.value = false; });
const style = computed(() => (props.size ? { '--size': `${props.size}px` } : undefined));
</script>

<template>
  <img v-if="job.logo && !broken" class="logo" :src="job.logo" alt="" draggable="false" :style="style" @error="broken = true">
  <svg v-else class="logo" viewBox="0 0 32 32" aria-hidden="true" :style="style">
    <rect width="32" height="32" :fill="colors[0]" />
    <text x="16" y="22.4" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="18" :fill="colors[1]">{{ letter }}</text>
  </svg>
</template>
