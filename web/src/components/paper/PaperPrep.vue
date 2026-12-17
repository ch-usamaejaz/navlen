<script setup>
// Interview prep written for one job: likely questions with answers, what to read up on, and what to ask.
defineProps({ prep: { type: Object, required: true } });
const SECTIONS = [
  ['Technical questions', 'technicalQuestions', true], ['About how you work', 'behavioralQuestions', true],
  ['Read up on', 'studyTopics', false], ['Bring up', 'talkingPoints', false], ['Ask them', 'questionsToAsk', false],
];
</script>

<template>
  <article class="sheet" aria-label="Interview prep">
    <span class="sheet-name">Interview prep</span>
    <template v-for="[title, key, answered] in SECTIONS" :key="key">
      <section v-if="prep[key]?.length">
        <h2 class="sheet-h">{{ title }}</h2>
        <template v-if="answered">
          <div v-for="(item, i) in prep[key]" :key="i" class="sheet-role"><p><strong>{{ item.q }}</strong></p><p>{{ item.a }}</p></div>
        </template>
        <ul v-else><li v-for="(item, i) in prep[key]" :key="i">{{ item }}</li></ul>
      </section>
    </template>
  </article>
</template>
