<script setup>
// The date that comes next for a job you applied to: when to follow up, when you talk, or when they need
// your answer.
import { computed, ref, watch } from 'vue';
import { patchJob } from '../../api.js';
import { addDays, followUpText, toDateInput } from '../../format.js';
import { clock, hasTime, standingText } from '../../route.js';
import { useAppStore } from '../../stores/app.js';
import { useRouteStore } from '../../stores/route.js';
import { useUiStore } from '../../stores/ui.js';

const props = defineProps({
  job: { type: Object, required: true },
  stage: { type: String, required: true }, // applied, interviewing or offer
});
const app = useAppStore();
const route = useRouteStore();
const ui = useUiStore();

const ASK = {
  applied: { title: 'Remind you to follow up?', hint: 'What to do, like email the recruiter' },
  interviewing: { title: 'When do you talk?', hint: 'What it is, like a call with the team' },
  offer: { title: 'When do they need your answer?', hint: 'Anything to remember' },
};
const title = computed(() => {
  const { followUpAt, followUpNote } = props.job;
  if (!followUpAt) return ASK[props.stage].title;
  return props.stage === 'applied' ? followUpText(followUpAt, route.now) : standingText({ column: props.stage, followUpAt, followUpNote }, route.now);
});

const date = ref('');
const time = ref('');
const note = ref('');
watch(() => [props.job.id, props.job.followUpAt, props.job.followUpNote], ([, at, words]) => {
  date.value = toDateInput(at);
  time.value = at && hasTime(at) ? clock(at) : '';
  note.value = words || '';
}, { immediate: true });

async function save(day = date.value, at = time.value) {
  try {
    await patchJob(props.job.id, { followUpAt: day ? day + (at ? `T${at}` : '') : null, followUpNote: note.value });
    await app.jobChanged(props.job.id);
  } catch (e) { ui.showToast(e.message); }
}
</script>

<template>
  <section class="job-sec field dates">
    <h2 class="head">{{ title }}</h2>
    <div class="dates-when">
      <input v-model="date" type="date" aria-label="Date" @change="save()">
      <input v-if="stage === 'interviewing'" v-model="time" type="time" aria-label="Time" :disabled="!date" @change="save()">
    </div>
    <p class="acts">
      <template v-if="stage !== 'offer'">
        <button type="button" class="btn small line" @click="save(addDays(3), '')">In 3 days</button>
        <button type="button" class="btn small line" @click="save(addDays(7), '')">In a week</button>
      </template>
      <button v-if="job.followUpAt" type="button" class="btn small line" @click="save('', '')">{{ stage === 'applied' ? 'Done' : 'No date' }}</button>
    </p>
    <input v-model="note" type="text" :placeholder="ASK[stage].hint" :aria-label="ASK[stage].hint" @change="date && save()">
  </section>
</template>
