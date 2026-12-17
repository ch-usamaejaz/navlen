// What the first panel says about the runs.
import { expect, test } from 'vitest';
import { ranWhen, runLine, startStops } from './today.js';

const now = new Date(2026, 11, 11, 9, 30);
const at = (day, hour = 9) => new Date(2026, 11, day, hour);
const run = { status: 'ok', startedAt: at(11), counts: { fetched: 3412, scored: 30, kitsBuilt: 4 } };

test('what the last run did', () => {
  expect(runLine(run, now)).toBe('Navlen read 3,412 new postings at 09:00 and wrote 4 applications.');
  expect(runLine({ ...run, startedAt: at(10), counts: { fetched: 12, kitsBuilt: 1 } }, now)).toBe('Navlen read 12 new postings yesterday at 09:00 and wrote 1 application.');
  expect(runLine({ ...run, status: 'partial', counts: { fetched: 12, kitsBuilt: 0 } }, now)).toBe('Navlen read 12 new postings at 09:00, with some problems.');
  expect(runLine({ status: 'failed', startedAt: at(11), error: 'no network' }, now)).toBe('The run at 09:00 failed. no network.');
  expect(runLine({ status: 'failed', startedAt: at(11) }, now)).toBe('The run at 09:00 failed.');
  expect(runLine(null, now)).toBe("Navlen hasn't looked for jobs in the last two weeks.");
});

test('when it ran', () => {
  expect(ranWhen(at(10, 23), now)).toBe('yesterday at 23:00');
  expect(ranWhen(at(7), now)).toMatch(/^on Mon,? 7 Dec$/);
});

const mine = { resume: { name: 'Ana Lima', experience: [{}, {}], skills: { Tools: ['Git'] } }, missing: [], homeCountry: 'Portugal' };
const statesOf = (s) => [s.resume.state, s.key.state, s.run.state];

test('how to begin: the resume, then the key, then the run', () => {
  const nothing = startStops({ mine: { resume: null, missing: [] }, needsKey: true });
  expect(statesOf(nothing)).toEqual(['now', 'later', 'later']);
  expect(nothing.intro).toBe('Two things first, and then it can start.');
  expect(nothing.resume.opens).toBe(false);

  const keyLeft = startStops({ mine, needsKey: true });
  expect(statesOf(keyLeft)).toEqual(['done', 'now', 'later']);
  expect(keyLeft.resume.text).toBe('Ana Lima, 2 jobs and 1 skill.');
  expect(keyLeft.intro).toBe('One thing first, and then it can start.');

  const ready = startStops({ mine, free: true });
  expect(statesOf(ready)).toEqual(['done', 'done', 'now']);
  expect(ready.run.text).toMatch(/about 20 minutes, because Google's free AI sets the pace\.$/);
  expect(startStops({ mine }).run.text).toMatch(/about ten minutes\.$/);
  expect(startStops({ mine, running: true }).intro).toBe('New matches show up here when the run is done.');
});

test('a resume with gaps says which, and opens', () => {
  const gaps = (missing, homeCountry = 'Portugal') => startStops({ mine: { ...mine, missing, homeCountry } }).resume;
  expect(gaps(['your email address'])).toEqual({ state: 'now', opens: true, text: 'It still needs your email address.' });
  expect(gaps([], null).text).toBe('It still needs the country you live in, like "Lisbon, Portugal".');
  expect(gaps(['your name', 'a summary', 'your skills']).text).toBe('It still needs your name, a summary and more.');
});

test('a first run that failed says why, once the resume and the key are there', () => {
  const lastRun = { status: 'failed', error: 'LinkedIn did not answer' };
  expect(startStops({ mine, lastRun }).run.text).toBe('The last one failed. LinkedIn did not answer. Then press Run now again.');
  expect(startStops({ mine, lastRun, needsKey: true }).run.text).not.toMatch(/failed/);
  expect(startStops({ mine, lastRun, running: true }).run.text).not.toMatch(/failed/);
  // What was missing then is there now.
  for (const error of ["There's no Gemini key yet. Get a free one", "There's no resume yet. Upload yours in the dashboard.", 'Your resume still needs a summary.', "Navlen doesn't know which country you live in."]) {
    expect(startStops({ mine, lastRun: { status: 'failed', error } }).run.text).not.toMatch(/failed/);
  }
});
