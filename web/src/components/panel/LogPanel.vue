<script setup>
// What Navlen did by itself, as the road behind you: every run, application and email. Beside it, how much
// free AI is left today, where the jobs come from and who answers.
import { computed, onMounted, ref } from 'vue';
import { sourceName } from '../../format.js';
import { activityFeed, autopilotText, costParts, feedByDay } from '../../pipeline-text.js';
import { quotaRows, refillText } from '../../quota.js';
import { useAppStore } from '../../stores/app.js';
import { usePipelineStore } from '../../stores/pipeline.js';
import { useRunStore } from '../../stores/run.js';
import { useUiStore } from '../../stores/ui.js';
import CompanyLogo from '../CompanyLogo.vue';
import GeminiKey from '../GeminiKey.vue';
import NavIcon from '../NavIcon.vue';
import SourceRow from '../SourceRow.vue';

const app = useAppStore();
const pipeline = usePipelineStore();
const run = useRunStore();
const ui = useUiStore();

const about = computed(() => autopilotText({
  schedule: pipeline.schedule, runs: pipeline.activity?.runs, running: run.running,
  autopilot: pipeline.autopilot, lastInboxSync: pipeline.activity?.lastInboxSync,
}));
const days = computed(() => feedByDay(activityFeed(pipeline.activity).slice(0, 80)));
const clock = (d) => new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
/** The last run stopped because Google refused the key, so this is the place for another one. */
const isReplaced = ref(false);
const isRefused = computed(() => !isReplaced.value && /doesn't accept the Gemini key/.test(pipeline.activity?.runs?.find((r) => r.status !== 'running')?.error ?? ''));
const costs = computed(() => costParts(app.usage));
const money = (n) => `$${Number(n || 0).toFixed(2)}`;

const back = ref(null);
onMounted(() => back.value.focus({ preventScroll: true }));
</script>

<template>
  <section class="panel log" aria-labelledby="log-title">
    <header class="log-top">
      <button ref="back" type="button" aria-label="Back" title="Back (Esc)" @click="app.go('today')"><NavIcon name="back" /></button>
      <h1 id="log-title" class="title">What Navlen did</h1>
      <button v-if="run.running" type="button" class="btn small line" @click="run.showLog()">Show the run</button>
      <button v-else type="button" class="btn small line" title="Looks for new jobs, scores them and writes applications for the best ones" @click="run.request()">Run now</button>
    </header>

    <div class="panel-body log-cols">
      <div class="log-road" :aria-busy="!pipeline.checked">
        <template v-if="pipeline.checked">
          <p class="log-about"><b v-if="run.running || pipeline.scheduleChecked">{{ about.title }}.</b> {{ about.lines.join(' ') }} <button type="button" class="text-btn" @click="ui.openSettings('automation')">Change this</button></p>

          <section v-for="d in days" :key="d.date">
            <h2 class="head">{{ d.day }}</h2>
            <ol>
              <li v-for="item in d.items" :key="item.key">
                <time class="num">{{ clock(item.at) }}</time>
                <CompanyLogo v-if="item.jobId" :job="item" :size="26" />
                <span v-else class="log-run"><NavIcon name="arrow" :size="13" /></span>
                <div>
                  <button v-if="item.jobId" type="button" @click="app.openJob(item.jobId)">{{ item.title }}</button>
                  <b v-else>{{ item.title }}</b>
                  <p>{{ item.text }}<template v-if="item.note">: {{ item.jobId ? `“${item.note}”` : item.note }}</template></p>
                </div>
              </li>
            </ol>
          </section>
          <p v-if="!pipeline.activity && pipeline.noDatabase" class="log-about">{{ pipeline.error }}</p>
          <p v-else-if="!pipeline.activity" class="log-about">Couldn't load what happened. Is the server running? Start it with <code>npm run server</code>.</p>
          <p v-else-if="!days.length" class="log-about">Nothing in the last two weeks.</p>
        </template>
      </div>

      <div class="log-facts">
        <section v-if="app.warnings.length">
          <h2 class="head">Needs a look</h2>
          <p v-for="(w, i) in app.warnings" :key="i"><b>{{ w.strong }}</b>{{ w.text }}</p>
        </section>
        <section v-if="app.quota">
          <h2 class="head">Free AI today</h2>
          <p v-if="app.needsKey">There's no Gemini key yet. Get a <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">free one</a>, and save it here. It allows this many calls a day:</p>
          <p v-else-if="isRefused">Google didn't accept the Gemini key in the last run. Save another one here:</p>
          <GeminiKey v-if="app.needsKey || isRefused" @saved="isReplaced = true" />
          <p v-else>Google's free tier allows this many calls a day. It fills up again {{ refillText(app.quota) }}.</p>
          <ul class="quota">
            <li v-for="q in quotaRows(app.quota)" :key="q.key" :title="q.models">
              <b>{{ q.name }}</b><span class="num">{{ q.used }} of {{ q.limit }}</span>
              <span class="meter" aria-hidden="true"><i :style="{ width: `${q.share * 100}%` }"></i></span>
            </li>
          </ul>
        </section>
        <section v-if="app.quotaKnown && !app.quota && app.usage">
          <h2 class="head">The AI cost {{ money(app.usage.totals.cost) }} in 30 days</h2>
          <p>Navlen uses a paid Gemini key. A <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">free one</a> is enough: put it in .env as GEMINI_API_KEY_FREE_TIER.</p>
          <ul class="costs"><li v-for="c in costs" :key="c.what"><span>{{ c.what.charAt(0).toUpperCase() + c.what.slice(1) }}</span><span class="num">{{ money(c.cost) }}</span></li></ul>
        </section>
        <section v-if="app.panelsLoaded">
          <h2 class="head">Who answers</h2>
          <table v-if="app.responseRate.length" class="answers">
            <thead><tr><th>Source</th><th>Applied</th><th>Answered</th><th>Good news</th></tr></thead>
            <tbody class="num"><tr v-for="r in app.responseRate" :key="r.source"><td>{{ sourceName(r.source) }}</td><td>{{ r.applied }}</td><td>{{ r.responded }}</td><td>{{ r.positive }}</td></tr></tbody>
          </table>
          <p v-else>Shows up once you have applied to something.</p>
        </section>
        <section v-if="app.panelsLoaded">
          <h2 class="head">Where the jobs come from</h2>
          <template v-if="app.sourceHealth.length">
            <p>Postings each run brought in over two weeks, each source on its own scale.</p>
            <ul class="sources"><SourceRow v-for="s in app.sourceHealth" :key="s.source" :source="s" /></ul>
          </template>
          <p v-else>The first run fills this in.</p>
        </section>
      </div>
    </div>
  </section>
</template>
