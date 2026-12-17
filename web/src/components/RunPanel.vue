<script setup>
// A run in progress: its log, until you put it away, and the question before a second run in a day.
import { nextTick, ref, watch } from 'vue';
import { secondRunText } from '../quota.js';
import { useRunStore } from '../stores/run.js';
import ModalDialog from './ModalDialog.vue';
import NavIcon from './NavIcon.vue';

const run = useRunStore();
const logEl = ref(null);

watch(() => run.log, async () => {
  await nextTick();
  if (logEl.value) logEl.value.scrollTop = logEl.value.scrollHeight;
});
</script>

<template>
  <aside v-if="run.running && !run.minimized" class="run-log" aria-label="The run in progress">
    <header>
      <h2>Reading postings now</h2>
      <button type="button" class="btn small line icon-only" aria-label="Hide the log" title="Hide the log" @click="run.minimized = true"><NavIcon name="close" /></button>
    </header>
    <pre ref="logEl" tabindex="0" role="group" aria-label="The log">{{ run.log.join('\n') || 'Starting…' }}</pre>
  </aside>

  <ModalDialog class="dialog-ask" :open="!!run.confirm" aria-labelledby="run-again" @close="run.confirm = null">
    <template v-if="run.confirm">
      <h2 id="run-again">Run again today?</h2>
      <p>Today's run has already happened. Another one fetches fresh postings, scores up to {{ run.confirm.fullScoreBudget }} more in full and writes applications for the best.</p>
      <p v-if="run.confirm.quota">{{ secondRunText(run.confirm.quota) }}</p>
      <p v-else>Today's scoring has cost <strong>${{ run.confirm.cost.toFixed(2) }}</strong> so far.
        A run usually costs <strong>about $0.65</strong><template v-if="run.confirm.dailyBudgetUsd">; scoring stops for the day at
        your ${{ run.confirm.dailyBudgetUsd.toFixed(2) }} budget</template>.</p>
      <div class="acts">
        <button type="button" class="btn" @click="run.start()">Run again</button>
        <button type="button" class="btn line" @click="run.confirm = null">Not now</button>
      </div>
    </template>
  </ModalDialog>
</template>
