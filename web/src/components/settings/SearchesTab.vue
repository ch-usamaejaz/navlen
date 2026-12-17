<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { api, post } from '../../api.js';
import { ago, sourceName } from '../../format.js';
import ArmedButton from '../ArmedButton.vue';
import NavIcon from '../NavIcon.vue';
import { rowActions } from './rows.js';

const LEVELS = [['', 'Any level'], ['4', 'Mid-senior (4)'], ['5', 'Director (5)'], ['4,5', 'Mid-senior + director']];
const NOTES = {
  jooble: 'Location is optional (a country or city).',
  adzuna: 'Location is ignored: each search runs in every country listed under Sources on the General tab.',
  linkedin: 'Location is a LinkedIn location ("Worldwide", "Germany", "European Union"). LinkedIn rate-limits; about 15 searches a run is safe.',
};

const rows = ref(null);
const sources = ref([]); // which sources are on, and what they still need
const error = ref('');
const addError = ref('');
const form = reactive({ source: 'jooble', keywords: '', location: '', level: '' });
const { toggle, remove } = rowActions('/config/searches', rows);

async function load() {
  try { rows.value = await api('/config/searches'); } catch (e) { error.value = e.message; }
}
onMounted(load);
onMounted(async () => { sources.value = await api('/config/sources').catch(() => []); });

/** Why a source's searches don't run, or nothing. */
function whyOff(name) {
  const s = sources.value.find((x) => x.name === name);
  if (s && !s.enabled) return 'Switched off: these only run once you switch it on under Job sources, on the General tab.';
  return s?.needs ? `These don't run yet: it needs ${s.needs}.` : '';
}

/** The sources to show searches for. LinkedIn's only where it is used. */
const shown = computed(() => Object.keys(NOTES).filter((name) => name !== 'linkedin' || sources.value.some((s) => s.name === name)));
const bySource = computed(() => Object.fromEntries(shown.value.map((name) => [name, (rows.value || []).filter((r) => r.source === name)])));

async function add() {
  addError.value = '';
  try {
    await post('/config/searches', {
      source: form.source, keywords: form.keywords, location: form.location,
      params: form.source === 'linkedin' && form.level ? { f_E: form.level } : null,
    });
    form.keywords = '';
    form.location = '';
    await load();
  } catch (e) { addError.value = e.message; }
}
</script>

<template>
  <p v-if="error" class="error">{{ error }}</p>
  <p v-else-if="!rows" class="quiet">Loading…</p>
  <template v-else>
    <form class="set-add field" @submit.prevent="add">
      <select v-model="form.source" aria-label="Source">
        <option v-for="key in shown" :key="key" :value="key">{{ sourceName(key) }}</option>
      </select>
      <input v-model="form.keywords" placeholder="Keywords, like vue engineer" required aria-label="Keywords">
      <input v-model="form.location" placeholder="Location" aria-label="Location">
      <select v-if="form.source === 'linkedin'" v-model="form.level" aria-label="Seniority level">
        <option v-for="[value, text] in LEVELS" :key="value" :value="value">{{ text }}</option>
      </select>
      <button type="submit" class="btn small">Add search</button>
    </form>
    <p v-if="addError" class="error">{{ addError }}</p>
    <template v-for="(list, source) in bySource" :key="source">
      <h4 class="set-subhead">{{ sourceName(source) }}
        <span class="quiet">{{ list.filter((q) => q.enabled).length }} of {{ list.length }} on</span></h4>
      <p v-if="whyOff(source)" class="set-help"><strong>{{ whyOff(source) }}</strong></p>
      <p class="set-help">{{ NOTES[source] || '' }}</p>
      <table class="set-table">
        <thead><tr><th>Keywords</th><th>Location</th><th v-if="source === 'linkedin'">Level</th><th>Last run</th><th>On</th><th><span class="sr">Delete</span></th></tr></thead>
        <tbody>
          <tr v-for="q in list" :key="q.id" :class="{ 'set-off': !q.enabled }">
            <td>{{ q.keywords }}</td>
            <td>{{ q.location || 'any' }}</td>
            <td v-if="source === 'linkedin'">{{ q.params?.f_E || 'any' }}</td>
            <td>
              <span v-if="q.lastError" class="set-bad" :title="q.lastError">{{ q.lastError.slice(0, 40) }}</span>
              <template v-else-if="q.lastRunAt">{{ q.lastCount }} jobs, {{ ago(q.lastRunAt) }}</template>
              <span v-else class="quiet">not run yet</span>
            </td>
            <td><input type="checkbox" :checked="q.enabled" aria-label="search on" @change="toggle(q, $event.target)"></td>
            <td><ArmedButton class="btn small line icon-only" confirm-label="Delete?" title="Delete this search" aria-label="Delete this search" :action="() => remove(q)"><NavIcon name="close" /></ArmedButton></td>
          </tr>
          <tr v-if="!list.length"><td colspan="6" class="quiet">No searches here.</td></tr>
        </tbody>
      </table>
    </template>
  </template>
</template>
