<script setup>
// The resume as the PDF lays it out (src/pdf.js). The lines that say more than your own resume are marked,
// with their numbers in the margin.
import { computed } from 'vue';
import { categoryLabel } from '../../format.js';
import SheetNote from './SheetNote.vue';

const props = defineProps({
  resume: { type: Object, default: null },
  checks: { type: Array, default: () => [] }, // resumeChecks (checks.js)
  acts: { type: Function, default: () => [] },
  busy: { type: Boolean, default: false },
});
const checkAt = (role, at) => props.checks.find((c) => c.role === role && c.at === at);
/** The experience, each line with what there is to check about it. */
const roles = computed(() => (props.resume?.experience ?? []).map((e, i) => ({ ...e, lines: (e.highlights ?? []).map((text, n) => ({ text, check: checkAt(i, n) })) })));
const summaryCheck = computed(() => checkAt(null, 0));
const contact = computed(() => [props.resume?.email, props.resume?.phone, props.resume?.linkedin, props.resume?.location].filter(Boolean));
const skills = computed(() => Object.entries(props.resume?.skills ?? {}).filter(([, items]) => Array.isArray(items) && items.length));
</script>

<template>
  <article class="sheet" aria-label="Resume">
    <template v-if="resume">
      <header>
        <span class="sheet-name">{{ resume.name }}</span>
        <p class="sheet-contact"><span v-for="c in contact" :key="c">{{ c }}</span></p>
      </header>
      <hr class="sheet-rule">
      <section v-if="resume.summary"><h2 class="sheet-h">Summary</h2><p><mark v-if="summaryCheck" :data-n="summaryCheck.n"><i class="sheet-no num">{{ summaryCheck.n }}</i>{{ resume.summary }}</mark><template v-else>{{ resume.summary }}</template></p>
        <SheetNote v-if="summaryCheck" :check="summaryCheck" :acts="acts" :busy="busy" /></section>
      <section v-if="skills.length"><h2 class="sheet-h">Skills</h2>
        <p v-for="[key, items] in skills" :key="key" class="sheet-skills"><strong>{{ categoryLabel(key) }}:</strong> {{ items.join(', ') }}</p>
      </section>
      <section v-if="roles.length"><h2 class="sheet-h">Experience</h2>
        <div v-for="(e, i) in roles" :key="i" class="sheet-role">
          <p><strong>{{ e.title }}, {{ e.company }}</strong></p>
          <p class="sheet-small">{{ e.from }} – {{ e.to }}</p>
          <ul><li v-for="({ text, check }, n) in e.lines" :key="n"><mark v-if="check" :data-n="check.n"><i class="sheet-no num">{{ check.n }}</i>{{ text }}</mark><template v-else>{{ text }}</template>
            <SheetNote v-if="check" :check="check" :acts="acts" :busy="busy" /></li></ul>
        </div>
      </section>
      <section v-if="resume.education?.length"><h2 class="sheet-h">Education</h2>
        <div v-for="(e, i) in resume.education" :key="i" class="sheet-role">
          <p><strong>{{ [e.degree, e.institution].filter(Boolean).join(', ') }}</strong></p>
          <p v-if="e.years" class="sheet-small">{{ e.years }}</p>
        </div>
      </section>
    </template>
    <p v-else class="sheet-none">Your resume didn't load.</p>
  </article>
</template>
