<script setup>
// Today's route on top of the map: the line, a numbered pin at each stop, and the flag at the end.
import { onMounted, ref } from 'vue';
import RoutePuck from '../RoutePuck.vue';

defineProps({
  route: { type: Object, default: null }, // from map.js; without one only you are on the map
  start: { type: Array, required: true },
  turn: { type: Number, default: 90 }, // which way you are facing
});

// It draws itself once, when you arrive. After that it changes with the jobs.
const isDrawing = ref(true);
onMounted(() => setTimeout(() => { isDrawing.value = false; }, 1600));
</script>

<template>
  <svg class="route" :class="{ 'is-drawing': isDrawing }" aria-hidden="true" focusable="false">
    <template v-if="route">
      <path class="line edge" :d="route.path" pathLength="1" />
      <path class="line core" :d="route.path" pathLength="1" />
      <g v-if="route.flag" class="flag" :transform="`translate(${route.flag})`" style="--at: 1">
        <circle r="11" /><path d="M-3.500 6V-6.500M-3.500 -6H5l-2 3 2 3H-3.500" />
      </g>
      <g v-for="p in route.pins" :key="p.id" class="pin" :style="{ '--at': p.n / (route.pins.length + 1) }">
        <rect class="way" :x="p.x" :y="p.y - 4" :width="p.to - p.x + 1" height="8" />
        <circle :cx="p.x" :cy="p.y" r="10.5" /><text :x="p.x" :y="p.y + 4.6">{{ p.n }}</text>
      </g>
    </template>
    <g :transform="`translate(${start})`"><RoutePuck :turn="turn" /></g>
  </svg>
</template>
