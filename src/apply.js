import { ALL_SOURCES, fetchAllSources, isSourceOn, isSourceReady, loadSourceConfig } from './sources/index.js';
import {
  THIN_CHARS,
  databaseTrouble,
  getNewJobsForRun,
  getQuickScoredCandidates,
  setFilterStatus,
  saveScore,
  saveProScore,
  saveQuickScore,
  saveEmbedding,
  updateJobDescription,
  getCalibrationExamples,
  getScoredCountsByCompany,
  getSpendOn,
  startPipelineRun,
  finishPipelineRun,
  acquirePipelineLock,
  closeDb,
} from './db.js';
import { loadSettings } from './settings.js';
import { loadProfile } from './candidate.js';
import { loadResume } from './profiles.js';
import { isExample, listOf, missingIn } from './resume.js';
import { loadActivePrompts } from './prompts.js';
import { loadActiveRules, getCompanyFlagSets } from './config-store.js';
import { filterJob } from './filters.js';
import { matchSponsors, refreshSponsorLists } from './sponsors.js';
import { checkCompanies, refreshRemoteCompanies } from './employers.js';
import { checkPages, compareWithBoards, judgeJobs, noteClosed, rereadFacts, saveJobs } from './postings.js';
import { fetchLogos, noteLogos } from './logos.js';
import { fetchMaps } from './places.js';
import { listPipeline, waitingJobIds } from './cards.js';
import { scoreJob, quickScoreBatch } from './gemini.js';
import { QuotaError, bePatient } from './genai.js';
import { apiKey, isFree, modelsFor } from './plan.js';
import { embedText, getResumeEmbedding, buildJobEmbeddingText, cosineSimilarity } from './embeddings.js';
import { isLinkedInJob, readLinkedInJob } from './sources/linkedin.js';
import { pMap } from './concurrency.js';
import { capPerCompany } from './ranking.js';
import { runAutopilot } from './autopilot.js';
import { checkRun } from './selfcheck.js';
import { skipClosed } from './tracker.js';
import { localDateStr } from './dates.js';
import { EMBED_BATCH_SIZE, QUICK_CONCURRENCY, FLASH_CONCURRENCY, PRO_CONCURRENCY } from './config.js';

const runDate = localDateStr();
// LinkedIn's search results and alerts carry no description. With the search switched on, fetch the
// full posting for up to this many new LinkedIn jobs per run, so they're quick-scored on the real text.
const LINKEDIN_DETAIL_LIMIT = 60;
const MAPS_PER_RUN = 40;

// Filled in as the run goes, so a failure still records how far it got.
let runId = null;
const counts = {};
const warnings = [];
let problems = false;
let releaseLock = null;
let settings = null;
let profile = null;
let usedUp = null; // set to what to tell you when the free quota runs out

/** What no run can do without: a Gemini key, your resume and the country you live in. */
async function checkSetup() {
  apiKey();
  const resume = await loadResume();
  if (isExample(resume)) throw new Error('resume.json is still the example. Upload your own resume in the dashboard.');
  const missing = missingIn(resume);
  if (missing.length) throw new Error(`Your resume still needs ${listOf(missing.slice(0, 3))}. Settings has it, under Profile.`);
  if (!profile.homeCountry) {
    throw new Error('Navlen doesn\'t know which country you live in. Set it in Settings, under Profile.');
  }
}

async function main() {
  const t0 = Date.now();
  releaseLock = await acquirePipelineLock();
  if (!releaseLock) {
    console.log('another run is already in progress; not starting a second one.');
    await closeDb();
    process.exit(2);
  }
  bePatient();
  settings = await loadSettings({ fresh: true });
  profile = await loadProfile({ fresh: true });
  const prompts = await loadActivePrompts({ fresh: true });
  const ruleCount = await loadActiveRules();

  console.log(`\nrun ${runDate}\n` + '-'.repeat(40));
  console.log(`prompts: ${Object.entries(prompts).map(([kind, v]) => `${kind} v${v.version}`).join(', ')}`);
  // What this run worked from: settings, profile and the prompt versions active at the start.
  const snapshot = {
    ...settings,
    profile,
    prompts: Object.fromEntries(Object.entries(prompts).map(([kind, v]) => [kind, { id: v.id, version: v.version }])),
  };
  runId = await startPipelineRun(runDate, process.env.NAVLEN_TRIGGER || 'cli', snapshot).catch((e) => {
    console.error(`  (could not record this run: ${e.message})`);
    return null;
  });
  await checkSetup();

  // --- fetch ---------------------------------------------------------------------------
  const sourceConfig = await loadSourceConfig(settings);
  console.log(`fetching sources (${sourceConfig.queries.length} searches, ${sourceConfig.boards.length} company boards)…`);
  const notSetUp = ALL_SOURCES.filter((s) => isSourceOn(sourceConfig.switches, s.name) && !isSourceReady(s));
  if (notSetUp.length) console.log(`  not set up, so skipped: ${notSetUp.map((s) => `${s.name} (needs ${s.needs})`).join(', ')}`);
  const { jobs: fetched, report, disabledBoards, listings } = await fetchAllSources({
    config: sourceConfig,
    onProgress: ({ source, count, ms, error, idle, warnings: w }) => {
      const tag = error ? `FAIL: ${error}` : idle ?? `${count} jobs${w.length ? ` (${w.length} request(s) failed)` : ''}`;
      console.log(`  ${source.padEnd(16)} ${String(ms).padStart(6)}ms  ${tag}`);
      for (const line of w.slice(0, 3)) console.log(`      ↳ ${line}`);
      if (w.length > 3) console.log(`      ↳ …and ${w.length - 3} more`);
    },
  });
  for (const r of report) {
    if (r.error) warnings.push(`${r.source} failed: ${r.error}`);
    for (const w of r.warnings) warnings.push(`${r.source}: ${w}`);
  }
  for (const b of disabledBoards) {
    warnings.push(`switched off the ${b.company} board (${b.ats}/${b.slug}): it returned 404 on 3 runs in a row`);
    console.log(`  switched off ${b.company} (${b.ats}/${b.slug}) after 3 runs of 404`);
  }
  const failedSources = report.filter((r) => r.error).map((r) => r.source);
  if (failedSources.length) problems = true; // a whole source missing is worth flagging
  counts.fetched = fetched.length;
  console.log(`  total fetched: ${fetched.length}${failedSources.length ? `; failed sources: ${failedSources.join(', ')}` : ''}`);
  if (!fetched.length && report.length) throw new Error('every source failed, nothing was fetched (network down?)');

  const reread = await rereadFacts();
  if (reread) console.log(`\nread the pay, visa and remote work of the stored jobs again: ${reread} changed`);

  console.log('\ndeduping into MySQL…');
  const { inserted, again, datesCorrected, textsAdded } = await saveJobs(fetched);
  counts.inserted = inserted;
  console.log(`  new jobs: ${inserted} (rest were already seen)${again ? `; put up again: ${again}` : ''}${datesCorrected ? `; corrected posting date on ${datesCorrected}` : ''}${textsAdded ? `; another source had the text of ${textsAdded}` : ''}`);

  await noteLogos(fetched, sourceConfig.boards).catch((e) => warnings.push(`remembering the companies' logos failed: ${e.message}`));
  const readsLinkedIn = isSourceOn(sourceConfig.switches, 'linkedin');
  await checkPostings(listings, readsLinkedIn);
  await checkSponsors(profile);
  await lookAtCompanies();

  // --- filter --------------------------------------------------------------------------
  const maxAge = settings['run.maxJobAgeDays'];
  const filterCtx = {
    hiddenCompanies: (await getCompanyFlagSets()).hidden,
    minSalaryUsd: settings['filters.minSalaryUsd'],
    otherRegions: settings['filters.otherRegions'],
    profile,
  };
  console.log(`\nfiltering (max age ${maxAge} days, ${ruleCount} filter rules)…`);
  const pending = await getNewJobsForRun(maxAge);
  let toScore = [];
  counts.kept = 0;
  counts.rejected = 0;
  for (const job of pending) {
    if (await applyFilter(job, filterCtx)) toScore.push(job);
  }
  console.log(`  kept: ${counts.kept}, rejected: ${counts.rejected}`);

  // LinkedIn's jobs come with a title only. Where its pages may be read, fetch the posting, then
  // filter again on the full text.
  const canFetch = (j) => readsLinkedIn && isLinkedInJob(j) && (j.description?.length ?? 0) < THIN_CHARS;
  const linkedInThin = toScore.filter(canFetch).slice(0, LINKEDIN_DETAIL_LIMIT);
  if (linkedInThin.length) {
    console.log(`\nfetching full descriptions for ${linkedInThin.length} LinkedIn jobs…`);
    const { hydrated, closed } = await hydrateLinkedIn(linkedInThin);
    const dropped = new Set(closed);
    for (const job of hydrated) {
      counts.kept -= 1;
      if (!(await applyFilter(job, filterCtx))) dropped.add(job.id);
    }
    toScore = toScore.filter((j) => !dropped.has(j.id));
    console.log(`  fetched ${hydrated.length}/${linkedInThin.length}${closed.length ? `; ${closed.length} closed already` : ''}${dropped.size > closed.length ? `; ${dropped.size - closed.length} rejected on the full text` : ''}`);
  }

  // --- embed ---------------------------------------------------------------------------
  if (toScore.length) await embedJobs(toScore);
  toScore.sort((a, b) => (b.embeddingSimilarity ?? 0) - (a.embeddingSimilarity ?? 0));

  // --- quick scores --------------------------------------------------------------------
  let useQuick = settings['quick.enabled'];
  if (useQuick && toScore.length) {
    const outcome = await quickScore(toScore.slice(0, settings['quick.maxJobs']));
    if (outcome === 'all_failed') useQuick = false; // fall back to similarity order for this run
  }

  // --- choose what gets a full score -----------------------------------------------------
  const earlier = [];
  for (const job of await getQuickScoredCandidates(maxAge)) {
    // Rules may have changed since the job was quick-scored.
    const verdict = filterJob(job, filterCtx);
    if (verdict.keep) earlier.push(job);
    else await setFilterStatus(job.id, verdict.status, verdict.reason);
  }
  let candidates;
  if (useQuick) {
    const floor = settings['quick.minScoreForFull'];
    candidates = earlier.filter((j) => j.quickScore >= floor);
    console.log(`\n${candidates.length} quick-scored job(s) at ${floor}+ are waiting for a full score`);
  } else {
    const seen = new Set();
    candidates = [...toScore, ...earlier]
      .filter((j) => !seen.has(j.id) && seen.add(j.id))
      .sort((a, b) => (b.embeddingSimilarity ?? 0) - (a.embeddingSimilarity ?? 0));
  }
  const minChars = settings['run.minDescriptionChars'];
  // A title or an aggregator's snippet is too thin to score fully: Today lists those jobs, for you to
  // paste the text. A LinkedIn posting that may be fetched is, below.
  const withDetail = candidates.filter((j) => canFetch(j) || (j.description?.length ?? 0) >= minChars);
  if (candidates.length > withDetail.length) {
    console.log(`  ${candidates.length - withDetail.length} of them came with less than ${minChars} characters of text: paste it on the job's page to have them scored in full`);
  }
  // The dashboard shows at most maxPerCompany per company, so don't spend the budget on
  // roles it would hide. Counts include jobs already fully scored today.
  const perCompany = settings['run.maxPerCompany'];
  const { kept: fullQueue, skipped: overCap } = capPerCompany(withDetail, {
    perCompany,
    limit: settings['run.fullScoreBudget'],
    alreadyTaken: await getScoredCountsByCompany(runDate),
  });
  if (overCap) console.log(`  skipped ${overCap} job(s) over the ${perCompany}-per-company cap`);

  let queue = fullQueue;
  const stillThin = fullQueue.filter(canFetch);
  if (stillThin.length) {
    console.log(`\nfetching full descriptions for ${stillThin.length} LinkedIn job(s) before full scoring…`);
    const { hydrated, closed } = await hydrateLinkedIn(stillThin);
    queue = fullQueue.filter((j) => !closed.includes(j.id));
    console.log(`  fetched ${hydrated.length}/${stillThin.length}${closed.length ? `; ${closed.length} closed already` : ''}`);
  }

  counts.flash_scored = 0;
  counts.flash_failed = 0;
  counts.pro_scored = 0;
  counts.pro_failed = 0;
  if (queue.length) await fullScore(queue);

  // --- autopilot: application kits for the best new jobs ---------------------------------
  await buildKits();
  await fetchPictures();

  await finish(t0, { report, fetched, listings });
}

/**
 * Find out which jobs are gone, and which postings are old or keep coming back (src/postings.js). Without
 * it, the run goes on as before.
 */
async function checkPostings(listings, readsLinkedIn) {
  console.log('\nchecking which jobs are still there…');
  try {
    const left = await compareWithBoards(listings);
    const { asked, gone: closed } = await checkPages(await waitingJobIds(settings), { readsLinkedIn });
    const { gone, doubt } = await judgeJobs();
    console.log(`  ${left} left their employer's own site; opened the pages of ${asked} more, ${closed} closed. In all ${gone} gone, ${doubt} in doubt`);
    const { skipped, back } = await skipClosed();
    if (skipped.length) console.log(`  skipped, because they closed: ${skipped.join(', ')}`);
    if (back.length) console.log(`  open again: ${back.join(', ')}`);
  } catch (e) {
    warnings.push(`checking which jobs are still there failed: ${e.message}`);
    console.log(`  ✗ ${e.message}`);
  }
}

/** Look every job's employer up on the official sponsor lists. Without them, the run goes on as before. */
async function checkSponsors({ needsVisaAbroad }) {
  if (needsVisaAbroad) console.log('\nlooking up who can sponsor a visa…');
  try {
    for (const { country, error, loadedAt } of await refreshSponsorLists({ log: (line) => console.log(`  ${line}`) })) {
      warnings.push(`sponsor list (${country}): ${error}; ${loadedAt ? 'the one from before still counts' : 'the next run tries again'}`);
    }
    const { jobs, found } = await matchSponsors(); // also when you need no visa: it forgets the old answers
    if (needsVisaAbroad) console.log(`  looked up the employer of ${jobs} jobs; it's on a list for ${found}`);
  } catch (e) {
    warnings.push(`looking up visa sponsors failed: ${e.message}`);
    console.log(`  ✗ ${e.message}`);
  }
}

/** See what is known of every company, and whether it hires where you live (src/employers.js). Without it, the run goes on as before. */
async function lookAtCompanies() {
  console.log('\nlooking at the companies behind the jobs…');
  try {
    const listed = await refreshRemoteCompanies();
    if (listed) console.log(`  the list of remote companies: ${listed}`);
  } catch (e) {
    warnings.push(`the list of remote companies: ${e.message}; the next run tries again`);
    console.log(`  ✗ ${e.message}`);
  }
  try {
    const { companies, hires, known } = await checkCompanies();
    console.log(`  ${companies} companies: ${hires} hire where you live, ${known} are on a list or have a careers page`);
  } catch (e) {
    warnings.push(`looking at the companies failed: ${e.message}`);
    console.log(`  ✗ ${e.message}`);
  }
}

/** The logos and the city maps the dashboard shows. Without them the run is as good, so a problem is only logged. */
async function fetchPictures() {
  console.log("\nfetching companies' logos and maps of their cities…");
  try {
    const logos = await fetchLogos();
    // Those of the applications that wait for you, and of the best matches after them.
    const { cards } = await listPipeline(settings);
    const maps = await fetchMaps(['ready', 'found'].flatMap((column) => cards.filter((c) => c.column === column)).slice(0, MAPS_PER_RUN));
    console.log(`  ${logos.fetched} logos${logos.unusable ? ` (${logos.unusable} more were no use)` : ''}, ${maps} maps`);
  } catch (e) {
    console.log(`  ✗ ${e.message}`);
  }
}

/** Filter one job, store the verdict and count it. Returns whether it was kept. */
async function applyFilter(job, ctx) {
  const verdict = filterJob(job, ctx);
  await setFilterStatus(job.id, verdict.status, verdict.reason);
  counts[verdict.keep ? 'kept' : 'rejected'] += 1;
  return verdict.keep;
}

/** Fetch full LinkedIn postings. Returns { hydrated, closed }: the jobs whose text got longer, and the ids of those that are closed. */
async function hydrateLinkedIn(jobs) {
  const hydrated = [];
  const closed = [];
  await pMap(jobs, async (job) => {
    const posting = await readLinkedInJob(job.externalId); // one that doesn't answer stays as it is
    if (posting.closed) {
      await noteClosed(job);
      closed.push(job.id);
    } else if (posting.text?.length > (job.description?.length ?? 0)) {
      await updateJobDescription(job, posting.text);
      hydrated.push(job);
    }
  }, 3);
  if (closed.length) await judgeJobs();
  return { hydrated, closed };
}

async function embedJobs(jobs) {
  const resumeEmb = await getResumeEmbedding();
  const needsEmbedding = jobs.filter((j) => j.embeddingSimilarity == null);
  console.log(`\nembedding: ${jobs.length - needsEmbedding.length} cached, ${needsEmbedding.length} new…`);
  let embedded = 0;
  let embedFailed = 0;
  let firstError = null;
  for (let i = 0; i < needsEmbedding.length; i += EMBED_BATCH_SIZE) {
    const batch = needsEmbedding.slice(i, i + EMBED_BATCH_SIZE);
    const results = await Promise.allSettled(batch.map((j) => embedText(buildJobEmbeddingText(j))));
    for (let k = 0; k < batch.length; k++) {
      const r = results[k];
      if (r.status !== 'fulfilled') {
        embedFailed += 1;
        firstError ??= r.reason?.message || String(r.reason);
        continue;
      }
      const sim = cosineSimilarity(resumeEmb, r.value);
      batch[k].embeddingSimilarity = sim;
      await saveEmbedding(batch[k].id, r.value, sim);
      embedded += 1;
    }
  }
  counts.embedded = embedded;
  counts.embed_failed = embedFailed;
  console.log(`  embedded ${embedded} new`);
  if (embedFailed) {
    problems = true;
    warnings.push(`${embedFailed} embedding call(s) failed: ${firstError}`);
    console.log(`  ✗ ${embedFailed} embedding(s) failed; those rank last. First error: ${firstError}`);
  }
}

/** With a paid key: spend so far today has reached the daily budget (0 = no limit). */
async function overBudget() {
  if (isFree()) return false;
  const limit = settings['run.dailyBudgetUsd'];
  return limit > 0 && (await getSpendOn(runDate)) >= limit;
}

/** One AI step, unless the budget or the free quota is used up: then leftOut() counts it, and it's null. */
async function within(step, leftOut) {
  if (await overBudget()) {
    leftOut();
    return null;
  }
  try {
    return await step();
  } catch (e) {
    if (!(e instanceof QuotaError)) throw e;
    usedUp = e.message;
    leftOut();
    return null;
  }
}

function budgetWarning(left, what) {
  problems = true;
  const why = usedUp ?? `The daily Gemini budget ($${settings['run.dailyBudgetUsd'].toFixed(2)}) is spent.`;
  warnings.push(`${why} ${left} job(s) left ${what} for the next run`);
  console.log(`  stopped: ${why} ${left} job(s) left ${what}`);
}

/** Tailor kits for the best new jobs (see autopilot.js). Problems are warnings, not failures. */
async function buildKits() {
  const limit = settings['autopilot.kitsPerRun'];
  if (!settings['autopilot.enabled'] || !(limit > 0)) return;
  console.log(`\nwriting applications (score ${settings['autopilot.minScore']}+, up to ${limit})…`);
  try {
    const { built, failed, leftForBudget, usedUp: ranOut } = await runAutopilot({
      settings,
      overBudget,
      log: (line) => console.log(`  ${line}`),
    });
    usedUp = ranOut ?? usedUp;
    counts.kits_built = built.length;
    counts.kits_failed = failed.length;
    if (!built.length && !failed.length && !leftForBudget) console.log('  no new job needs one');
    if (failed.length) {
      problems = true;
      warnings.push(`${failed.length} application(s) could not be written: ${failed[0].error}`);
    }
    if (leftForBudget) budgetWarning(leftForBudget, 'without an application');
  } catch (e) {
    problems = true;
    warnings.push(`writing applications failed: ${e.message}`);
    console.log(`  ✗ writing applications failed: ${e.message}`);
  }
}

/** Returns 'ok', 'partial' or 'all_failed'. */
async function quickScore(jobs) {
  const size = settings['quick.batchSize'];
  const batches = [];
  for (let i = 0; i < jobs.length; i += size) batches.push(jobs.slice(i, i + size));
  console.log(`\nquick-scoring ${jobs.length} job(s) with ${modelsFor('quick', settings).own[0]} (${batches.length} request(s))…`);

  counts.quick_scored = 0;
  counts.quick_failed = 0;
  let firstError = null;
  let budgetSkipped = 0;
  const histogram = { '80+': 0, '60-79': 0, '40-59': 0, '<40': 0 };
  const byId = new Map(jobs.map((j) => [j.id, j]));

  const calibration = await getCalibrationExamples();
  if (calibration.applied.length || calibration.skipped.length) {
    console.log(`  learning from ${calibration.applied.length} job(s) you applied to and ${calibration.skipped.length} you skipped for a reason`);
  }

  // Returns the jobs that got no score: left out of a reply, or in a failed request.
  const scoreBatches = async (list) => {
    const unscored = [];
    const results = await pMap(list, async (batch) => {
      const answer = await within(() => quickScoreBatch(batch, { calibration }), () => { budgetSkipped += batch.length; });
      if (!answer) return;
      const { scores, missing, promptVersionId } = answer;
      for (const job of batch) {
        const r = scores.get(job.id);
        if (!r) continue;
        await saveQuickScore(job.id, runDate, r.score, r.reason, promptVersionId);
        job.quickScore = r.score;
        counts.quick_scored += 1;
        histogram[r.score >= 80 ? '80+' : r.score >= 60 ? '60-79' : r.score >= 40 ? '40-59' : '<40'] += 1;
      }
      unscored.push(...missing.map((id) => byId.get(id)));
    }, QUICK_CONCURRENCY);
    results.forEach((r, i) => {
      if (r && !r.ok) {
        unscored.push(...list[i]);
        firstError ??= r.error?.message || String(r.error);
      }
    });
    return unscored;
  };

  let unscored = await scoreBatches(batches);
  // The model now and then leaves a job out of its reply; one more round usually gets it.
  if (unscored.length && counts.quick_scored) {
    console.log(`  retrying ${unscored.length} job(s) that got no score…`);
    const retry = [];
    for (let i = 0; i < unscored.length; i += size) retry.push(unscored.slice(i, i + size));
    unscored = await scoreBatches(retry);
  }
  counts.quick_failed = unscored.length;

  console.log(`  quick-scored ${counts.quick_scored}: ${Object.entries(histogram).map(([k, v]) => `${k}: ${v}`).join(', ')}`);
  if (budgetSkipped) budgetWarning(budgetSkipped, 'without a quick score');
  if (counts.quick_failed) {
    problems = true;
    warnings.push(`${counts.quick_failed} job(s) could not be quick-scored${firstError ? `: ${firstError}` : ' (left out of the reply)'}`);
    console.log(`  ✗ ${counts.quick_failed} job(s) not quick-scored; they're retried next run.${firstError ? ` First error: ${firstError}` : ''}`);
  }
  if (!counts.quick_scored && counts.quick_failed) {
    console.log('  every quick-score request failed; choosing jobs by resume similarity instead');
    return 'all_failed';
  }
  return counts.quick_failed ? 'partial' : 'ok';
}

/** Which model answered, when it wasn't the first choice. */
const by = (job, { model }) => (model === modelsFor(job, settings).own[0] ? '' : ` (${model})`);

async function fullScore(queue) {
  const matchScore = settings['run.matchScore'];
  console.log(`\nfull scoring ${queue.length} job(s) with ${modelsFor('full', settings).own[0]}…`);
  const calibration = await getCalibrationExamples();

  let budgetSkipped = 0;
  const flashResults = await pMap(queue, async (job) => {
    const result = await within(() => scoreJob(job, { calibration }), () => { budgetSkipped += 1; });
    if (!result) return null;
    await saveScore(job.id, runDate, result);
    const quick = job.quickScore != null ? ` quick=${job.quickScore}` : '';
    console.log(`  ${result.score >= matchScore ? '✓' : '·'} [${String(result.score).padStart(3)}]${quick} sim=${(job.embeddingSimilarity ?? 0).toFixed(2)} ${truncate(job.title, 50)} — ${truncate(job.company || '', 25)}${by('full', result)}`);
    return { job, ...result };
  }, FLASH_CONCURRENCY);

  const flashScored = [];
  let firstError = null;
  flashResults.forEach((r, i) => {
    if (r?.ok && r.value) flashScored.push(r.value);
    else if (r && !r.ok) {
      counts.flash_failed += 1;
      firstError ??= r.error?.message || String(r.error);
      console.log(`  ✗ full score failed: ${queue[i].title} — ${r.error?.message || r.error}`);
    }
  });
  counts.flash_scored = flashScored.length;
  if (budgetSkipped) budgetWarning(budgetSkipped, 'without a full score');
  if (counts.flash_failed && !flashScored.length) {
    throw new Error(`all ${counts.flash_failed} full scoring calls failed. First error: ${firstError}`);
  }
  if (counts.flash_failed) {
    problems = true;
    warnings.push(`${counts.flash_failed} full scoring call(s) failed: ${firstError}`);
  }

  flashScored.sort((a, b) => b.score - a.score);
  const proQueue = flashScored.filter((j) => j.score >= matchScore).slice(0, settings['run.proBudget']);
  if (!proQueue.length) return;
  console.log(`\na second look at the top ${proQueue.length} with ${modelsFor('second', settings).own[0]}…`);
  let firstProError = null;
  let proSkipped = 0;
  await pMap(proQueue, async ({ job }) => {
    try {
      const result = await within(() => scoreJob(job, { pro: true, calibration }), () => { proSkipped += 1; });
      if (!result) return;
      await saveProScore(job.id, result);
      counts.pro_scored += 1;
      console.log(`  ★ [${String(result.score).padStart(3)}] ${truncate(job.title, 50)} — ${truncate(job.company || '', 25)}${by('second', result)}`);
    } catch (err) {
      counts.pro_failed += 1;
      firstProError ??= err.message;
      console.log(`  ✗ second look failed: ${job.title} — ${err.message}`);
    }
  }, PRO_CONCURRENCY);
  if (proSkipped) budgetWarning(proSkipped, 'without a second look');
  if (counts.pro_failed) {
    problems = true;
    warnings.push(`${counts.pro_failed} second look(s) failed: ${firstProError}`);
  }
}

async function finish(t0, brought) {
  const status = problems ? 'partial' : 'ok';
  const checks = await checkRun({ runId, runDate, ...brought }).catch((e) => {
    console.log(`  ✗ checking what this run brought failed: ${e.message}`);
    return null;
  });
  if (checks?.length) console.log(`\nworth a look:\n${checks.map((c) => `  ! ${c.strong} ${c.text}`).join('\n')}`);
  await finishPipelineRun(runId, { status, counts, warnings, checks }).catch(() => {});
  const spent = await getSpendOn(runDate).catch(() => null);
  const dt = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\ndone in ${dt}s (${status}). quick-scored ${counts.quick_scored ?? 0}, fully scored ${counts.flash_scored ?? 0}, looked at twice ${counts.pro_scored ?? 0}, applications written ${counts.kits_built ?? 0}.${!isFree() && spent != null ? ` Gemini spend today: $${spent.toFixed(3)}.` : ''}`);
  if (status === 'partial') console.log(`  some steps had problems; see the warnings above or the dashboard banner.`);
  await releaseLock?.();
  await closeDb();
}

function truncate(s, n) {
  if (!s) return '';
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

main().catch(async (err) => {
  console.error('\nrun failed:', databaseTrouble(err) ?? (err.message || err));
  await finishPipelineRun(runId, { status: 'failed', counts, error: err.message || String(err), warnings }).catch(() => {});
  await releaseLock?.().catch(() => {});
  await closeDb();
  process.exit(1);
});
