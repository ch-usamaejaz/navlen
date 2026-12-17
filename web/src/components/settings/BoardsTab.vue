<script setup>
import { onMounted, reactive, ref } from 'vue';
import { api, post } from '../../api.js';
import { ago, sourceName } from '../../format.js';
import ArmedButton from '../ArmedButton.vue';
import NavIcon from '../NavIcon.vue';
import { rowActions } from './rows.js';

const BOARD_URLS = {
  greenhouse: (slug) => `https://boards.greenhouse.io/${slug}`,
  ashby: (slug) => `https://jobs.ashbyhq.com/${slug}`,
  lever: (slug) => `https://jobs.lever.co/${slug}`,
};

const rows = ref(null);
const error = ref('');
const addError = ref('');
const form = reactive({ company: '', ats: 'greenhouse', slug: '' });
const { toggle, remove } = rowActions('/config/boards', rows);

async function load() {
  try { rows.value = await api('/config/boards'); } catch (e) { error.value = e.message; }
}
onMounted(load);

async function add() {
  addError.value = '';
  try {
    await post('/config/boards', { ...form });
    form.company = '';
    form.slug = '';
    await load();
  } catch (e) { addError.value = e.message; }
}
</script>

<template>
  <p v-if="error" class="error">{{ error }}</p>
  <p v-else-if="!rows" class="quiet">Loading…</p>
  <template v-else>
    <form class="set-add field" @submit.prevent="add">
      <input v-model="form.company" placeholder="Company" required aria-label="Company">
      <select v-model="form.ats" aria-label="Board type">
        <option v-for="(_, key) in BOARD_URLS" :key="key" :value="key">{{ sourceName(key) }}</option>
      </select>
      <input v-model="form.slug" placeholder="Board id or address" required spellcheck="false" aria-label="Board id">
      <button type="submit" class="btn small">Add board</button>
    </form>
    <p class="set-help">The board id is the part after boards.greenhouse.io/, jobs.ashbyhq.com/ or jobs.lever.co/. You can paste the whole address.
      A board that answers "not found" on 3 runs in a row is switched off.</p>
    <p v-if="addError" class="error">{{ addError }}</p>
    <table class="set-table">
      <thead><tr><th>Company</th><th>Type</th><th>Board</th><th>Last run</th><th>On</th><th><span class="sr">Delete</span></th></tr></thead>
      <tbody>
        <tr v-for="b in rows" :key="b.id" :class="{ 'set-off': !b.enabled }">
          <td>{{ b.company }}</td>
          <td>{{ sourceName(b.ats) }}</td>
          <td><a :href="BOARD_URLS[b.ats]?.(b.slug) || '#'" target="_blank" rel="noopener">{{ b.slug }}</a></td>
          <td>
            <span v-if="b.lastError" class="set-bad" :title="b.lastError">{{ b.lastError.slice(0, 40) }}{{ b.consecutiveFailures ? `, failed ${b.consecutiveFailures} times` : '' }}</span>
            <template v-else-if="b.lastRunAt">{{ b.lastCount }} jobs, {{ ago(b.lastRunAt) }}</template>
            <span v-else class="quiet">not run yet</span>
          </td>
          <td><input type="checkbox" :checked="b.enabled" aria-label="board on" @change="toggle(b, $event.target)"></td>
          <td><ArmedButton class="btn small line icon-only" confirm-label="Delete?" title="Delete this board" aria-label="Delete this board" :action="() => remove(b)"><NavIcon name="close" /></ArmedButton></td>
        </tr>
        <tr v-if="!rows.length"><td colspan="6" class="quiet">No company boards yet.</td></tr>
      </tbody>
    </table>
  </template>
</template>
