<script setup>
// Search at the top of the panel. It looks through every job, and it says which filters are on.
import { computed, ref, watch } from 'vue';
import { isPhone } from '../../media.js';
import { useAppStore } from '../../stores/app.js';
import { useJobsStore } from '../../stores/jobs.js';
import NavIcon from '../NavIcon.vue';

const app = useAppStore();
const jobs = useJobsStore();
const words = ref(jobs.filters.search);
let timer;
function type() {
  clearTimeout(timer);
  timer = setTimeout(() => jobs.filter({ search: words.value.trim() }), 300);
}
watch(() => jobs.filters.search, (v) => { if (v !== words.value.trim()) words.value = v; });

/** The quick filters that are on, in their own words; any other is told in the sentence below. */
const on = computed(() => jobs.chips.filter((c) => c.on).map((c) => c.text).join(', ') || (jobs.isFiltered && !jobs.filters.search ? 'Filtered' : ''));
function clear() {
  clearTimeout(timer);
  words.value = '';
  jobs.clear();
}
</script>

<template>
  <div class="search" role="search">
    <NavIcon name="arrow" :size="20" class="search-mark" />
    <input id="searchInput" v-model="words" type="search" :class="{ 'is-filtered': on }" :placeholder="on || 'Search jobs, companies, places'" :aria-label="on ? `Search jobs. Showing: ${on}` : 'Search jobs, companies, places'"
      autocomplete="off" title="Search (Ctrl K)" @focus="isPhone && app.view === 'today' && jobs.showAll()" @input="type" @keydown.esc="(words || app.view === 'jobs') && clear()">
    <button v-if="app.view === 'jobs' || words" type="button" aria-label="Back to today's route" title="Back to today's route (Esc)" @click="clear"><NavIcon name="close" :size="18" /></button>
  </div>
</template>
