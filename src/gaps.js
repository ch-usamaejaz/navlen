// Does it matter that you lack it? A posting that asks for "at least one of Python, TypeScript or Go" is met by
// one of them, and "Kubernetes is a plus" is no requirement. Read from the posting's own sentences, without AI:
// it corrects what a score lists as missing, and tells a letter what is worth owning up to.
import { shownBy, skillsNotYours } from './claims.js';
import { skillCalled, kindOf } from './skills.js';

// --- how the posting asks for something ---------------------------------------------------------------------

const BONUS = /\b(?:(?:nice|good|great)[- ]to[- ]haves?|(?:a|an|is|are|big|huge|strong|definite)\s+(?:plus|bonus|advantage|asset)|pluses|bonus(?: points)?|preferred|preferably|ideally|desirable|desired|beneficial|advantageous|optional|not (?:required|necessary|essential|mandatory|a must)|would be (?:nice|great|helpful|ideal))\b/i;
/** Where a part of the posting starts that is about something else than extras. */
const OTHER_PART = /^(?:(?:the |your |our |key |main |basic |minimum |technical |job )*(?:requirements?|required|qualifications?|must[- ]haves?|responsibilit\w+|duties|role|position|team|stack|benefits?|perks|logistics|compensation|salary|location|application|process)\b|(?:what|who|why|how|about|where) (?:we|you|us|the|it)\b)/i;
const ONE_OF = /\b(?:at least (?:one|1)|one or more|(?:one|any|either|some) of|either)\b/i;
const OR_SIMILAR = /\bor (?:an? |any |some )?(?:similar|equivalent|comparable|other|another|related)\b/i;

/** The posting as sentences: [{ text, isBonus }]. A heading like "Nice to have" counts for what is below it. */
function sentencesOf({ title, description }) {
  const out = [{ text: String(title ?? ''), isBonus: false }];
  let below = false;
  for (const raw of String(description ?? '').split('\n')) {
    const line = raw.replace(/^[\s\-•*·–]+/, '').trim();
    if (!line) continue;
    const isShort = line.length <= 70 && line.split(/\s+/).length <= 8 && !/[.!?;,]$/.test(line);
    if (isShort && !skillsNotYours(line, {}).length) {
      if (BONUS.test(line)) below = true;
      else if (OTHER_PART.test(line) || line.endsWith(':')) below = false;
    }
    for (const text of line.split(/(?<=[.!?;])\s+(?=[\p{Lu}\d("])/u)) out.push({ text, isBonus: below || BONUS.test(text) });
  }
  return out;
}

/** The parts of a sentence, with what stands between them: [{ text, after }], after being 'or', 'and', ',' or '|'. */
function itemsOf(sentence) {
  const items = [];
  let from = 0;
  for (const m of sentence.matchAll(/\s*,?\s+(and\/or|or|and)\s+|\s*,\s+|\s*[;:()]\s*/gi)) {
    const word = m[1]?.toLowerCase();
    items.push({ text: sentence.slice(from, m.index), after: word === 'and' ? 'and' : word ? 'or' : m[0].includes(',') ? ',' : '|' });
    from = m.index + m[0].length;
  }
  items.push({ text: sentence.slice(from), after: '|' });
  return items;
}

/** The things this sentence offers as a choice together with the skill: their text, or null when it is no choice. */
function choiceWith(skill, sentence) {
  const from = ONE_OF.exec(sentence)?.index;
  if (from != null && skill.isIn(sentence.slice(from))) return sentence.slice(from);
  const items = itemsOf(sentence);
  const kind = kindOf(skill.name);
  const isAlike = (item) => kind != null && kindOf(item.text) === kind;
  for (let i = items.findIndex((x) => x.after === 'or'); i >= 0 && i < items.length - 1; i += 1) {
    if (items[i].after !== 'or') continue;
    let first = i;
    let last = i + 1;
    while (items[last].after === 'or') last += 1;
    // "React, Python or Go" may be two things, so one further left only belongs to the choice if it is alike.
    while (first > 0 && (items[first - 1].after === 'or' || (items[first - 1].after === ',' && isAlike(items[first - 1])))) first -= 1;
    const choice = items.slice(first, last + 1).map((x) => x.text);
    // "Strong TypeScript skills with AWS": only what comes right before the "or".
    choice[0] = choice[0].split(/\b(?:with|in|of|using|like|as|for|on|to|know|use)\s+/i).at(-1);
    if (choice.some((text) => skill.isIn(text))) return choice.join(', ');
  }
  return null;
}

/**
 * How a job asks for skills that your resume doesn't have: a function from a name to 'must', 'met' (you have
 * another one it would take), 'bonus', or null when the posting doesn't name it.
 */
export function howAsked(job, resume) {
  const sentences = sentencesOf(job);
  const { skills: yours, shows } = shownBy(resume);
  const isMet = (skill, text) => {
    const choice = choiceWith(skill, text);
    if (choice && yours.some((s) => s.isIn(choice))) return true;
    const kind = kindOf(skill.name);
    return OR_SIMILAR.test(text) && kind != null && yours.some((s) => kindOf(s.name) === kind);
  };
  return (name) => {
    const skill = skillCalled(name);
    if (!skill) return null;
    if (shows(skill)) return 'met';
    const ways = sentences.filter((s) => skill.isIn(s.text)).map((s) => (s.isBonus ? 'bonus' : isMet(skill, s.text) ? 'met' : 'must'));
    return ['must', 'met', 'bonus'].find((way) => ways.includes(way)) ?? null;
  };
}

/** What a letter has to know: every skill the posting names that your resume doesn't show, and the ones it requires. */
export function gapsIn(job, resume) {
  const names = skillsNotYours(`${job.title ?? ''}\n${job.description ?? ''}`, resume, job.company).map((s) => s.name).slice(0, 15);
  const asked = howAsked(job, resume);
  return { names, required: names.filter((n) => asked(n) === 'must') };
}

// --- what a score lists as missing -----------------------------------------------------------------------------

/** "Specific tech stack details", "Unspecified requirements": what the posting leaves open is nothing you lack. */
const LEFT_OPEN = /\b(?:un(?:specified|known|listed|stated)|(?:not|never) (?:\w+ )?(?:listed|specified|stated|mentioned|given)|stack details|specifi(?:c|ed)\b.*\b(?:stack|frameworks?|languages?|requirements?|details|expertise))\b/i;
const partsOf = (item) => item.split(/[(),]|\s+\/\s+|\s+(?:and|or|&)\s+/).map((s) => s.trim()).filter(Boolean);

/**
 * A score's analysis with its gaps in order: `missingSkills` keeps what the job requires and you lack, and what
 * would only be nice to have moves to `niceToHave`. What another skill of yours makes up for goes.
 */
export function settleGaps(analysis, job, resume) {
  if (!analysis || !resume) return analysis;
  const asked = howAsked(job, resume);
  const missingSkills = [];
  const niceToHave = [];
  const look = (items, list) => {
    for (const item of items ?? []) {
      if (LEFT_OPEN.test(item)) continue;
      const ways = partsOf(item).map(asked);
      if (ways.length && ways.every((w) => w === 'met')) continue;
      const isExtra = ways.length && ways.every((w) => w === 'met' || w === 'bonus');
      (isExtra ? niceToHave : list).push(item);
    }
  };
  look(analysis.missingSkills, missingSkills);
  look(analysis.niceToHave, niceToHave);
  return { ...analysis, missingSkills, niceToHave: [...new Set(niceToHave)] };
}

/** The most a job can score with this many requirements you lack: three are too many for "worth applying". */
const MOST = [100, 89, 84, 74, 64, 59];
export const mostFor = (missing) => MOST[Math.min(missing, MOST.length - 1)];
/** The same for the prompt, so that the score and its text agree. */
export const GAP_RULE = `Gaps count by what the posting requires: with one entry in missingSkills the score is at most ${MOST[1]}, with two ${MOST[2]}, with three ${MOST[3]}, with four ${MOST[4]} and with more ${MOST[5]}. What is only nice to have never lowers it.`;
