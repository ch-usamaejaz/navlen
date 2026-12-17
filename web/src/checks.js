// Can you back it up? What to look at before you send a letter and a resume: skills and figures that aren't on
// your own resume, words bigger than yours, and what the letter promises about moving, starting and visas.
// Found by comparing texts, without AI. The server says what differs from your resume (src/claims.js), and
// this puts it into sentences. Pure functions, so they can be tested without a page.
import { paragraphs } from './format.js';

const MOST = 4; // in a letter

/** A word or two as a pattern: "Node.js" also finds "NodeJS", and "REST API" finds "REST APIs". */
function patternOf(words) {
  const parts = String(words ?? '').trim().replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').toLowerCase().split(/[\s.\-/_]+/).filter(Boolean)
    .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return parts.length ? new RegExp(`(?<![\\p{L}\\p{N}])${parts.join('[\\s.\\-/_]?')}(?:e?s)?(?![\\p{L}\\p{N}])`, 'iu') : null;
}

// Up to a full stop with a space after it, so "Node.js" and "4.1 seconds" stay whole.
const SENTENCE = /\S[^]*?(?:(?<!\b(?:e\.g|i\.e|etc|vs|approx))[.!?]["'”’)]*(?=\s)|$)/g;
/** A paragraph's sentences: [{ text, start, end }], without the spaces around them. */
export const sentencesOf = (paragraph) => [...paragraph.matchAll(SENTENCE)].map((m) => {
  const text = m[0].trimEnd();
  return { text, start: m.index, end: m.index + text.length };
});

/** Everything written in a resume, as one text. */
const textOf = (value) => (value && typeof value === 'object' ? Object.values(value).map(textOf).join(' ') : String(value ?? ''));

const OPENLY = /\b(?:haven['’]t|hasn['’]t|not yet|never|new to me|would be new|someone else|(?:do|did)n['’]t|isn['’]t|rather than|learn(?:ing)?|no experience|without)\b/i;
const ABOUT_YOU = /\b(?:I|my|me|mine)\b/i;
/** Figures worth checking: "2 million", "99.95%", "400". Not the single digits in names like "Vue 3". */
const FIGURE = /(?<![\p{L}\p{N}.,])\d[\d.,]*\d(?:\s?%)?|(?<![\p{L}\p{N}.,])\d\s?%/gu;

const MOVE = /\b(?:mov(?:e|ing)|relocat(?:e|ing)) to ((?:the )?\p{Lu}[\p{L}'-]*(?: \p{Lu}[\p{L}'-]*)*)/u;
const START = /\bstart(?:ing)? (?:in |on |from |by )?((?:early |late |mid-)?(?:January|February|March|April|May|June|July|August|September|October|November|December)|immediately|right away|within [\p{L}\p{N}]+ (?:days|weeks|months))/iu;
const VISA = /\b(?:visas?|sponsor(?:s|ship|ed)?|work permits?|right to work)\b/i;

// What makes you bigger than your own words do: [the word, what your resume has to say for it].
const BIGGER = [
  [/\bled\b/iu, /\b(?:led|lead|leading)\b/iu], [/\bmanag(?:ed|ing)\b/iu, /\bmanag/iu], [/\bheaded\b/iu, /\bhead/iu], [/\bdirected\b/iu, /\bdirect(?:ed|or|ing)\b/iu],
  [/\b(?:oversaw|overseeing)\b/iu, /\boversee|\boversaw/iu], [/\bsupervised\b/iu, /\bsupervis/iu], [/\bowned\b/iu, /\bown(?:ed|er|ing)\b/iu],
  [/\bspearhead(?:ed|ing)\b/iu, /\bspearhead/iu], [/\barchitect(?:ed|ing)\b/iu, /\barchitect(?:ed|ing)?\b/iu], [/\bpioneer(?:ed|ing)\b/iu, /\bpioneer/iu],
];
const PRAISE = /\b(?:proven|expert(?:ise)?|accomplished|seasoned|exceptional(?:ly)?|outstanding|world-class|extensive|deep(?:ly)?(?= (?:expertise|experience|proficien\w+|knowledge|understanding|technical|skilled))|adept|mastery|track record|highly (?:proficient|skilled|experienced|adept))\b/giu;
const quoted = (words) => list([...new Map(words.map((w) => [w.toLowerCase(), w])).values()].map((w) => `“${w}”`));
/** The praise in a text that your own resume doesn't have. */
const praiseIn = (text, own) => (text.match(PRAISE) ?? []).filter((w) => !own.toLowerCase().includes(w.toLowerCase()));
const bare = (figure) => figure.replace(/[\s,]/g, '').replace(/\.$/, '');
const unspaced = (text) => text.replace(/(?<=\d),(?=\d)/g, '').replace(/(?<=\d)\s(?=%)/g, '');
const figuresIn = (text, known) => (text.match(FIGURE) ?? []).map((f) => f.trim()).filter((f) => !unspaced(known).includes(bare(f)));

const promise = (text) => MOVE.test(text) || START.test(text) || VISA.test(text);
/** "Moving to Amsterdam, from March": what the sentences promise, in a few words. */
function promiseText(text) {
  const start = START.exec(text)?.[1];
  const parts = [
    MOVE.test(text) && `moving to ${MOVE.exec(text)[1]}`,
    start && (/^(?:immediately|right away|within)/i.test(start) ? `starting ${start}` : `from ${start}`),
    VISA.test(text) && 'your visa',
  ].filter(Boolean);
  const said = parts.join(', ');
  return said.charAt(0).toUpperCase() + said.slice(1);
}

/** Whether a sentence names a skill: by its name, or by the word the server found for it. */
const names = (skill, text) => (skill.said ? new RegExp(`(?<![\\p{L}\\p{N}])${skill.said.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(text) : !!patternOf(skill.name)?.test(text));

/**
 * What to check in a letter, in reading order: [{ n, title, text, at, start, end, line }]. `at` is the
 * paragraph the sentences are in, start and end are where they are in it, and `line` is what they say.
 * `missing` are the skills the score says you lack, `notYours` the ones the server didn't find in your own
 * resume, `own`, and `kept` what you looked at before and kept.
 */
export function letterChecks({ letter, missing = [], notYours = [], own = null, posting = '', kept = [] }) {
  const found = [];
  const mine = textOf(own);
  const add = (check) => {
    const same = found.find((f) => f.at === check.at && check.start < f.end && f.start < check.end);
    if (same) return; // these sentences are marked already
    found.push(check);
  };
  const paras = paragraphs(letter);
  const text = paras.map(sentencesOf);
  const skills = [...missing.map((name) => ({ name })), ...notYours];

  // Skills first: they matter most, and the sentence often goes on about moving or starting.
  text.forEach((sentences, at) => {
    // One the score lists counts wherever it is named, any other only where the letter speaks about you.
    const inIt = (skill, s) => names(skill, s.text) && (!skill.said || ABOUT_YOU.test(s.text));
    const gaps = skills.filter((skill) => sentences.some((s) => inIt(skill, s)))
      .filter((skill, i, all) => !skill.said || !all.some((other) => !other.said && patternOf(skill.name)?.test(other.name))); // the score's name for it will do
    if (!gaps.length) return;
    const first = sentences.findIndex((s) => gaps.some((skill) => inIt(skill, s)));
    // "You ask for Kubernetes." often comes before the sentence that says how it is.
    const openly = sentences.findIndex((s, i) => i >= first && OPENLY.test(s.text));
    const last = openly >= 0 && openly - first <= 2 ? openly : first;
    add({
      at, start: sentences[first].start, end: sentences[last].end,
      title: `${list(gaps.map((g) => g.name))} ${gaps.length > 1 ? "aren't" : "isn't"} on your resume.`,
      text: openly >= 0 ? 'The letter says so openly.' : 'Make sure what the letter says about it is true.',
    });
  });
  text.forEach((sentences, at) => {
    sentences.forEach((s, i) => {
      const figures = figuresIn(s.text, `${mine} ${posting}`);
      if (figures.length) add({ at, start: s.start, end: s.end, title: `${quoted(figures)} ${figures.length > 1 ? "aren't" : "isn't"} on your resume.`, text: 'Is that right?' });
      if (!promise(s.text) || promise(sentences[i - 1]?.text ?? '')) return;
      const last = promise(sentences[i + 1]?.text ?? '') ? sentences[i + 1] : s;
      const both = sentences.filter((x) => x.start >= s.start && x.end <= last.end).map((x) => x.text).join(' ');
      add({ at, start: s.start, end: last.end, title: `${promiseText(both)}.`, text: 'Taken from your profile. Still right?' });
    });
  });
  // Praise last, where there is room left for it.
  if (mine) {
    text.forEach((sentences, at) => sentences.forEach((s) => {
      const praise = ABOUT_YOU.test(s.text) ? praiseIn(s.text, mine) : [];
      if (praise.length) add({ at, start: s.start, end: s.end, title: `${quoted(praise)} ${praise.length > 1 ? 'are' : 'is'} praise.`, text: "Your resume doesn't say it of you." });
    }));
  }
  return found.slice(0, MOST + kept.length).map((c) => ({ ...c, line: paras[c.at].slice(c.start, c.end) }))
    .filter((c) => !isKept(c.line, kept)).slice(0, MOST)
    .sort((x, y) => x.at - y.at || x.start - y.start).map((c, i) => ({ n: i + 1, ...c }));
}

const oneLine = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
const isKept = (line, kept) => kept.includes(oneLine(line));
/** Whether something you kept is in this paper: a letter, or a resume. */
export const hasKept = (paper, kept = []) => kept.some((line) => oneLine(textOf(paper)).includes(line));

/**
 * What to check in a tailored resume, from the top down: [{ n, title, text, role, at, line, mine }]. `role` is
 * which job the line is in, null for the summary, `at` its place there, and `mine` your own line. A line
 * that only says yours in other words isn't in it.
 */
export function resumeChecks({ resume, own, reworded, kept = [] }) {
  if (!resume || !own || !reworded) return [];
  const everything = textOf(own);
  const check = (line, change, role, at) => {
    if (!change || isKept(line, kept)) return [];
    const here = role == null ? everything : textOf(own.experience?.[role]);
    const place = own.experience?.[role]?.company;
    const found = [];
    const nowhere = change.skills.filter((s) => !s.at).map((s) => s.name);
    if (nowhere.length) found.push(`${list(nowhere)} ${nowhere.length > 1 ? "aren't" : "isn't"} on your resume.`);
    const figures = figuresIn(line, everything);
    if (figures.length) found.push(`${quoted(figures)} ${figures.length > 1 ? "aren't" : "isn't"} on your resume.`);
    for (const s of change.skills.filter((x) => x.at)) found.push(s.at.length ? `You list ${s.name} for ${list(s.at)}, not for ${place}.` : `You list ${s.name} among your skills, not for ${place}.`);
    const moved = figuresIn(line, here).filter((f) => !figures.includes(f));
    if (moved.length) found.push(`Your resume says ${quoted(moved)} somewhere else, not for ${place}.`);
    const bigger = BIGGER.flatMap(([word, yours]) => (word.test(line) && !yours.test(here) ? [word.exec(line)[0]] : []));
    if (bigger.length) found.push(`${quoted(bigger)} ${bigger.length > 1 ? 'are bigger words' : 'is a bigger word'} than yours.`);
    const praise = praiseIn(line, everything);
    if (praise.length) found.push(`${quoted(praise)} ${praise.length > 1 ? 'are' : 'is'} praise your resume doesn't have.`);
    return found.length ? [{ title: found[0], text: found.slice(1).join(' '), role, at, line, mine: change.mine }] : [];
  };
  return [
    ...check(resume.summary ?? '', reworded.summary, null, 0),
    ...(resume.experience ?? []).flatMap((e, role) => (e.highlights ?? []).flatMap((line, at) => check(line, reworded.experience?.[role]?.[at], role, at))),
  ].map((c, i) => ({ n: i + 1, ...c }));
}

/** The letter without the sentences of a check. A paragraph that had nothing else goes as well. */
export function withoutCheck(letter, check) {
  return paragraphs(letter).flatMap((text, at) => {
    if (at !== check.at) return [text];
    const rest = `${text.slice(0, check.start).trimEnd()} ${text.slice(check.end).trimStart()}`.trim();
    return rest ? [rest] : [];
  }).join('\n\n');
}

/** The resume with another line in the place of a check's, or without it when `line` is null. */
export function withLine(resume, { role, at }, line) {
  if (role == null) return { ...resume, summary: line ?? '' };
  return { ...resume, experience: resume.experience.map((e, i) => (i === role ? { ...e, highlights: e.highlights.flatMap((h, n) => (n !== at ? [h] : line ? [line] : [])) } : e)) };
}

/** "A", "A and B", "A, B and C". */
const list = (items) => [items.slice(0, -1).join(', '), items.at(-1)].filter(Boolean).join(' and ');

const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
/** "Two things to check". */
export const countText = (n, one, many) => `${NUMBERS[n] ?? n} ${n === 1 ? one : many}`;

/** The letter, with the sentences to check marked: a list of paragraphs, each a list of { text, n }. */
export function markedLetter(letter, checks) {
  return paragraphs(letter).map((text, at) => {
    const parts = [];
    let from = 0;
    for (const c of checks.filter((x) => x.at === at)) {
      if (c.start > from) parts.push({ text: text.slice(from, c.start) });
      parts.push({ text: text.slice(c.start, c.end), n: c.n });
      from = c.end;
    }
    if (from < text.length) parts.push({ text: text.slice(from) });
    return parts;
  });
}

/** How many lines of the resume the tailoring wrote itself, from the server's comparison (src/kit.js). */
export const rewordedCount = (reworded) => (reworded ? Number(!!reworded.summary) + reworded.experience.flat().filter(Boolean).length : 0);

/** Whether a letter says something about a skill. */
export const mentions = (letter, skill) => !!patternOf(skill)?.test(letter ?? '');
