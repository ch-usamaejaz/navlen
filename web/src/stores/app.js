// What the page shows beside the map, the open job, the theme, and the figures in "What Navlen did".
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { api } from '../api.js';
import { homeCountry, runDay, sourceName } from '../format.js';
import { writingTakes } from '../quota.js';
import { useJobsStore } from './jobs.js';
import { usePapersStore } from './papers.js';
import { usePipelineStore } from './pipeline.js';
import { useUiStore } from './ui.js';

const VIEWS = ['today', 'jobs', 'activity'];

/** The address says what is open: #jobs/12 is the list with job 12 beside it. #board was a page once. */
function readAddress() {
  const [, name, id] = /^#(\w+)(?:\/(\d+))?$/.exec(location.hash) ?? [];
  return { view: VIEWS.includes(name) ? name : 'today', jobId: Number(id) || null };
}

export const useAppStore = defineStore('app', () => {
  const usage = ref(null); // what the AI cost, with a paid key
  const quota = ref(null); // today's free calls, with a free one
  const quotaKnown = ref(false);
  const needsKey = ref(false); // there is no Gemini key in .env yet
  const sourceHealth = ref([]);
  const responseRate = ref([]);
  const warnings = ref([]);
  const runs = ref([]);
  const runsLoaded = ref(false);
  const panelsLoaded = ref(false); // sources, answers and costs
  const needsVisa = ref(false); // to work abroad, says your profile
  const view = ref(readAddress().view);
  const jobId = ref(readAddress().jobId);
  const theme = ref(document.documentElement.dataset.theme || 'dark');

  async function loadUsage() { usage.value = await api('/usage?days=30'); }

  async function loadQuota() {
    const answer = await api('/quota').catch(() => null);
    quota.value = answer?.quota ?? null;
    needsKey.value = !!answer?.needsKey;
    quotaKnown.value = !!answer;
  }
  /** For the buttons that have an application written. */
  const writing = computed(() => writingTakes(quota.value));

  async function loadSourceHealth() {
    const rows = await api('/source-health?days=14');
    const bySource = {};
    for (const r of rows) (bySource[r.source] ||= []).push(r);
    sourceHealth.value = Object.entries(bySource)
      .map(([source, list]) => ({ source, latest: list[0], spark: list.slice(0, 20).reverse() }))
      .sort((a, b) => b.latest.inDb - a.latest.inDb);
  }

  async function loadResponseRate() {
    responseRate.value = await api('/source-health/response-rate').catch(() => []);
  }

  async function loadWarnings() {
    const [w, status] = await Promise.all([
      api('/source-health/warnings').catch(() => []),
      api('/run-status').catch(() => null),
    ]);
    const items = [];
    const run = status?.lastPipelineRun;
    if (run && !status.running) {
      const which = run.runDate ? `The run of ${runDay(String(run.runDate).slice(0, 10))}` : 'The last run';
      if (run.status === 'failed' || run.status === 'interrupted') {
        items.push({ strong: `${which} ${run.status === 'failed' ? 'failed' : 'stopped halfway'}`, text: run.error ? `: ${run.error}` : '' });
      } else if (run.status === 'partial') {
        const more = run.warnings?.length > 1 ? `, and ${run.warnings.length - 1} more in the run log` : '';
        items.push({ strong: `${which} had problems`, text: run.warnings?.[0] ? `: ${run.warnings[0]}${more}` : '' });
      }
    }
    for (const x of w) items.push({ strong: sourceName(x.source), text: ` ${x.reason}` });
    // What Navlen found odd about its last run (src/selfcheck.js).
    if (!status?.running) for (const c of run?.checks ?? []) items.push({ strong: c.strong, text: ` ${c.text}` });
    warnings.value = items;
  }

  async function loadRuns() {
    runs.value = await api('/runs');
    runsLoaded.value = true;
  }

  async function loadProfile() {
    try {
      const { profile } = await api('/candidate-profile');
      homeCountry.value = profile.homeCountry || null;
      needsVisa.value = !!profile.needsVisaAbroad;
    } catch { /* labels fall back to "your country" */ }
  }

  async function refreshPanels() {
    await Promise.all([loadUsage(), loadQuota(), loadSourceHealth(), loadResponseRate(), loadWarnings()]);
    panelsLoaded.value = true;
  }

  /** A job changed, or several did, or which ones there are: bring everything that shows them up to date. */
  async function jobChanged(...ids) {
    useUiStore().jobRevision += 1;
    const papers = usePapersStore();
    await Promise.all([
      usePipelineStore().load(),
      useJobsStore().loadToLearn(),
      loadQuota(),
      view.value === 'jobs' ? useJobsStore().refresh() : null,
      ...ids.filter((id) => papers.entries[id]).map((id) => papers.load(id).catch(() => {})),
    ]);
  }

  /** The map and what the panel beside it shows. */
  function loadView() {
    const pipeline = usePipelineStore();
    const jobs = useJobsStore();
    return Promise.all([pipeline.load(), pipeline.loadAutopilot(), jobs.loadToLearn(), view.value === 'jobs' ? jobs.load() : null]);
  }

  async function refresh() {
    await Promise.all([refreshPanels(), loadRuns(), loadView()]);
  }

  // Where you are is in the address, so Back, a reload and a link all work.
  function go(to, id = null) {
    const before = view.value;
    // A field you are in saves when you leave it, so leave it before its job goes.
    const field = document.activeElement;
    if (id !== jobId.value && field?.matches('.job input, .job textarea, .job select')) field.blur();
    view.value = to;
    jobId.value = id;
    const hash = `#${to}${id ? `/${id}` : ''}`;
    if (location.hash !== hash) location.hash = hash;
    if (to === 'jobs' && before !== 'jobs') useJobsStore().load();
  }
  const openJob = (id) => go(view.value === 'activity' ? 'today' : view.value, id);
  const closeJob = () => go(view.value);
  window.addEventListener('hashchange', () => {
    const at = readAddress();
    if (at.view !== view.value || at.jobId !== jobId.value) go(at.view, at.jobId);
  });

  function toggleTheme() {
    theme.value = theme.value === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme.value;
    localStorage.setItem('jb-theme', theme.value);
  }

  return {
    usage, quota, quotaKnown, needsKey, writing, sourceHealth, responseRate, warnings, panelsLoaded, runs, runsLoaded, needsVisa, view, jobId, theme,
    loadRuns, loadProfile, loadView, refreshPanels, refresh, jobChanged, go, openJob, closeJob, toggleTheme,
  };
});
