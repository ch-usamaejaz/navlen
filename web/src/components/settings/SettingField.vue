<script setup>
// One runtime setting: saved as soon as it changes, with a reset to the default.
import { computed, inject, ref, watch } from 'vue';
import { del, put } from '../../api.js';

const props = defineProps({ setting: { type: Object, required: true } });
const markListChanged = inject('markListChanged', () => {});

// Settings that change which jobs the dashboard lists.
const LIST_KEYS = new Set(['run.maxPerCompany', 'run.expireAfterDays', 'run.matchScore']);

const s = props.setting;
const isList = s.type === 'list' || s.type === 'models';
const isJson = s.type === 'pricing' || s.type === 'limits';
const toInput = () => (isList ? s.value.join(', ') : isJson ? JSON.stringify(s.value, null, 2) : s.value);
const draft = ref(toInput());
watch(() => s.value, () => { draft.value = toInput(); });
const error = ref('');
const saved = ref(false);
const changed = computed(() => JSON.stringify(s.value) !== JSON.stringify(s.default));
const id = `set-${s.key}`;
const defaultText = computed(() => {
  if (s.type === 'bool') return s.default ? 'on' : 'off';
  if (isList) return s.default.join(', ');
  if (isJson) return 'none';
  return s.default === '' ? 'empty' : String(s.default);
});

function flash() {
  error.value = '';
  saved.value = true;
  setTimeout(() => { saved.value = false; }, 1500);
}

async function save() {
  try {
    const r = await put(`/settings/${encodeURIComponent(s.key)}`, { value: draft.value });
    s.value = r.value;
    draft.value = toInput();
    if (LIST_KEYS.has(s.key)) markListChanged();
    flash();
  } catch (e) {
    error.value = e.message;
  }
}

async function reset() {
  try {
    const r = await del(`/settings/${encodeURIComponent(s.key)}`);
    s.value = r.value;
    draft.value = toInput();
    markListChanged();
    flash();
  } catch (e) {
    error.value = e.message;
  }
}

const INPUT_TYPES = { int: 'number', number: 'number', time: 'time', email: 'email', url: 'url' };
</script>

<template>
  <div class="set-row" :class="{ 'set-row-bool': s.type === 'bool' }" :data-key="s.key">
    <div class="set-what">
      <label :for="id">{{ s.label }}<span v-if="changed" class="set-changed" title="Changed from the default">changed</span></label>
      <p v-if="s.help" class="set-help">{{ s.help }}</p>
    </div>
    <div class="set-control field">
      <input v-if="s.type === 'bool'" :id="id" v-model="draft" type="checkbox" @change="save">
      <textarea v-else-if="isJson" :id="id" v-model="draft" rows="3" spellcheck="false" @change="save"></textarea>
      <input v-else-if="s.type === 'model'" :id="id" v-model="draft" type="text" list="set-models" spellcheck="false" @change="save">
      <input v-else-if="INPUT_TYPES[s.type]" :id="id" v-model="draft" :type="INPUT_TYPES[s.type]" :min="s.min" :max="s.max"
        :step="s.type === 'int' ? 1 : s.type === 'number' ? 0.01 : undefined"
        :placeholder="s.type === 'email' ? 'the Gmail address in .env' : undefined" @change="save">
      <input v-else :id="id" v-model="draft" type="text" :spellcheck="!isList" @change="save">
      <button v-if="changed" type="button" class="text-btn" :title="`Back to the default (${defaultText})`" @click="reset">Reset</button>
      <span v-if="saved" class="set-saved">Saved</span>
    </div>
    <p v-if="error" class="error">{{ error }}</p>
  </div>
</template>
