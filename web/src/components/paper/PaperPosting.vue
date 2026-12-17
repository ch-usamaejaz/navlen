<script setup>
// The job posting, with its plain text broken into headings, paragraphs and lists.
import { computed } from 'vue';
import { placeText, postingBlocks } from '../../format.js';

const props = defineProps({ job: { type: Object, required: true } });
const blocks = computed(() => postingBlocks(props.job.description));
</script>

<template>
  <article class="sheet" aria-label="Job posting">
    <header>
      <span class="sheet-name">{{ job.title }}</span>
      <p class="sheet-contact"><span v-for="c in [job.company, placeText(job)].filter(Boolean)" :key="c">{{ c }}</span></p>
    </header>
    <hr class="sheet-rule">
    <template v-for="(b, i) in blocks" :key="i">
      <h2 v-if="b.type === 'head'" class="sheet-h">{{ b.text }}</h2>
      <ul v-else-if="b.type === 'list'"><li v-for="(item, n) in b.items" :key="n">{{ item }}</li></ul>
      <p v-else>{{ b.text }}</p>
    </template>
    <p v-if="!blocks.length" class="sheet-none">The source gave no description. Open the posting to read it.</p>
  </article>
</template>
