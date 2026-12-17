<script setup>
// You, on the route: a white disc with the arrow of the mark, facing the way you are going. Goes inside an svg.
defineProps({ r: { type: Number, default: 20 }, turn: { type: Number, default: 0 }, halo: { type: Number, default: 9 } });
</script>

<template>
  <g class="puck">
    <circle :r="r + halo" /><circle :r="r" />
    <path d="M0 -9.500 8 9 0 4.800 -8 9z" :transform="`rotate(${turn}) scale(${r / 20})`" />
  </g>
</template>
