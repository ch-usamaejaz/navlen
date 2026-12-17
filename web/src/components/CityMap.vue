<script setup>
// The streets around the middle of a job's city, in the same colors as the map of your jobs, with the
// company's logo on them. src/places.js cut the outlines out of OpenStreetMap.
import { computed } from 'vue';
import CompanyLogo from './CompanyLogo.vue';

const props = defineProps({
  map: { type: Object, default: null }, // without one the ground stays empty until it is here
  job: { type: Object, required: true },
});

const METRES = 600; // from the left edge to the right one
const WIDTH = 348; // the panel it is drawn for
const view = computed(() => {
  const { width, height, metres } = props.map;
  const w = (width * METRES) / metres;
  const h = (w * 252) / WIDTH;
  return { box: [(width - w) / 2, (height - h) / 2, w, h].join(' '), px: w / WIDTH }; // px: map units in a pixel
});
/** The lines from the thinnest to the widest: [outline, width, color]. */
const lines = computed(() => {
  const m = props.map;
  return [
    [m.rail, 1.2, 'kerb'], [m.lane, 2.6, 'road'], [m.street, 7.4, 'kerb'], [m.main, 11.4, 'kerb'], [m.street, 6, 'road'], [m.main, 10, 'road'],
  ].filter(([d]) => d);
});
</script>

<template>
  <figure class="city">
    <svg v-if="map" :viewBox="view.box" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <path :d="map.park" fill="var(--park)" />
      <path :d="map.water" fill="var(--water)" stroke="var(--depth)" :stroke-width="view.px" />
      <g fill="none" stroke-linecap="round" stroke-linejoin="round">
        <path v-for="([d, width, color], i) in lines" :key="i" :d="d" :stroke="`var(--${color})`" :stroke-width="width * view.px" />
      </g>
      <path :d="map.building" fill="var(--shade)" :transform="`translate(${1.8 * view.px} ${1.8 * view.px})`" />
      <path :d="map.building" fill="var(--block)" stroke="var(--edge)" :stroke-width="0.6 * view.px" />
    </svg>
    <template v-if="map">
      <span class="city-pin"><CompanyLogo :job="job" :size="34" /></span>
      <figcaption><a href="https://openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">Data from OpenStreetMap</a></figcaption>
    </template>
  </figure>
</template>
