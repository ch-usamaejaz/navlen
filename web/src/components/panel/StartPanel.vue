<script setup>
// Before the first run: what Navlen needs from you, as stops on the way there. The filled button is always
// on the stop you are at.
import { computed, onMounted } from 'vue';
import { startStops } from '../../today.js';
import { useAppStore } from '../../stores/app.js';
import { usePipelineStore } from '../../stores/pipeline.js';
import { useResumeStore } from '../../stores/resume.js';
import { useRunStore } from '../../stores/run.js';
import { useUiStore } from '../../stores/ui.js';
import GeminiKey from '../GeminiKey.vue';
import NavIcon from '../NavIcon.vue';
import ResumeUpload from '../ResumeUpload.vue';

const app = useAppStore();
const mine = useResumeStore();
const pipeline = usePipelineStore();
const run = useRunStore();
const ui = useUiStore();

const lastRun = computed(() => pipeline.activity?.runs?.find((r) => r.status !== 'running'));
const stops = computed(() => startStops({ mine: mine.mine, needsKey: app.needsKey, running: run.running, lastRun: lastRun.value, free: !!app.quota }));
const isKnown = computed(() => mine.mine && app.quotaKnown);
onMounted(() => mine.load());
</script>

<template>
  <div class="panel-body start-panel">
    <header>
      <h1 class="title">{{ run.running ? 'Navlen is looking for jobs' : "Navlen hasn't looked for jobs yet" }}</h1>
      <p>{{ stops.intro }} <button type="button" class="text-btn" @click="ui.howOpen = true">How it works</button></p>
    </header>
    <ol v-if="isKnown" class="start-stops">
      <li :class="`is-${stops.resume.state}`">
        <span class="stop-n num"><NavIcon v-if="stops.resume.state === 'done'" name="tick" :size="14" label="Done" /><template v-else>1</template></span>
        <div>
          <h2>Your resume</h2>
          <p>{{ stops.resume.text }}</p>
          <p v-if="mine.error" class="error" role="alert">{{ mine.error }}</p>
          <div v-if="stops.resume.state === 'done'" class="start-acts"><button type="button" class="text-btn" @click="mine.edit()">Look at it</button></div>
          <div v-else-if="stops.resume.opens" class="acts"><button type="button" class="btn" @click="mine.edit()">Complete it</button><ResumeUpload line>Upload another</ResumeUpload></div>
          <div v-else class="acts"><ResumeUpload /></div>
        </div>
      </li>
      <li :class="`is-${stops.key.state}`">
        <span class="stop-n num"><NavIcon v-if="stops.key.state === 'done'" name="tick" :size="14" label="Done" /><template v-else>2</template></span>
        <div>
          <h2>A Gemini key</h2>
          <p>{{ stops.key.text }} <a v-if="stops.key.state !== 'done'" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Get a free key</a></p>
          <GeminiKey v-if="stops.key.state !== 'done'" :line="stops.key.state !== 'now'" />
        </div>
      </li>
      <li :class="`is-${stops.run.state}`">
        <span class="stop-n num">3</span>
        <div>
          <h2>The first run</h2>
          <p>{{ stops.run.text }}</p>
          <p v-if="!run.running">It comes with searches for senior JavaScript and TypeScript web jobs. <button type="button" class="text-btn" @click="ui.openSettings('searches')">Change the searches</button></p>
          <div v-if="stops.run.state === 'now'" class="acts">
            <button type="button" class="btn" :disabled="run.running" @click="run.request()">{{ run.running ? 'Looking now' : 'Run now' }}</button>
            <button type="button" class="btn line" @click="ui.openSettings('profile')">Check your profile</button>
          </div>
        </div>
      </li>
    </ol>
    <p v-else-if="mine.error" class="error" role="alert">{{ mine.error }}</p>
  </div>
</template>
