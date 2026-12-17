<script setup>
// Your own resume on the paper, to check after an upload and to change later. Every application starts from
// it. Nothing is saved until you press Save.
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { NEW_ROW, fromForm, toForm } from '../resume-form.js';
import { useResumeStore } from '../stores/resume.js';
import { useUiStore } from '../stores/ui.js';
import ArmedButton from './ArmedButton.vue';
import ModalDialog from './ModalDialog.vue';
import NavIcon from './NavIcon.vue';
import { useStreet } from './street/layout.js';
import StreetGround from './street/StreetGround.vue';

const mine = useResumeStore();
const ui = useUiStore();
const { guide, screen, at, style } = useStreet();

const form = reactive(toForm(null));
const paper = ref(null);
const dirty = ref(false);
const warned = ref(false);
const busy = ref(false);
const status = ref({ text: '', failed: false });
const isNew = computed(() => !!mine.draft?.from);

watch(() => mine.draft, (draft) => {
  if (!draft) return;
  Object.assign(form, toForm(draft.resume));
  dirty.value = false;
  warned.value = false;
  status.value = { text: draft.from ? 'Not saved yet' : 'Every application starts from this', failed: false };
}, { immediate: true });

function markDirty() {
  dirty.value = true;
  warned.value = false;
  status.value = { text: 'Not saved yet', failed: false };
}

/** A new row opens empty, with the cursor in it. A job goes on top, since the newest comes first. */
async function add(list) {
  const row = NEW_ROW[list]();
  if (list === 'experience') form.experience.unshift(row);
  else form[list].push(row);
  markDirty();
  await nextTick();
  const rows = paper.value.querySelectorAll(`[data-rows="${list}"]`);
  rows[list === 'experience' ? 0 : rows.length - 1]?.querySelector('input, textarea')?.focus();
}
function remove(list, i) {
  form[list].splice(i, 1);
  markDirty();
}

async function save() {
  busy.value = true;
  try {
    await mine.save(fromForm(form));
    dirty.value = false;
    mine.draft = null;
    ui.showToast('Your resume is saved. The next application starts from it.');
  } catch (e) { status.value = { text: e.message, failed: true }; } finally { busy.value = false; }
}

/** What isn't saved gets one warning before the screen closes. */
function guard() {
  if ((dirty.value || isNew.value) && !warned.value) {
    warned.value = true;
    status.value = { text: "This isn't saved. Save it, or close again to throw it away.", failed: true };
    return true;
  }
  return false;
}
function requestClose() { if (!guard()) mine.draft = null; }

// For browsers that can't grow a text box with its text (field-sizing in styles/kit.css).
const rowsFor = (text, width = 76) => Math.max(1, String(text).split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / width)), 0));
</script>

<template>
  <ModalDialog class="street-dialog kit-dialog" :open="!!mine.draft" :guard="guard" aria-label="Your resume" @close="mine.draft = null">
    <div class="street" :style="style" tabindex="-1" @scroll.passive="screen.down = $event.target.scrollTop">
      <div class="street-in">
        <StreetGround :at="at" :down="screen.down" :from="screen.guide" />

        <div ref="guide" class="guide">
          <header class="turn"><div class="turn-now"><NavIcon name="pen" :size="40" /><div><h1>{{ isNew ? 'Check your resume' : 'Change your resume' }}</h1><p>{{ isNew ? `from ${mine.draft.from}` : 'the one every application starts from' }}</p></div></div></header>
          <section v-if="mine.draft" class="card kit-card">
            <template v-if="mine.draft.notes.length">
              <h2 class="head">Look at these first</h2>
              <ul class="resume-notes"><li v-for="n in mine.draft.notes" :key="n.text">{{ n.text }}</li></ul>
            </template>
            <h2 class="head">{{ !isNew ? 'You type on the paper itself' : mine.draft.notes.length ? 'Then read it through' : 'Read it through once' }}</h2>
            <p v-if="isNew">Programs lay resumes out in many ways, so something can be in the wrong place. Click on any text to change it.</p>
            <p>Titles, employers and dates go into every application as they are here. The rest is reworded for each job.</p>
            <label class="resume-years field"><span>Years of experience</span><input v-model="form.yearsOfExperience" type="number" min="0" max="70" inputmode="numeric" @input="markDirty"></label>
          </section>
        </div>

        <div v-if="mine.draft" ref="paper" class="paper resume-paper" @input="markDirty">
          <article class="sheet kit-sheet">
            <header>
              <input v-model="form.name" class="sheet-name" aria-label="Your name" placeholder="Your name" autocomplete="off">
              <p class="resume-contact">
                <input v-model="form.email" aria-label="Email address" placeholder="Email address" autocomplete="off">
                <input v-model="form.phone" aria-label="Phone number" placeholder="Phone number" autocomplete="off">
                <input v-model="form.linkedin" aria-label="LinkedIn address" placeholder="LinkedIn address" autocomplete="off">
                <input v-model="form.location" aria-label="Where you live, as city and country" placeholder="City, Country" autocomplete="off">
              </p>
            </header>
            <hr class="sheet-rule">
            <section>
              <h2 class="sheet-h">Summary</h2>
              <textarea v-model="form.summary" :rows="rowsFor(form.summary, 80)" aria-label="Summary" placeholder="Two or three sentences about what you do"></textarea>
            </section>

            <section>
              <h2 class="sheet-h">Skills</h2>
              <div v-for="(s, i) in form.skills" :key="i" class="resume-skill" data-rows="skills">
                <textarea v-model="s.label" :rows="rowsFor(s.label, 14)" :aria-label="`Name of skill group ${i + 1}`" placeholder="Group" @keydown.enter.prevent></textarea>
                <textarea v-model="s.text" :rows="rowsFor(s.text, 60)" :aria-label="`Skills in ${s.label || 'this group'}, with commas between`" placeholder="Skills, with commas between"></textarea>
                <button type="button" class="resume-x" :aria-label="`Remove ${s.label || 'this group'}`" title="Remove" @click="remove('skills', i)"><NavIcon name="close" :size="13" /></button>
              </div>
              <p class="resume-add"><button type="button" class="text-btn" @click="add('skills')">Add a group</button></p>
            </section>

            <section>
              <h2 class="sheet-h">Experience <button type="button" class="text-btn" @click="add('experience')">Add a job</button></h2>
              <div v-for="(e, i) in form.experience" :key="i" class="sheet-role" data-rows="experience">
                <div class="resume-line is-strong">
                  <input v-model="e.title" :aria-label="`Title of job ${i + 1}`" placeholder="Title"><input v-model="e.company" :aria-label="`Employer of job ${i + 1}`" placeholder="Employer">
                </div>
                <div class="resume-line sheet-small">
                  <input v-model="e.from" :aria-label="`Job ${i + 1} from`" placeholder="Mar 2022"><span>–</span><input v-model="e.to" :aria-label="`Job ${i + 1} until`" placeholder="Present">
                  <ArmedButton class="text-btn resume-remove" confirm-label="Remove this job?" :action="async () => remove('experience', i)">Remove</ArmedButton>
                </div>
                <textarea v-model="e.highlights" :rows="rowsFor(e.highlights)" :aria-label="`What you did in job ${i + 1}, one point per line`" placeholder="What you did, one point per line"></textarea>
                <label class="resume-used"><span>Skills used:</span><textarea v-model="e.keywords" :rows="rowsFor(e.keywords, 64)" placeholder="With commas between"></textarea></label>
              </div>
            </section>

            <section>
              <h2 class="sheet-h">Education <button type="button" class="text-btn" @click="add('education')">Add a school</button></h2>
              <div v-for="(e, i) in form.education" :key="i" class="sheet-role" data-rows="education">
                <div class="resume-line is-strong">
                  <input v-model="e.degree" :aria-label="`Degree ${i + 1}`" placeholder="Degree"><input v-model="e.institution" :aria-label="`School ${i + 1}`" placeholder="School">
                </div>
                <div class="resume-line sheet-small">
                  <input v-model="e.years" :aria-label="`Years at school ${i + 1}`" placeholder="2012 – 2016">
                  <ArmedButton class="text-btn resume-remove" confirm-label="Remove this school?" :action="async () => remove('education', i)">Remove</ArmedButton>
                </div>
                <textarea v-model="e.note" :rows="rowsFor(e.note)" :aria-label="`More about school ${i + 1}`" placeholder="Grade, thesis or anything else, if it matters"></textarea>
              </div>
            </section>

            <section>
              <h2 class="sheet-h">Certifications <button type="button" class="text-btn" @click="add('certifications')">Add one</button></h2>
              <div v-for="(c, i) in form.certifications" :key="i" class="resume-line resume-cert" data-rows="certifications">
                <input v-model="c.name" :aria-label="`Certificate ${i + 1}`" placeholder="Certificate"><input v-model="c.issuer" :aria-label="`Who gave certificate ${i + 1}`" placeholder="Given by"><input v-model="c.date" :aria-label="`Date of certificate ${i + 1}`" placeholder="Date"><input v-model="c.credentialId" :aria-label="`Number of certificate ${i + 1}`" placeholder="Number">
                <button type="button" class="resume-x" :aria-label="`Remove ${c.name || 'this certificate'}`" title="Remove" @click="remove('certifications', i)"><NavIcon name="close" :size="13" /></button>
              </div>
            </section>
          </article>
        </div>
      </div>
    </div>

    <footer v-if="mine.draft" class="trip-bar" :style="style">
      <p class="kit-status" :class="{ 'is-failed': status.failed }" role="status" aria-live="polite">{{ status.text }}</p>
      <button type="button" class="btn line" @click="requestClose">Close</button>
      <button type="button" class="btn" :disabled="busy" @click="save">Save</button>
    </footer>
  </ModalDialog>
</template>
