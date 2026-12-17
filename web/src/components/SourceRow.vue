<script setup>
// One source: how many postings its last runs brought in, as columns. Point at a column (or use
// the arrow keys) to read that run; the figure beside the columns is otherwise the last run's.
import { computed, ref } from 'vue';
import { shortWhen, sourceName } from '../format.js';

const props = defineProps({ source: { type: Object, required: true } }); // { source, latest, spark }
const at = ref(null); // the index of the run being read

const W = 8; // a 6px column and a 2px gap
const H = 24;
const bars = computed(() => {
  const max = Math.max(1, ...props.source.spark.map((d) => d.jobs));
  return props.source.spark.map((d, i) => {
    const h = d.jobs ? Math.max(2, (d.jobs / max) * H) : 0;
    const r = Math.min(2, h);
    return { x: i * W, path: h ? `M${i * W} ${H}v${r - h}a${r} ${r} 0 0 1 ${r} ${-r}h${6 - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - r}z` : '' };
  });
});
const shown = computed(() => props.source.spark[at.value] ?? props.source.latest);
const num = (n) => Number(n ?? 0).toLocaleString('en-GB');
const spoken = computed(() => `${sourceName(props.source.source)}, postings per run, oldest first: ${props.source.spark.map((d) => num(d.jobs)).join(', ')}`);

function point(e) {
  const i = Math.floor((e.offsetX / e.currentTarget.clientWidth) * props.source.spark.length);
  at.value = Math.min(props.source.spark.length - 1, Math.max(0, i));
}
function step(by) {
  const last = props.source.spark.length - 1;
  at.value = Math.min(last, Math.max(0, (at.value ?? last) + by));
}
</script>

<template>
  <li class="source">
    <b>{{ sourceName(source.source) }}</b>
    <span class="num"><b>{{ num(shown.jobs) }}</b> {{ at == null ? 'last run' : shortWhen(shown.runAt) }}</span>
    <svg class="spark" :viewBox="`0 0 ${bars.length * W - 2} ${H + 1}`" :width="bars.length * W - 2" :height="H + 1" role="img" tabindex="0" :aria-label="spoken"
      @pointermove="point" @pointerleave="at = null" @blur="at = null" @keydown.left.prevent.stop="step(-1)" @keydown.right.prevent.stop="step(1)">
      <path v-for="(b, i) in bars" :key="i" :d="b.path" fill="currentColor" :opacity="at == null || at === i ? 1 : .35" />
      <rect x="0" :y="H" width="100%" height="1" fill="currentColor" opacity=".4" />
    </svg>
    <span class="num">{{ num(source.latest.inDb) }} kept</span>
  </li>
</template>
