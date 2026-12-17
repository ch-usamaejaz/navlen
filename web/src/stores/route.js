// Today's route: the stops still ahead, the plan you picked and what you took off.
import { defineStore } from 'pinia';
import { computed, reactive, ref } from 'vue';
import { isAutoSkip, isGone, toDateInput } from '../format.js';
import { bestOf, comingUp, inDrivingOrder, stopsOf } from '../route.js';
import { isPhone } from '../media.js';
import { usePipelineStore } from './pipeline.js';

// What you took off counts for the day, on this computer.
const KEY = 'navlen-off-today';
function readOff(today) {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    return saved?.date === today ? saved.ids : [];
  } catch { return []; }
}

export const useRouteStore = defineStore('route', () => {
  const pipeline = usePipelineStore();
  const now = ref(new Date());
  setInterval(() => { now.value = new Date(); }, 30_000);

  const off = reactive(new Set(readOff(toDateInput(now.value))));
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ date: toDateInput(new Date()), ids: [...off] })); } catch { /* storage is off: it lasts until you reload */ } };
  const takeOff = (id) => { off.add(id); save(); };
  const putBack = (id) => { off.delete(id); save(); };

  const plan = ref('all'); // or 'best'
  const everything = computed(() => stopsOf(pipeline.cards, now.value, off));
  const best = computed(() => bestOf(everything.value));
  /** Both plans are worth offering only when the short one is shorter. */
  const hasPlans = computed(() => best.value.length > 0 && best.value.length < everything.value.length);
  const stops = computed(() => inDrivingOrder(hasPlans.value && plan.value === 'best' ? best.value : everything.value, isPhone.value));
  const later = computed(() => comingUp(pipeline.cards, now.value));

  /** The jobs you can't apply to any more: those Navlen skipped since yesterday, and those it will with its next check. */
  const gone = computed(() => {
    const events = pipeline.activity?.events ?? []; // the newest first
    const skipped = events.filter((e) => isAutoSkip(e) && now.value - new Date(e.at) < 86_400_000
      && events.find((other) => other.jobId === e.jobId && other.type.startsWith('status:')) === e);
    return [...skipped.map(({ jobId, company, title }) => ({ id: jobId, company, title })), ...pipeline.cards.filter((c) => c.column === 'ready' && isGone(c))];
  });

  /** A job's number on the route, or 0. */
  const numberOf = (id) => stops.value.findIndex((s) => s.id === id) + 1;

  return { now, plan, everything, best, hasPlans, stops, later, gone, off, takeOff, putBack, numberOf };
});
