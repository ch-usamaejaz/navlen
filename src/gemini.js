import { Type, ThinkingLevel } from '@google/genai';
import { PRICING_USD_PER_M_TOKENS } from './config.js';
import { QuotaError, firstAnswer, generateJson, sayError } from './genai.js';
import { isFree, limitsOf, modelsFor } from './plan.js';
import { loadResume, pickProfile } from './profiles.js';
import { logApiUsage, logRefusal } from './db.js';
import { loadSettings } from './settings.js';
import { getCompanyFlagSets } from './config-store.js';
import { normalizeCompany } from './ranking.js';
import { sponsorNote, sponsorsOf } from './sponsors.js';
import { redactConfidential, redactDeep } from './confidential.js';
import {
  loadProfile, candidateContext, writingRulesBlock, profileVars, resumeForPrompt, DEFAULT_PROFILE,
} from './candidate.js';
import { loadActivePrompts, renderTemplate, letterPart, DEFAULT_PROMPTS } from './prompts.js';
import { normalizeAnalysis, ANALYSIS_ENUMS } from './analysis.js';
import { mergeTailored, cleanKeywords } from './kit.js';
import { isOpenToYou, knownFacts, languagesNeeded, localsOnly, mostPossible, OUT_OF_REACH, whatItAsks } from './essence.js';
import { GAP_RULE, gapsIn, mostFor, settleGaps } from './gaps.js';
import { decisionsText } from './skips.js';
import { resumeMask } from './mask.js';

// The companies you marked as visa sponsors yourself: company_flags rows with visa_sponsor = 1. What the
// official lists say about a job's employer comes from sponsorsOf().
let sponsorCache = null;
let sponsorCachedAt = 0;
async function loadVisaSponsors() {
  if (sponsorCache && Date.now() - sponsorCachedAt < 60_000) return sponsorCache;
  sponsorCache = (await getCompanyFlagSets()).visaSponsors;
  sponsorCachedAt = Date.now();
  return sponsorCache;
}

/**
 * True when the company, or a run of whole words in its name, is a known sponsor:
 * "Google LLC" matches "google", but "Bookingly" doesn't match "booking".
 */
export function isKnownSponsor(companyName, sponsors) {
  const words = normalizeCompany(companyName).split(/\s+/).filter(Boolean);
  for (let len = Math.min(words.length, 5); len >= 1; len--) {
    for (let i = 0; i + len <= words.length; i++) {
      if (sponsors.has(words.slice(i, i + len).join(' '))) return true;
    }
  }
  return false;
}

export function estimateCostUsd(model, promptTokens, responseTokens, extraPricing = {}) {
  const pricing = extraPricing[model] || PRICING_USD_PER_M_TOKENS[model] || { input: 0, output: 0 };
  return (promptTokens / 1_000_000) * pricing.input + (responseTokens / 1_000_000) * pricing.output;
}

/** Log one call's tokens and cost. Thinking tokens are billed as output, so they count. */
async function logUsage(model, operation, response, settings) {
  const usage = response.usageMetadata || {};
  const pt = Number(usage.promptTokenCount || 0);
  const rt = Number(usage.candidatesTokenCount || 0) + Number(usage.thoughtsTokenCount || 0);
  await logApiUsage({
    model,
    operation,
    promptTokens: pt,
    responseTokens: rt,
    costUsd: isFree() ? 0 : estimateCostUsd(model, pt, rt, settings['models.pricing'] || {}),
    free: isFree(),
  }).catch(() => {});
}

/**
 * One JSON answer for one of Navlen's jobs for the AI ('full', 'second', 'write', 'letter' or 'quick'), turned
 * into a result by `read`. Throws a QuotaError when no model has free calls left for it today.
 */
async function ask(job, operation, prompt, read, { schema = null, lowThinking = false } = {}) {
  const settings = await loadSettings();
  return firstAnswer(modelsFor(job, settings), async (model) => {
    // Gemini 3 and later take a thinking level.
    const thinkingLevel = lowThinking && /^gemini-[3-9]/.test(model) ? ThinkingLevel.LOW : null;
    const res = await generateJson(model, prompt, { schema, thinkingLevel, limits: limitsOf(model, settings) })
      .catch(async (e) => {
        await logRefusal(model, operation, e);
        throw e;
      });
    await logUsage(model, operation, res, settings);
    return read(parseGeminiJson(res.text), model);
  });
}

/** Say what failed, but let used-up quota through as it is: the work can wait for tomorrow. */
const failed = (what) => (e) => {
  throw e instanceof QuotaError ? e : new Error(`${what}: ${sayError(e)}`);
};

const enumSchema = (values) => ({ type: Type.STRING, format: 'enum', enum: values });
const stringList = { type: Type.ARRAY, items: { type: Type.STRING } };

const FULL_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    score: { type: Type.INTEGER },
    summary: { type: Type.STRING },
    matchedSkills: stringList,
    missingSkills: stringList,
    niceToHave: stringList,
    seniorityFit: enumSchema(ANALYSIS_ENUMS.seniorityFit),
    visaOutlook: enumSchema(ANALYSIS_ENUMS.visaOutlook),
    locationFit: enumSchema(ANALYSIS_ENUMS.locationFit),
    redFlags: stringList,
    keywords: stringList,
    coverLetter: stringList,
  },
  required: ['score', 'summary', 'matchedSkills', 'missingSkills', 'niceToHave', 'seniorityFit', 'visaOutlook', 'locationFit',
    'redFlags', 'keywords', 'coverLetter'],
};

// How a letter owns up to what you lack. Left to itself, the AI denied PHP to somebody who writes Laravel and
// claimed NestJS for somebody who doesn't, so it gets the skills that comparing the texts found (claims.js).
const OWN_UP = `say so once, in one plain, natural sentence in the first person that gives its short name, like "I haven't worked with X yet; the closest I've come is Y", where Y is a technology or a task from the resume in a few words. It comes after the work that fits, never in the first paragraph. No apology and no promise to learn it quickly.`;
const aboutGaps = ({ names, required }) => (names.length
  ? `The posting names these, and the resume doesn't show them: ${names.join(', ')}. Never say or suggest that the candidate knows or has used one of them. ${required.length
    ? `${required.length < names.length ? `It requires ${required.join(', ')}: pick` : 'Pick'} the one the role depends on most and ${OWN_UP} Say that of nothing else. If the posting only names them as a bonus, leave them out.`
    : 'None of them is a requirement the candidate fails, so leave them out of the letter.'}`
  : `If the posting requires something that the candidate has plainly never done, ${OWN_UP} If there is no such gap, don't mention one.`);

// Every letter keeps to this, whatever the prompt asks for: what letters got wrong when it wasn't said.
const letterGuide = (gaps) => `the cover letter as a list of its paragraphs, in plain text: the greeting first, and the closing with the candidate's name last. Claim only what the resume says, in plain words: no praise of the candidate (deep, strong, proven, extensive), and no facts combined into a new one, such as a technology from one project used in another, or all the years of experience spent at one level. Present the candidate the way CANDIDATE CONTEXT does: where a past job title says otherwise, name the employer and the work and leave the title out. ${aboutGaps(gaps)} Don't state a start date or notice period unless one is given above. Before you answer, check every sentence of the letter against the resume and the WRITING RULES, and take out what they don't support.`;

// The output format stays in code: the parser and the dashboard depend on it.
const fullOutputGuide = (gaps) => `OUTPUT: return JSON with these fields.
- score: an integer from 0 to 100, following the rules above. ${GAP_RULE}
- summary: 2-4 sentences: what matches, the main gap, and any red flag. Address the candidate as "you"; never use "he" or "she".
- matchedSkills: the posting's requirements the candidate clearly has, as short names, most important first (at most 12).
- missingSkills: what the posting requires and the candidate lacks or can't show from the resume (at most 10; empty if none). A requirement with alternatives ("one of", "or", "such as", "or similar") is met by any one of them: then list none of the others. Parts of one thing are one entry: "Next.js", not also its router. What the posting doesn't say is no gap.
- niceToHave: what it only calls preferred, a plus or nice to have, and the candidate lacks (at most 10; empty if none).
- seniorityFit: "match" if the role's level suits the candidate, "too_junior" if it is below them, "too_senior" if it asks for more than they have, or "unclear".
- visaOutlook: "not_needed" (remote-worldwide, or in the candidate's country), "offered" (the posting offers sponsorship or relocation), "likely" (not mentioned, but this company is known to sponsor), "unlikely", "excluded" (the posting rules sponsorship out), or "unclear".
- locationFit: "remote_worldwide", "home_country" (in the candidate's country), "relocation" (onsite or hybrid abroad), "region_locked" (remote, but only within a region that excludes the candidate's country), or "unclear".
- redFlags: short phrases; empty if none.
- keywords: the 12-20 terms from the posting an applicant tracking system would look for, most important first.
- coverLetter: ${letterGuide(gaps)}`;

/** What knownFacts() found, as a line for a prompt, and how to take it. */
const factsLine = (facts) => (facts.length ? `Read from the whole posting: ${facts.join('; ')}.` : '');
const READ_AHEAD = '"Read from the whole posting" was found by a program in the full text, also in parts you don\'t see. Trust it, except where the description plainly says otherwise.';

function jobBlock(job, facts = []) {
  return `JOB POSTING:
Source: ${job.source}
Title: ${job.title}
Company: ${job.company || 'unknown'}
Location: ${[job.location, ...(job.places ?? '').split('\n')].filter(Boolean).slice(0, 8).join('; ') || 'unspecified'}
URL: ${job.url}
Tags: ${(job.tags || []).join(', ')}
${factsLine(facts)}

JOB DESCRIPTION:
${whatItAsks(job.description, 8000)}`;
}

/** The letter in an answer, as one text. It comes as a list: asked for one text, models ran its paragraphs together. */
export function letterText(paragraphs) {
  const list = Array.isArray(paragraphs) ? paragraphs : [paragraphs];
  return redactConfidential(list.map((s) => String(s ?? '').trim()).filter(Boolean).join('\n\n'));
}

/**
 * The full-score prompt: candidate context, resume and job around the active rubric. `sponsors` is what
 * the official lists say about the employer, `markedSponsor` that you said yourself it sponsors visas.
 */
export function buildFullPrompt({ resume, profile, template, job, calibration = '', sponsors = [], markedSponsor = false }) {
  const years = resume.yearsOfExperience ? `a ${resume.yearsOfExperience}+ year ` : 'a ';
  const title = resume.experience?.[0]?.title || 'software engineer';
  return `You are an experienced tech recruiter helping ${resume.name || 'the candidate'}, ${years}${title}, decide which jobs to apply to.

CANDIDATE CONTEXT:
${candidateContext(profile)}

${calibration ? `${calibration}\n` : ''}KNOWN_VISA_SPONSORS list match for "${job.company || 'unknown'}": ${sponsorNote(sponsors, markedSponsor)}.

CANDIDATE RESUME (JSON):
${JSON.stringify(resumeForPrompt(resume), null, 2)}

${jobBlock(job, knownFacts(job, { resume, profile }))}

HOW TO SCORE:
${renderTemplate(template, profileVars(profile))}
- The rules about visas and small companies are for jobs abroad. One in ${profile.homeCountry}, or remote from there, needs no visa, so they never lower its score.
- Remote, but only from a region without ${profile.homeCountry}, and no help with a visa or a move: at most ${CEILING.region_locked}.
- Requires a spoken language the resume doesn't show, or is written in one: at most ${CEILING.language}, with the language in missingSkills.
- ${READ_AHEAD}

${writingRulesBlock(profile)}

${fullOutputGuide(gapsIn(job, resume))}`;
}

/** The most a job can score that you can't get, whatever else fits. */
const CEILING = { region_locked: OUT_OF_REACH, language: OUT_OF_REACH, excluded: 30 };
/** The same for what the answer itself says of the place and the visa, and what the posting needs, when the score forgot it. */
export function ceilingOf({ locationFit, visaOutlook }, languages = []) {
  if (visaOutlook === 'excluded') return CEILING.excluded;
  if (languages.length) return CEILING.language;
  return locationFit === 'region_locked' && visaOutlook !== 'offered' ? CEILING.region_locked : 100;
}

/** An analysis with the languages a job needs among what is missing. */
export function withLanguages(analysis, languages) {
  const isNamed = (name) => analysis.missingSkills.some((s) => s.toLowerCase().includes(name.toLowerCase()));
  return { ...analysis, missingSkills: [...languages.filter((l) => !isNamed(l)), ...analysis.missingSkills] };
}

export async function scoreJob(job, opts = {}) {
  const profileName = pickProfile(job);
  // loadResume() returns the resume with NDA names already replaced.
  const resume = await loadResume(profileName);
  job.resumeProfile = profileName;
  const [profile, prompts, marked, listed] = await Promise.all([loadProfile(), loadActivePrompts(), loadVisaSponsors(), sponsorsOf([job.id])]);
  const prompt = buildFullPrompt({
    resume,
    profile,
    template: prompts.full_score.body,
    job,
    calibration: pastDecisions(opts.calibration),
    sponsors: listed.get(job.id),
    markedSponsor: isKnownSponsor(job.company, marked),
  });

  return ask(opts.pro ? 'second' : 'full', opts.pro ? 'pro_score' : 'flash_score', prompt, (parsed, model) => {
    // Backstop: the model can still produce a client name from its own knowledge.
    const languages = languagesNeeded(job, resume, profile.homeCountry);
    const analysis = withLanguages(settleGaps(redactDeep(normalizeAnalysis(parsed)), job, resume), languages);
    // "Remote, Kenya and 53 other countries" isn't closed to someone in Kenya, whatever the answer says.
    if (analysis.locationFit === 'region_locked' && isOpenToYou(job, profile)) analysis.locationFit = 'remote_worldwide';
    const reach = localsOnly(job, profile.homeCountry) ? OUT_OF_REACH : 100;
    return {
      score: Math.min(clampScore(parsed.score), mostFor(analysis.missingSkills.length), ceilingOf(analysis, languages), reach),
      reasoning: analysis.summary,
      coverLetter: letterText(parsed.coverLetter),
      atsBullets: [],
      redFlags: analysis.redFlags,
      analysis,
      promptVersionId: prompts.full_score.id,
      model,
    };
  }, { schema: FULL_SCHEMA }).catch(failed(`Gemini failed after retries for job ${job.id} (${job.title})`));
}

function parseGeminiJson(text) {
  if (!text) throw new Error('empty response');
  const direct = tryParse(text);
  if (direct) return direct;

  let stripped = text.trim();
  stripped = stripped.replace(/^```(?:json|JSON)?\s*\n?/, '').replace(/\n?```\s*$/, '');
  const afterFence = tryParse(stripped);
  if (afterFence) return afterFence;

  const start = stripped.indexOf('{');
  if (start >= 0) {
    const end = findMatchingBrace(stripped, start);
    if (end > 0) {
      const candidate = stripped.slice(start, end);
      const blockParse = tryParse(candidate);
      if (blockParse) return blockParse;
      const repaired = repairUnescapedNewlines(candidate);
      const repairedParse = tryParse(repaired);
      if (repairedParse) return repairedParse;
    }
  }
  throw new Error(`could not parse as JSON: ${text.slice(0, 250)}`);
}

function tryParse(s) {
  try { return JSON.parse(s); } catch { return null; }
}

function findMatchingBrace(s, start) {
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (esc) { esc = false; continue; }
    if (inStr) {
      if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) return i + 1; }
  }
  return -1;
}

function repairUnescapedNewlines(s) {
  let out = '';
  let inStr = false, esc = false;
  for (const ch of s) {
    if (esc) { out += ch; esc = false; continue; }
    if (inStr) {
      if (ch === '\\') { out += ch; esc = true; continue; }
      if (ch === '"') { inStr = false; out += ch; continue; }
      if (ch === '\n') { out += '\\n'; continue; }
      if (ch === '\r') { out += '\\r'; continue; }
      if (ch === '\t') { out += '\\t'; continue; }
      out += ch;
      continue;
    }
    if (ch === '"') inStr = true;
    out += ch;
  }
  return out;
}

function clampScore(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return 0;
  return Math.max(0, Math.min(100, Math.round(x)));
}

const PREP_SCHEMA = `
Return JSON with this exact shape:
{
  "technicalQuestions": [
    { "q": "<question>", "a": "<3-5 sentence answer drawing on the candidate's actual experience>", "topic": "<short topic tag>" }
  ],
  "behavioralQuestions": [
    { "q": "<question>", "a": "<STAR-format suggested answer referencing a real project from the candidate's resume>" }
  ],
  "studyTopics": ["<bullet — what to brush up on before the call>", "..."],
  "talkingPoints": ["<thing to proactively mention that maps your strongest experience to this JD>", "..."],
  "questionsToAsk": ["<smart question to ask the interviewer about the role/team/company>", "..."]
}

Generate:
- 6 technicalQuestions covering the JD's key tech stack
- 4 behavioralQuestions appropriate for the seniority level
- 6 studyTopics
- 4 talkingPoints
- 4 questionsToAsk

CRITICAL: Return ONLY the JSON object. No markdown, no prose before/after. Escape all newlines inside strings as \\n.
`;

export async function generateInterviewPrep(job) {
  const resume = resumeForPrompt(await loadResume(pickProfile(job)));
  const candidate = await loadProfile();
  const prompt = `You are an experienced tech interviewer helping ${resume.name} prepare for an interview at ${job.company || 'this company'} for the role: ${job.title}.

CANDIDATE RESUME:
${JSON.stringify(resume, null, 2)}

JOB POSTING:
Title: ${job.title}
Company: ${job.company || 'unknown'}
Location: ${job.location || 'unspecified'}
Tags: ${(job.tags || []).join(', ')}

JOB DESCRIPTION:
${(job.description || '').slice(0, 8000)}

TASK: Generate a tailored interview prep pack. Lean heavily on the candidate's actual past experience in the resume above when drafting suggested answers, using the resume's own wording for each project. Don't invent experience the candidate doesn't have, and don't add client or product names the resume doesn't contain.

${writingRulesBlock(candidate)}

${PREP_SCHEMA}`;

  return ask('write', 'interview_prep', prompt, (answer) => {
    const parsed = redactDeep(answer);
    const list = (key) => (Array.isArray(parsed[key]) ? parsed[key] : []);
    return {
      technicalQuestions: list('technicalQuestions'),
      behavioralQuestions: list('behavioralQuestions'),
      studyTopics: list('studyTopics'),
      talkingPoints: list('talkingPoints'),
      questionsToAsk: list('questionsToAsk'),
    };
  }).catch(failed('Interview prep generation failed'));
}

// --- quick first-pass scores ---------------------------------------------------------
// A cheap model scores every kept job in batches, so the expensive full score (cover
// letter, bullets) goes to the most promising ones instead of whatever ranks first by
// embedding similarity.

const QUICK_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    results: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.INTEGER },
          score: { type: Type.INTEGER },
          reason: { type: Type.STRING },
        },
        required: ['id', 'score', 'reason'],
      },
    },
  },
  required: ['results'],
};

function quickCandidate(resume) {
  // Contact details add nothing to a fit score; preferences come from the profile.
  const { name, email, phone, linkedin, preferences, ...rest } = resume;
  return rest;
}

/** A quick score has room for one tag, so only for an employer that is on a list by its own name. */
const hasSponsorTag = (job, marked, listed) => isKnownSponsor(job.company, marked) || !!listed.get(job.id)?.some((a) => a.found === 'same');

function quickJobBlock(job, knownSponsor, known) {
  const desc = whatItAsks(job.description);
  const facts = knownFacts(job, known);
  const where = [job.location || 'location not given', job.workMode].filter(Boolean).join('; ');
  return `[job ${job.id}] ${job.title} at ${job.company || 'unknown company'} (${where})${knownSponsor ? ' [known visa sponsor]' : ''}${facts.length ? `\n${factsLine(facts)}` : ''}
Description: ${desc || '(not available; judge from the title and company)'}`;
}

export function buildQuickPrompt(resume, jobBlocks, { profile = DEFAULT_PROFILE, template = DEFAULT_PROMPTS.quick_score, calibration = '' } = {}) {
  return `You screen job postings for one candidate.

CANDIDATE (resume JSON):
${JSON.stringify(quickCandidate(resume))}

CANDIDATE CONTEXT:
${candidateContext(profile)}

INSTRUCTIONS:
${renderTemplate(template, profileVars(profile))}
- A requirement with alternatives ("one of", "or", "such as") is met by any one of them, and what is only nice to have never lowers the score.
- The level comes from the title and the years asked for; a job site's own label, like "Seniority level: Entry level", says nothing. A posting that doesn't mention visas hasn't ruled them out.
- Score what the posting requires, not how well-known the company is or that it is a web job. Look for what the candidate lacks before you give more than 75:
  * Main language or framework of the job not in the resume (a backend in Go, Java or Python, for example): at most 50. Two or more required technologies missing: at most 70.
  * Requires a spoken language the resume doesn't show, or is written in one: at most 50.
  * Asks for at least three more years than the candidate has, or is a staff, principal or people manager role above the candidate's level: at most 60.
  * Its subject is something the resume has nothing of (embedded, browser engines, cryptography, data platforms, smart TVs): at most 55.
- ${READ_AHEAD}

${calibration ? `${calibration}\n` : ''}Return {"results": [{"id": <job id>, "score": <0-100>, "reason": "<at most 20 words: the main fit or gap, addressing the candidate as you>"}]} with one entry for every job below.

JOBS:
${jobBlocks.join('\n\n')}`;
}

/**
 * Quick-score a batch of jobs in one request. Returns { scores, missing }: scores maps job
 * id to { score, reason }; missing lists ids the model left out.
 */
export async function quickScoreBatch(jobs, { calibration = null } = {}) {
  const resume = await loadResume('default');
  const [marked, listed, profile, prompts] = await Promise.all([loadVisaSponsors(), sponsorsOf(jobs.map((j) => j.id)), loadProfile(), loadActivePrompts()]);
  const prompt = buildQuickPrompt(resume, jobs.map((j) => quickJobBlock(j, hasSponsorTag(j, marked, listed), { resume, profile })), {
    profile,
    template: prompts.quick_score.body,
    calibration: pastDecisions(calibration),
  });
  const wanted = new Map(jobs.map((j) => [j.id, j]));
  // A little thinking helps it apply the caps.
  return ask('quick', 'quick_score', prompt, (parsed) => {
    const scores = new Map();
    for (const r of Array.isArray(parsed.results) ? parsed.results : []) {
      const id = Number(r?.id);
      if (!wanted.has(id) || scores.has(id)) continue;
      scores.set(id, {
        score: Math.min(clampScore(r.score), mostPossible(wanted.get(id), { resume, profile })),
        reason: redactConfidential(String(r.reason ?? '').trim()).slice(0, 300),
      });
    }
    return { scores, missing: [...wanted.keys()].filter((id) => !scores.has(id)), promptVersionId: prompts.quick_score.id };
  }, { schema: QUICK_SCHEMA, lowThinking: true }).catch(failed('quick scoring failed'));
}

/**
 * The prompt a template would produce for one job, as the model would receive it: on the free plan
 * with stand-ins for your name and employers. Lets Settings → Prompts show a draft before it is saved.
 */
export async function previewPrompt(kind, template, job, options = {}) {
  const prompt = await wholePrompt(kind, template, job, options);
  return isFree() ? (await resumeMask()).hidePrompt(prompt) : prompt;
}

async function wholePrompt(kind, template, job, { calibration = null, keywords = [], newLetter = false }) {
  const [profile, marked, listed] = await Promise.all([loadProfile(), loadVisaSponsors(), sponsorsOf([job.id])]);
  if (kind === 'quick_score') {
    const resume = await loadResume('default');
    return buildQuickPrompt(resume, [quickJobBlock(job, hasSponsorTag(job, marked, listed), { resume, profile })], { profile, template, calibration: pastDecisions(calibration) });
  }
  const resume = await loadResume(pickProfile(job));
  if (kind === 'full_score') {
    return buildFullPrompt({
      resume, profile, template, job, sponsors: listed.get(job.id), markedSponsor: isKnownSponsor(job.company, marked),
      calibration: pastDecisions(calibration),
    });
  }
  if (kind === 'tailor') {
    const letter = newLetter ? letterPart((await loadActivePrompts()).full_score.body) : '';
    return buildTailorPrompt({ resume, profile, template, job, keywords, letter });
  }
  throw new Error(`unknown prompt kind: ${kind}`);
}

/** What you applied to and skipped, for a prompt. Only a paid key gets the companies: on the free plan people may read this. */
const pastDecisions = (calibration) => decisionsText(calibration ?? {}, { withCompany: !isFree() });

// --- application kit: resume tailoring ------------------------------------------------------

const TAILOR_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    summary: { type: Type.STRING },
    skills: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: { category: { type: Type.STRING }, items: stringList },
        required: ['category', 'items'],
      },
    },
    experience: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: { index: { type: Type.INTEGER }, highlights: stringList },
        required: ['index', 'highlights'],
      },
    },
    keywords: stringList,
  },
  required: ['summary', 'skills', 'experience', 'keywords'],
};

const TAILOR_AND_LETTER_SCHEMA = {
  ...TAILOR_SCHEMA,
  properties: { ...TAILOR_SCHEMA.properties, coverLetter: stringList },
  required: [...TAILOR_SCHEMA.required, 'coverLetter'],
};

/** The tailoring prompt. `letter` says how to write the cover letter, when a new one is wanted as well. */
export function buildTailorPrompt({ resume, profile, template, job, keywords = [], letter = '' }) {
  const doc = resumeForPrompt(resume);
  const vars = profileVars(profile);
  const roles = (doc.experience || [])
    .map((e, i) => `[${i}] ${e.title}, ${e.company} (${e.from} to ${e.to})\n${(e.highlights || []).map((h) => `  - ${h}`).join('\n')}`)
    .join('\n');
  const skills = Object.entries(doc.skills || {})
    .filter(([, items]) => Array.isArray(items))
    .map(([cat, items]) => `${cat}: ${items.join(', ')}`)
    .join('\n');
  return `You are an expert resume writer helping ${doc.name || 'the candidate'} apply for one job.

CANDIDATE CONTEXT:
${candidateContext(profile)}

CURRENT SUMMARY:
${doc.summary || '(none)'}

SKILLS BY CATEGORY:
${skills}

EXPERIENCE (index, title, employer, dates, highlights):
${roles}

${jobBlock(job)}
${keywords.length ? `\nKEYWORDS ALREADY PICKED FROM THE POSTING: ${keywords.join(', ')}\n` : ''}
HOW TO TAILOR:
${renderTemplate(template, vars)}
${letter ? `\nHOW TO WRITE A NEW COVER LETTER (take every fact from the resume above):\n${renderTemplate(letter, vars)}\n` : ''}
${writingRulesBlock(profile)}

OUTPUT: return JSON with "summary" (a string), "skills" (one entry per category above: {"category", "items"}, the same items reordered), "experience" (one entry per role: {"index", "highlights"}) and "keywords" (strings).${letter ? ` And "coverLetter": ${letterGuide(gapsIn(job, resume))}` : ''}`;
}

/**
 * Tailor the resume to one job for its application kit and, with newLetter, write its cover
 * letter in the same call. Returns { resume, keywords, coverLetter, promptVersionId, model };
 * the resume is the base resume with the model's summary, highlights and skill order merged
 * in (see kit.js mergeTailored), and coverLetter is empty unless one was asked for.
 */
export async function tailorResumeForJob(job, { keywords = [], newLetter = false } = {}) {
  const resume = await loadResume(pickProfile(job));
  const [profile, prompts] = await Promise.all([loadProfile(), loadActivePrompts()]);
  const prompt = buildTailorPrompt({
    resume, profile, template: prompts.tailor.body, job, keywords,
    letter: newLetter ? letterPart(prompts.full_score.body) : '',
  });
  return ask(newLetter ? 'letter' : 'write', 'tailor', prompt, (parsed, model) => ({
    resume: mergeTailored(resume, parsed),
    coverLetter: newLetter ? letterText(parsed.coverLetter) : '',
    keywords: cleanKeywords(redactDeep(keywords.length ? keywords : (Array.isArray(parsed.keywords) ? parsed.keywords : []))),
    promptVersionId: prompts.tailor.id,
    model,
  }), { schema: newLetter ? TAILOR_AND_LETTER_SCHEMA : TAILOR_SCHEMA }).catch(failed('resume tailoring failed'));
}
