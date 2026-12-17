// npm run demo: Navlen with made-up data, for a look around without a run and for the
// README's screenshots. It rebuilds the navlen_demo database (never your own), then starts
// the API on :3002 and the dashboard on http://localhost:5174. Every company, job and person
// in it is invented (demo-jobs.js, demo-logos.js); only the maps of their cities are real. In the demo
// nothing calls Gemini, logs in to Gmail, sends email or starts a run, and its schedule is made up too.
//
//   npm run demo                 seed, then serve until Ctrl+C
//   npm run demo -- --seed-only  seed and exit
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FOUND_JOBS, JOBS, SPONSORS } from './demo-jobs.js';
import { LOGOS } from './demo-logos.js';
import { connect } from '../src/mysql.js';

const DEMO_DB = 'navlen_demo';
const API_PORT = 3002;
const WEB_PORT = 5174;
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// The database is dropped and rebuilt below, so it must never be a real one.
if (!DEMO_DB.endsWith('_demo')) throw new Error(`refusing to rebuild ${DEMO_DB}: not a demo database`);
process.env.MYSQL_DATABASE = DEMO_DB; // before db.js connects; the servers below inherit it
process.env.NAVLEN_DEMO = '1';

// ---------------------------------------------------------------------------------------------
// Time: everything is relative to now, so the demo always looks current.

const HOUR = 3600e3;
const DAY = 24 * HOUR;
const now = Date.now();
const ago = (ms) => new Date(now - ms);
const localDate = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// The morning run: today at 09:00, or yesterday's if it's not yet 09:30.
const runStart = new Date(now);
runStart.setHours(9, 0, 0, 0);
if (runStart.getTime() > now - 30 * 60e3) runStart.setDate(runStart.getDate() - 1);
/** A moment in the daily run: so many minutes into it, so many days back. */
const afterRun = (minutes, daysBack = 0) => new Date(runStart.getTime() - daysBack * DAY + minutes * 60e3);
/** A whole day, so many days from now. */
const onDay = (days) => {
  const d = new Date(now);
  d.setDate(d.getDate() + days);
  d.setHours(0, 0, 0, 0);
  return d;
};
/** A working day, so many of them ahead, at an hour or the whole day. */
const onWorkday = (count, hour = 0) => {
  let days = 0;
  for (let left = count; left > 0;) if (![0, 6].includes(onDay(++days).getDay())) left -= 1;
  return new Date(onDay(days).setHours(hour));
};

// ---------------------------------------------------------------------------------------------
// The candidate: the invented engineer of resume.example.json. The servers below read that file
// instead of your resume (RESUME_FILE), so the bookmarklet, the PDFs and the editor show Sam.

process.env.RESUME_FILE = join(root, 'resume.example.json');
const { preferences, ...RESUME } = JSON.parse(readFileSync(process.env.RESUME_FILE, 'utf8'));

const PROFILE = {
  homeCountry: 'South Africa',
  homeCity: 'Cape Town',
  homeCountryCities: ['Cape Town', 'Johannesburg', 'Durban', 'Pretoria', 'Gqeberha'],
  onsiteCities: ['Cape Town'],
  needsVisaAbroad: true,
  openToRelocation: true,
  workModes: ['remote', 'hybrid', 'onsite'],
  seniority: 'Senior',
  targetRoles: preferences.rolesOfInterest,
  excludedRoles: preferences.rolesToExclude,
  coreStack: ['Vue', 'React', 'Node.js', 'TypeScript', 'JavaScript', 'Express', 'NestJS', 'GraphQL'],
  avoidStacks: ['Ruby on Rails', 'Elixir', 'Go', 'iOS/Swift', 'Android/Kotlin', '.NET/C#', 'Java'],
  framing: 'A senior full-stack engineer who ships products end to end and mentors juniors.',
  writingRules: [
    'Never invent experience, employers, dates or numbers.',
    'Write plainly and specifically; no buzzwords.',
  ],
};

// ---------------------------------------------------------------------------------------------
// The official sponsor lists. Nothing is downloaded: each has its real size and dates, and only made-up
// employers.

/** The first day of the month so many months back, and the last one. */
const monthStart = (back) => localDate(new Date(runStart.getFullYear(), runStart.getMonth() - back, 1));
const monthEnd = (back) => localDate(new Date(runStart.getFullYear(), runStart.getMonth() - back + 1, 0));

const REMOTE_COMPANIES = [
  { name: 'Okafor Pay', slug: null, region: 'worldwide', policy: 'fully-remote' },
  { name: 'Cinderpath', slug: null, region: 'americas', policy: 'remote-first' },
];
const SPONSOR_LISTS = [
  { key: 'uk', size: 120740, asOf: localDate(afterRun(0, 1)) },
  { key: 'nl', size: 13042, asOf: monthStart(0) },
  { key: 'ie', size: 13248, since: monthStart(23), asOf: monthEnd(1) },
  { key: 'ca', size: 12580, since: monthStart(17), asOf: monthEnd(6) },
  { key: 'us', size: 59138, since: monthStart(26), asOf: monthEnd(3) },
].map((list) => ({ ...list, employers: SPONSORS[list.key] }));

// ---------------------------------------------------------------------------------------------
// Text built from each job's facts.

const has = (j) => j.keywords.filter((k) => !j.missing.includes(k));
/** "Node.js, TypeScript and AWS". */
const inWords = (list) => [list.slice(0, -1).join(', '), list.at(-1)].filter(Boolean).join(' and ');
const cityOf = (j) => j.location.split(',')[0];
const moves = (j) => j.loc === 'relocation';

function description(j) {
  if (j.titleOnly) return ''; // a job from a LinkedIn alert waits for you to paste its text
  if (j.posting) return j.posting;
  const stack = (j.keywords || ['JavaScript', 'Node.js']).slice(0, 6);
  return [
    `${j.company} ${j.about}. We're hiring a ${j.title} to help us build what comes next.`,
    'What you\'ll do',
    `- Design, build and run features across our ${stack.slice(0, 3).join(', ')} codebase.\n` +
      '- Work with product and design from the first sketch to the release, and keep what you ship observable.\n' +
      '- Review code and help other engineers grow.',
    'What we\'re looking for',
    `- 6+ years building web products, including ${stack.join(', ')}.\n` +
      '- Comfort owning features end to end.\n' +
      '- Clear written communication; we work across time zones.',
    `Location: ${j.location}.`,
  ].join('\n\n');
}

function coverLetter(j) {
  if (j.letter) return j.letter;
  return [
    `Dear ${j.company} team,`,
    `${j.company} ${j.about}, and that's the kind of product I like working on: one that people use every day and notice when it's slow.`,
    'At Tidewell Pay I build the Node.js and TypeScript services behind merchant payouts, 2 million transactions a month. ' +
      'I also rebuilt the dashboard our merchants use, in Vue 3, and its pages now open in 1.3 seconds instead of 4.1.',
    j.missing.length ? `You ask for ${j.missing[0]}. I haven't used it at work yet, so that part would be new to me.` : `You work with ${inWords(has(j).slice(0, 3))}, and so do I, every day.`,
    moves(j) ? `I live in Cape Town and would move to ${cityOf(j)} for this role.` : 'I work from Cape Town, and write things down so that nobody has to wait for me.',
    `I'd be glad to talk about what comes next for ${j.company}.`,
    'Kind regards,\nSam Rivera',
  ].join('\n\n');
}

function analysis(j) {
  return {
    summary: j.note,
    keywords: j.keywords,
    redFlags: j.red || [],
    locationFit: j.loc,
    visaOutlook: j.visa,
    seniorityFit: j.level ?? 'match',
    matchedSkills: has(j),
    missingSkills: j.missing,
    niceToHave: [], // what a posting calls a plus moves here by itself (src/gaps.js)
  };
}

function kitResume(j) {
  const r = structuredClone(RESUME);
  r.summary = j.summary ?? `Senior full-stack engineer with 9 years of building products in ${inWords(has(j).slice(0, 4))}, most recently payouts for merchants: 2 million transactions a month. Mentors junior engineers and works closely with product and design.`;
  if (j.highlights) r.experience[0].highlights = j.highlights;
  return r;
}

// ---------------------------------------------------------------------------------------------
// Seeding.

const admin = await connect();
await admin.query(`DROP DATABASE IF EXISTS \`${DEMO_DB}\``);
await admin.end();

const { getDb } = await import('../src/db.js');
const { quotaStart } = await import('../src/plan.js');
const { matchSponsors, storeSponsorList } = await import('../src/sponsors.js');
const { judgeJobs } = await import('../src/postings.js');
const { checkCompanies, storeRemoteCompanies } = await import('../src/employers.js');
const { nameKeys } = await import('../src/company-names.js');
const { saveSetting } = await import('../src/settings.js');
const { toUsd } = await import('../src/salary.js');
const db = await getDb(); // creates the database and runs the migrations

const toSql = (v) => (v !== null && typeof v === 'object' && !(v instanceof Date) && !Buffer.isBuffer(v) ? JSON.stringify(v) : v);
async function insert(table, row) {
  const cols = Object.keys(row).filter((c) => row[c] !== undefined);
  const [res] = await db.query(
    `INSERT INTO \`${table}\` (${cols.map((c) => `\`${c}\``).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
    cols.map((c) => toSql(row[c]))
  );
  return res.insertId;
}

await insert('candidate_profile', { id: 1, data: PROFILE, updated_at: ago(90 * DAY) }); // before any of the letters
await saveSetting('autopilot.kitsPerRun', 4);

let emailId = 0;
const event = (jobId, type, at, notes = null, fromEmail = false) =>
  insert('application_events', {
    job_id: jobId, event_type: type, occurred_at: at, notes,
    email_message_id: fromEmail ? `<demo-${++emailId}@example.com>` : null,
  });
const INBOX = 'auto-set from inbox sync';
const AUTO_NOTE = 'No reply yet? Send a short follow-up.';

const written = {}; // days back → applications that day's run wrote
for (const [i, j] of [...JOBS, ...FOUND_JOBS].entries()) {
  const applied = j.appliedDaysAgo != null ? ago(j.appliedDaysAgo * DAY + (i % 5) * HOUR) : null;
  const foundDaysAgo = applied ? j.appliedDaysAgo + 2 : j.daysAgo ?? 0;
  const seen = afterRun(2 + (i % 4), foundDaysAgo);
  const posted = new Date(seen.getTime() - ((i % 3) + 1) * 7 * HOUR);
  const status = { ready: j.interested ? 'interested' : 'new', found: j.interested ? 'interested' : 'new', list: 'new',
    applied: 'applied', interviewing: 'interviewing', offer: 'offer', closed: 'rejected_by_employer' }[j.column];
  const lastChange = j.offerDaysAgo != null ? ago(j.offerDaysAgo * DAY)
    : j.rejectedDaysAgo != null ? ago(j.rejectedDaysAgo * DAY)
    : j.interviewingDaysAgo != null ? ago(j.interviewingDaysAgo * DAY)
    : j.inviteDaysAgo != null ? ago(j.inviteDaysAgo * DAY)
    : applied ?? (j.interested ? ago(DAY + 3 * HOUR) : null);

  const jobId = await insert('jobs', {
    source: j.source,
    external_id: `demo-${j.key}`,
    title: j.title,
    company: j.company,
    location: j.location,
    url: `https://example.com/jobs/${j.key}`,
    tags: (j.keywords || []).slice(0, 3),
    description: description(j),
    posted_at: posted,
    first_seen_at: seen,
    filter_status: 'kept',
    application_status: status,
    application_notes: j.notes ?? null,
    status_updated_at: lastChange,
    follow_up_at: j.workday ? onWorkday(...j.workday) : j.followUp != null ? onDay(j.followUp) : null,
    follow_up_note: j.followUpNote ?? (j.followUp != null ? AUTO_NOTE : null),
    embedding_similarity: j.score ? 0.55 + j.score / 400 : 0.5,
    salary_min_usd: j.pay ? toUsd(j.pay[0], j.pay[2]) : null,
    salary_max_usd: j.pay ? toUsd(j.pay[1], j.pay[2]) : null,
    salary_currency: j.pay?.[2] ?? null,
    salary_period: j.pay ? 'annual' : null,
    work_mode: j.mode,
  });

  // Where it is put up, and since when.
  const putUp = (more) => insert('job_postings', {
    job_id: jobId, source: j.source, external_id: `demo-${j.key}`, url: `https://example.com/jobs/${j.key}`, location: j.location,
    posted_at: j.up ? ago(j.up * DAY) : posted, first_seen_at: seen, last_seen_at: afterRun(1), ...more,
  });
  await putUp({ gone_at: j.gone ? afterRun(3, j.gone) : null });
  if (j.alsoOn) await putUp({ source: j.alsoOn, external_id: `demo-${j.key}-b`, url: `https://example.com/jobs/${j.key}-2` });
  for (const days of j.back ?? []) {
    await putUp({ external_id: `demo-${j.key}-d${days}`, url: `https://example.com/jobs/${j.key}-${days}`, posted_at: ago(days * DAY), first_seen_at: ago(days * DAY), gone_at: ago((days - 25) * DAY) });
  }

  // The score: quick only, or a full score (and a Pro re-score for the best).
  const scoredAt = afterRun(6, foundDaysAgo);
  const scoreDay = localDate(scoredAt);
  if (j.quick != null) {
    await insert('scored_jobs', {
      job_id: jobId, score: j.quick, reasoning: j.quickReason, run_date: scoreDay, stage: 'quick',
      quick_score: j.quick, quick_reason: j.quickReason, quick_scored_at: scoredAt, scored_at: scoredAt,
    });
  } else {
    const a = analysis(j);
    await insert('scored_jobs', {
      job_id: jobId, score: j.score, reasoning: j.note, cover_letter: coverLetter(j), ats_bullets: [], analysis: a,
      scored_at: scoredAt, run_date: scoreDay, stage: 'full',
      quick_score: Math.min(95, j.score + 3), quick_reason: 'Stack and seniority match.', quick_scored_at: scoredAt,
      visa_outlook: j.visa, seniority_fit: j.level ?? 'match', location_fit: j.loc, missing_skills: j.missing.length,
      pro_score: j.pro ?? null, pro_reasoning: j.pro ? j.note : null, pro_cover_letter: j.pro ? coverLetter(j) : null,
      pro_ats_bullets: j.pro ? [] : null, pro_analysis: j.pro ? a : null, pro_scored_at: j.pro ? afterRun(8, foundDaysAgo) : null,
      interview_prep: j.prep ?? null, interview_prep_at: j.prep ? applied : null,
    });
  }

  // The application, written at the end of the run.
  if (j.column === 'ready' || applied) {
    const builtAt = afterRun(9 + (i % 5) * 0.4, foundDaysAgo);
    await insert('application_kits', {
      job_id: jobId, cover_letter: coverLetter(j), resume: kitResume(j), keywords: j.keywords,
      tailored_by: 'gemini-3-flash-preview', tailored_at: builtAt, updated_at: builtAt,
    });
    await event(jobId, 'kit:auto', builtAt, `Kit built automatically (score ${j.pro ?? j.score})`);
    written[foundDaysAgo] = (written[foundDaysAgo] ?? 0) + 1;
  }
  if (j.interested) await event(jobId, 'status:interested', ago(DAY + 3 * HOUR));

  // The application's history.
  if (applied) {
    await event(jobId, 'status:applied', applied);
    if (j.ack) await event(jobId, 'application_ack', new Date(applied.getTime() + 40 * 60e3), `Thanks for applying to ${j.company}`, true);
  }
  if (j.inviteDaysAgo != null) {
    const at = ago(j.inviteDaysAgo * DAY);
    await event(jobId, 'interview_invite', at, `Interview invitation: ${j.title}`, true);
    await event(jobId, 'status:interviewing', new Date(at.getTime() + 60e3), INBOX);
  }
  if (j.interviewingDaysAgo != null) await event(jobId, 'status:interviewing', ago(j.interviewingDaysAgo * DAY));
  if (j.offerDaysAgo != null) {
    await event(jobId, 'offer', ago(j.offerDaysAgo * DAY + HOUR), `Your offer from ${j.company}`, true);
    await event(jobId, 'status:offer', ago(j.offerDaysAgo * DAY));
  }
  if (j.rejectedDaysAgo != null) {
    const at = ago(j.rejectedDaysAgo * DAY);
    await event(jobId, 'rejection', at, `Your application to ${j.company}`, true);
    await event(jobId, 'status:rejected_by_employer', new Date(at.getTime() + 60e3), INBOX);
  }
  if (j.contact) await insert('job_contacts', { job_id: jobId, ...j.contact, created_at: ago(DAY) });
}

for (const { key, size, ...list } of SPONSOR_LISTS) {
  await storeSponsorList(key, list);
  await db.query('UPDATE sponsor_lists SET employers = ? WHERE list = ?', [size, key]);
}
await matchSponsors();
await storeRemoteCompanies(REMOTE_COMPANIES);
await checkCompanies();
await judgeJobs();
for (const { company, svg } of LOGOS) {
  await insert('company_logos', { company_key: nameKeys(company)[0].exact, url: `https://example.com/logos/${encodeURIComponent(company)}`, type: 'image/svg+xml', image: Buffer.from(svg), checked_at: ago(DAY) });
}

// Two weeks of daily runs: what each source brought in, and what the run made of it. The company
// boards list every open job, so they hold steady; the feeds follow the working week.
const BOARDS = { greenhouse: 1412, lever: 318, ashby: 402 };
const FEEDS = {
  adzuna: 440, jooble: 254, ycombinator: 96, remotive: 58, remoteok: 97, weworkremotely: 62, arbeitnow: 100, himalayas: 120, hackernews: 29, linkedin_alerts: 24,
};
const TIMED_OUT = { source: 'jooble', daysAgo: 3 };
// A steady wobble instead of a random one, so every seed shows the same figures.
const wobble = (i, d, size) => (d === 0 ? 1 : 1 + size * Math.sin(i * 2.1 + d * 1.7));
const sources = Object.entries({ ...BOARDS, ...FEEDS });
for (let d = 13; d >= 0; d--) {
  const start = afterRun(0, d);
  const weekend = [0, 6].includes(start.getDay()) && d > 0;
  let fetched = 0;
  for (const [i, [source, usual]] of sources.entries()) {
    const timedOut = source === TIMED_OUT.source && d === TIMED_OUT.daysAgo;
    const n = timedOut ? 0 : Math.round(usual * (source in BOARDS ? wobble(i, d, 0.03) * (1 - d * 0.004) : wobble(i, d, 0.14) * (weekend ? 0.55 : 1)));
    fetched += n;
    await insert('source_health', {
      source, run_at: afterRun(1 + i * 0.1, d), fetched_count: n, duration_ms: timedOut ? 30000 : 900 + usual * 4,
      error_message: timedOut ? 'the request timed out' : null,
    });
  }
  const inserted = Math.round(fetched * 0.084);
  const kept = Math.round(inserted * 0.84);
  const problem = d === TIMED_OUT.daysAgo ? `${TIMED_OUT.source}: the request timed out` : null;
  await insert('pipeline_runs', {
    run_date: localDate(start), trigger: 'schedule', status: problem ? 'partial' : 'ok',
    started_at: start, finished_at: afterRun(11, d),
    fetched, inserted, kept, rejected: inserted - kept, embedded: kept, embed_failed: 0,
    quick_scored: kept - 5, quick_failed: 0, flash_scored: 30, flash_failed: 0, pro_scored: 10, pro_failed: 0,
    kits_built: written[d] ?? 0, kits_failed: 0, warnings: problem ? [problem] : null,
    digest_sent_at: afterRun(12, d),
  });
}

// The free calls the last run made. Google's day starts at midnight in California, so they are dated
// after that, or they would count as yesterday's.
const called = new Date(Math.max(afterRun(5), quotaStart()));
const calls = [
  ['gemini-embedding-001', 'embedding', 190], ['gemini-3.1-flash-lite', 'quick_score', 21], ['gemini-3.8-flash', 'flash_score', 20],
  ['gemini-3.6-flash', 'flash_score', 10], ['gemini-4-hydrogen', 'pro_score', 10], ['gemini-3-flash-preview', 'tailor', written[0] ?? 0],
].flatMap(([model, operation, n]) => Array.from({ length: n }, () => [called, model, operation, 1, localDate(runStart)]));
await db.query('INSERT INTO api_usage (ts, model, operation, free, run_date) VALUES ?', [calls]);

// Every posting the runs kept, beyond the ones above: unscored, so only each source's total shows them.
const filler = sources.flatMap(([source, usual]) => Array.from({ length: Math.round(usual * 0.7) }, (_, n) => [
  source, `demo-more-${n}`, 'Software Engineer', `https://example.com/jobs/more/${source}-${n}`, 'kept', afterRun(2, 1 + (n % 13)),
]));
await db.query('INSERT INTO jobs (source, external_id, title, url, filter_status, first_seen_at) VALUES ?', [filler]);

// Hourly Gmail checks: the one two days ago moved Halvorsen Energi to Interviewing.
for (const h of [48, 4, 3, 2, 1]) {
  await insert('inbox_syncs', {
    trigger: 'schedule', started_at: ago(h * HOUR + 4 * 60e3), ok: 1, scanned: 80 + h, matched: h === 48 ? 1 : 0, moved: h === 48 ? 1 : 0,
  });
}

// The searches and boards that brought them in, for the Settings page.
await db.query("UPDATE search_queries SET last_run_at = ?, last_count = 6 + MOD(id * 7, 19) WHERE source <> 'linkedin'", [afterRun(2)]);
await db.query('UPDATE company_boards SET last_run_at = ?, last_count = 12 + MOD(id * 11, 47)', [afterRun(1)]);

await db.end();
console.log(`Seeded ${DEMO_DB}: ${JOBS.length + FOUND_JOBS.length} made-up jobs, two weeks of runs.`);
if (process.argv.includes('--seed-only')) process.exit(0);

// ---------------------------------------------------------------------------------------------
// Serve: the API on API_PORT and the dashboard on WEB_PORT, until Ctrl+C.

const children = [
  spawn(process.execPath, [join(root, 'src', 'server.js')], { cwd: root, stdio: 'inherit', env: { ...process.env, PORT: String(API_PORT) } }),
  // --bypass-lock: Vite 8 refuses a second dev server for the same project, and the demo is one
  // on purpose, beside your own dashboard on 5173.
  spawn(process.execPath, [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(WEB_PORT), '--strictPort', '--bypass-lock'], {
    cwd: root, stdio: 'inherit', env: { ...process.env, API_PORT: String(API_PORT) },
  }),
];
console.log(`\nDemo dashboard: http://localhost:${WEB_PORT}  (made-up data; Ctrl+C stops it)\n`);
const stop = (code = 0) => {
  for (const c of children) c.kill();
  process.exit(code);
};
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
// If the API or the dashboard can't start, stop the other one and fail too.
for (const c of children) c.on('exit', (code) => { if (code) stop(code); });
