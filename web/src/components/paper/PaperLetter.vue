<script setup>
// The cover letter as the PDF lays it out (src/pdf.js): your name, the date, the role, the text. The
// sentences to check are marked, with their numbers in the margin.
import { computed } from 'vue';
import { markedLetter } from '../../checks.js';
import SheetNote from './SheetNote.vue';

const props = defineProps({
  text: { type: String, default: '' },
  resume: { type: Object, default: null },
  job: { type: Object, default: null },
  checks: { type: Array, default: () => [] },
  acts: { type: Function, default: () => [] },
  busy: { type: Boolean, default: false },
});
const contact = computed(() => [props.resume?.email, props.resume?.phone, props.resume?.linkedin].filter(Boolean));
const body = computed(() => markedLetter(props.text, props.checks).map((parts, at) => ({ parts, notes: props.checks.filter((c) => c.at === at) })));
const today = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
</script>

<template>
  <article class="sheet" aria-label="Cover letter">
    <header v-if="resume">
      <span class="sheet-name">{{ resume.name }}</span>
      <p class="sheet-contact"><span v-for="c in contact" :key="c">{{ c }}</span></p>
    </header>
    <hr v-if="resume" class="sheet-rule">
    <p class="sheet-date">{{ today }}</p>
    <p v-if="job?.company" class="sheet-re">Re: {{ job.title }}, {{ job.company }}</p>
    <template v-for="({ parts, notes }, i) in body" :key="i">
      <p><template v-for="(part, n) in parts" :key="n"><mark v-if="part.n" :data-n="part.n"><i class="sheet-no num">{{ part.n }}</i><span class="sheet-lines">{{ part.text }}</span></mark><span v-else class="sheet-lines">{{ part.text }}</span></template></p>
      <SheetNote v-for="c in notes" :key="c.n" :check="c" :acts="acts" :busy="busy" />
    </template>
    <p v-if="!text" class="sheet-none">No letter yet. A full score writes one.</p>
  </article>
</template>
