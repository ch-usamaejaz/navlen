<script>
// The kind of rule shown, kept while the page is open.
const remembered = { kind: null };
</script>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { api, post } from '../../api.js';
import ArmedButton from '../ArmedButton.vue';
import NavIcon from '../NavIcon.vue';
import { rowActions } from './rows.js';

const data = ref(null);
const rules = ref([]);
const error = ref('');
const addError = ref('');
const kind = ref(null);
const form = reactive({ pattern: '', is_regex: false, note: '' });
const test = ref(null);
const { toggle, remove } = rowActions('/config/rules', rules);

async function load() {
  try {
    const r = await api('/config/rules');
    data.value = r.kinds;
    rules.value = r.rules;
    const keys = Object.keys(r.kinds);
    kind.value = remembered.kind && r.kinds[remembered.kind] ? remembered.kind : keys[0];
  } catch (e) { error.value = e.message; }
}
onMounted(load);

function show(k) {
  kind.value = k;
  remembered.kind = k;
  test.value = null;
  addError.value = '';
}

const list = computed(() => rules.value.filter((r) => r.kind === kind.value));
const onCount = (k) => rules.value.filter((r) => r.kind === k && r.enabled).length;

async function runTest() {
  addError.value = '';
  try {
    test.value = await post('/config/rules/test', { kind: kind.value, pattern: form.pattern, is_regex: form.is_regex });
  } catch (e) { addError.value = e.message; }
}

async function add() {
  addError.value = '';
  try {
    await post('/config/rules', { kind: kind.value, ...form });
    form.pattern = '';
    form.note = '';
    form.is_regex = false;
    test.value = null;
    await load();
  } catch (e) { addError.value = e.message; }
}
</script>

<template>
  <p v-if="error" class="error">{{ error }}</p>
  <p v-else-if="!data" class="quiet">Loading…</p>
  <template v-else>
    <div class="set-kinds" role="group" aria-label="Kinds of rule">
      <button v-for="(k, key) in data" :key="key" type="button" class="btn small line" :aria-pressed="key === kind" @click="show(key)">
        {{ k.label }} <span class="set-count">{{ onCount(key) }}</span>
      </button>
    </div>
    <p class="set-help">
      <template v-if="kind === 'engineering_signal'">A job is kept only if its title, tags or the start of its description contain at least one of these.</template>
      <template v-else>A job is rejected when its {{ data[kind].appliesTo }} matches any of these.</template>
      A word or phrase matches whole words only, ignoring case ("intern" doesn't match "internal"). Tick <em>regex</em> for a
      JavaScript regular expression (also case-insensitive).
    </p>
    <form class="set-add field" @submit.prevent="add">
      <input v-model="form.pattern" placeholder="Word, phrase or regex" required spellcheck="false" aria-label="Pattern">
      <label class="set-inline"><input v-model="form.is_regex" type="checkbox"> regex</label>
      <input v-model="form.note" placeholder="Note" aria-label="Note">
      <button type="button" class="btn small line" @click="runTest">Test</button>
      <button type="submit" class="btn small">Add rule</button>
    </form>
    <p v-if="addError" class="error">{{ addError }}</p>
    <div v-if="test" class="set-test">
      <strong>Matches {{ test.matched }} of {{ test.checked }} {{ test.field }}s seen in the last 14 days.</strong>
      <ul v-if="test.examples.length"><li v-for="(t, i) in test.examples" :key="i">{{ t }}</li></ul>
    </div>
    <table class="set-table">
      <thead><tr><th>Pattern</th><th>Type</th><th>Note</th><th>On</th><th><span class="sr">Delete</span></th></tr></thead>
      <tbody>
        <tr v-for="r in list" :key="r.id" :class="{ 'set-off': !r.enabled }">
          <td><code>{{ r.pattern }}</code></td>
          <td>{{ r.is_regex ? 'regex' : 'words' }}</td>
          <td>{{ r.note || '' }}</td>
          <td><input type="checkbox" :checked="r.enabled" aria-label="rule on" @change="toggle(r, $event.target)"></td>
          <td><ArmedButton class="btn small line icon-only" confirm-label="Delete?" title="Delete this rule" aria-label="Delete this rule" :action="() => remove(r)"><NavIcon name="close" /></ArmedButton></td>
        </tr>
        <tr v-if="!list.length"><td colspan="5" class="quiet">No rules of this kind.</td></tr>
      </tbody>
    </table>
  </template>
</template>
