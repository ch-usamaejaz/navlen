<script setup>
// The map fills the window. Beside it is one panel: today's route, the list of jobs or what Navlen did. A
// job you open takes its place, or stands next to the list when there's room. Street level lies over all.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import HowDialog from './components/HowDialog.vue';
import KitEditor from './components/KitEditor.vue';
import ResumeDialog from './components/ResumeDialog.vue';
import RunPanel from './components/RunPanel.vue';
import SettingsDialog from './components/SettingsDialog.vue';
import ToastHost from './components/ToastHost.vue';
import MapTools from './components/map/MapTools.vue';
import MapView from './components/map/MapView.vue';
import FindPanel from './components/panel/FindPanel.vue';
import JobPanel from './components/panel/JobPanel.vue';
import LogPanel from './components/panel/LogPanel.vue';
import RoutePanel from './components/panel/RoutePanel.vue';
import SearchField from './components/panel/SearchField.vue';
import SentSign from './components/panel/SentSign.vue';
import StreetView from './components/street/StreetView.vue';
import { isPhone, isWide } from './media.js';
import { useAppStore } from './stores/app.js';
import { useJobsStore } from './stores/jobs.js';
import { usePipelineStore } from './stores/pipeline.js';
import { useRouteStore } from './stores/route.js';
import { useRunStore } from './stores/run.js';
import { useStreetStore } from './stores/street.js';
import { useUiStore } from './stores/ui.js';

const app = useAppStore();
const jobs = useJobsStore();
const pipeline = usePipelineStore();
const route = useRouteStore();
const run = useRunStore();
const street = useStreetStore();
const ui = useUiStore();
const map = ref(null);

const isList = computed(() => app.view === 'jobs');
const isBeside = computed(() => isList.value && isWide.value && !!app.jobId); // a job next to the list

/** How far the panels reach into the map, so a job is never shown behind them. */
const covered = computed(() => (isPhone.value ? 0 : app.view === 'activity' ? 804 : isBeside.value ? 732 : 372));

// --- keys ------------------------------------------------------------------------------------------------

async function focusSearch() {
  if (app.view === 'activity' || (app.jobId && !isBeside.value)) app.go(isList.value ? 'jobs' : 'today');
  await nextTick();
  document.querySelector('#searchInput')?.focus();
}
function onKey(e) {
  if (ui.covered()) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    focusSearch();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
  if (e.key === 'Escape') {
    if (app.jobId) app.closeJob();
    else if (app.view !== 'today') jobs.clear();
  } else if (isList.value && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.target.closest?.('.map')) {
    e.preventDefault();
    jobs.step(e.key === 'ArrowDown' ? 1 : -1);
  }
}

// --- the page as a whole ---------------------------------------------------------------------------------------

// Away for a while: the jobs may have moved since.
let awaySince = null;
function onVisibility() {
  if (document.hidden) awaySince = Date.now();
  else if (awaySince && Date.now() - awaySince > 5 * 60_000) app.refresh().catch(() => {});
}

/** Past the map with the keyboard: on to the first thing to use beside it. */
function skipMap() {
  document.querySelector('#main :is(input, button, a)')?.focus();
}

/** The links in the daily email: ?job=12 opens a job, with &apply=1 what it needs from you and with &kit=1 its editor. */
function openLinked() {
  const query = new URLSearchParams(location.search);
  const id = Number(query.get('job'));
  if (!id) return;
  history.replaceState(null, '', location.pathname);
  app.go('today', id);
  const isWaiting = ['found', 'ready'].includes(pipeline.find(id)?.column);
  if (query.get('apply') && (isWaiting || route.numberOf(id))) street.startAt(id); // an old email may ask for what is done
  else if (query.get('kit')) ui.openKit(id);
}

watch(() => route.everything.length, (n) => { document.title = n ? `(${n}) Navlen` : 'Navlen'; });

onMounted(async () => {
  window.addEventListener('keydown', onKey);
  document.addEventListener('visibilitychange', onVisibility);
  app.loadProfile();
  run.check();
  app.refreshPanels().catch(() => {});
  app.loadRuns().catch(() => {});
  await app.loadView();
  openLinked();
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  document.removeEventListener('visibilitychange', onVisibility);
});
</script>

<template>
  <button type="button" class="skip-link" @click="skipMap">Skip the map</button>
  <MapView ref="map" :covered="covered" />
  <MapTools :map="map" :covered="covered" />

  <main id="main" class="side" :class="{ 'is-wide': app.view === 'activity' }">
    <SentSign v-if="street.sent" />
    <LogPanel v-if="app.view === 'activity'" />
    <template v-else>
      <JobPanel v-if="app.jobId && !isBeside" :job-id="app.jobId" />
      <section v-show="!app.jobId || isBeside" class="panel" :aria-label="isList ? 'Jobs' : 'Today'">
        <SearchField />
        <FindPanel v-if="isList" />
        <RoutePanel v-else />
      </section>
    </template>
  </main>
  <aside v-if="isBeside" class="side is-second" aria-label="The job you opened"><JobPanel :job-id="app.jobId" /></aside>

  <StreetView />
  <KitEditor />
  <ResumeDialog />
  <SettingsDialog />
  <HowDialog />
  <RunPanel />
  <ToastHost />
</template>
