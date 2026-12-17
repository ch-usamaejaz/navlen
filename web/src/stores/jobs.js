// The list of jobs: its filters, the ticked jobs, and what a job's panel can do with one. What the list
// finds is lit on the map; the rest of the map steps back.
import { defineStore } from 'pinia';
import { computed, reactive, ref } from 'vue';
import { api, patch, post, put } from '../api.js';
import { STATUS_LABELS, companyName, daysUntil, homeCountry, runDay } from '../format.js';
import { useAppStore } from './app.js';
import { usePipelineStore } from './pipeline.js';
import { useUiStore } from './ui.js';

/** Nothing filtered: everything on the map. */
const DEFAULTS = { status: 'map', country: '', minScore: 0, run: '', posting: '', company: '', visa: '', location: '', seniority: '', maxMissing: '', skill: '', search: '' };
const WAITING = new Set(['new', 'interested']);
const companyKey = (c) => (c || '').trim().toLowerCase();

/** "New today", for the run whose jobs are the newest. */
export function newestText(runDate, now = new Date()) {
  const days = daysUntil(`${runDate}T12:00:00`, now);
  return days === 0 ? 'New today' : days === -1 ? 'New yesterday' : `New on ${runDay(runDate)}`;
}

export const useJobsStore = defineStore('jobs', () => {
  const filters = reactive({ ...DEFAULTS });
  const list = ref([]);
  const total = ref(0); // how many there are; the list stops at 500
  const loading = ref(false);
  const loaded = ref(false);
  const error = ref('');
  const selected = reactive(new Set()); // ticked, for changing several at once
  const toLearn = ref([]); // the skills the jobs on the map ask for and you don't have: [{ name, jobs, only }]
  let seq = 0;
  let learnSeq = 0;

  // --- filters -----------------------------------------------------------------------------------

  const isFiltered = computed(() => Object.keys(DEFAULTS).some((k) => filters[k] !== DEFAULTS[k]));

  function paramsOf() {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) if (value !== DEFAULTS[key]) params.set(key === 'search' ? 'q' : key, value);
    // A search looks through every job, not only the ones on the map.
    params.set('status', filters.search && filters.status === 'map' ? 'all' : filters.status);
    return params;
  }

  async function load() {
    const my = ++seq;
    loading.value = true;
    try {
      const found = await api(`/search?${paramsOf()}`);
      if (my !== seq) return;
      list.value = found.jobs;
      total.value = found.total;
      for (const id of selected) if (!list.value.some((j) => j.id === id)) selected.delete(id);
      error.value = '';
      loaded.value = true;
    } catch (e) {
      if (my === seq) error.value = e.message;
    } finally {
      if (my === seq) loading.value = false;
    }
  }

  async function loadToLearn() {
    const my = ++learnSeq;
    const answer = await api('/learn-next').catch(() => null);
    if (my === learnSeq && answer) toLearn.value = answer.skills;
  }

  /**
   * Change some filters and show what they find. Without any, the list gives way to the route again,
   * unless you are still busy with the sentence above it (`stays`).
   */
  function filter(changes, { stays = false } = {}) {
    Object.assign(filters, changes);
    selected.clear();
    const app = useAppStore();
    if (!isFiltered.value && app.view === 'jobs' && !stays) return app.go('today');
    if (app.view === 'jobs') return load();
    return app.go('jobs');
  }
  /** Take every filter off and go back to the route. */
  function clear() {
    Object.assign(filters, DEFAULTS);
    selected.clear();
    return useAppStore().go('today');
  }
  /** The jobs on the map without any filter, as "All jobs" in the menu has them. */
  function showAll() {
    Object.assign(filters, DEFAULTS);
    return useAppStore().go('jobs');
  }

  /** The filters in reach above the map: [{ key, text, count, on, set }]. */
  const chips = computed(() => {
    const app = useAppStore();
    const { cards } = usePipelineStore();
    const count = (is) => cards.filter(is).length;
    const newest = app.runs[0]?.runDate;
    const chip = (key, text, name, value, is) => ({ key, text, count: count(is), on: filters[name] === value, set: () => filter({ [name]: filters[name] === value ? DEFAULTS[name] : value }) });
    return [
      app.needsVisa && chip('visa', 'Can sponsor a visa', 'visa', 'listed', (c) => c.isListed),
      chip('remote', 'Remote', 'country', 'Remote', (c) => c.isRemote),
      homeCountry.value && chip('company', `Hires from ${homeCountry.value}`, 'company', 'yes', (c) => c.isRemote && c.hiresHere === 'yes'),
      chip('best', '80 and up', 'minScore', 80, (c) => c.score >= 80),
      newest && chip('new', newestText(newest), 'run', newest, (c) => c.runDate === newest),
    ].filter((c) => c && (c.count || c.on));
  });

  /** The jobs to light up on the map, or null when none are picked out. */
  const lit = computed(() => (isFiltered.value && loaded.value && useAppStore().view === 'jobs' ? new Set(list.value.map((j) => j.id)) : null));

  // --- going through the list -----------------------------------------------------------------------

  /** Open the next (1) or the previous (-1) job. */
  function step(by) {
    const app = useAppStore();
    const at = list.value.findIndex((j) => j.id === app.jobId);
    const next = list.value[at < 0 ? 0 : at + by];
    if (next) app.openJob(next.id);
  }

  /** The listed jobs with an application to send: scored in full and not sent yet. */
  const toApply = computed(() => list.value.filter((j) => j.stage === 'full' && WAITING.has(j.status)).map((j) => j.id));

  /**
   * Some jobs changed: show the list as it is now. If the one you had open has left it, the one that
   * takes its place opens, so you can go through a list one by one.
   */
  async function refresh() {
    const app = useAppStore();
    const open = app.jobId;
    const at = list.value.findIndex((j) => j.id === open);
    await load();
    if (at < 0 || app.jobId !== open || list.value.some((j) => j.id === open)) return;
    const next = list.value[at] ?? list.value.at(-1);
    app.openJob(next?.id ?? null);
  }

  // --- changing jobs ---------------------------------------------------------------------------------

  /** Change every ticked job. The undo gives each its own old status back. */
  async function bulkUpdate(applicationStatus) {
    const ticked = list.value.filter((j) => selected.has(j.id));
    if (!ticked.length) return;
    const app = useAppStore();
    const ids = ticked.map((j) => j.id);
    const before = Object.groupBy(ticked, (j) => j.status);
    const set = (some, status) => patch('/jobs/bulk', { ids: some, applicationStatus: status });
    const isSkip = applicationStatus === 'skipped';
    await set(ids, applicationStatus);
    selected.clear();
    await app.jobChanged(...ids);
    const who = ids.length === 1 ? companyName(ticked[0]) : `${ids.length} jobs`;
    const undo = async () => {
      for (const [status, some] of Object.entries(before)) await set(some.map((j) => j.id), status);
      await app.jobChanged(...ids);
    };
    const why = isSkip ? usePipelineStore().whyChoices(async (skipReason) => {
      await patch('/jobs/bulk', { ids, skipReason });
      await app.jobChanged(...ids);
    }, undo) : [];
    useUiStore().showToast(`${who}: ${STATUS_LABELS[applicationStatus]}${isSkip ? '. Why?' : ''}`, undo, 'Undo', why);
  }

  async function hideCompany(job) {
    const app = useAppStore();
    const set = async (hidden) => {
      await put('/config/companies', { company: job.company, hidden });
      await app.jobChanged();
    };
    if (companyKey(list.value.find((j) => j.id === app.jobId)?.company) !== companyKey(job.company)) app.closeJob();
    await set(true);
    useUiStore().showToast(`Hid ${job.company}. You can show it again on the Companies tab of Settings.`, () => set(false));
  }

  /**
   * A full score for a job that only had a first look, a fresh one and a second opinion for a scored one.
   * `description` is the posting's text, for a job that came without it: it is kept even when the scoring
   * fails. Resolves to the job.
   */
  async function rescore(job, description) {
    try {
      const r = await post(`/jobs/${job.id}/rescore`, { pro: job.stage !== 'quick', description });
      return r.job ?? job;
    } finally {
      await useAppStore().jobChanged(job.id);
    }
  }

  return {
    filters, list, total, loading, loaded, error, selected, toLearn, isFiltered, chips, lit, toApply,
    load, loadToLearn, filter, clear, showAll, step, refresh, bulkUpdate, hideCompany, rescore,
  };
});
