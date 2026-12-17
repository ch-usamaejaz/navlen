<script setup>
// Street level: one job of today's route, up close. The sign says what to do and what comes after it, the
// paper lies beside the road, and the bar below has the rest of the trip. Nothing is sent from here: you
// send it yourself, on the employer's site.
// Keys: N or Space goes on, A sent it, O opens their site, S skips the job, I keeps it for later, P shows
// the interview prep, Esc ends the trip.
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { api, del, patchJob, post, put } from '../../api.js';
import { countText, hasKept, letterChecks, resumeChecks, rewordedCount, withLine, withoutCheck } from '../../checks.js';
import { addDays, buildBookmarklet, companyName, isGone, shortPlace, stageOf, theirTime } from '../../format.js';
import { followUpMessage, mailLink } from '../../messages.js';
import { doneBy, minutesOf, minutesText, standingText, stopsText } from '../../route.js';
import { useAppStore } from '../../stores/app.js';
import { usePapersStore } from '../../stores/papers.js';
import { usePipelineStore } from '../../stores/pipeline.js';
import { useRouteStore } from '../../stores/route.js';
import { STEPS, useStreetStore } from '../../stores/street.js';
import { useUiStore } from '../../stores/ui.js';
import CompanyLogo from '../CompanyLogo.vue';
import ModalDialog from '../ModalDialog.vue';
import NavIcon from '../NavIcon.vue';
import JobAnswer from '../panel/JobAnswer.vue';
import JobDates from '../panel/JobDates.vue';
import PaperLetter from '../paper/PaperLetter.vue';
import PaperMessage from '../paper/PaperMessage.vue';
import PaperPosting from '../paper/PaperPosting.vue';
import PaperPrep from '../paper/PaperPrep.vue';
import PaperResume from '../paper/PaperResume.vue';
import CheckList from './CheckList.vue';
import { useStreet } from './layout.js';
import StreetGround from './StreetGround.vue';

const app = useAppStore();
const papers = usePapersStore();
const pipeline = usePipelineStore();
const route = useRouteStore();
const street = useStreetStore();
const ui = useUiStore();

const { guide, screen, at, style } = useStreet();
const scroller = ref(null);

// --- the job ---------------------------------------------------------------------------------------------

const id = computed(() => street.jobId);
const entry = computed(() => papers.entries[id.value]);
const job = computed(() => entry.value?.job);
const kit = computed(() => entry.value?.kit);
const name = computed(() => companyName(job.value ?? {}));
const stage = computed(() => stageOf(job.value ?? {}));
const letter = computed(() => kit.value?.coverLetter || job.value?.coverLetter || '');
const isWaiting = computed(() => stage.value === 'found' || stage.value === 'ready');
const asCard = () => ({ id: job.value.id, title: job.value.title, company: job.value.company, status: job.value.applicationStatus, column: stage.value });

const error = ref('');
const opened = ref(false); // their site was opened, so sending it is what comes next
const people = ref([]);
const prep = ref(null);
const message = reactive({ subject: '', text: '' });
const recruiter = computed(() => people.value.find((c) => c.email) ?? people.value[0] ?? null);
watch(id, async (now) => {
  Object.assign(message, { subject: '', text: '' });
  opened.value = false;
  error.value = '';
  prep.value = null;
  people.value = [];
  if (now == null) return;
  papers.loadPlace(now);
  try {
    await papers.ensure(now);
    const [known, notes] = await Promise.all([api(`/jobs/${now}/contacts`).catch(() => []), api(`/jobs/${now}/interview-prep`).catch(() => null)]);
    if (now !== id.value) return;
    people.value = known;
    prep.value = notes?.prep ?? null;
    Object.assign(message, followUpMessage({ job: job.value, to: recruiter.value, name: kit.value?.resume?.name, now: route.now }));
  } catch (e) { if (now === id.value) error.value = e.message; }
});

async function attempt(action) {
  try { await action(); } catch (e) { ui.showToast(e.message); }
}
let isActing = false;
/** For what takes you on: a double click, or a key held down, counts once. */
async function once(action) {
  if (isActing) return;
  isActing = true;
  await attempt(action);
  isActing = false;
}

// --- the steps -----------------------------------------------------------------------------------------------

const step = computed(() => (street.reading ? null : STEPS[street.trip?.kind]?.[street.step]));
const isLastStep = computed(() => street.step === (STEPS[street.trip?.kind]?.length ?? 1) - 1);
const pages = computed(() => [
  step.value === 'message' && { key: 'message', text: 'Message' },
  letter.value && { key: 'letter', text: 'Letter' },
  kit.value?.resume && { key: 'resume', text: 'Resume' },
  { key: 'posting', text: 'Posting' },
  (!isWaiting.value || prep.value || street.page === 'prep') && { key: 'prep', text: 'Interview prep' },
].filter(Boolean));
const page = computed(() => {
  const wanted = street.page ?? { send: 'posting', answer: prep.value ? 'prep' : 'posting' }[step.value] ?? step.value;
  return pages.value.some((p) => p.key === wanted) ? wanted : pages.value[0].key;
});
watch([id, page], () => scroller.value?.scrollTo(0, 0));

const inLetter = computed(() => letterChecks({
  letter: letter.value, missing: [...(job.value?.analysis?.missingSkills ?? []), ...(job.value?.analysis?.niceToHave ?? [])], notYours: kit.value?.notYours, own: kit.value?.own, posting: job.value?.description, kept: kit.value?.kept,
}));
const inResume = computed(() => (kit.value?.exists ? resumeChecks(kit.value) : []));
const checks = computed(() => (page.value === 'resume' ? inResume.value : inLetter.value));
const reworded = computed(() => (kit.value?.exists ? rewordedCount(kit.value.reworded) : 0));
/** Written for this job. A kit may also be your resume as it is, with a letter you changed. */
const isTailored = computed(() => !!kit.value?.exists && (!!kit.value.tailoredAt || reworded.value > 0));
const building = computed(() => pipeline.building.has(id.value));
/** An application is skipped for good, anything else only for today. */
const isApplication = computed(() => street.trip?.kind === 'send');

/** It closed since Navlen wrote the application: that comes before reading it. */
const hasClosed = computed(() => isApplication.value && !!job.value && isGone(job.value) && street.anyway !== id.value);

/** What the stop after this one is. */
const onward = computed(() => {
  const then = street.ahead[1];
  if (!then) return street.trip?.ids.length > 1 ? "Then you're done" : 'Then back to the map';
  const title = then.title ?? `Apply to ${companyName(then.card ?? {})}`;
  return title.startsWith('How did') ? `Then: ${title}` : `Then ${title.charAt(0).toLowerCase()}${title.slice(1)}`;
});
/** What the sign says: what to do now, and what comes after it. */
const sign = computed(() => {
  const to = name.value;
  const next = onward.value;
  if (hasClosed.value) return { title: 'No longer open', text: to, next };
  switch (step.value) {
    case 'letter': return { title: 'Read your letter', text: `to ${to}, about 1 min`, next: 'Then check your resume' };
    case 'resume': return { title: 'Check your resume', text: `for ${to}, about 1 min`, next: 'Then send it' };
    case 'send': return { title: 'Send it', text: `to ${to}, about 1 min`, next };
    case 'message': return { title: 'Follow up', text: `with ${to}, about 1 min`, next };
    case 'prep': return { title: 'Prepare', text: `for ${to}, about 5 min`, next };
    case 'answer':
      if (stage.value === 'offer') return { title: 'Answer them', text: `${to} made you an offer`, next };
      return { title: job.value.followUpAt ? 'Say how it went' : 'Set the date', text: `with ${to}, about 1 min`, next };
    default: return null;
  }
});

/** The button that takes you on, and the one beside it. */
const buttons = computed(() => {
  const change = { text: 'Change it', act: () => ui.openKit(id.value, page.value === 'resume' ? 'resume' : 'letter') };
  const site = { text: 'Open their site', icon: 'external', act: openSite };
  const didSend = { text: "I've sent it", act: applied };
  if (hasClosed.value) return [{ text: 'Skip it', act: pass }, { text: 'Send anyway', act: () => street.sendAnyway(id.value) }];
  switch (step.value) {
    case 'letter': return [{ text: 'Looks right', act: go }, change];
    case 'resume':
      if (building.value) return [{ text: 'Writing', busy: true }];
      return isTailored.value ? [{ text: 'Looks right', act: go }, change] : [{ text: 'Tailor it', title: app.writing, act: () => pipeline.buildKit(asCard()) }, { text: 'Use it as it is', act: go }];
    case 'send': return opened.value ? [didSend, site] : [site, didSend];
    case 'message': {
      const write = { text: copied.value ? 'Copy again' : 'Copy the message', act: () => copy(message.text) };
      const did = { text: "I've sent it", act: followedUp };
      return copied.value ? [did, write] : [write, did];
    }
    case 'prep':
      if (prepBusy.value) return [{ text: 'Writing', busy: true }];
      return prep.value ? [{ text: "I'm ready", act: go }] : [{ text: 'Write the prep', act: writePrep }, { text: 'No need', act: go }];
    case 'answer': return [{ text: street.ahead.length > 1 ? 'Drive on' : 'Done', act: go }];
    default: return [{ text: 'Done', act: street.end }, ...(page.value === 'letter' || page.value === 'resume' ? [change] : [])];
  }
});

/** On to the next step, or from the last one to the next stop. */
function go() {
  street.page = null;
  if (isLastStep.value) street.next();
  else street.step += 1;
}

// --- doing it --------------------------------------------------------------------------------------------------

function openSite() {
  opened.value = true;
  window.open(job.value.url, '_blank', 'noopener');
}
const applied = () => once(async () => {
  const card = asCard();
  const { job: updated, undo } = await pipeline.markApplied(card);
  street.arrived({ id: card.id, name: companyName(card), followUpAt: updated.followUpAt, undo });
});
const pass = () => once(async () => {
  const card = asCard();
  const skips = isApplication.value;
  const isClosed = isGone(job.value);
  street.next();
  if (skips) await pipeline.skip(card, { isClosed });
  else route.takeOff(card.id);
});
const keep = () => once(async () => {
  const jobId = id.value;
  street.next();
  await patchJob(jobId, { applicationStatus: 'interested' });
  await app.jobChanged(jobId);
});
// "They said no" and "I turned it down" leave nothing to do here.
watch(() => !!job.value && stage.value === 'closed' && step.value === 'answer', (isOver) => { if (isOver) street.next(); });

const copied = ref(false);
watch([id, page], () => { copied.value = false; });
async function copy(text) {
  await navigator.clipboard.writeText(text).catch(() => {});
  copied.value = true;
}
const followedUp = () => once(async () => {
  const { followUpAt, followUpNote } = job.value;
  const jobId = id.value;
  street.next();
  await pipeline.setFollowUp({ id: jobId, followUpAt, followUpNote }, addDays(7), 'Navlen reminds you again in a week');
});

const prepBusy = ref(false);
const writePrep = () => attempt(async () => {
  if (prepBusy.value) return;
  const jobId = id.value;
  prepBusy.value = true;
  street.page = 'prep';
  try {
    const { prep: written } = await post(`/jobs/${jobId}/interview-prep`);
    if (id.value === jobId) prep.value = written;
  } finally { prepBusy.value = false; }
});
function showPrep() {
  street.page = 'prep';
  if (!prep.value) writePrep();
}

const bookmarklet = computed(() => buildBookmarklet(job.value.id, job.value.bookmarkletKey));
const bookmarkletHelp = () => ui.showToast('Drag this to your bookmarks bar. Clicked on the application page, it fills in your details.');

// --- what you can't back up --------------------------------------------------------------------------------------

const chosen = ref(null); // the line of the check you opened; the first one is open until you do
watch([id, page], () => { chosen.value = null; });
// A letter is read from its start. In a resume only the marked lines are new, so it opens at the first one.
watch([id, page, () => !!job.value], () => { if (step.value === 'resume' && page.value === 'resume') showOpen(); }, { flush: 'post' });
const openCheck = computed(() => (checks.value.find((c) => c.line === chosen.value) ?? checks.value[0])?.n ?? null);
/** Bring the open check's line into view, once the paper is there. On a phone it comes with the reading. */
async function showOpen() {
  if (!window.matchMedia('(min-width: 900px)').matches) return;
  await new Promise((done) => { setTimeout(done, 400); });
  const mark = scroller.value?.querySelector(`mark[data-n="${openCheck.value}"]`);
  const { top, bottom } = mark?.getBoundingClientRect() ?? {};
  if (mark && (top < 90 || bottom > window.innerHeight - 130)) mark.scrollIntoView({ block: 'center', behavior: 'smooth' });
}
/** Open a check and show its line, on the paper it is on. */
function showOn(paper, n) {
  const { line } = (paper === 'resume' ? inResume : inLetter).value[n - 1];
  if (page.value !== paper) street.page = null;
  nextTick(() => { chosen.value = line; showOpen(); });
}

const isSaving = ref(false);
/** Save something about the application and show it, with a way back. */
async function saveChange(save, undo, said) {
  if (isSaving.value) return;
  const jobId = id.value;
  const show = (saved) => { if (papers.entries[jobId]) Object.assign(papers.entries[jobId].kit, saved); };
  isSaving.value = true;
  await attempt(async () => {
    show(await save());
    chosen.value = null;
    showOpen();
    ui.showToast(said, () => attempt(async () => { show(await undo()); }));
  });
  isSaving.value = false;
}
const keepLine = ({ line }) => {
  const path = `/jobs/${id.value}/kit/kept`;
  return saveChange(() => post(path, { line }), () => post(path, { line, keep: false }), 'Kept as it is');
};
function rewrite(parts, said) {
  const path = `/jobs/${id.value}/kit`;
  const { coverLetter, resume, keywords, exists } = kit.value;
  const before = { coverLetter: coverLetter || letter.value, resume, keywords };
  return saveChange(() => put(path, { ...before, ...parts }), () => (exists ? put(path, before) : del(path)), said);
}
/** What you can do about a check. A summary can't be cut, and a line with nothing like it in your resume has no "mine". */
const actsFor = (c) => (page.value === 'letter' ? [
  { text: 'Keep it', act: () => keepLine(c) },
  { text: 'Cut it', act: () => rewrite({ coverLetter: withoutCheck(letter.value, c) }, 'Cut from your letter') },
] : [
  { text: 'Keep it', act: () => keepLine(c) },
  ...(c.mine ? [{ text: 'Use mine', act: () => rewrite({ resume: withLine(kit.value.resume, c, c.mine) }, 'Your own line is back') }] : []),
  ...(c.role == null ? [] : [{ text: 'Cut it', act: () => rewrite({ resume: withLine(kit.value.resume, c, null) }, 'Cut from this resume') }]),
]);
const resumeText = computed(() => {
  if (!reworded.value) return 'These are the lines of your own resume that fit this job.';
  const lines = reworded.value === 1 ? 'one line' : `${reworded.value} lines`;
  return `AI reworded ${lines} for this job. ${inResume.value.length ? 'Nothing else stands out next to your own resume.' : 'Read it once more before you send it.'}`;
});
const nothingLeft = (paper) => (hasKept(paper, kit.value?.kept) ? 'All checked' : 'Nothing stands out');

// --- the trip bar and the keys ------------------------------------------------------------------------------------

/** The stops on the bar: you, then as many of the others as there is room for. */
const stops = computed(() => {
  const room = Math.max(1, Math.floor((at.value.width - 480) / 46));
  const rest = street.ahead.slice(1);
  return { shown: rest.slice(0, room), more: Math.max(0, rest.length - room) };
});

function onKey(e) {
  if (!street.isOpen || ui.kitJobId != null || e.metaKey || e.ctrlKey || e.altKey || e.repeat || !job.value) return;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
  if (e.key === ' ' && e.target.closest?.('button, a')) return; // Space presses the focused button
  const keys = {
    o: openSite, p: showPrep, ...(street.trip && { s: pass, ...(!hasClosed.value && { n: go, ' ': go }) }), ...(isApplication.value && { a: applied, i: keep }),
  };
  const action = keys[e.key.toLowerCase()];
  if (!action) return;
  e.preventDefault();
  action();
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <ModalDialog class="street-dialog" :open="street.isOpen" :aria-label="job ? `${name}, ${job.title}` : 'Job'" @close="street.end()">
    <div ref="scroller" class="street" :class="{ 'is-trip': street.trip }" :style="style" tabindex="-1" @scroll.passive="screen.down = $event.target.scrollTop">
      <div class="street-in">
      <StreetGround :at="at" :down="screen.down" :from="screen.guide" :goes-on="street.ahead.length > 1" :is-trip="!!street.trip" :job-id="id" />

      <div ref="guide" class="guide">
        <header v-if="job && sign" class="turn">
          <div class="turn-now"><NavIcon name="up" :size="50" /><div><h1 tabindex="-1" autofocus aria-live="polite">{{ sign.title }}</h1><p>{{ sign.text }}</p></div></div>
          <p class="turn-then"><NavIcon :name="street.ahead.length > 1 || !isLastStep ? 'turn' : 'flag'" :size="19" />{{ sign.next }}</p>
        </header>

        <p v-if="!job && !error" class="card street-wait">Loading…</p>
        <section v-if="job" class="card" :class="{ 'is-said': !hasClosed && (step === 'letter' || (step === 'resume' && isTailored && !building)) }">
          <header class="card-who"><CompanyLogo :job="job" :size="40" /><div><h2>{{ name }}</h2><p>{{ job.title }}<br>{{ shortPlace(job) }}</p></div></header>

          <template v-if="hasClosed">
            <h3 class="head">They stopped taking applications</h3>
            <p v-for="(line, i) in job.posting.lines" :key="i">{{ line.text }}. <a v-if="line.url" :href="line.url" target="_blank" rel="noopener">See it there</a></p>
          </template>
          <template v-else-if="step === 'letter'">
            <h3 class="head">{{ inLetter.length ? countText(inLetter.length, 'thing to check', 'things to check') : nothingLeft(letter) }}</h3>
            <CheckList v-if="inLetter.length" :checks="inLetter" :open="page === 'letter' ? openCheck : null" :acts="actsFor" :busy="isSaving" @show="showOn('letter', $event)" />
            <p v-else>AI wrote this letter, and it can overstate. Change anything that isn't true.</p>
          </template>

          <template v-else-if="step === 'resume'">
            <template v-if="building"><h3 class="head">Tailoring your resume</h3><p>It takes a minute or two. You can drive on and come back for it.</p></template>
            <template v-else-if="isTailored">
              <h3 class="head">{{ inResume.length ? countText(inResume.length, 'thing to check', 'things to check') : reworded ? nothingLeft(kit.resume) : 'Nothing was reworded' }}</h3>
              <CheckList v-if="inResume.length" :checks="inResume" :open="page === 'resume' ? openCheck : null" :acts="actsFor" :busy="isSaving" @show="showOn('resume', $event)" />
              <p class="card-rest">{{ resumeText }}</p>
            </template>
            <template v-else><h3 class="head">This is your resume as it is</h3><p>Navlen can tailor it to this posting. It takes a minute or two.</p></template>
          </template>

          <ol v-else-if="step === 'send'" class="card-steps">
            <li><b>Fill in their form.</b> <span class="if-wide">To have your details filled in, drag <a :href="bookmarklet" @click.prevent="bookmarkletHelp">Fill in {{ name }}</a> to your bookmarks bar and click it there. If Chrome asks to connect to this computer, allow it.</span></li>
            <li><b>Attach your files.</b> <a :href="`/api/jobs/${job.id}/resume.pdf`" target="_blank" rel="noopener">Resume</a>, <a :href="`/api/jobs/${job.id}/cover-letter.pdf`" target="_blank" rel="noopener">letter</a>, or <button type="button" class="text-btn" @click="copy(letter)">{{ copied ? 'copied' : 'copy the letter' }}</button>.</li>
            <li><b>Say that you've sent it.</b> Navlen never sends anything itself.</li>
          </ol>

          <template v-else-if="step === 'message'">
            <h3 class="head">{{ standingText({ ...asCard(), statusUpdatedAt: job.statusUpdatedAt, followUpAt: job.followUpAt }, route.now) }}</h3>
            <p v-if="recruiter">Write to {{ recruiter.name }}<template v-if="recruiter.email">: <a :href="mailLink(recruiter.email, message)">open it in your mail</a></template><template v-else-if="recruiter.url">: <a :href="recruiter.url" target="_blank" rel="noopener">their page</a></template>.</p>
            <p v-else>Answer the email you got when you applied, or write to someone who works there.</p>
          </template>

          <template v-else-if="step === 'prep'">
            <h3 class="head">{{ standingText({ ...asCard(), followUpAt: job.followUpAt, followUpNote: job.followUpNote }, route.now) }}</h3>
            <p v-if="papers.places[id]?.timezone">Their time is {{ theirTime(papers.places[id].timezone, route.now) }}.</p>
            <p v-else>The questions they may ask, with answers from your own experience.</p>
          </template>

          <template v-else-if="step === 'answer'">
            <JobAnswer v-if="stage === 'offer' || job.followUpAt" :card="asCard()" />
            <JobDates v-if="stage !== 'closed'" :job="job" :stage="stage" />
          </template>

          <p class="card-acts">
            <button v-for="(b, i) in buttons" :key="i" type="button" class="btn" :class="{ line: i }" :title="b.title" :disabled="b.busy" @click="b.act()">{{ b.text }}<NavIcon v-if="b.icon" :name="b.icon" :size="16" /></button>
          </p>
        </section>
        <section v-else-if="error" class="card"><p class="error">{{ error }}</p><p class="card-acts"><button type="button" class="btn line" @click="street.end()">Back to the map</button></p></section>
      </div>

      <template v-if="job">
        <div class="pages">
          <div role="tablist" aria-label="Papers"><button v-for="p in pages" :key="p.key" type="button" role="tab" class="chip" :aria-selected="p.key === page" @click="street.page = p.key">{{ p.text }}</button></div>
          <p>
            <button v-if="step === page" type="button" class="chip if-narrow" @click="ui.openKit(id, page)">Change it</button>
            <button v-if="page === 'letter'" type="button" class="chip" @click="copy(letter)">{{ copied ? 'Copied' : 'Copy' }}</button>
            <a v-if="page === 'letter' || page === 'resume'" class="chip" :href="`/api/jobs/${job.id}/${page === 'letter' ? 'cover-letter' : 'resume'}.pdf`" target="_blank" rel="noopener">PDF</a>
            <a v-if="page === 'posting' && step !== 'send'" class="chip" :href="job.url" target="_blank" rel="noopener" @click="isWaiting && pipeline.askIfApplied(asCard())">On their site<NavIcon name="external" :size="15" /></a>
            <button v-if="page === 'prep' && prep" type="button" class="chip" :disabled="prepBusy" @click="writePrep">{{ prepBusy ? 'Writing' : 'Write it again' }}</button>
          </p>
        </div>

        <Transition name="drive" mode="out-in">
          <div :key="`${id}-${page}`" class="paper">
            <PaperLetter v-if="page === 'letter'" :text="letter" :resume="kit?.resume" :job="job" :checks="inLetter" :acts="actsFor" :busy="isSaving" />
            <PaperResume v-else-if="page === 'resume'" :resume="kit?.resume" :checks="inResume" :acts="actsFor" :busy="isSaving" />
            <PaperMessage v-else-if="page === 'message'" v-model:subject="message.subject" v-model:text="message.text" />
            <PaperPrep v-else-if="page === 'prep' && prep" :prep="prep" />
            <article v-else-if="page === 'prep'" class="sheet">
              <span class="sheet-name">Interview prep</span>
              <p>{{ prepBusy ? 'Navlen is writing it now.' : 'Likely questions with answers from your own experience, what to read up on, and what to ask them.' }}</p>
              <p v-if="!prepBusy && step !== 'prep'"><button type="button" class="btn small" @click="writePrep">Write the prep</button></p>
            </article>
            <PaperPosting v-else :job="job" />
          </div>
        </Transition>
        <p v-if="street.trip" class="street-end if-narrow"><button type="button" class="btn line" @click="pass">{{ isApplication ? 'Skip this job' : 'Not today' }}</button></p>
      </template>
      </div>
    </div>

    <footer v-if="street.trip && job" class="trip-bar" :style="style">
      <button type="button" class="btn line icon-only if-narrow" aria-label="End the trip" @click="street.end()"><NavIcon name="close" :size="18" /></button>
      <p class="trip-left"><b>{{ minutesText(minutesOf(street.ahead)) }}</b><span>{{ stopsText(street.ahead) }}<span class="if-wide">, done by {{ doneBy(street.ahead, route.now) }}</span></span></p>
      <div class="trip-line if-wide">
        <span class="trip-you"><NavIcon name="arrow" :size="20" /></span>
        <button v-for="(s, i) in stops.shown" :key="s.id" type="button" :title="s.title ?? `Apply to ${companyName(s.card ?? {})}`" :aria-label="`On to ${companyName(s.card ?? {})}`" @click="street.next(i + 1)"><CompanyLogo :job="s.card ?? {}" :size="22" /></button>
        <span v-if="stops.more" class="trip-more num">+{{ stops.more }}</span>
      </div>
      <button type="button" class="btn line if-wide" :title="isApplication ? 'Skip (S)' : 'Off the route until tomorrow (S)'" @click="pass">{{ isApplication ? 'Skip this job' : 'Not today' }}</button>
      <button type="button" class="btn line if-wide" title="Back to the map (Esc)" @click="street.end()">End</button>
      <button type="button" class="btn if-narrow" :disabled="buttons[0].busy" @click="buttons[0].act()">{{ buttons[0].text }}</button>
    </footer>
  </ModalDialog>
</template>
