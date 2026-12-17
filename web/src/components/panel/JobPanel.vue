<script setup>
// One job: the streets it is in, what to do next, why it scored what it did, and below that its papers,
// the follow-up, the people, your notes and what happened.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { api, saveNotes } from '../../api.js';
import { mentions } from '../../checks.js';
import { nextStep } from '../../flow.js';
import {
  SKIP_REASONS, STAGES, capitalize, companyName, eventNote, eventText, isGone, jobFacts, payText, placeText, postedWhen, shortWhen, siteName, stageLabel, stageOf, theirTime, unbroken,
} from '../../format.js';
import { isWide } from '../../media.js';
import { useAppStore } from '../../stores/app.js';
import { useJobsStore } from '../../stores/jobs.js';
import { usePapersStore } from '../../stores/papers.js';
import { usePipelineStore } from '../../stores/pipeline.js';
import { useRouteStore } from '../../stores/route.js';
import { useStreetStore } from '../../stores/street.js';
import { useUiStore } from '../../stores/ui.js';
import CityMap from '../CityMap.vue';
import CompanyLogo from '../CompanyLogo.vue';
import NavIcon from '../NavIcon.vue';
import JobAnswer from './JobAnswer.vue';
import JobDates from './JobDates.vue';
import JobPeople from './JobPeople.vue';

const props = defineProps({ jobId: { type: Number, required: true } });
const uid = useId();

const app = useAppStore();
const jobs = useJobsStore();
const papers = usePapersStore();
const pipeline = usePipelineStore();
const route = useRouteStore();
const street = useStreetStore();
const ui = useUiStore();

const job = computed(() => papers.entries[props.jobId]?.job);
const kit = computed(() => papers.entries[props.jobId]?.kit);
const place = computed(() => papers.places[props.jobId]);
const timeline = ref([]);
const error = ref('');
const back = ref(null); // the button
const name = ref(null); // the headline
const isPast = ref(false); // scrolled past the headline

async function loadTimeline(id = props.jobId) {
  const events = await api(`/jobs/${id}/timeline`).catch(() => []);
  if (id === props.jobId) timeline.value = events;
}
watch(() => ui.jobRevision, () => loadTimeline());

/** Beside the list it is closed, over the route or the list it leads back. */
const isBeside = computed(() => isWide.value && app.view === 'jobs');
function close() {
  const { jobId } = props;
  app.closeJob();
  nextTick(() => document.querySelector(`.map .block[data-id="${jobId}"]`)?.focus({ preventScroll: true }));
}

/** Change the job, then bring the page up to date. Errors go to the toast. */
async function change(action) {
  try {
    await action();
    await app.jobChanged(props.jobId);
  } catch (e) { ui.showToast(e.message); }
}

// --- what to do with it ------------------------------------------------------------------------------

const stage = computed(() => stageOf(job.value));
const isWaiting = computed(() => stage.value === 'found' || stage.value === 'ready');
const isSkipped = computed(() => job.value.applicationStatus === 'skipped');
const isQuick = computed(() => job.value.stage !== 'full');
const gone = computed(() => isGone(job.value));
const needsText = computed(() => isWaiting.value && !gone.value && !!job.value.needsText);
const building = computed(() => pipeline.building.has(props.jobId));
const stop = computed(() => route.stops.find((s) => s.id === props.jobId));
const hint = computed(() => nextStep(stage.value, { quick: isQuick.value, needsText: needsText.value, skipped: isSkipped.value, unanswered: job.value.applicationStatus === 'no_answer', gone: gone.value || (isSkipped.value && job.value.skipReason === 'closed' && job.value.posting?.state === 'gone') }));

const asCard = () => ({ id: job.value.id, title: job.value.title, company: job.value.company, status: job.value.applicationStatus, column: stage.value });
const move = (to) => pipeline.move(props.jobId, to, asCard()).catch((e) => ui.showToast(e.message));
const setStatus = (status) => pipeline.setStatus(asCard(), status).catch((e) => ui.showToast(e.message));
async function skip() {
  try { await pipeline.skip(asCard(), { isClosed: gone.value }); } catch (e) { return ui.showToast(e.message); }
  if (app.view !== 'jobs') app.closeJob();
}

const saidWhy = computed(() => SKIP_REASONS.find(([key]) => key === job.value.skipReason)?.[1]);
const sayWhy = (reason) => pipeline.setSkipReason(props.jobId, reason || null).catch((e) => ui.showToast(e.message));

const scoring = ref(false);
const pasted = ref(''); // the posting's text, for a job that came without it
async function score() {
  scoring.value = true;
  try {
    const fresh = await jobs.rescore(job.value, needsText.value ? pasted.value : undefined);
    ui.showToast(`Scored ${fresh.score}`);
  } catch (e) { ui.showToast(`Scoring failed: ${e.message}`); } finally { scoring.value = false; }
}

// --- why ---------------------------------------------------------------------------------------------------

const letter = computed(() => kit.value?.coverLetter || job.value.coverLetter || '');
const facts = computed(() => jobFacts(job.value, { saysSo: (skill) => mentions(letter.value, skill) }));
const terms = computed(() => capitalize([payText(job.value.pay), postedWhen(job.value, route.now)].filter(Boolean).join(', ')));
const time = computed(() => place.value?.timezone && theirTime(place.value.timezone, route.now));
const hasMap = computed(() => (place.value ? !!place.value.map : job.value.workMode !== 'remote' && !!job.value.location));
const twice = computed(() => (job.value.proScore != null && job.value.flashScore != null
  ? `Scored ${job.value.flashScore} first, then ${job.value.proScore} on a second look.` : ''));

// --- papers, follow-up, notes -------------------------------------------------------------------------------

const readable = computed(() => [
  letter.value && ['letter', 'Letter'],
  kit.value?.resume && !isQuick.value && ['resume', 'Resume'],
  job.value.description && (!isWaiting.value || needsText.value) && ['posting', 'Posting'],
  !isWaiting.value && ['prep', 'Interview prep'],
].filter(Boolean));

// Notes save a moment after you stop typing, and at once when you leave the box, the job or the page. A
// draft isn't lost when the job reloads behind it.
const notes = ref('');
const notesState = ref('');
let unsaved = null; // the job whose notes have changed since they were saved
let pause = 0;
function typed() {
  unsaved = props.jobId;
  clearTimeout(pause);
  pause = setTimeout(keepNotes, 1200);
}
async function keepNotes() {
  clearTimeout(pause);
  if (unsaved == null) return;
  const id = unsaved;
  const text = notes.value;
  const say = (words) => { if (id === props.jobId) notesState.value = words; };
  unsaved = null;
  say('Saving');
  try {
    const { applicationNotes } = await saveNotes(id, text);
    if (papers.entries[id]) papers.entries[id].job.applicationNotes = applicationNotes;
    say('Saved');
    setTimeout(() => { if (notesState.value === 'Saved') notesState.value = ''; }, 1500);
  } catch (e) {
    if (id === props.jobId) unsaved ??= id; // the next change or leaving the box tries again
    say("They didn't save");
    ui.showToast(`Your notes didn't save: ${e.message}`);
  }
}
watch(() => [props.jobId, job.value?.applicationNotes], ([id, v], [oldId, old] = []) => {
  if (id !== oldId) {
    keepNotes(); // of the job before
    notesState.value = '';
  }
  if (id !== oldId || notes.value === (old || '')) notes.value = v || '';
}, { immediate: true });
window.addEventListener('pagehide', keepNotes);
onBeforeUnmount(() => {
  window.removeEventListener('pagehide', keepNotes);
  keepNotes();
});

watch(() => props.jobId, async (id) => {
  error.value = '';
  isPast.value = false;
  timeline.value = [];
  pasted.value = '';
  loadTimeline(id);
  papers.loadPlace(id);
  try { await papers.load(id); } catch (e) { if (id === props.jobId && !job.value) error.value = e.message; }
}, { immediate: true });

// Going through the list with the arrow keys, you stay in the list.
onMounted(() => { if (!isBeside.value) back.value?.focus({ preventScroll: true }); });
</script>

<template>
  <section class="panel job" :aria-labelledby="uid">
    <button ref="back" type="button" class="round" :aria-label="isBeside ? 'Close' : 'Back'" :title="isBeside ? 'Close (Esc)' : 'Back (Esc)'" @click="close"><NavIcon :name="isBeside ? 'close' : 'back'" /></button>

    <p v-if="job && isPast" class="job-bar" aria-hidden="true"><CompanyLogo :job="job" :size="24" /><b>{{ companyName(job) }}</b></p>

    <div v-if="error" class="panel-say job-bare"><h1 :id="uid" class="title">This job didn't load</h1><p>{{ error }}</p></div>
    <div v-else-if="job" :key="job.id" class="panel-body" @scroll.passive="isPast = $event.target.scrollTop > name.offsetTop + 20">
      <CityMap v-if="hasMap" :map="place?.map" :job="job" />
      <header class="what" :class="{ 'job-bare': !hasMap }">
        <h1 :id="uid" ref="name">{{ companyName(job) }}</h1>
        <p>{{ unbroken(job.title) }}</p>
        <p class="what-facts">{{ placeText(job) }}<br>{{ terms }}</p>

        <div v-if="gone" class="acts is-tight">
          <button type="button" class="btn" @click="skip">Skip it</button>
          <a class="btn line" :href="job.url" target="_blank" rel="noopener">Posting<NavIcon name="external" :size="16" /></a>
          <button v-if="stage === 'ready'" type="button" class="btn line" @click="street.sendAnyway(jobId)">Send anyway</button>
        </div>
        <div v-else-if="isWaiting" class="acts" :class="{ 'is-tight': stage === 'found' && !isQuick }">
          <a v-if="needsText" class="btn" :href="job.url" target="_blank" rel="noopener">Open the posting<NavIcon name="external" :size="16" /></a>
          <button v-else-if="isQuick" type="button" class="btn" :disabled="scoring" title="Scores it with the full model and writes the letter" @click="score">{{ scoring ? 'Scoring' : 'Score it in full' }}</button>
          <button v-else-if="stage === 'found'" type="button" class="btn" :disabled="building" :title="`Tailors your resume to this posting. ${app.writing}`" @click="pipeline.buildKit(asCard())">{{ building ? 'Writing, a minute or two' : 'Write the application' }}</button>
          <button v-else type="button" class="btn" @click="street.startAt(jobId)"><NavIcon name="arrow" :size="16" />Check and send</button>
          <button v-if="job.description && !needsText && !building" type="button" class="btn line" @click="street.read(jobId, 'posting')">Posting</button>
          <button v-if="!building" type="button" class="btn line" @click="skip">Skip</button>
        </div>
        <div v-else-if="stop" class="acts">
          <button type="button" class="btn" @click="street.startAt(jobId)"><NavIcon name="arrow" :size="16" />{{ { follow: 'Follow up', prepare: 'Prepare', answer: stage === 'offer' ? 'Decide' : job.followUpAt ? 'Say how it went' : 'Set the date' }[stop.kind] }}</button>
        </div>
        <div v-else-if="isSkipped" class="acts"><button type="button" class="btn" @click="setStatus('new')">Put it back</button></div>
        <p v-if="hint" class="what-next">{{ hint }}<template v-if="isSkipped"> Why? <label class="part">{{ saidWhy ?? 'No reason given' }}<select :value="job.skipReason ?? ''" aria-label="Why you skipped it" @change="sayWhy($event.target.value)"><option value="">No reason given</option><option v-for="[key, text] in SKIP_REASONS" :key="key" :value="key">{{ text }}</option></select></label></template></p>
      </header>

      <form v-if="needsText" class="job-sec field" @submit.prevent="score">
        <label class="head" :for="`${uid}-text`">Its text</label>
        <textarea :id="`${uid}-text`" v-model="pasted" rows="7" required placeholder="Select all of the posting's text, copy it and paste it here"></textarea>
        <button type="submit" class="btn small" :disabled="scoring || !pasted.trim()" title="Scores it with the full model and writes the letter">{{ scoring ? 'Scoring' : 'Score it in full' }}</button>
      </form>

      <template v-if="!isWaiting && stage !== 'closed'">
        <JobDates v-if="stage !== 'applied'" :job="job" :stage="stage" />
        <JobAnswer :card="asCard()" />
        <JobDates v-if="stage === 'applied'" :job="job" :stage="stage" />
      </template>

      <section class="why">
        <p class="fit"><b :class="{ 'is-quick': isQuick }">{{ job.score ?? '–' }}</b><span>{{ job.reasoning || 'Not scored yet.' }}</span></p>
        <dl v-if="facts.length || time">
          <template v-for="f in facts" :key="f.name">
            <dt>{{ f.name }}</dt>
            <dd><p v-for="(line, i) in f.lines" :key="i">{{ line.text }} <a v-if="line.list" :href="line.list" target="_blank" rel="noopener">See the list</a><a v-if="line.page" :href="line.page" target="_blank" rel="noopener">See it there</a></p></dd>
          </template>
          <template v-if="time"><dt>Their time</dt><dd class="num">{{ time }}</dd></template>
        </dl>
      </section>

      <section v-if="readable.length" class="job-sec">
        <h2 class="head">Papers</h2>
        <p class="acts"><button v-for="[key, text] in readable" :key="key" type="button" class="btn small line" @click="street.read(jobId, key)">{{ text }}</button></p>
      </section>

      <section class="job-sec field">
        <h2 class="head"><label :for="`${uid}-notes`">Notes</label> <span v-if="notesState" class="quiet" role="status">{{ notesState }}</span></h2>
        <textarea :id="`${uid}-notes`" v-model="notes" rows="2" placeholder="Anything to remember about this one" @input="typed" @change="keepNotes"></textarea>
      </section>

      <JobPeople :job-id="jobId" />

      <section v-if="timeline.length" class="job-sec">
        <h2 class="head">What happened</h2>
        <ul class="events">
          <li v-for="e in timeline" :key="e.id"><time class="num">{{ shortWhen(e.occurredAt) }}</time><span>{{ eventText(e.eventType, e.notes) }}<span v-if="eventNote(e.notes)" class="quiet">{{ eventNote(e.notes) }}</span></span></li>
        </ul>
      </section>

      <section class="job-sec job-last">
        <p>It's in <label class="part">{{ stageLabel(stage) }}<select :value="stage" :disabled="building" aria-label="Move it to" @change="move($event.target.value)"><option v-for="s in STAGES" :key="s.key" :value="s.key">{{ s.label }}</option></select></label>.
          <a :href="job.url" target="_blank" rel="noopener">On {{ job.source ? siteName(job.postedOn) : 'their site' }}</a><template v-if="job.alsoSeenOn?.length"> and <template v-for="(s, i) in job.alsoSeenOn" :key="s.url">{{ i ? ', ' : '' }}<a :href="s.url" target="_blank" rel="noopener">{{ siteName(s.source) }}</a></template></template>.
          <template v-if="twice">{{ twice }}</template></p>
        <p class="job-acts">
          <button v-if="isWaiting" type="button" class="text-btn" @click="setStatus(job.applicationStatus === 'interested' ? 'new' : 'interested')">{{ job.applicationStatus === 'interested' ? 'Not interested any more' : "I'm interested" }}</button>
          <button v-if="!isQuick" type="button" class="text-btn" :disabled="scoring" title="With your current prompt, and a second look by a stronger model" @click="score">{{ scoring ? 'Scoring' : 'Score it again' }}</button>
          <button v-if="job.company" type="button" class="text-btn" title="Hides every job from them, now and in future runs" @click="jobs.hideCompany(job).catch((e) => ui.showToast(e.message))">Hide {{ job.company }}</button>
        </p>
      </section>
    </div>

    <footer v-if="job && (stop || route.off.has(jobId))" class="foot">
      <p v-if="stop">Stop {{ route.numberOf(jobId) }} on today's route. <button type="button" class="text-btn" @click="route.takeOff(jobId)">Take it off</button></p>
      <p v-else>You took it off today's route. <button type="button" class="text-btn" @click="route.putBack(jobId)">Put it back</button></p>
    </footer>
  </section>
</template>
