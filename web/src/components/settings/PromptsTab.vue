<script>
// Kept while the page is open: the kind shown and unsaved edits per kind.
const remembered = { kind: 'full_score', drafts: {} };
</script>

<script setup>
// The instructions Gemini follows, versioned: saving makes a new version.
import { computed, nextTick, onMounted, ref } from 'vue';
import { api, post } from '../../api.js';
import { when } from '../../format.js';

const data = ref(null);
const error = ref('');
const kind = ref(remembered.kind);
const text = ref('');
const note = ref('');
const flash = ref('');
const preview = ref(null);
const busy = ref(false);
const editor = ref(null);

const k = computed(() => data.value?.kinds.find((x) => x.kind === kind.value) ?? data.value?.kinds[0]);
const active = computed(() => k.value?.versions.find((v) => v.active));
const activeBody = computed(() => active.value?.body ?? k.value?.default ?? '');
const nextVersion = computed(() => Math.max(0, ...(k.value?.versions || []).map((v) => v.version)) + 1);
const edited = computed(() => text.value.trim() !== activeBody.value.trim());

function show(next) {
  kind.value = next;
  remembered.kind = next;
  text.value = remembered.drafts[next] ?? activeBody.value;
  preview.value = null;
}

function onEdit() {
  if (edited.value) remembered.drafts[kind.value] = text.value;
  else delete remembered.drafts[kind.value];
  flash.value = '';
}

function setText(value) {
  text.value = value;
  onEdit();
  editor.value?.focus();
}

async function insertPlaceholder(name) {
  const ta = editor.value;
  ta.setRangeText(`{{${name}}}`, ta.selectionStart, ta.selectionEnd, 'end');
  text.value = ta.value;
  onEdit();
  await nextTick();
  ta.focus();
}

function reloaded(r, message) {
  data.value = r;
  delete remembered.drafts[kind.value];
  text.value = activeBody.value;
  flash.value = message;
}

async function save() {
  error.value = '';
  busy.value = true;
  try {
    const r = await post(`/prompts/${kind.value}`, { body: text.value, note: note.value });
    note.value = '';
    reloaded(r, `Saved as v${r.saved.version}`);
  } catch (e) { error.value = e.message; } finally { busy.value = false; }
}

async function activate(v) {
  error.value = '';
  try {
    const r = await post(`/prompts/${kind.value}/${v.id}/activate`, {});
    reloaded(r, `v${r.activated.version} is active`);
  } catch (e) { error.value = e.message; }
}

async function showPreview() {
  error.value = '';
  busy.value = true;
  try { preview.value = await post(`/prompts/${kind.value}/preview`, { body: text.value }); } catch (e) { error.value = e.message; } finally { busy.value = false; }
}

onMounted(async () => {
  try {
    data.value = await api('/prompts');
    show(k.value.kind);
  } catch (e) { error.value = e.message; }
});

const placeholder = (name) => `{{${name}}}`;

const tabLabel = (x) => {
  const v = x.versions.find((y) => y.active)?.version ?? 1;
  const draft = x.kind === kind.value ? edited.value : remembered.drafts[x.kind] != null;
  return `v${v}${draft ? ', edited' : ''}`;
};
</script>

<template>
  <p v-if="!data && error" class="error">{{ error }}</p>
  <p v-else-if="!data" class="quiet">Loading…</p>
  <template v-else>
    <p class="set-intro">The instructions Gemini follows. Your resume, your profile, the posting, the writing rules and the
      answer format are added around them, so an edit here can't break the format of the answer. Saving makes a new
      version, used from the next score on.</p>
    <div class="set-kinds" role="group" aria-label="Prompts">
      <button v-for="x in data.kinds" :key="x.kind" type="button" class="btn small line" :aria-pressed="x.kind === k.kind" @click="show(x.kind)">
        {{ x.label }} <span class="set-count">{{ tabLabel(x) }}</span>
      </button>
    </div>
    <p class="set-help">{{ k.help }}</p>
    <div class="prompt-edit field">
      <textarea ref="editor" v-model="text" rows="20" spellcheck="false" :aria-label="`${k.label} prompt`" @input="onEdit"></textarea>
      <aside class="prompt-ph">
        <h4>Placeholders</h4>
        <p class="set-help">Filled in from your profile. Click one to insert it.</p>
        <ul>
          <li v-for="(desc, name) in data.placeholders" :key="name">
            <button type="button" class="text-btn" @click="insertPlaceholder(name)"><code v-text="placeholder(name)"></code></button><span>{{ desc }}</span>
          </li>
        </ul>
      </aside>
    </div>
    <div class="prompt-actions field">
      <input v-model="note" type="text" maxlength="200" placeholder="What changed, like stricter visa caps" aria-label="Version note">
      <button type="button" class="btn small" :disabled="!edited || busy" @click="save">Save as v{{ nextVersion }}</button>
      <button type="button" class="btn small line" :disabled="busy" title="The whole prompt this text would send for your newest scored job" @click="showPreview">Preview</button>
      <button type="button" class="btn small line" :disabled="!edited" title="Throw the edits away and show the active version" @click="setText(activeBody)">Undo edits</button>
      <button type="button" class="btn small line" title="Put the built-in prompt in the editor. Nothing changes until you save it." @click="setText(k.default)">Load the built-in prompt</button>
      <span v-if="flash" class="set-saved">{{ flash }}</span>
      <span v-else-if="edited" class="quiet">Not saved yet</span>
    </div>
    <p v-if="error" class="error">{{ error }}</p>
    <div v-if="preview" class="prompt-preview">
      <div class="prompt-preview-head">
        <span>The prompt for <strong>{{ preview.job.title }}</strong>{{ preview.job.company ? ` at ${preview.job.company}` : '' }},
          {{ preview.chars.toLocaleString('en-GB') }} characters</span>
        <button type="button" class="text-btn" @click="preview = null">Hide</button>
      </div>
      <pre tabindex="0" role="group" aria-label="The whole prompt">{{ preview.prompt }}</pre>
    </div>
    <h4 class="set-subhead">Versions</h4>
    <table class="set-table">
      <thead><tr><th>Version</th><th>Saved</th><th>Note</th><th>Used by</th><th><span class="sr">Actions</span></th></tr></thead>
      <tbody>
        <tr v-for="v in k.versions" :key="v.id">
          <td>v{{ v.version }} <strong v-if="v.active">in use</strong></td>
          <td>{{ when(v.createdAt) }}</td>
          <td class="set-note">{{ v.note || '' }}</td>
          <td><template v-if="v.uses">{{ v.uses }} job{{ v.uses === 1 ? '' : 's' }}</template><span v-else class="quiet">none yet</span></td>
          <td class="set-right">
            <button type="button" class="text-btn" title="Put this version in the editor" @click="setText(v.body)">Load</button>
            <button v-if="!v.active" type="button" class="text-btn" title="Use this version from the next score" @click="activate(v)">Use this one</button>
          </td>
        </tr>
      </tbody>
    </table>
  </template>
</template>
