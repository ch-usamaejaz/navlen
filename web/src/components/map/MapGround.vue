<script setup>
// The ground the blocks stand on: parks, water, streets and their names (map.js works out where).
defineProps({ ground: { type: Object, required: true }, road: { type: Number, default: 20 } });
</script>

<template>
  <svg aria-hidden="true" focusable="false">
    <path v-for="(d, i) in ground.parks" :key="i" :d="d" fill="var(--park)" />
    <path v-if="ground.walks" :d="ground.walks" fill="none" stroke="var(--road)" stroke-width="3" />
    <template v-if="ground.shore">
      <path :d="ground.shore" fill="var(--water)" stroke="var(--shore)" stroke-width="8" />
      <path v-for="k in [26, 60, 104]" :key="k" :d="ground.shore" :transform="`translate(${k} ${k * 0.8})`" fill="none" stroke="var(--depth)" />
    </template>
    <circle v-for="(t, i) in ground.trees" :key="i" :cx="t.x" :cy="t.y" :r="t.r" fill="var(--tree)" />
    <g fill="none" stroke-linejoin="round">
      <path class="kerb" :d="ground.lanes" stroke-width="9" /><path class="kerb" :d="ground.streets" :stroke-width="road + 2" />
      <path class="road" :d="ground.lanes" stroke-width="7" /><path class="road" :d="ground.streets" :stroke-width="road" />
    </g>
    <path v-for="x in ground.arrows" :key="x" class="arrow" :d="`M${x - 7} 0h12m-4-3.500 4.500 3.500-4.500 3.500`" />
    <text v-for="n in ground.names" :key="n.text" :transform="`translate(${n.x} ${n.y}) rotate(-90)`" dy="4">{{ n.text }}</text>
  </svg>
</template>
