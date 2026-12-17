<script setup>
// One district of the map: its name, how many jobs are there, and a block for each. A block can be
// dragged to another district, which moves the job there.
import { computed, ref } from 'vue';
import { stageLabel } from '../../format.js';
import { isPhone } from '../../media.js';
import { useJobsStore } from '../../stores/jobs.js';
import { usePipelineStore } from '../../stores/pipeline.js';
import { useRouteStore } from '../../stores/route.js';
import JobBlock from './JobBlock.vue';

const props = defineProps({ name: { type: String, required: true } });
const emit = defineEmits(['point']);

const jobs = useJobsStore();
const pipeline = usePipelineStore();
const route = useRouteStore();

const MOST_TILES = 80;
const isTiles = computed(() => props.name === 'found' || props.name === 'closed');
const all = computed(() => pipeline.byColumn[props.name] ?? []);
const shown = computed(() => (props.name === 'found' ? all.value.slice(0, MOST_TILES) : all.value));
const total = computed(() => pipeline.columns.find((c) => c.key === props.name)?.total ?? 0);
/** How many of the jobs here a filter found. The list can have more: jobs with a first look only aren't on the map. */
const count = computed(() => (jobs.lit ? `${all.value.filter((card) => jobs.lit.has(card.id)).length} of ${total.value}` : total.value));

/** Found has its best four in front. In Applied only a job that needs you is a full card. */
function shapeOf(card, i) {
  if (isTiles.value) return props.name === 'found' && i < 4 ? 'big' : 'tile';
  return props.name === 'applied' && !route.everything.some((s) => s.id === card.id) ? 'small' : 'card';
}

const EMPTY = computed(() => ({
  found: 'No matches waiting. The next run looks for more.',
  ready: isPhone.value ? 'Nothing written yet. The next run does it for the best matches.' : 'Nothing written yet. Drop a found job here and Navlen writes the application, or let the next run do it.',
  applied: 'Nothing sent yet.',
  interviewing: pipeline.gmail ? 'An interview invite in your Gmail moves a job here.' : isPhone.value ? 'Nobody has invited you yet.' : 'Drop a job here when they invite you.',
  offer: 'No offers yet.',
  closed: 'Nobody has said no.',
}[props.name]));

// --- dropping a block here ---------------------------------------------------------------------------

const isTarget = ref(false);
function leave(e) { if (!e.currentTarget.contains(e.relatedTarget)) isTarget.value = false; }
function drop(e) {
  isTarget.value = false;
  const id = Number(e.dataTransfer.getData('text/plain'));
  if (id) pipeline.move(id, props.name);
}

/** The arrow keys go from block to block, to the nearest one that way. Tab goes to the next district. */
function step(e) {
  const way = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
  const from = e.target.closest?.('.block');
  if (!way || !from) return;
  const middle = (el) => { const b = el.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const [x, y] = middle(from);
  const ahead = [...e.currentTarget.querySelectorAll('.block')].map((el) => {
    const [dx, dy] = [middle(el)[0] - x, middle(el)[1] - y];
    const on = dx * way[0] + dy * way[1];
    return { el, on, off: Math.abs(dx * way[1]) + Math.abs(dy * way[0]) };
  }).filter((b) => b.el !== from && b.on > 4 && b.off <= b.on * 1.2).sort((a, b) => a.on + a.off * 2 - b.on - b.off * 2)[0];
  e.preventDefault();
  e.stopPropagation();
  ahead?.el.focus();
}
const reached = ref(null); // the block Tab comes back to
const tabTo = computed(() => (shown.value.some((c) => c.id === reached.value) ? reached.value : shown.value[0]?.id));
function focused(card, e) {
  reached.value = card.id;
  if (isTiles.value && e.target.matches(':focus-visible')) emit('point', card, e.target);
}
</script>

<template>
  <section class="district" :class="[`is-${name}`, { 'is-target': isTarget }]" :data-key="name" :aria-label="`${stageLabel(name)}, ${count}`"
    @dragover.prevent="isTarget = true" @dragleave="leave" @drop.prevent="drop" @keydown="step">
    <h2>{{ stageLabel(name) }}<i>{{ count }}</i></h2>
    <ul v-if="shown.length" :class="{ 'is-tiles': isTiles }">
      <li v-for="(card, i) in shown" :key="card.id" :class="{ 'is-big': shapeOf(card, i) === 'big' }">
        <JobBlock :card="card" :shape="shapeOf(card, i)" :tabindex="card.id === tabTo ? 0 : -1"
          @mouseenter="isTiles && emit('point', card, $event.currentTarget)" @mouseleave="emit('point', null)" @focus="focused(card, $event)" @blur="emit('point', null)" />
      </li>
    </ul>
    <p v-else class="district-empty">{{ EMPTY }}</p>
    <button v-if="total > shown.length && name === 'found'" type="button" class="text-btn district-more" @click="jobs.showAll()">{{ total - shown.length }} more in the list</button>
  </section>
</template>
