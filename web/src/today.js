// What the first panel says about the runs. Pure functions, so they can be tested without a page.
import { daysUntil, formatDay } from './format.js';

const num = (n) => Number(n ?? 0).toLocaleString('en-GB');
const clock = (at) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
/** What went wrong, with a full stop. */
const sentenceOf = (error) => `${String(error).replace(/\.$/, '')}.`;

/** When a run started: "at 09:00", "yesterday at 09:00", "on Mon 7 Dec". */
export function ranWhen(at, now = new Date()) {
  const days = -daysUntil(at, now);
  return days === 0 ? `at ${clock(at)}` : days === 1 ? `yesterday at ${clock(at)}` : `on ${formatDay(at)}`;
}

/** The last run in a sentence or two. */
export function runLine(run, now = new Date()) {
  if (!run) return "Navlen hasn't looked for jobs in the last two weeks.";
  const when = ranWhen(run.startedAt, now);
  if (run.status === 'failed') return `The run ${when} failed. ${run.error ? sentenceOf(run.error) : ''}`.trim();
  const { fetched, kitsBuilt } = run.counts ?? {};
  const wrote = kitsBuilt ? ` and wrote ${num(kitsBuilt)} ${kitsBuilt === 1 ? 'application' : 'applications'}` : '';
  return `Navlen read ${num(fetched)} new postings ${when}${wrote}${run.status === 'partial' ? ', with some problems' : ''}.`;
}

/** Why a run couldn't start (checkSetup in src/apply.js). Once all is there, it's no longer so. */
const NOT_SET_UP = /^(There's no (resume|Gemini key) yet|resume\.json is still|Your resume still needs|Navlen doesn't know which country)/;

/** "Sam Rivera, 3 jobs and 29 skills" */
function inShort({ name, experience = [], skills = {} }) {
  const [jobs, known] = [experience.length, Object.values(skills).flat().length];
  return `${name}, ${jobs} ${jobs === 1 ? 'job' : 'jobs'} and ${known} ${known === 1 ? 'skill' : 'skills'}.`;
}

/**
 * The stops before the first run: your resume, the key, the run. Each is { state, text }, where the state is
 * 'done', 'now' for the one you are at, or 'later'. `mine` is what the server knows of your resume.
 */
export function startStops({ mine = null, needsKey = false, running = false, lastRun = null, free = false }) {
  const resume = mine?.resume;
  const needs = [...(mine?.missing ?? []), ...(resume && !mine.homeCountry ? ['the country you live in, like "Lisbon, Portugal"'] : [])];
  const hasResume = !!resume && !needs.length;
  const isReady = hasResume && !needsKey;
  const failed = lastRun?.status === 'failed' && lastRun.error && isReady && !running && !NOT_SET_UP.test(lastRun.error);
  const left = [!hasResume, needsKey].filter(Boolean).length;
  return {
    intro: running ? 'New matches show up here when the run is done.' : left ? `${left === 2 ? 'Two things' : 'One thing'} first, and then it can start.` : 'Everything is there. It can start.',
    resume: {
      state: hasResume ? 'done' : 'now',
      opens: !!resume,
      text: hasResume ? inShort(resume) : resume ? `It still needs ${needs.length > 2 ? `${needs.slice(0, 2).join(', ')} and more` : needs.join(' and ')}.`
        : "As a PDF or Word file. It's read on this computer, and you check it before it's saved.",
    },
    key: {
      state: !needsKey ? 'done' : hasResume ? 'now' : 'later',
      text: needsKey ? "With it, Google's AI reads the postings and writes your applications. Make it in a project without billing, and it's free." : "It's in .env, on this computer.",
    },
    run: {
      state: isReady ? 'now' : 'later',
      text: failed ? `The last one failed. ${sentenceOf(lastRun.error)} Then press Run now again.`
        : `Navlen reads what's new and scores it for you. That takes about ${free ? "20 minutes, because Google's free AI sets the pace" : 'ten minutes'}.`,
    },
  };
}
