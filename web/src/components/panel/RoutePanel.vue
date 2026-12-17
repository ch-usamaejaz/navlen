<script setup>
// Today: how long what needs you takes, its stops in the order of the route, the dates after it, and the
// skills that would open up more jobs.
// When nothing does, it says so and what else there is. Before the first run StartPanel says how to begin.
// On a phone it is a sheet at the bottom, and slides up to show the stops.
import { computed, ref } from 'vue';
import { companyName } from '../../format.js';
import { nextRunText } from '../../pipeline-text.js';
import { doneBy, minutesOf, minutesText, stopsText } from '../../route.js';
import { isPhone } from '../../media.js';
import { runLine } from '../../today.js';
import { useAppStore } from '../../stores/app.js';
import { useJobsStore } from '../../stores/jobs.js';
import { usePipelineStore } from '../../stores/pipeline.js';
import { useRouteStore } from '../../stores/route.js';
import { useRunStore } from '../../stores/run.js';
import { useStreetStore } from '../../stores/street.js';
import NavIcon from '../NavIcon.vue';
import StartPanel from './StartPanel.vue';

const app = useAppStore();
const jobs = useJobsStore();
const pipeline = usePipelineStore();
const route = useRouteStore();
const run = useRunStore();
const street = useStreetStore();

/** Nothing has ever run, so the panel says how to begin instead. */
const isNew = computed(() => app.runsLoaded && !app.runs.length && !pipeline.cards.length);
const found = computed(() => pipeline.columns.find((c) => c.key === 'found')?.total ?? 0);
const lastRun = computed(() => pipeline.activity?.runs?.find((r) => r.status !== 'running'));
const nextRun = computed(() => nextRunText(pipeline.schedule, pipeline.activity?.runs, route.now));
const summary = (stops) => `${minutesText(minutesOf(stops))}, ${stopsText(stops)}`;

const learnAll = ref(false);

const isUp = ref(false);
/** A swipe on the sheet's top, or a tap on it, moves the sheet. */
function slide(e) {
  if (e.target.closest('.btn')) return;
  const from = e.clientY;
  window.addEventListener('pointerup', (end) => {
    const by = end.clientY - from;
    isUp.value = Math.abs(by) < 8 ? !isUp.value : by < 0;
  }, { once: true });
}

const clock = (s) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`);
</script>

<template>
  <div class="today" :class="{ 'is-up': isUp }">
    <button type="button" class="grip" :aria-expanded="isUp" aria-label="The whole route" @keydown.enter="isUp = !isUp" @keydown.space.prevent="isUp = !isUp" @pointerdown="slide"></button>

    <div v-if="pipeline.error && pipeline.noDatabase" class="panel-say">
      <h1 class="title">Navlen can't reach its database</h1>
      <p>{{ pipeline.error }}</p>
      <p>Start MySQL, or Docker if it runs there, and reload this page.</p>
    </div>
    <div v-else-if="pipeline.error" class="panel-say">
      <h1 class="title">Navlen can't reach its server</h1>
      <p>Start it with <code>npm run server</code>, then reload this page.</p>
      <p class="quiet">{{ pipeline.error }}</p>
    </div>
    <div v-else-if="!pipeline.loaded" class="panel-body"></div>

    <StartPanel v-else-if="isNew" />

    <template v-else>
      <div v-if="route.stops.length" class="trip" @pointerdown="isPhone && slide($event)">
        <div class="trip-top">
          <div>
            <h1>{{ minutesText(minutesOf(route.stops)) }}</h1>
            <p>{{ stopsText(route.stops) }}, done by {{ doneBy(route.stops, route.now) }}</p>
          </div>
          <button type="button" class="btn start" @click="street.start()"><NavIcon name="arrow" :size="17" />Start</button>
        </div>
      </div>
      <div v-else class="trip" @pointerdown="isPhone && slide($event)">
        <h1 class="is-free">Nothing today</h1>
        <p v-if="run.running">New matches show up when the run is done.</p>
        <p v-else-if="nextRun">The next run is {{ nextRun }}.</p>
        <button v-if="found" type="button" class="btn line" @click="jobs.showAll()">Look through {{ found }} {{ found === 1 ? 'match' : 'matches' }}</button>
      </div>

      <div class="today-more"><div>
      <div v-if="route.hasPlans" class="plans" role="group" aria-label="How much today">
        <button type="button" :aria-pressed="route.plan === 'all'" @click="route.plan = 'all'"><b>Everything today</b><span>{{ summary(route.everything) }}</span></button>
        <button type="button" :aria-pressed="route.plan === 'best'" @click="route.plan = 'best'"><b>Just the best</b><span>{{ summary(route.best) }}</span></button>
      </div>
      <div class="panel-body">
        <ol v-if="route.stops.length" class="stops">
          <li v-for="(s, i) in route.stops" :key="s.id">
            <button type="button" @click="app.openJob(s.id)">
              <span class="stop-n num">{{ i + 1 }}</span>
              <span><b>{{ s.title }}</b><small>{{ s.note }}</small></span>
              <span class="stop-t num">{{ s.minutes }} min</span>
            </button>
          </li>
        </ol>
        <section v-if="route.later.length" class="later">
          <h2 class="head">Coming up</h2>
          <ul><li v-for="l in route.later" :key="l.id"><span>{{ l.day }}</span><button type="button" @click="app.openJob(l.id)">{{ l.text }}</button></li></ul>
        </section>
        <section v-if="jobs.toLearn.length" class="learn" aria-labelledby="learn-title">
          <h2 id="learn-title" class="head">What to learn next</h2>
          <p>Your matches ask for these, and they aren't in your resume.</p>
          <ul>
            <li v-for="s in learnAll ? jobs.toLearn : jobs.toLearn.slice(0, 3)" :key="s.name">
              <button type="button" :title="`Show the ${s.jobs} jobs on the map`" @click="jobs.filter({ skill: s.name })">
                <b>{{ s.name }}</b><span class="num">{{ s.jobs }} jobs</span>
                <small v-if="s.only">{{ s.only === s.jobs ? 'For all of them' : `For ${s.only} of them` }} it's the only thing you lack</small>
              </button>
            </li>
          </ul>
          <button v-if="jobs.toLearn.length > 3" type="button" class="text-btn" :aria-expanded="learnAll" @click="learnAll = !learnAll">{{ learnAll ? 'Show less' : `Show ${jobs.toLearn.length - 3} more` }}</button>
        </section>
        <p v-if="route.gone.length" class="panel-note">
          <template v-for="(c, i) in route.gone.slice(0, 3)" :key="c.id">{{ i ? (i === route.gone.length - 1 ? ' and ' : ', ') : '' }}<button type="button" class="text-btn" @click="app.openJob(c.id)">{{ companyName(c) }}</button></template><template v-if="route.gone.length > 3"> and {{ route.gone.length - 3 }} more</template>
          {{ route.gone.length === 1 ? 'took the posting down, so Navlen skips it.' : 'took the postings down, so Navlen skips them.' }}
        </p>
        <p v-if="pipeline.withoutText" class="panel-note">
          {{ pipeline.withoutText === 1 ? 'One good match came with only the start of its posting, or none of it.' : `${pipeline.withoutText} good matches came with only the start of their posting, or none of it.` }}
          <button type="button" class="text-btn" @click="jobs.filter({ status: 'text' })">Paste {{ pipeline.withoutText === 1 ? 'its' : 'their' }} text</button>
        </p>
      </div>

      <footer class="foot">
        <p v-if="run.running">Navlen is reading new postings, <span class="num">{{ clock(run.elapsed) }}</span> so far. <button type="button" class="text-btn" @click="run.showLog()">Show the log</button></p>
        <p v-else-if="pipeline.checked">{{ runLine(lastRun, route.now) }}
          <template v-if="app.warnings.length">{{ app.warnings.length === 1 ? 'One thing needs a look.' : `${app.warnings.length} things need a look.` }}{{ ' ' }}</template>
          <button type="button" class="text-btn" @click="app.go('activity')">See what it did</button></p>
      </footer>
      </div></div>
    </template>
  </div>
</template>
