<script setup>
// Who the scores and applications are for: each field saves as soon as it changes.
import { computed, inject, onMounted, reactive, ref } from 'vue';
import { api, put } from '../../api.js';
import { formatDay, homeCountry } from '../../format.js';
import { useResumeStore } from '../../stores/resume.js';
import { useUiStore } from '../../stores/ui.js';
import ResumeUpload from '../ResumeUpload.vue';

const ui = useUiStore();
const mine = useResumeStore();
/** The resume has a screen of its own, and one dialog at a time is enough. */
const toResume = () => { ui.settingsTab = null; };
onMounted(() => mine.load());
const markListChanged = inject('markListChanged', () => {});
const fields = ref(null);
const error = ref('');
const drafts = reactive({});
const errors = reactive({});
const saved = reactive({});

// A field that starts out empty has nothing to go back to.
const changed = (f) => !['""', '[]', JSON.stringify(f.value)].includes(JSON.stringify(f.default));
const toInput = (f) => (f.type === 'lines' ? f.value.join('\n') : f.type === 'list' ? f.value.join(', ') : f.value);

onMounted(async () => {
  try {
    ({ fields: fields.value } = await api('/candidate-profile'));
    for (const f of fields.value) drafts[f.key] = toInput(f);
  } catch (e) { error.value = e.message; }
});

const groups = computed(() => [...new Set((fields.value || []).map((f) => f.group))]);

async function save(f, value) {
  try {
    const r = await put('/candidate-profile', { [f.key]: value });
    f.value = r.profile[f.key];
    drafts[f.key] = toInput(f); // the cleaned-up value
    errors[f.key] = '';
    saved[f.key] = true;
    setTimeout(() => { saved[f.key] = false; }, 1500);
    if (f.key === 'homeCountry') {
      homeCountry.value = f.value || null;
      markListChanged();
    }
  } catch (e) {
    errors[f.key] = e.message;
  }
}

const rows = (f) => (f.type === 'lines' ? Math.min(10, Math.max(3, f.value.length + 1)) : f.value.join(', ').length > 70 ? 3 : 1);
</script>

<template>
  <p v-if="error" class="error">{{ error }}</p>
  <p v-else-if="!fields" class="quiet">Loading…</p>
  <template v-else>
    <p class="set-intro">Who the scores and applications are for. The filters use where you are, the prompts use the
      rest through their <span v-pre>{{placeholders}}</span>, and every letter and resume follows the writing rules.
      Changes count from the next score.</p>
    <section class="set-group" aria-labelledby="your-resume">
      <div class="set-row">
        <div class="set-what">
          <h4 id="your-resume">Your resume</h4>
          <p v-if="mine.mine?.resume" class="set-help">{{ mine.mine.file }}, last changed on {{ formatDay(mine.mine.changedAt) }}. Every score, letter and resume starts from it.</p>
          <p v-else class="set-help">There's none yet. Upload it as a PDF or Word file.</p>
          <p v-if="mine.error" class="error" role="alert">{{ mine.error }}</p>
        </div>
        <div class="set-control acts">
          <button v-if="mine.mine?.resume" type="button" class="btn small line" @click="mine.edit().then(toResume)">Change it</button>
          <ResumeUpload line small @read="toResume">{{ mine.reading ? 'Reading it' : mine.mine?.resume ? 'Upload a new one' : 'Upload it' }}</ResumeUpload>
        </div>
      </div>
    </section>
    <fieldset v-for="group in groups" :key="group" class="set-group">
      <legend>{{ group }}</legend>
      <div v-for="f in fields.filter((x) => x.group === group)" :key="f.key" class="set-row"
        :class="{ 'set-row-bool': f.type === 'bool', 'set-row-wide': f.type === 'lines' || f.key === 'framing' }">
        <div class="set-what">
          <label :for="`prof-${f.key}`">
            {{ f.label }}
            <span v-if="f.type === 'list'" class="quiet">comma-separated</span>
            <span v-else-if="f.type === 'lines'" class="quiet">one per line</span>
            <span v-if="changed(f)" class="set-changed" title="Changed from the default">changed</span>
          </label>
          <p v-if="f.help" class="set-help">{{ f.help }}</p>
        </div>
        <div class="set-control field">
          <input v-if="f.type === 'bool'" :id="`prof-${f.key}`" v-model="drafts[f.key]" type="checkbox" @change="save(f, drafts[f.key])">
          <textarea v-else-if="f.type === 'lines' || f.type === 'list'" :id="`prof-${f.key}`" v-model="drafts[f.key]" :rows="rows(f)"
            :spellcheck="f.type !== 'list'" @change="save(f, drafts[f.key])"></textarea>
          <input v-else :id="`prof-${f.key}`" v-model="drafts[f.key]" type="text" :maxlength="f.max || 200" @change="save(f, drafts[f.key])">
          <button v-if="changed(f)" type="button" class="text-btn" title="Back to the default" @click="save(f, f.default)">Reset</button>
          <span v-if="saved[f.key]" class="set-saved">Saved</span>
        </div>
        <p v-if="errors[f.key]" class="error">{{ errors[f.key] }}</p>
      </div>
    </fieldset>
  </template>
</template>
