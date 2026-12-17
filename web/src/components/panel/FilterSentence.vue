<script setup>
// What the list shows, as a sentence: every underlined part is a menu. The first three are always there,
// the others when they are set or when you ask for them.
import { computed, ref } from 'vue';
import { homeCountry, runDay } from '../../format.js';
import { useAppStore } from '../../stores/app.js';
import { useJobsStore } from '../../stores/jobs.js';
import FilterPart from '../FilterPart.vue';

const app = useAppStore();
const jobs = useJobsStore();

// Each option: its value, its words in the sentence, and its words in the menu when they differ.
const STATUS = [
  ['map', 'on the map'], ['all', 'of any kind'], ['new', "I haven't looked at"], ['interested', "I'm interested in"], ['applied', 'I applied to'],
  ['interviewing', "I'm interviewing for"], ['offer', 'that made an offer'], ['rejected_by_employer', 'that said no'], ['no_answer', 'that never answered'], ['skipped', 'I skipped'], ['text', 'without their text'],
];
const THE = new Set(['United States', 'United Kingdom', 'Netherlands', 'UAE']);
const COUNTRIES = ['United States', 'United Kingdom', 'Germany', 'Netherlands', 'Ireland', 'France', 'Spain', 'Italy', 'Switzerland', 'Austria',
  'Belgium', 'Poland', 'Canada', 'Australia', 'New Zealand', 'Singapore', 'UAE', 'Saudi Arabia', 'Brazil', 'Mexico', 'South Africa'];
// Yours comes first.
const COUNTRY = computed(() => [
  ['', 'in any country'], ['Remote', 'that are remote', 'Remote or worldwide'],
  ...[...new Set([homeCountry.value, ...COUNTRIES].filter(Boolean))].map((c) => [c, `in ${THE.has(c) ? 'the ' : ''}${c}`, c]),
]);
const SCORE = [['0', 'with any score'], ...[40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90].map((n) => [String(n), `with ${n} or more`, `${n} or more`])];
const VISA = [
  ['', 'whatever they say about a visa'], ['listed', 'whose employer is on a list of visa sponsors', 'Employer on an official list of sponsors'],
  ['ok', 'without a visa problem', 'No problem: not needed, offered or likely'], ['not_needed', 'that need no visa'],
  ['offered', 'that offer to sponsor a visa'], ['likely', 'that would likely sponsor a visa'], ['unlikely', 'that are unlikely to sponsor a visa'], ['excluded', "that don't sponsor visas"],
];
const POSTING = [
  ['', 'whatever their postings say'], ['open', "that are open on the employer's own site"],
  ['doubt', 'whose postings raise a doubt', 'Open for months, coming back, or unclear where they hire'], ['gone', 'that are no longer open'],
];
const COMPANY = computed(() => [
  ['', 'at any company'], ['yes', `that are remote at companies hiring from ${homeCountry.value ?? 'my country'}`, `Remote, and the company hires from ${homeCountry.value ?? 'my country'} or worldwide`],
  ['no', 'that are remote at companies only hiring elsewhere'], ['known', 'at companies on a list or with a careers page'], ['unknown', "at companies Navlen couldn't confirm"],
]);
const PLACE = computed(() => [
  ['', 'wherever I would work'], ['remote_worldwide', 'remote from anywhere'], ['home_country', `in ${homeCountry.value ?? 'my country'}`],
  ['relocation', 'where I would move'], ['region_locked', 'remote in one region'],
]);
const LEVEL = [['', 'at any level'], ['match', 'at my level'], ['too_junior', 'below my level'], ['too_senior', 'above my level']];
const MISSING = [['', 'whatever I lack'], ['0', 'where I lack nothing'], ...['1', '2', '3', '5'].map((n) => [n, `where I lack ${n} ${n === '1' ? 'skill' : 'skills'} at most`])];
/** What you could learn, and the skill you came with when it isn't among those any more. */
const SKILL = computed(() => [['', 'whatever they ask for'], ...[...new Set([...jobs.toLearn.map((s) => s.name), jobs.filters.skill].filter(Boolean))].map((name) => [name, `that ask for ${name}`, name])]);

const isoDay = (ms) => new Date(ms).toLocaleDateString('en-CA');
function runName(day) {
  if (day === isoDay(Date.now())) return 'from today';
  return day === isoDay(Date.now() - 86_400_000) ? 'from yesterday' : `from the run of ${runDay(day)}`;
}
const RUNS = computed(() => [['', 'from every run'], ...app.runs.map((r) => [r.runDate, runName(r.runDate), `${runDay(r.runDate)}: ${r.highScoreCount} strong, ${r.jobCount} scored in full`])]);

const MORE = computed(() => [
  { key: 'run', label: 'Run', options: RUNS.value }, { key: 'posting', label: 'Posting', options: POSTING }, { key: 'company', label: 'Company', options: COMPANY.value }, { key: 'visa', label: 'Visa', options: VISA }, { key: 'location', label: 'Place', options: PLACE.value },
  { key: 'seniority', label: 'Level', options: LEVEL }, { key: 'maxMissing', label: 'Missing skills', options: MISSING },
  ...(SKILL.value.length > 1 ? [{ key: 'skill', label: 'A skill to learn', options: SKILL.value }] : []),
]);
const set = (changes) => jobs.filter(changes, { stays: true });
const showAll = ref(false);
const shown = computed(() => MORE.value.filter((m) => showAll.value || jobs.filters[m.key] !== ''));
// Only a full score has a breakdown. The sponsor lists are looked up for every job.
const needsFullScore = computed(() => {
  const { visa, location, seniority, maxMissing } = jobs.filters;
  return !!(location || seniority || (visa && visa !== 'listed')) || maxMissing !== '';
});
</script>

<template>
  <p class="say">
    Jobs <FilterPart label="Which jobs" :value="jobs.filters.status" :options="STATUS" @change="set({ status: $event })" />{{ ' ' }}<FilterPart label="Country" :value="jobs.filters.country" :options="COUNTRY" @change="set({ country: $event })" />{{ ' ' }}<FilterPart label="Score" :value="String(jobs.filters.minScore)" :options="SCORE" @change="set({ minScore: Number($event) })" /><template v-for="m in shown" :key="m.key">, <FilterPart :label="m.label" :value="jobs.filters[m.key]" :options="m.options" @change="set({ [m.key]: $event })" /></template>.
    Best match first.
    <template v-if="needsFullScore">Only jobs that are scored in full say this.</template>
    <button v-if="!showAll" type="button" class="text-btn" @click="showAll = true">More filters</button>
  </p>
</template>
