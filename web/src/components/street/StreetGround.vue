<script setup>
// What stands around you at street level: the road you are on with the route along it, the next road, and
// the blocks of your other jobs, kept quiet.
import { computed } from 'vue';
import { usePipelineStore } from '../../stores/pipeline.js';
import CompanyLogo from '../CompanyLogo.vue';
import NavIcon from '../NavIcon.vue';

const props = defineProps({
  at: { type: Object, required: true }, // { road, sheet, width, next }, from the left
  down: { type: Number, required: true }, // how far the street has scrolled
  from: { type: Number, required: true }, // where the guide ends
  goesOn: { type: Boolean, default: false }, // there are stops after this one
  isTrip: { type: Boolean, default: false },
  jobId: { type: Number, default: null },
});
const pipeline = usePipelineStore();

const FAR = 9000;
const ROAD = 40;
const TOP = 26; // the road along the top
const isPhone = computed(() => props.at.road < 100);
const width = computed(() => (isPhone.value ? 25 : ROAD));
const roads = computed(() => {
  const { road, next } = props.at;
  return [`M${road} -90V${FAR}`, next && `M${next} -90V${FAR}`, !isPhone.value && `M0 ${TOP}H${FAR}`].filter(Boolean).join('');
});
/** You are always at the same height of the window; the street goes by. */
const you = computed(() => props.down + (isPhone.value ? 320 : 268));
const start = computed(() => {
  const { road } = props.at;
  return isPhone.value ? `M${road} -90` : `M0 ${TOP}H${road - 22}Q${road} ${TOP} ${road} ${TOP + 22}`;
});
const line = computed(() => {
  const { next } = props.at;
  const on = next && props.goesOn ? `M${next} ${FAR}V${TOP + 22}Q${next} ${TOP} ${next + 22} ${TOP}H${FAR}` : '';
  return `${start.value}V${FAR}${on}`;
});

const others = (key) => (pipeline.byColumn[key] ?? []).filter((c) => c.id !== props.jobId);
const tiles = computed(() => others('found').slice(4, 84));
const blocks = computed(() => ['applied', 'ready', 'interviewing'].flatMap(others).slice(0, 12));
</script>

<template>
  <div class="street-ground" aria-hidden="true">
    <svg focusable="false">
      <g fill="none">
        <path :d="roads" stroke="var(--kerb)" :stroke-width="width + 3" /><path :d="roads" stroke="var(--road)" :stroke-width="width" />
        <g v-if="isTrip" stroke-linejoin="round">
          <path :d="line" stroke="var(--route-edge)" :stroke-width="isPhone ? 15 : 21" /><path :d="line" stroke="var(--route)" :stroke-width="isPhone ? 11.5 : 16" />
          <path :d="`${start}V${you}`" stroke="var(--past)" :stroke-width="isPhone ? 11.5 : 16" />
        </g>
      </g>
    </svg>
    <ul v-if="!isPhone" class="far-tiles" :style="{ top: `${from + 28}px` }"><li v-for="c in tiles" :key="c.id" class="tall-4"><CompanyLogo :job="c" :size="40" /></li></ul>
    <ul v-if="at.next" class="far-blocks" :style="{ left: `${at.next + 34}px` }"><li v-for="c in blocks" :key="c.id" class="tall-7"><CompanyLogo :job="c" :size="50" /></li></ul>
  </div>
  <span v-if="isTrip" class="street-you" :style="{ left: `${at.road}px` }" aria-hidden="true"><NavIcon name="arrow" :size="isPhone ? 26 : 36" /></span>
</template>
