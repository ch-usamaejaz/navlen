<script setup>
// The map of your jobs: a district for each stage, a street between two of them for what leads on, and
// today's route past the jobs that need you. You can drag it, scroll it and zoom it. The blocks are laid
// out by the page itself; map.js draws the ground and the route around where they ended up.
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { companyName, shortPlace } from '../../format.js';
import { DISTRICTS, MAP_WIDTH, PHONE, STREET_X, drawGround, drawRoute, drawStreet } from '../../map.js';
import { isPhone, isStill } from '../../media.js';
import { useAppStore } from '../../stores/app.js';
import { useJobsStore } from '../../stores/jobs.js';
import { usePipelineStore } from '../../stores/pipeline.js';
import { useRouteStore } from '../../stores/route.js';
import MapDistrict from './MapDistrict.vue';
import MapGround from './MapGround.vue';
import MapRoute from './MapRoute.vue';

const props = defineProps({ covered: { type: Number, required: true } }); // how far the panels reach into the map

const app = useAppStore();
const jobs = useJobsStore();
const pipeline = usePipelineStore();
const route = useRouteStore();

const view = ref(null);
const world = ref(null);
const screen = reactive({ w: window.innerWidth, h: window.innerHeight });

// --- where everything is -------------------------------------------------------------------------------

const TOP = 132; // room above the first street for the names and what floats there
const BESIDE = 10; // from the panels to the first street
const PANEL = 372; // how far a single panel reaches
const DOWN = ['ready', 'applied', 'interviewing', 'offer', 'found', 'closed']; // the order on a phone
const START = 104; // how far down the route starts there, beside the first name

const MIN = 0.5;
const MAX = 1.6;
const chosen = ref(null); // the scale you picked; until then the map fits the window
const zoom = computed(() => (isPhone.value ? 1 : chosen.value ?? Math.min(1.25, Math.max(0.8, (screen.w - PANEL - BESIDE - 4) / (MAP_WIDTH + 12)))));
const leftOf = (z) => props.covered + BESIDE - STREET_X[0] * z;
const moved = computed(() => `translate(${isPhone.value ? 0 : leftOf(zoom.value)}px, ${isPhone.value ? 0 : TOP}px) scale(${zoom.value})`);

const blocks = shallowRef(null); // district → its blocks as { id, y, h }, from top to bottom
const watcher = new ResizeObserver(() => measure());

/** Read where the blocks ended up. The tiles of a district count as one, and so do the words under Closed: the coast road passes there. */
function measure() {
  if (!world.value) return;
  const districts = [...world.value.querySelectorAll('.district')];
  if (districts.length < DOWN.length) return; // the jobs aren't here yet
  const found = {};
  for (const el of districts) {
    for (const child of el.children) watcher.observe(child); // a font that comes in late moves the blocks
    const tiles = el.querySelector(el.dataset.key === 'closed' ? '.is-tiles, .district-empty' : '.is-tiles');
    const list = tiles ? [tiles] : [...el.querySelectorAll('.block')];
    found[el.dataset.key] = list.map((b) => ({ id: Number(b.dataset.id) || el.dataset.key, y: el.offsetTop + b.offsetTop, h: b.offsetHeight }));
  }
  if (JSON.stringify(found) !== JSON.stringify(blocks.value)) blocks.value = found;
}

const drawn = computed(() => {
  if (!blocks.value || jobs.lit) return null; // with some jobs picked out, the route steps aside
  return isPhone.value ? street.value : drawRoute(route.stops, blocks.value);
});
const street = computed(() => blocks.value && isPhone.value && drawStreet(DOWN.map((k) => blocks.value[k]), route.stops, screen.w, START));
const ground = computed(() => blocks.value && (isPhone.value ? street.value : drawGround(blocks.value, drawn.value)));
const size = computed(() => {
  if (isPhone.value || !ground.value) return undefined;
  return { width: `${leftOf(zoom.value) + (MAP_WIDTH + STREET_X[0] + 8) * zoom.value}px`, height: `${TOP + (ground.value.bottom + 60) * zoom.value}px` };
});

onMounted(() => {
  window.addEventListener('resize', onResize);
});
onBeforeUnmount(() => {
  watcher.disconnect();
  window.removeEventListener('resize', onResize);
});
function onResize() { Object.assign(screen, { w: window.innerWidth, h: window.innerHeight }); }
watch(() => [route.everything, pipeline.cards, isPhone.value, screen.w], () => nextTick(measure), { immediate: true });

// --- a job that moves ---------------------------------------------------------------------------------

/** Where each block is, so one that goes somewhere else can be seen going there. */
function places() {
  return new Map([...world.value.querySelectorAll('.block')].map((b) => {
    const district = b.closest('.district');
    const pair = district.parentElement === world.value ? { offsetLeft: 0 } : district.parentElement;
    return [Number(b.dataset.id), { el: b, key: district.dataset.key, x: pair.offsetLeft + district.offsetLeft + b.offsetLeft, y: district.offsetTop + b.offsetTop }];
  }));
}
watch(() => pipeline.cards, async () => {
  if (!world.value || !blocks.value || isStill.value) return;
  const before = places();
  await nextTick();
  for (const [id, to] of places()) {
    const from = before.get(id);
    if (!from || (Math.abs(from.x - to.x) < 2 && Math.abs(from.y - to.y) < 2)) continue;
    const far = from.key !== to.key;
    to.el.animate([{ transform: `translate(${from.x - to.x}px, ${from.y - to.y}px)`, zIndex: far ? 4 : 1 }, { transform: 'none', zIndex: far ? 4 : 1 }], { duration: far ? 700 : 400, easing: 'cubic-bezier(.3, .8, .3, 1)' });
  }
}, { flush: 'pre' });

// --- looking around ---------------------------------------------------------------------------------------

/** Closer or further out, with the point under the pointer staying where it is. */
async function zoomTo(next, x = (props.covered + screen.w) / 2, y = screen.h / 2) {
  const el = view.value;
  const old = zoom.value;
  const to = Math.min(MAX, Math.max(MIN, next));
  const at = [(el.scrollLeft + x - leftOf(old)) / old, (el.scrollTop + y - TOP) / old];
  chosen.value = to;
  await nextTick();
  el.scrollTo(at[0] * to + leftOf(to) - x, at[1] * to + TOP - y);
}
const onWheel = (e) => zoomTo(zoom.value * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0022)), e.clientX, e.clientY);

const isPanning = ref(false);
function pan(e) {
  if (e.pointerType !== 'mouse' || e.button !== 0 || e.target.closest('a, button')) return;
  const el = view.value;
  const from = { x: el.scrollLeft + e.clientX, y: el.scrollTop + e.clientY };
  const move = (ev) => el.scrollTo(from.x - ev.clientX, from.y - ev.clientY);
  el.setPointerCapture(e.pointerId);
  isPanning.value = true;
  el.addEventListener('pointermove', move);
  el.addEventListener('lostpointercapture', () => {
    isPanning.value = false;
    el.removeEventListener('pointermove', move);
  }, { once: true });
}

/** Back to the start of the route. */
function locate() {
  chosen.value = null;
  nextTick(() => view.value.scrollTo({ left: 0, top: 0, behavior: isStill.value ? 'auto' : 'smooth' }));
}

// A second panel leaves the map where it is, with more room to the left of it.
watch(() => props.covered, async (to, from) => {
  const { scrollLeft } = view.value;
  await nextTick();
  view.value.scrollLeft = scrollLeft + to - from;
});

/** Bring a job's block into the part of the map that no panel covers. */
async function show(id) {
  await nextTick();
  const box = world.value?.querySelector(`.block[data-id="${id}"]`)?.getBoundingClientRect();
  if (!box || isPhone.value) return;
  const free = { left: props.covered + 4, right: screen.w - 70, top: 66, bottom: screen.h - 20 };
  const isIn = box.left >= free.left && box.right <= free.right && box.top >= free.top && box.bottom <= free.bottom;
  if (isIn) return;
  view.value.scrollBy({ left: (box.left + box.right - free.left - free.right) / 2, top: (box.top + box.bottom - free.top - free.bottom) / 2, behavior: isStill.value ? 'auto' : 'smooth' });
}
watch(() => [app.jobId, props.covered], ([id]) => { if (id) show(id); });

defineExpose({ zoomIn: () => zoomTo(zoom.value * 1.25), zoomOut: () => zoomTo(zoom.value / 1.25), locate, zoom, canGoIn: computed(() => zoom.value < MAX), canGoOut: computed(() => zoom.value > MIN) });

// --- what a tile is ------------------------------------------------------------------------------------------

const tip = ref(null);
function point(card, el) {
  if (!card) { tip.value = null; return; }
  const district = el.closest('.district');
  const at = places().get(card.id);
  if (!at || !district) return;
  tip.value = { card, x: at.x, y: at.y + el.offsetHeight + 8 };
}
</script>

<template>
  <div ref="view" class="map" :class="{ 'is-panning': isPanning, 'is-phone': isPhone }" tabindex="0" role="region" aria-label="Map of your jobs" @pointerdown="pan" @wheel.ctrl.prevent="onWheel">
    <div class="map-size" :style="size">
      <div class="ground"><MapGround v-if="ground" :ground="ground" :road="isPhone ? 23 : 20" :style="{ transform: moved }" /></div>
      <div ref="world" class="world" :style="{ transform: moved }">
        <template v-if="pipeline.loaded">
          <template v-if="isPhone"><MapDistrict v-for="key in DOWN" :key="key" :name="key" @point="point" /></template>
          <template v-else>
            <MapDistrict v-for="d in DISTRICTS.slice(0, 4)" :key="d.key" :name="d.key" :style="{ left: `${d.x}px`, width: `${d.w}px` }" @point="point" />
            <div class="district-pair" :style="{ left: `${DISTRICTS[4].x}px`, width: `${DISTRICTS[4].w}px` }">
              <MapDistrict name="offer" @point="point" />
              <MapDistrict name="closed" @point="point" />
            </div>
          </template>
        </template>
        <MapRoute v-if="ground && !jobs.lit" :route="drawn" :start="isPhone ? [PHONE.street, START] : [STREET_X[0], 0]" :turn="isPhone ? 180 : 90" />
        <div v-if="tip" class="tip" :style="{ left: `${tip.x}px`, top: `${tip.y}px` }" aria-hidden="true">
          <b>{{ companyName(tip.card) }}<i>{{ tip.card.score }}</i></b>{{ tip.card.title }}<br>{{ shortPlace(tip.card) }}
        </div>
      </div>
    </div>
  </div>
</template>
