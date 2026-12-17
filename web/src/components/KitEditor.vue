<script setup>
// Changing one job's letter and resume, in the same place where you read them: the paper is the form.
// What is saved here is what the PDFs are made from.
import { computed, reactive, ref, watch } from 'vue';
import { api, del, post, put } from '../api.js';
import { categoryLabel, companyName, shortWhen, splitLines, splitList } from '../format.js';
import { useAppStore } from '../stores/app.js';
import { useUiStore } from '../stores/ui.js';
import ArmedButton from './ArmedButton.vue';
import ModalDialog from './ModalDialog.vue';
import NavIcon from './NavIcon.vue';
import { useStreet } from './street/layout.js';
import StreetGround from './street/StreetGround.vue';

const ui = useUiStore();
const app = useAppStore();
const { guide, screen, at, style } = useStreet();

const kit = ref(null);
const error = ref('');
const form = reactive({ summary: '', skills: [], roles: [], keywords: '', coverLetter: '' });
const coverage = ref(null);
const dirty = ref(false);
const changed = ref(false);
const warned = ref(false);
const busy = ref(false);
const status = ref({ text: '', failed: false });
let coverageTimer;

function setKit(k) {
  kit.value = k;
  const r = k.resume || {};
  form.summary = r.summary || '';
  form.skills = Object.entries(r.skills || {}).filter(([, items]) => Array.isArray(items)).map(([cat, items]) => ({ cat, text: items.join(', ') }));
  form.roles = (r.experience || []).map((e) => (e.highlights || []).join('\n'));
  form.keywords = (k.keywords || []).join(', ');
  form.coverLetter = k.coverLetter || '';
  coverage.value = k.coverage;
  dirty.value = false;
}

async function load(id) {
  setStatus('');
  kit.value = null;
  error.value = '';
  changed.value = false;
  warned.value = false;
  try {
    const k = await api(`/jobs/${id}/kit`);
    if (ui.kitJobId === id) setKit(k);
  } catch (e) { error.value = e.message; }
}
watch(() => ui.kitJobId, (id) => { if (id != null) load(id); });

const provenance = computed(() => {
  const k = kit.value;
  if (!k.exists) return 'Nothing is saved yet. This is your resume as it is, with the letter from the score.';
  if (!k.tailoredAt) return `You saved it on ${shortWhen(k.updatedAt)}.`;
  const edited = k.updatedAt && new Date(k.updatedAt) - new Date(k.tailoredAt) > 60_000;
  return `${k.tailoredBy || 'AI'} wrote it on ${shortWhen(k.tailoredAt)}${edited ? `, and you last saved it on ${shortWhen(k.updatedAt)}` : ''}.`;
});

/** Rewriting also replaces a letter from before your profile last changed, unless you've edited it. */
const newLetter = computed(() => kit.value?.letterIsOld && form.coverLetter === kit.value.coverLetter);

/** The resume as currently edited. */
function collectResume() {
  const base = kit.value.resume || {};
  const skills = {};
  for (const s of form.skills) skills[s.cat] = splitList(s.text);
  const experience = (base.experience || []).map((e, i) => ({ ...e, highlights: splitLines(form.roles[i]) }));
  return { ...base, summary: form.summary.trim(), skills, experience };
}

function setStatus(text, failed = false) { status.value = { text, failed }; }

function markDirty() {
  dirty.value = true;
  warned.value = false;
  setStatus('Not saved yet');
  clearTimeout(coverageTimer);
  coverageTimer = setTimeout(async () => {
    if (!kit.value) return;
    try { coverage.value = await post('/kit/coverage', { keywords: splitList(form.keywords), resume: collectResume() }); } catch { /* keep the last figure */ }
  }, 350);
}

async function save() {
  const k = await put(`/jobs/${ui.kitJobId}/kit`, {
    coverLetter: form.coverLetter, resume: collectResume(), keywords: splitList(form.keywords),
  });
  kit.value = k; // the text stays as typed
  coverage.value = k.coverage;
  dirty.value = false;
  changed.value = true;
  setStatus('Saved');
}

async function saveClicked() {
  busy.value = true;
  try { await save(); } catch (e) { setStatus(e.message, true); } finally { busy.value = false; }
}

// Downloads use what is saved, so save first when anything isn't.
async function download(e) {
  if (busy.value) { e.preventDefault(); return; }
  if (!dirty.value && kit.value.exists) return;
  e.preventDefault();
  const href = e.currentTarget.href;
  try {
    await save();
    location.href = href; // sent as a download, so the page stays
  } catch (err) { setStatus(err.message, true); }
}

async function tailor() {
  busy.value = true;
  setStatus('Writing, a minute or two');
  try {
    setKit(await post(`/jobs/${ui.kitJobId}/kit/tailor`, { keywords: splitList(form.keywords), coverLetter: form.coverLetter }));
    changed.value = true;
    setStatus('Rewritten and saved. Read every line before you send it.');
  } catch (e) {
    setStatus(`That didn't work: ${e.message}`, true);
  } finally {
    busy.value = false;
  }
}

async function startOver() {
  setKit(await del(`/jobs/${ui.kitJobId}/kit`));
  changed.value = true;
  setStatus('Back to your resume as it is');
}

/** Unsaved changes get one warning before the editor closes. */
function guard() {
  if (dirty.value && !warned.value) {
    warned.value = true;
    setStatus("Your changes aren't saved. Save them, or close again to throw them away.", true);
    return true;
  }
  return false;
}
function requestClose() { if (!guard()) ui.kitJobId = null; }

function onClosed() {
  const id = ui.kitJobId ?? kit.value?.job?.id;
  ui.kitJobId = null;
  clearTimeout(coverageTimer);
  if (changed.value) app.jobChanged(id);
  kit.value = null;
}

const contact = computed(() => {
  const r = kit.value?.resume ?? {};
  return [r.email, r.phone, r.linkedin].filter(Boolean);
});
const today = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }); // as on the PDF
const covered = computed(() => {
  const c = coverage.value;
  return c?.total ? `${c.covered.length} of the posting's ${c.total} keywords are in your resume` : "The posting's keywords";
});
// For browsers that can't grow a text box with its text (field-sizing in styles/kit.css).
const rowsFor = (text, width = 70) => Math.max(1, String(text).split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / width)), 0));
</script>

<template>
  <ModalDialog class="street-dialog kit-dialog" :open="ui.kitJobId != null" :guard="guard" aria-label="Change the application" @close="onClosed">
    <div class="street" :style="style" tabindex="-1" @scroll.passive="screen.down = $event.target.scrollTop">
      <div class="street-in">
      <StreetGround :at="at" :down="screen.down" :from="screen.guide" :job-id="ui.kitJobId" />

      <div ref="guide" class="guide">
        <section v-if="error" class="card"><p class="error">{{ error }}</p><p class="card-acts"><button type="button" class="btn line" @click="ui.kitJobId = null">Close</button></p></section>
        <template v-else-if="kit">
          <header class="turn"><div class="turn-now"><NavIcon name="pen" :size="40" /><div><h1>Change your {{ ui.kitPage }}</h1><p>for {{ companyName(kit.job) }}</p></div></div></header>
          <section class="card kit-card">
            <template v-if="ui.kitPage === 'resume'">
              <h2 class="head">{{ covered }}</h2>
              <p v-if="coverage?.missing?.length">Missing: {{ coverage.missing.join(', ') }}. Add one only if it's true.</p>
              <label class="field">
                <span class="sr">Keywords from the posting, separated by commas</span>
                <textarea v-model="form.keywords" :rows="rowsFor(form.keywords, 38)" :disabled="busy" placeholder="Type them here with commas between, or let AI pick them" @input="markDirty"></textarea>
              </label>
            </template>
            <h2 class="head">Who wrote this</h2>
            <p>{{ provenance }}<template v-if="ui.kitPage === 'resume'"> Job titles, employers and dates always come from your resume.</template></p>
            <p v-if="newLetter">Your profile in Settings has changed since this letter was written, so AI will write a new one too.</p>
            <div class="acts">
              <ArmedButton class="btn small line" confirm-label="Replace this text?" :action="tailor" :disabled="busy"
                :needs-confirm="() => kit.exists || dirty" :title="newLetter ? 'Rewrites the resume and the letter for this posting' : `Rewrites the resume for this posting. ${app.writing}`">{{ kit.exists ? 'Rewrite with AI' : 'Write it with AI' }}</ArmedButton>
              <ArmedButton v-if="kit.exists" class="btn small line" confirm-label="Throw this away?" :action="startOver" :disabled="busy"
                title="Throws this application away and starts again from your resume">Start over</ArmedButton>
            </div>
          </section>
        </template>
      </div>

      <template v-if="kit">
        <div class="pages">
          <div role="tablist" aria-label="Papers"><button v-for="p in ['letter', 'resume']" :key="p" type="button" role="tab" class="chip" :aria-selected="p === ui.kitPage" @click="ui.kitPage = p">{{ p === 'letter' ? 'Letter' : 'Resume' }}</button></div>
          <p><a class="chip" :class="{ 'is-disabled': busy }" :href="`/api/jobs/${ui.kitJobId}/${ui.kitPage === 'letter' ? 'cover-letter' : 'resume'}.pdf`" target="_blank" rel="noopener" @click="download">PDF</a></p>
        </div>

        <div class="paper" @input="markDirty">
          <article v-if="ui.kitPage === 'letter'" class="sheet kit-sheet">
            <header><span class="sheet-name">{{ kit.resume?.name }}</span><p class="sheet-contact"><span v-for="c in contact" :key="c">{{ c }}</span></p></header>
            <hr class="sheet-rule">
            <p class="sheet-date">{{ today }}</p>
            <p v-if="kit.job.company" class="sheet-re">Re: {{ kit.job.title }}, {{ kit.job.company }}</p>
            <textarea v-model="form.coverLetter" :rows="rowsFor(form.coverLetter, 80)" :disabled="busy" aria-label="Cover letter" placeholder="Write the letter here"></textarea>
          </article>

          <article v-else class="sheet kit-sheet">
            <header><span class="sheet-name">{{ kit.resume?.name }}</span><p class="sheet-contact"><span v-for="c in [...contact, kit.resume?.location].filter(Boolean)" :key="c">{{ c }}</span></p></header>
            <hr class="sheet-rule">
            <section>
              <h2 class="sheet-h">Summary</h2>
              <textarea v-model="form.summary" :rows="rowsFor(form.summary, 80)" :disabled="busy" aria-label="Summary"></textarea>
            </section>
            <section>
              <h2 class="sheet-h">Skills</h2>
              <label v-for="s in form.skills" :key="s.cat" class="kit-skill"><strong>{{ categoryLabel(s.cat) }}:</strong>
                <textarea v-model="s.text" :rows="rowsFor(s.text, 60)" :disabled="busy"></textarea></label>
            </section>
            <section>
              <h2 class="sheet-h">Experience</h2>
              <div v-for="(e, i) in kit.resume?.experience || []" :key="i" class="sheet-role">
                <p><strong>{{ e.title }}, {{ e.company }}</strong></p>
                <p class="sheet-small">{{ e.from }} – {{ e.to }}</p>
                <textarea v-model="form.roles[i]" :rows="rowsFor(form.roles[i], 76)" :disabled="busy" :aria-label="`What you did as ${e.title} at ${e.company}, one point per line`"></textarea>
              </div>
            </section>
          </article>
        </div>
      </template>
      </div>
    </div>

    <footer v-if="kit" class="trip-bar" :style="style">
      <p class="kit-status" :class="{ 'is-failed': status.failed }" role="status" aria-live="polite">{{ status.text || 'What you save here goes into the PDFs' }}</p>
      <button type="button" class="btn line" @click="requestClose">Close</button>
      <button type="button" class="btn" :disabled="busy" @click="saveClicked">Save</button>
    </footer>
  </ModalDialog>
</template>
