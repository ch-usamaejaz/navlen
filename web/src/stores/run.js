// Starting a pipeline run from the dashboard, and following it until it ends.
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { api, post } from '../api.js';
import { useAppStore } from './app.js';
import { useUiStore } from './ui.js';

export const useRunStore = defineStore('run', () => {
  const running = ref(false);
  const startedAt = ref(null);
  const now = ref(Date.now());
  const log = ref([]);
  const minimized = ref(true); // the log is put away until you start a run or ask for it
  const confirm = ref(null); // what's left of the free quota, or today's spend: shown before a second run in a day
  let timer = null;

  const elapsed = computed(() => (startedAt.value ? Math.max(0, Math.floor((now.value - startedAt.value) / 1000)) : 0));

  /** On page load: follow a run that is already going. */
  async function check() {
    const s = await api('/run-status').catch(() => null);
    if (s?.running) follow(s.startedAt);
  }

  /** The Run button: asks first when today's run already happened. */
  async function request() {
    let s;
    try { s = await api('/run-status'); } catch (e) {
      useUiStore().showToast(`Couldn't reach the server: ${e.message}`);
      return;
    }
    if (s.running) return follow(s.startedAt);
    if (s.ranToday) {
      confirm.value = {
        quota: s.quota, cost: s.todayCostUsd || 0,
        fullScoreBudget: s.fullScoreBudget, dailyBudgetUsd: s.dailyBudgetUsd,
      };
      return;
    }
    await start();
  }

  async function start() {
    confirm.value = null;
    try {
      const r = await post('/run-apply');
      follow(r.startedAt || Date.now());
      showLog();
    } catch (e) {
      useUiStore().showToast(e.message.includes('409') ? 'A run is already going.' : `Couldn't start the run: ${e.message}`);
    }
  }

  function follow(at) {
    running.value = true;
    startedAt.value = new Date(at).getTime();
    now.value = Date.now();
    clearInterval(timer);
    timer = setInterval(poll, 2000);
  }

  async function poll() {
    now.value = Date.now();
    let s;
    try { s = await api('/run-status'); } catch { return stop(); }
    if (!minimized.value) log.value = s.logTail || [];
    if (!s.running) finished(s.lastPipelineRun);
  }

  function stop() {
    clearInterval(timer);
    timer = null;
    running.value = false;
    startedAt.value = null;
  }

  function finished(last) {
    stop();
    const outcome = last?.status;
    useUiStore().showToast(
      outcome === 'failed' ? `The run failed: ${last.error || 'the log has the details'}`
        : outcome === 'partial' ? 'The run finished with some problems; the log has the details'
          : 'The run is done'
    );
    useAppStore().refresh().catch(() => {});
  }

  const showLog = () => { minimized.value = false; };

  return { running, startedAt, elapsed, log, minimized, confirm, check, request, start, showLog };
});
