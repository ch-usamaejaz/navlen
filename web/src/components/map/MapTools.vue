<script setup>
// What floats above the map: quick filters, the menu, the colors, and the way back to the route.
import { ref } from 'vue';
import { post } from '../../api.js';
import { isPhone } from '../../media.js';
import { scoresLeft } from '../../quota.js';
import { useAppStore } from '../../stores/app.js';
import { useJobsStore } from '../../stores/jobs.js';
import { useRunStore } from '../../stores/run.js';
import { useUiStore } from '../../stores/ui.js';
import NavIcon from '../NavIcon.vue';

defineProps({
  map: { type: Object, default: null }, // the map, to move it
  covered: { type: Number, required: true }, // how far the panels reach into it
});

const app = useAppStore();
const jobs = useJobsStore();
const run = useRunStore();
const ui = useUiStore();
const menu = ref(null);
const busy = ref('');

/** Do one of the things in the menu and close it. */
async function choose(name, action) {
  menu.value?.hidePopover?.();
  busy.value = name;
  try { await action(); } catch (e) { ui.showToast(e.message); } finally { busy.value = ''; }
}

async function checkGmail() {
  ui.showToast('Reading your last two weeks of replies…');
  const r = await post('/inbox/sync', { days: 14 });
  if (r.ok === false) {
    ui.showToast(`Gmail isn't set up: ${r.message || r.error}`);
    return;
  }
  const fresh = (r.updates || []).filter((u) => !u.eventDeduped);
  const moved = fresh.filter((u) => u.promoted);
  const parts = [`${r.scanned} emails read, ${fresh.length} new repl${fresh.length === 1 ? 'y' : 'ies'} matched`];
  if (moved.length) parts.push(`moved ${moved.map((u) => `${u.company} to ${u.newStatus.replace(/_/g, ' ')}`).join(', ')}`);
  else if (fresh.length) parts.push('nothing certain enough to move a job');
  ui.showToast(parts.join('; '));
  await app.refresh();
}
const money = (n) => `$${Number(n || 0).toFixed(2)}`;
const clock = (s) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`);
</script>

<template>
  <section v-if="jobs.chips.length && (isPhone ? app.view === 'jobs' && !app.jobId : app.view !== 'activity')" class="chips" aria-label="Light up on the map" :style="{ '--covered': `${covered}px` }">
    <button v-for="c in jobs.chips" :key="c.key" type="button" class="chip" :aria-pressed="c.on" @click="c.set">{{ c.text }}<i>{{ c.count }}</i></button>
  </section>

  <div class="tools at-top">
    <button v-if="!isPhone" type="button" :aria-label="app.theme === 'dark' ? 'Day colors' : 'Night colors'" :title="app.theme === 'dark' ? 'Day colors' : 'Night colors'" @click="app.toggleTheme()"><NavIcon :name="app.theme === 'dark' ? 'day' : 'night'" /></button>
    <button type="button" popovertarget="menu" aria-label="Menu" title="Menu"><NavIcon name="menu" /></button>
  </div>
  <nav id="menu" ref="menu" popover class="menu" aria-label="Menu">
    <button id="runNow" type="button" title="Look for new jobs, score them and write applications for the best ones" @click="choose('run', () => (run.running ? run.showLog() : run.request()))">{{ run.running ? 'Show the run' : 'Run now' }}<i v-if="run.running" class="num">{{ clock(run.elapsed) }}</i></button>
    <button type="button" @click="choose('jobs', () => jobs.showAll())">All jobs</button>
    <button type="button" @click="choose('log', () => app.go('activity'))">What Navlen did</button>
    <button type="button" :disabled="busy === 'gmail'" @click="choose('gmail', checkGmail)">Check Gmail for replies</button>
    <hr>
    <button type="button" @click="choose('how', () => { ui.howOpen = true; })">How it works</button>
    <button type="button" @click="choose('settings', () => ui.openSettings())">Settings</button>
    <button v-if="isPhone" type="button" @click="choose('theme', app.toggleTheme)">{{ app.theme === 'dark' ? 'Day colors' : 'Night colors' }}</button>
    <button type="button" :disabled="busy === 'refresh'" @click="choose('refresh', app.refresh)">Refresh</button>
    <button v-if="app.quota" type="button" @click="choose('quota', () => app.go('activity'))">Free scores left<i class="num">{{ scoresLeft(app.quota) }}</i></button>
    <button v-else-if="app.quotaKnown && app.usage" type="button" @click="choose('quota', () => app.go('activity'))">AI cost, 30 days<i class="num">{{ money(app.usage.totals.cost) }}</i></button>
  </nav>

  <div v-if="!isPhone" class="tools at-bottom">
    <button type="button" aria-label="Back to the start of the route" title="Back to the start of the route" @click="map?.locate()"><NavIcon name="locate" /></button>
    <button type="button" aria-label="Closer" title="Closer" :disabled="!map?.canGoIn" @click="map?.zoomIn()"><NavIcon name="plus" /></button>
    <button type="button" aria-label="Further out" title="Further out" :disabled="!map?.canGoOut" @click="map?.zoomOut()"><NavIcon name="minus" /></button>
  </div>
  <p v-if="!isPhone" class="wordmark" aria-hidden="true"><NavIcon name="arrow" :size="18" />Navlen</p>
</template>
