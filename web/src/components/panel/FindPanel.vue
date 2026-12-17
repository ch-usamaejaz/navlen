<script setup>
// The list of jobs your search or a filter found. The same jobs are lit on the map. Tick some to change
// them together, or go through their applications one by one.
import { computed, nextTick, ref, watch } from 'vue';
import { companyName, isGone, shortPlace, stageLabel, stageOf } from '../../format.js';
import { useAppStore } from '../../stores/app.js';
import { useJobsStore } from '../../stores/jobs.js';
import { usePipelineStore } from '../../stores/pipeline.js';
import { useStreetStore } from '../../stores/street.js';
import { useUiStore } from '../../stores/ui.js';
import CompanyLogo from '../CompanyLogo.vue';
import FilterSentence from './FilterSentence.vue';

const app = useAppStore();
const jobs = useJobsStore();
const pipeline = usePipelineStore();
const street = useStreetStore();
const ui = useUiStore();

const list = ref(null);
// Keep the job you opened in sight.
watch(() => app.jobId, async () => {
  await nextTick();
  list.value?.querySelector('.hit.is-open')?.scrollIntoView({ block: 'nearest' });
}, { immediate: true });

const heading = computed(() => {
  if (jobs.error) return "The jobs didn't load";
  if (!jobs.loaded) return 'Looking';
  return `${jobs.total.toLocaleString('en-GB')} ${jobs.total === 1 ? 'job' : 'jobs'}`;
});
/** Under the score: where it stands, or that it only had a first look. */
function standing(job) {
  const stage = stageOf(job);
  if (isGone(job)) return 'Not open';
  if (stage !== 'found') return job.status === 'skipped' ? 'Skipped' : stageLabel(stage);
  return job.needsText ? 'No text yet' : job.stage === 'quick' ? 'First look' : '';
}

const BULK = [['skipped', 'Skip'], ['interested', 'Interested'], ['applied', 'Applied'], ['new', 'Back to new']];
const changing = ref(false); // the ticked jobs are being saved
async function bulk(status) {
  changing.value = true;
  try { await jobs.bulkUpdate(status); } catch (e) { ui.showToast(e.message); } finally { changing.value = false; }
}
const tick = (id, on) => (on ? jobs.selected.add(id) : jobs.selected.delete(id));
</script>

<template>
  <div class="finder">
  <header class="found">
    <h1 class="title" aria-live="polite">{{ heading }}</h1>
    <p v-if="jobs.error">{{ jobs.error.replace(/\.$/, '') }}. <template v-if="!pipeline.noDatabase">Is the server running? Start it with <code>npm run server</code>.</template></p>
    <template v-else>
      <FilterSentence />
      <button v-if="jobs.toApply.length" type="button" class="btn small line" :title="`Shows the letter and resume of the ${jobs.toApply.length} that are scored in full`" @click="street.start(jobs.toApply, jobs.toApply.includes(app.jobId) ? app.jobId : undefined)">Apply one by one</button>
    </template>
  </header>

  <div class="panel-body hits-body">
    <p v-if="jobs.loaded && !jobs.list.length && !jobs.error" class="hits-none">Nothing fits that. Change a part of the sentence to see more.</p>
    <ol ref="list" class="hits" :class="{ 'is-ticking': jobs.selected.size }">
      <li v-for="job in jobs.list" :key="job.id" class="hit" :class="{ 'is-open': app.jobId === job.id }">
        <label class="hit-tick"><CompanyLogo :job="job" :size="40" /><input type="checkbox" :checked="jobs.selected.has(job.id)" :aria-label="`Tick ${job.title} at ${companyName(job)}`" @change="tick(job.id, $event.target.checked)"></label>
        <a :href="`#jobs/${job.id}`" :aria-current="app.jobId === job.id || undefined">
          <span><b>{{ companyName(job) }}</b><small>{{ job.title }}<br>{{ shortPlace(job) }}</small></span>
          <span class="hit-score num"><em :class="{ 'is-quick': job.stage === 'quick' }">{{ job.score ?? '–' }}</em><small>{{ standing(job) }}</small></span>
        </a>
      </li>
    </ol>
    <p v-if="jobs.total > jobs.list.length && jobs.list.length" class="panel-note">These are the best {{ jobs.list.length }}. Narrow the sentence to see the others.</p>
  </div>

  <div v-if="jobs.selected.size" class="bulk" role="group" aria-label="The ticked jobs">
    <p><b>{{ jobs.selected.size }} ticked</b><button type="button" class="text-btn" :disabled="changing" @click="jobs.selected.clear()">Clear</button></p>
    <p class="acts"><button v-for="[status, text] in BULK" :key="status" type="button" class="btn small line" :disabled="changing" @click="bulk(status)">{{ text }}</button></p>
  </div>
  </div>
</template>
