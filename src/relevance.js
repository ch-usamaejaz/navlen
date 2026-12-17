import { activeRules } from './rules.js';

// The patterns live in the filter_rules table (kinds non_engineering, stack_exclude and
// engineering_signal) and are edited from the dashboard; see src/rules.js.

/** "React Developer - Pakistan Tech Recruiter" is a developer's job, whoever put it up, and so is a "Front End Consultant". */
const HANDS_ON = /\b(?:software|web|front[-\s]?end|back[-\s]?end|full[-\s]?stack|javascript|typescript|react|vue|angular|node(?:\.?js)?|php|mern|mean)\s+(?:\p{L}+\s+)?(?:engineer|developer|consultant|architect|programmer)\b(?!\s+(?:platform|tools|experience|productivity|relations|advocate|marketing|recruit))/iu;

/** Whether a job is in your line of work, by its title, and by its tags and the start of its text for the signals of it. */
export function classifyRole(title, tags = [], description = '') {
  const r = activeRules();
  const titleStr = title || '';
  const nonEng = titleStr.match(r.non_engineering ?? /$^/);
  if (r.non_engineering && nonEng && !HANDS_ON.test(titleStr)) {
    return { keep: false, reason: `non-engineering role title ("${nonEng[0].trim()}")` };
  }
  const stack = r.stack_exclude && titleStr.match(r.stack_exclude);
  if (stack) {
    return { keep: false, reason: `non-JS/TS stack ("${stack[0].trim()}")` };
  }
  const combined = `${titleStr} ${tags.join(' ')} ${description.slice(0, 500)}`;
  if (r.engineering_signal && !r.engineering_signal.test(combined)) {
    return { keep: false, reason: 'no software engineering signals' };
  }
  return { keep: true, reason: null };
}
