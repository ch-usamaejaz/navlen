// Google's free quota in words: what today's free calls went to, how many are left and when they fill
// up again. Pure functions, so they can be tested without a page. Everything takes the quota from
// the server (src/plan.js), which is null when Navlen uses a paid key.
import { toDateInput } from './format.js';

const NAMES = {
  full: 'Full scores and letters',
  second: 'Second looks at the best',
  write: 'Tailored resumes and interview prep',
  quick: 'First looks',
  embed: 'Comparing postings',
  backup: 'Backup, when the others are busy',
};
const num = (n) => Number(n).toLocaleString('en-GB');
const jobOf = (quota, key) => quota?.jobs.find((j) => j.key === key);
const leftOf = (job) => Math.max(0, job.limit - job.used);

/** One line per job: [{ key, name, used, limit, share, models }]. The backup shows up once it has helped. */
export function quotaRows(quota) {
  return (quota?.jobs ?? []).filter((j) => j.key !== 'backup' || j.used).map((j) => ({
    key: j.key,
    name: NAMES[j.key],
    used: num(j.used),
    limit: num(j.limit),
    share: Math.min(1, j.used / j.limit),
    models: j.models.join(', then '),
  }));
}

/** When it fills up again, on this computer's clock: "at 13:00" or "tomorrow at 13:00". */
export function refillText(quota, now = new Date()) {
  const at = new Date(quota.resetsAt);
  const clock = at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return toDateInput(at) === toDateInput(now) ? `at ${clock}` : `tomorrow at ${clock}`;
}

/** For the menu: how many of the calls that matter most are left, "10 of 40". */
export function scoresLeft(quota) {
  const full = jobOf(quota, 'full');
  return `${num(leftOf(full))} of ${num(full.limit)}`;
}

/** What a second run in a day can still do for free. */
export function secondRunText(quota, now = new Date()) {
  const full = jobOf(quota, 'full');
  const left = leftOf(full);
  const what = left
    ? `Today's free quota has ${num(left)} of its ${num(full.limit)} full scores left.`
    : "Today's free full scores are used up.";
  return `${what} After those a smaller backup model does the scoring. The quota fills up again ${refillText(quota, now)}.`;
}

/** What having an application written takes, for the buttons that do it. */
export function writingTakes(quota) {
  const write = jobOf(quota, 'write');
  if (!write) return 'It takes a minute or two and costs about a cent.';
  const left = leftOf(write);
  return left
    ? `It takes a minute or two and one of today's free calls; ${num(left)} of ${num(write.limit)} are left.`
    : "It takes a minute or two. Today's free calls for this are used up, so the backup model writes it.";
}
