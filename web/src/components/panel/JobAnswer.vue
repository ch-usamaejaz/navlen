<script setup>
// What they said, or what you did: moves the job on to the next district.
import { computed } from 'vue';
import { patchJob } from '../../api.js';
import { useAppStore } from '../../stores/app.js';
import { usePipelineStore } from '../../stores/pipeline.js';
import { useRouteStore } from '../../stores/route.js';
import { useUiStore } from '../../stores/ui.js';

const props = defineProps({ card: { type: Object, required: true } }); // { id, title, company, status, column }
const app = useAppStore();
const pipeline = usePipelineStore();
const route = useRouteStore();
const ui = useUiStore();

const move = (to) => pipeline.move(props.card.id, to, props.card);
async function accept() {
  await patchJob(props.card.id, { followUpAt: null, followUpNote: 'You said yes' });
  await app.jobChanged(props.card.id);
  ui.showToast('Congratulations!');
}
const isOver = computed(() => {
  const at = pipeline.find(props.card.id)?.followUpAt;
  return !!at && new Date(at) < route.now;
});
const ask = computed(() => ({
  applied: {
    title: 'Did they answer?',
    answers: [['They want to talk', () => move('interviewing')], ['They said no', () => move('closed')], ['No answer', () => pipeline.setStatus(props.card, 'no_answer')]],
  },
  interviewing: { title: isOver.value ? 'How did it go?' : 'Any news?', answers: [['They made an offer', () => move('offer')], ['They said no', () => move('closed')]] },
  offer: { title: 'Did you decide?', answers: [['I said yes', accept], ['I turned it down', () => pipeline.setStatus(props.card, 'skipped')]] },
}[props.card.column]));
const choose = (answer) => answer().catch((e) => ui.showToast(e.message));
</script>

<template>
  <section class="job-sec">
    <h2 class="head">{{ ask.title }}</h2>
    <p class="acts"><button v-for="[text, answer] in ask.answers" :key="text" type="button" class="btn small line" @click="choose(answer)">{{ text }}</button></p>
    <p v-if="card.column === 'applied' && pipeline.gmail" class="quiet job-hint">Navlen watches your Gmail for it too.</p>
  </section>
</template>
