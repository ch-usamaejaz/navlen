// Street level: one job at a time, up close. On a trip you go from stop to stop; on your own you can read
// the papers of any job.
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { post } from '../api.js';
import { MINUTES, stopsOf } from '../route.js';
import { useAppStore } from './app.js';
import { usePapersStore } from './papers.js';
import { usePipelineStore } from './pipeline.js';
import { useRouteStore } from './route.js';

/** What there is to do at a stop, one thing after the other. */
export const STEPS = { send: ['letter', 'resume', 'send'], follow: ['message'], prepare: ['prep'], answer: ['answer'] };

export const useStreetStore = defineStore('street', () => {
  const pipeline = usePipelineStore();
  const route = useRouteStore();

  const trip = ref(null); // { ids, at, kind }: the jobs to pass, the one you are at and what you do there
  const step = ref(0); // how far you are with it
  const page = ref(null); // the paper you picked; until then the step decides
  const reading = ref(null); // a job opened to read its papers, outside any trip
  const anyway = ref(null); // a job that has closed, and that you want to apply to all the same
  const sent = ref(null); // the application just sent: { id, name, followUpAt, undo, rest }

  const isOpen = computed(() => trip.value != null || reading.value != null);
  const jobId = computed(() => reading.value ?? trip.value?.ids[trip.value.at] ?? null);

  /** A stop of the trip as today's route has it. Any other job you set out for is an application to send. */
  function stopAt(id) {
    const card = pipeline.find(id);
    const known = card && stopsOf([card], route.now)[0];
    return known ?? { id, kind: 'send', minutes: MINUTES.send, card };
  }

  /** The stops still ahead, the one you are at first, with the minutes that are left for it. */
  const ahead = computed(() => {
    if (!trip.value) return [];
    const { ids, at, kind } = trip.value;
    const steps = STEPS[kind].length;
    const here = { ...stopAt(ids[at]), kind, minutes: Math.ceil((MINUTES[kind] * (steps - step.value)) / steps) };
    return [here, ...ids.slice(at + 1).map(stopAt)];
  });

  const asked = new Map(); // job id → when it was last looked up
  /** Have Navlen look up whether a job is still listed. Without an answer, what the last run saw stands. */
  async function checkOpen(id) {
    if (Date.now() - (asked.get(id) ?? 0) < 3600_000) return;
    asked.set(id, Date.now());
    const { changed } = (await post(`/jobs/${id}/check`).catch(() => null)) ?? {};
    if (changed) await useAppStore().jobChanged(id);
  }

  function drive(ids, at) {
    page.value = null;
    step.value = 0;
    trip.value = at < ids.length ? { ids, at, kind: stopAt(ids[at]).kind } : null;
    // The next one is there when you are, and you know whether it's still open.
    for (const id of ids.slice(at, at + 2)) {
      usePapersStore().ensure(id).catch(() => {});
      if (stopAt(id).kind === 'send') checkOpen(id);
    }
  }

  /** Set out, from the first stop or from one of them. */
  function start(ids = route.stops.map((s) => s.id), from = ids[0]) {
    if (!ids.length) return;
    sent.value = null;
    reading.value = null;
    drive([...ids], Math.max(0, ids.indexOf(from)));
  }
  /** One job: on its place in today's route when it has one, so the trip goes on from there. */
  const startAt = (id) => (route.numberOf(id) ? start(undefined, id) : start([id]));
  function sendAnyway(id) {
    anyway.value = id;
    if (jobId.value !== id) startAt(id);
  }
  /** On to the next stop, or to one further on. */
  const next = (by = 1) => drive(trip.value.ids, trip.value.at + by);

  function read(id, which = null) {
    reading.value = id;
    page.value = which;
  }

  function end() {
    trip.value = null;
    reading.value = null;
    page.value = null;
  }

  /** You sent it: back to the map, to see the block move. The rest of the trip waits for "Next". */
  function arrived(news) {
    sent.value = { ...news, rest: trip.value?.ids.slice(trip.value.at + 1) ?? [] };
    end();
  }
  function goOn() {
    const { rest } = sent.value;
    sent.value = null;
    start(rest);
  }

  return { trip, step, page, reading, anyway, sent, isOpen, jobId, ahead, stopAt, start, startAt, sendAnyway, next, read, end, arrived, goOn };
});
