// Can you back it up? What an application says that your own resume doesn't. The AI rewords nearly every line
// of a tailored resume, so a list of new lines says little. What counts is what came into them: a skill you
// don't list for that job, a figure from somewhere else, a bigger word than yours. Compared word by word,
// without AI. The dashboard puts it into sentences (web/src/checks.js).
import { resumeForPrompt } from './candidate.js';
import { redactConfidential, redactDeep } from './confidential.js';
import { skillCalled, skillsIn } from './skills.js';
import { escapeRe } from './words.js';

// Whoever works with one of these works with the first as well.
const COMES_WITH = new Map(Object.entries({
  JavaScript: ['TypeScript', 'React', 'Vue', 'Angular', 'Svelte', 'Next.js', 'Nuxt', 'Node.js', 'Express', 'NestJS', 'jQuery', 'React Native'],
  SQL: ['PostgreSQL', 'MySQL', 'SQLite'],
  PHP: ['Laravel', 'Symfony', 'WordPress'],
  Python: ['Django', 'Flask', 'FastAPI'],
  Ruby: ['Ruby on Rails'],
  Java: ['Spring Boot'],
  'CI/CD': ['GitHub Actions', 'GitLab CI', 'Jenkins', 'CircleCI', 'ArgoCD'],
}).map(([name, others]) => [name, others.map((o) => skillCalled(o))]));
/** Whether a text backs a skill up: it names it, in any form ("mentored" for "mentorship"), or one that includes it. */
function backs(text, skill) {
  if (skill.isIn(text) || COMES_WITH.get(skill.name)?.some((s) => skillsIn(text).some((x) => x.skill.name === s.name))) return true;
  const stem = /^(\p{L}{4,}?)(?:ship|ing|ed)$/u.exec(skill.name)?.[1];
  return !!stem && new RegExp(`(?<!\\p{L})${escapeRe(stem)}`, 'iu').test(text);
}

/** What a resume shows: { skills, shows }, every skill it names anywhere, and whether it backs one up. */
export function shownBy(resume) {
  const everything = textOf(resumeForPrompt(resume ?? {}));
  return { skills: skillsIn(everything, resume?.skills).map((s) => s.skill), shows: (skill) => backs(everything, skill) };
}

const plain = (s) => redactConfidential(String(s ?? '')).replace(/\s+/g, ' ').trim().toLowerCase();
const wordsOf = (s) => new Set(plain(s).match(/[\p{L}\p{N}](?:[\p{L}\p{N}.+#%-]*[\p{L}\p{N}+#%])?/gu) ?? []);
/** Everything written in a part of a resume, as one text. */
const textOf = (value) => (value && typeof value === 'object' ? Object.values(value).map(textOf).join('\n') : String(value ?? ''));

/** Your own line that this one was most likely made from, or null when none has much in common with it. */
function closest(line, mine) {
  const words = wordsOf(line);
  const share = (own) => [...wordsOf(own)].filter((w) => w.length > 3 && words.has(w)).length / (Math.sqrt(words.size * wordsOf(own).size) || 1);
  const [best] = mine.map((text) => ({ text, share: share(text) })).sort((a, b) => b.share - a.share);
  return best?.share >= 0.15 ? best.text : null;
}

/**
 * A tailored resume next to your own: { summary, experience: [[…]] }, null for a line that is yours and
 * { mine, skills } for one that was reworded. `mine` is your own line and `skills` are the ones it names
 * that you don't list there: [{ name, said, at }], where `at` says which of your employers you do list it
 * for, empty when it is only among your skills and null when your resume doesn't have it at all.
 */
export function compareResume(base, resume) {
  const own = redactDeep(resumeForPrompt(base));
  const roles = own.experience ?? [];
  const everything = textOf(own);
  const compare = (line, mine, here) => {
    if (mine.some((text) => plain(text) === plain(line))) return null;
    const skills = skillsIn(line, own.skills).filter(({ skill }) => !backs(here, skill)).map(({ skill, said }) => ({
      name: skill.name, said, at: backs(everything, skill) ? roles.filter((r) => backs(textOf(r), skill)).map((r) => r.company) : null,
    }));
    return { mine: closest(line, mine), skills };
  };
  return {
    summary: compare(resume?.summary, [own.summary ?? ''], everything),
    experience: (resume?.experience ?? []).map((e, i) => (e.highlights ?? []).map((line) => compare(line, roles[i]?.highlights ?? [], textOf(roles[i])))),
  };
}

/**
 * The skills a letter names that aren't in your resume: [{ name, said }], `said` being the word it uses. An
 * employer that is called like a skill is only being addressed.
 */
export function skillsNotYours(letter, base, company = '') {
  const everything = textOf(resumeForPrompt(base));
  return skillsIn(letter ?? '').filter(({ skill }) => !backs(everything, skill) && !skill.isIn(company ?? '')).map(({ skill, said }) => ({ name: skill.name, said }));
}

