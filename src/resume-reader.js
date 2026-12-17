// A resume's lines as Navlen's resume: who you are, your skills, jobs and schools. It goes by what resumes
// have in common (the usual headings, dates beside every job, words like "Engineer" in a title), without
// AI, so nothing about you leaves this computer. It can be wrong, so you check it before it's saved; what
// it isn't sure of comes back as notes.
import { escapeRe, stripAccents } from './words.js';
import { skillsIn } from './skills.js';
import { DATE, RANGE, readFileLines } from './resume-file.js';
import { countriesIn } from './countries.js';

// --- sections -----------------------------------------------------------------------------------------

const AND = '(?: (?:and|or) )';
const HEADINGS = Object.entries({
  contact: 'contact(?: (?:details|info|information|me))?|personal (?:details|information|info)',
  summary: `(?:(?:professional|career|executive|personal|my) )?(?:summary|profile|overview|statement|objective)|about(?: me)?|introduction|professional summary${AND}objective`,
  skills: `(?:(?:technical|core|key|professional|relevant|top|main|it|computer|hard|other) )*(?:skills?|competenc(?:y|ies)|expertise|technologies|proficienc(?:y|ies)|tech(?:nology)? stack|tools|toolbox|strengths)(?:${AND}(?:(?:technical|core|key) )?(?:skills|tools|technologies|expertise|competencies|abilities|interests|knowledge))?|skills? (?:summary|set|matrix)|areas of expertise|programming languages|languages${AND}(?:frameworks|tools|technologies)`,
  experience: '(?:(?:professional|work|relevant|career|employment|industry|job|previous|technical|engineering|software) )*(?:experiences?|history|employment)|career|positions(?: held)?|professional background|work',
  education: `(?:academic )?(?:education|qualifications?)(?:${AND}(?:training|certifications?|qualifications?|certificates|credentials))?|academic (?:background|history)|educational? (?:background|history|qualifications?)|studies`,
  certifications: `(?:(?:professional|relevant|technical) )?(?:certifications?|certificates?|licen[sc]es?|credentials|courses|courses taken|trainings?)(?:${AND}(?:certifications?|certificates?|courses|trainings?|licen[sc]es?|awards))?`,
  languages: '(?:spoken |foreign |human )?languages?(?: skills| spoken)?',
  other: `(?:(?:personal|side|selected|key|notable|academic|relevant|open source|major|recent) )*projects?|open source(?: (?:contributions?|work))?|contributions|publications?|(?:key )?achievements|accomplishments|(?:honou?rs|awards|achievements|prizes)(?:${AND}(?:honou?rs|awards|achievements|recognition|scholarships))?|volunteer(?:ing)?(?: (?:experience|work))?|(?:interests|hobbies)(?:${AND}(?:interests|hobbies))?|references?|(?:extra ?curricular )?activities|patents?|conferences|talks|(?:professional )?(?:memberships?|affiliations?)|additional info(?:rmation)?|research|teaching|military service|leadership`,
}).map(([key, pattern]) => [key, new RegExp(`^(?:${pattern})$`)]);

const SPOKEN = /\b(?:english|german|french|spanish|italian|portuguese|dutch|polish|russian|ukrainian|arabic|chinese|mandarin|cantonese|hindi|urdu|punjabi|bengali|bangla|tamil|telugu|marathi|gujarati|malayalam|kannada|japanese|korean|turkish|swedish|norwegian|danish|finnish|greek|hebrew|persian|farsi|romanian|hungarian|czech|slovak|croatian|serbian|bulgarian|vietnamese|thai|indonesian|malay|filipino|tagalog|swahili|afrikaans|zulu|xhosa|yoruba|igbo|hausa|amharic|pashto|sindhi|nepali|sinhala|catalan|native|fluent|mother tongue)\b/i;
const plain = (text) => stripAccents(text).toLowerCase().replace(/[&/]/g, ' and ').replace(/[^a-z]+/g, ' ').trim();
const isLoud = (text) => /\p{Lu}/u.test(text) && !/\p{Ll}/u.test(text);

/** The section a line opens, or null when it isn't a heading. */
function headingOf(line) {
  if (line.isItem || line.text.length > 48 || /\d|@/.test(line.text)) return null;
  const name = plain(line.text);
  return name ? HEADINGS.find(([, re]) => re.test(name))?.[0] ?? null : null;
}

/** [{ key, title, lines }], starting with what comes before the first heading ('head'). */
function sectionsOf(lines) {
  const sections = [{ key: 'head', title: '', lines: [] }];
  const name = nameLine(lines);
  let look = null; // how a main heading looks in this resume
  // Where all the headings are in capitals, so are the ones that aren't known here.
  const known = lines.filter(headingOf);
  const loudSize = known.length > 1 && known.every((l) => isLoud(l.text)) ? known[0].size ?? 0 : null;
  const isUnknownHeading = (l) => loudSize != null && isLoud(l.text) && !l.isItem && (l.size ?? 0) >= loudSize - 0.6 && l !== name && /^[\p{Lu}&/' -]{8,48}$/u.test(l.text) && / /.test(l.text);
  lines.forEach((line, i) => {
    const now = sections.at(-1);
    let key = headingOf(line) ?? (['experience', 'head'].includes(now.key) || !isUnknownHeading(line) ? null : 'other');
    const next = lines[i + 1];
    // Inside a section of skills, "Languages" names a group of them.
    if (key === 'languages' && next && !SPOKEN.test(next.text) && (now.key === 'skills' || skillsIn(next.text).length)) key = now.key === 'skills' ? null : 'skills';
    if (key === 'skills' && now.key === 'skills') key = null; // "Tools" among the skills
    // "Key achievements" or "Technologies" under a job isn't a heading of the resume.
    if (key && now.key === 'experience' && now.lines.length && look) {
      if ((look.size && line.size && line.size < look.size - 0.6) || (look.isLoud && !isLoud(line.text)) || /:$/.test(line.text)) key = null;
    }
    // LinkedIn's PDF has a column with skills first; your name comes after it.
    if (line === name && now.key !== 'head') { sections.push({ key: 'head', title: '', lines: [line] }); return; }
    if (!key) { now.lines.push(line); return; }
    if (key === 'experience') look = { size: line.size, isLoud: isLoud(line.text) };
    sections.push({ key, title: line.text.replace(/:$/, ''), lines: [] });
  });
  return sections;
}

// --- dates ----------------------------------------------------------------------------------------------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SEASONS = { spring: 3, summer: 6, autumn: 9, fall: 9, winter: 12 };

/** "March 2022", "03/2022" and "2022-03" as { year, month }; "2022" has no month. */
function pointOf(text, yearOf = null) {
  const t = text.toLowerCase();
  const year = Number(/(?:19|20)\d{2}/.exec(t)?.[0]) || (/['’](\d{2})/.exec(t) && 2000 + Number(/['’](\d{2})/.exec(t)[1])) || yearOf;
  const word = MONTHS.findIndex((m) => new RegExp(`\\b${m}`, 'i').test(t)) + 1;
  const season = SEASONS[Object.keys(SEASONS).find((s) => t.includes(s))];
  const number = Number(/(?:^|\D)(\d{1,2})\s*[/.]\s*(?:19|20)\d{2}/.exec(t)?.[1] ?? /(?:19|20)\d{2}[-/.](\d{2})/.exec(t)?.[1]);
  return { year, month: word || season || number || null };
}
const written = ({ year, month }) => (month ? `${MONTHS[month - 1]} ${year}` : String(year));

/** The time a line names: { from, to, start, end }, or null. The last two count months. */
function rangeIn(text) {
  const m = RANGE.exec(text)?.groups;
  if (!m) return null;
  const isNow = m.since || !/\d/.test(m.to);
  const to = isNow ? null : pointOf(m.to);
  const from = pointOf(m.since ?? m.from, to?.year);
  if (!from.year) return null;
  const now = new Date();
  return {
    from: written(from), to: isNow ? 'Present' : written(to),
    start: from.year * 12 + (from.month ?? 1) - 1,
    end: isNow ? now.getFullYear() * 12 + now.getMonth() : to.year * 12 + (to.month ?? (to.year === from.year ? 12 : 1)) - 1,
  };
}
/** "Intern, Acme   Summer 2022": a job with one date, at the end of its line or on a line of its own. */
function onceIn(text) {
  const said = DATE.exec(text)?.[0];
  if (!said || !new RegExp(`(?:^|[\\t|,(·•–—-])\\s*${escapeRe(said)}\\s*\\)?$`).test(text)) return null;
  const at = pointOf(said);
  const start = at.year * 12 + (at.month ?? 1) - 1;
  const isSeason = /^\p{L}+\s/u.test(said) && Object.keys(SEASONS).some((s) => said.toLowerCase().startsWith(s));
  const end = isSeason ? start + 2 : at.month ? start : start + 11;
  return { from: written(at), to: isSeason ? written({ year: Math.floor(end / 12), month: (end % 12) + 1 }) : written(at), start, end };
}
const timeIn = (text) => rangeIn(text) ?? onceIn(text);

const LENGTH = /[([·,]?\s*\b\d+\+?\s*(?:years?|yrs?|months?|mos?)\b(?:[,\s]*(?:and\s*)?\d+\s*(?:months?|mos?)\b)?\s*[)\]]?/gi;
const withoutDates = (text) => (RANGE.test(text) ? text.replace(RANGE, '\t') : onceIn(text) ? text.replace(DATE, '\t') : text).replace(LENGTH, '').replace(/\(\s*\)|\[\s*\]/g, '').replace(/[\s,|·•–—-]+$/, '').replace(/^[\s,|·•–—-]+/, '').trim();

// --- what a piece of text is ----------------------------------------------------------------------------

const TITLE = /\b(?:engineer|developer|programmer|architect|manager|lead|leader|designer|analyst|consultant|intern(?:ship)?|trainee|apprentice|director|administrator|scientist|specialist|tester|head of|officer|c[teipo]o|vp|president|founder|co-?founder|owner|freelancer?|contractor|coordinator|associate|assistant|technician|teacher|tutor|lecturer|researcher|writer|editor|support|representative|executive|accountant|recruiter|strategist|sysadmin|devops|sre|qa|full[- ]?stack|principal|advisor|mentor|instructor|producer|expert|operator|supervisor|partner|werkstudent|student)\b/i;
const FORM = /^(?:full|part)[- ]?time$|^(?:contract|permanent|temporary|freelance|remote|hybrid|on-?site|internship|self-?employed)(?:\s*\/\s*\w+)?$/i;
const DEGREE = /\b(?:b\.? ?sc|bsc|bs|b\.s|ba|b\.a|b\.? ?eng|b\.? ?tech|b\.? ?com|bcs|bscs|bsse|bit|bachelor'?s?|m\.? ?sc|msc|ms|m\.s|ma|m\.a|m\.? ?eng|m\.? ?tech|mcs|mscs|master'?s?|mba|ph\.? ?d|doctor(?:ate)?|diploma|associate'?s?|degree|certificate|high school|secondary|intermediate|matric(?:ulation)?|a-?levels?|o-?levels?|abitur|fsc|hsc|ssc|licence|foundation|bootcamp|major)\b/i;
const SCHOOL = /(?<!\p{L})(?:univers\p{L}+|college|institut\p{L}*|school|academy|pol[iy]t[eé]\p{L}+|\p{L}*hochschule|école|escuela|faculty|eth|mit|campus)(?!\p{L})/iu;

const COUNTRIES = (() => {
  const names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
  const found = new Set(['usa', 'us', 'u.s.', 'u.s.a.', 'uk', 'u.k.', 'uae', 'england', 'scotland', 'wales', 'northern ireland', 'the netherlands', 'holland', 'czech republic', 'turkey', 'south korea', 'korea', 'russia', 'hong kong', 'ksa']);
  const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  for (const a of letters) for (const b of letters) {
    const name = names.of(a + b);
    if (name) found.add(name.toLowerCase());
  }
  return found;
})();
const isCountry = (text) => COUNTRIES.has(text.trim().toLowerCase().replace(/\.$/, ''));
/** "Berlin, Germany", "Austin, TX", "Remote", "Portugal": a place, as it's written at the end of a line. */
function isPlace(text) {
  const t = text.trim().replace(/[()]/g, '').replace(/\s*[-–,/]?\s*\b(?:remote|hybrid|on-?site)\b\s*/i, '').trim();
  if (!t) return true;
  const parts = t.split(',').map((s) => s.trim());
  if (parts.length > 3 || !parts.every((p) => /^\p{Lu}[\p{L}.' -]{1,30}$/u.test(p))) return false;
  return isCountry(parts.at(-1)) || (parts.length > 1 && /^[A-Z]{2}$/.test(parts.at(-1)));
}

const LEGAL = /^(?:inc|llc|ltd|limited|gmbh|ag|b\.?v|s\.?a|s\.?r\.?l|corp|co|plc|pvt|pty|llp|oy|ab|as)\b\.?/i;
/** Pieces between commas. "Acme, Inc." is one. */
const byComma = (text) => text.split(/,\s+/).reduce((out, p) => { if (out.length && LEGAL.test(p)) out[out.length - 1] += `, ${p}`; else out.push(p); return out; }, []).map((p) => p.trim()).filter(Boolean);
const byMark = (text) => text.split(/\t|\s*[|•·]\s*|\s+[–—-]\s+|\s+@\s*|\s*\/\/\s*/).map((s) => s.trim().replace(/^[,;:]+|[,;:]+$/g, '').trim()).filter(Boolean);
/** Two names at the end of a piece that are a place are taken off: "Acme Pay, Berlin, Germany". */
function withoutPlace(text) {
  const parts = byComma(text);
  for (const n of [2, 1]) if (parts.length > n && isPlace(parts.slice(-n).join(', '))) return parts.slice(0, -n).join(', ');
  return text.replace(/\s*\(([^)]*)\)$/, (all, inside) => (isPlace(inside) || FORM.test(inside) ? '' : all));
}

// --- jobs -------------------------------------------------------------------------------------------------

const STACK = /^(?:key )?(?:tech(?:nolog(?:y|ies)|nical)?(?: stack| skills| environment)?|stack|tools(?: (?:and|&) technologies)?|environment|skills(?: used)?|keywords|technologies used|built with)\s*[:–-]\s*(.+)/i;
const LABEL = /^(?:key |main |core )?(?:responsibilit(?:y|ies)|achievements?|accomplishments|duties|highlights|contributions?|projects?|description|role)\s*(?:and achievements)?\s*:?$/i;
const DOING = /^(?:\p{Lu}\p{L}+ed|Built|Led|Wrote|Ran|Made|Grew|Drove|Kept|Took|Won|Set up|Cut|Brought|Taught|Oversaw|Building|Leading|Working|Developing)\s/u;
/** What somebody did, rather than a title, an employer or a date. */
function isSentence(line) {
  if (line.isItem || line.text.length > 110) return true;
  const words = line.text.split(/\s+/).length;
  return words >= 4 && ((/[.;]$/.test(line.text) && !/\b(?:inc|ltd|corp|co|llc|pvt|bros)\.$/i.test(line.text)) || (DOING.test(line.text) && !timeIn(line.text)));
}

/** Title and employer from the words over a job. */
function titleAndCompany(texts) {
  const pieces = texts.flatMap((text) => {
    const at = /^(.+?)\s+(?:at|@|with|for)\s+(\p{Lu}.*)$/u.exec(text);
    return at && TITLE.test(at[1]) ? [at[1], at[2]] : byMark(text);
  }).filter((p) => !isPlace(p) || /^[^,]+,[^,]+,/.test(p)).map(withoutPlace).filter((p) => p && !isPlace(p) && !FORM.test(p));
  let t = pieces.findIndex((p) => TITLE.test(p));
  if (t < 0) return { title: '', company: pieces[0] ?? '', rest: pieces.slice(1) };
  const others = pieces.filter((_, i) => i !== t);
  if (others.length) return { title: pieces[t], company: others.find((p) => !TITLE.test(p)) ?? others[0], rest: [] };
  // Both in one piece: "Software Engineer, Acme Pay" or the other way round.
  const parts = byComma(pieces[t]);
  t = parts.findIndex((p) => TITLE.test(p));
  if (parts.length === 1) return { title: parts[0], company: '', rest: [] };
  return t === 0 ? { title: parts[0], company: parts.slice(1).join(', '), rest: [] } : { title: parts.slice(t).join(', '), company: parts.slice(0, t).join(', '), rest: [] };
}

function jobsIn(all) {
  // Indented under another line, without dates or a title of its own, is an item even when no bullet shows.
  const lines = all.map((l) => ({ ...l }));
  lines.forEach((l, i) => {
    const over = lines[i - 1];
    if (l.isItem || !over || l.indent < 5 || l.indent > 50 || timeIn(l.text)) return;
    l.isItem = over.isItem ? Math.abs(over.indent - l.indent) < 3 : l.indent > over.indent + 4 && !(TITLE.test(l.text) && l.text.length < 60 && !/\.$/.test(l.text));
  });
  // A job starts with its dates. The words around them, up to the sentences, are its title and employer.
  const kinds = lines.map((l) => (!l.isItem && timeIn(l.text) && l.text.length < 130 ? 'date' : isSentence(l) || STACK.test(l.text) || LABEL.test(l.text) ? 'text' : 'name'));
  const isOnlyPlace = (l) => isPlace(withoutDates(l.text));
  const dates = kinds.flatMap((k, i) => (k === 'date' ? [i] : []));
  const before = (i) => { let n = i; while (n > 0 && kinds[n - 1] === 'name') n -= 1; return n; };
  // How many lines stand over the dates in this resume: as many as over the first.
  const usual = dates.length ? lines.slice(before(dates[0]), dates[0]).filter((l) => !isOnlyPlace(l)).length : 0;
  const starts = dates.map((i, n) => {
    const floor = n ? dates[n - 1] + 1 : 0;
    const top = Math.max(before(i), floor);
    if (top > floor || !n) return Math.max(top, i - Math.max(usual, 1) - 1) === top ? top : i - usual; // sentences stand in between
    let first = i;
    for (let taken = 0; first > top && taken < usual; first--) if (!isOnlyPlace(lines[first - 1])) taken += 1;
    return first;
  });
  const jobs = starts.map((from, n) => {
    const own = lines.slice(from, starts[n + 1] ?? lines.length);
    const at = dates[n] - from;
    const head = own.slice(0, at + 1);
    let i = at + 1;
    while (i < own.length && !isSentence(own[i]) && !STACK.test(own[i].text) && !LABEL.test(own[i].text) && i - at <= 3) head.push(own[i++]);
    const { start, end, from: since, to } = timeIn(own[at].text);
    const names = titleAndCompany(head.map((l) => withoutDates(l.text)).filter(Boolean));
    const keywords = [];
    const highlights = [];
    for (const line of own.slice(i)) {
      const stack = STACK.exec(line.text)?.[1];
      if (stack) keywords.push(...listIn(stack));
      else if (!LABEL.test(line.text) && !isOnlyPlace(line)) highlights.push(line.text);
    }
    return { title: names.title, company: names.company, from: since, to, start, end, keywords, highlights };
  });
  // One employer, several titles: the employer's line has dates of its own, or stands only over the first.
  for (let n = 0; n < jobs.length; n++) {
    const [job, next, last] = [jobs[n], jobs[n + 1], jobs[n - 1]];
    if (!job.title && job.company && !job.highlights.length && next?.title && !next.company) {
      for (let k = n + 1; k < jobs.length && jobs[k].title && !jobs[k].company; k++) jobs[k].company = job.company;
      jobs.splice(n--, 1);
    } else if (job.title && !job.company && last?.company) job.company = last.company;
  }
  return jobs;
}

// --- skills ------------------------------------------------------------------------------------------------

/** A list with commas, bars or dots between, where "AWS (S3, Lambda)" is one item. */
function listIn(text) {
  const out = [''];
  let depth = 0;
  for (const c of text) {
    if (c === '(') depth += 1;
    if (c === ')') depth = Math.max(0, depth - 1);
    if (!depth && /[,;|•·\t]/.test(c)) out.push('');
    else out[out.length - 1] += c;
  }
  return out.map((s) => s.trim().replace(/^(?:and|&)\s+/i, '').replace(/\.$/, '').trim()).filter((s) => s && s.length <= 60);
}

const KNOWN_GROUPS = { 'programming languages': 'languages', languages: 'languages', 'front end': 'frontend', frontend: 'frontend', 'back end': 'backend', backend: 'backend', databases: 'databases', database: 'databases', devops: 'devops', 'soft skills': 'soft', soft: 'soft', 'project management': 'projectManagement', collaboration: 'collaboration' };
const groupKey = (label) => KNOWN_GROUPS[plain(label)] ?? label.trim();

function skillGroups(lines) {
  const groups = new Map();
  const add = (key, items) => {
    const list = groups.get(key) ?? groups.set(key, []).get(key);
    for (const item of items) if (!list.some((x) => x.toLowerCase() === item.toLowerCase())) list.push(item);
  };
  let current = null;
  lines.forEach((line, i) => {
    const named = /^([^:,;|•]{2,44}?)\s*(?::|\t|\s[–—-]\s)\s*(.+)$/.exec(line.text);
    const isNamed = named && (/:/.test(line.text.slice(0, named[1].length + 3)) || (listIn(named[2]).length > 1 && !skillsIn(named[1]).length));
    if (isNamed) { current = groupKey(named[1]); add(current, listIn(named[2])); return; }
    const items = listIn(line.text.replace(/:$/, ''));
    const next = lines[i + 1];
    // A name on a line of its own, over its list.
    if (items.length === 1 && !line.isItem && next && !/:/.test(next.text) && (/:$/.test(line.text) || (listIn(next.text).length > 1 && !skillsIn(line.text).length))) { current = groupKey(items[0]); add(current, []); return; }
    if (line.text.length > 160 && items.length < 4) return; // a sentence about skills, not a list of them
    add(current ??= 'Skills', items);
  });
  return Object.fromEntries([...groups].filter(([, items]) => items.length));
}

// --- schools and certificates -----------------------------------------------------------------------------

function schoolsIn(lines) {
  const schools = [];
  let now = null;
  const open = () => { now = { degree: '', institution: '', years: '', note: '' }; schools.push(now); };
  for (const line of lines) {
    const range = rangeIn(line.text);
    const single = !range && DATE.exec(line.text)?.[0];
    const years = range ? `${range.from} – ${range.to}` : single ? written(pointOf(single)) : '';
    if (years && now?.years) open();
    const rest = withoutDates(single ? line.text.replace(DATE, '\t') : line.text).replace(/\(?\b(?:(?:expected|anticipated|est\.?)\s*)?(?:graduat(?:ed|ion|ing)|expected|anticipated|class of)\b\s*(?:date|in)?\s*:?\s*\)?/gi, '').trim();
    const pieces = byMark(rest).flatMap((p) => (DEGREE.test(p) && SCHOOL.test(p) ? byComma(p) : [withoutPlace(p)])).filter((p) => !isPlace(p));
    let isFirst = true;
    for (const piece of pieces) {
      const kind = /\b(?:c?gpa|grade|honou?rs|distinction|thesis|coursework|modules|first class|cum laude)\b/i.test(piece) || isSentence(line) ? 'note'
        : SCHOOL.test(piece) && !(now?.institution && DEGREE.test(piece)) ? 'institution' : DEGREE.test(piece) ? 'degree' : null;
      if (!now || (isFirst && kind && kind !== 'note' && now[kind] && ((now.degree && now.institution) || now.years))) open();
      isFirst = false;
      const key = kind ?? (!now.degree ? 'degree' : !now.institution ? 'institution' : 'note');
      now[key] = [now[key], piece].filter(Boolean).join(', ');
    }
    if (years) { if (!now) open(); now.years = years; }
  }
  return schools.filter((s) => s.degree || s.institution);
}

const ISSUER = /\b(?:amazon|aws|google|microsoft|oracle|coursera|udemy|scrum|meta|ibm|cisco|hashicorp|linux foundation|cncf|mongodb|edx|linkedin|salesforce|pmi|comptia|red hat|udacity|pluralsight|hackerrank|freecodecamp|isaqb|istqb|atlassian|databricks|snowflake)\b/i;
function certificatesIn(all) {
  let lines = all.filter((l) => l.text.length < 200);
  // The name on one line, who gave it and when on the next.
  const hasDate = (l) => DATE.test(l.text);
  if (lines.length > 1 && lines.length % 2 === 0 && lines.every((l, i) => !l.isItem && hasDate(l) === (i % 2 === 1))) {
    lines = lines.filter((_, i) => i % 2 === 0).map((l, i) => ({ ...l, text: `${l.text}\t${lines[2 * i + 1].text}` }));
  }
  return lines.map(({ text }) => {
    const credentialId = /\b(?:credential )?id\s*[:#]?\s*([A-Z0-9][\w-]{3,})/i.exec(text)?.[1] ?? '';
    const date = DATE.exec(text)?.[0];
    const rest = withoutDates((date ? text.replace(DATE, '\t') : text).replace(/[(,]?\s*\b(?:credential )?id\s*[:#]?\s*[A-Z0-9][\w-]{3,}\)?/i, '')).replace(/\b(?:issued|completed|expires?)\b:?/gi, '');
    let [name, ...more] = rest.split(/\t|\s*[|•·]\s*|\s+—\s+|\s+by\s+|,\s+(?!\d)/).map((s) => s.trim()).filter(Boolean);
    const dash = /^(.+)\s+[–-]\s+([^–]+)$/.exec(name ?? '');
    if (!more.length && dash && ISSUER.test(dash[2])) [name, more] = [dash[1], [dash[2]]];
    return { name: name ?? '', issuer: more.join(', '), date: date ? written(pointOf(date)) : '', credentialId };
  }).filter((c) => /\p{L}{2}/u.test(c.name));
}

// --- who you are ---------------------------------------------------------------------------------------------

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/u;
const PHONE = /(?<![\p{L}\d/.-])(?:\+|00)?\(?\d[\d\s().-]{7,17}\d(?![\d/])/u;
const LINKEDIN = /(?:[a-z]{2,3}\.)?linkedin\.com\/(?:in|pub)\/[\p{L}\p{N}%._-]+/iu;

/** The line with your name: the largest of the first page's, or the first that looks like one. */
function nameLine(lines) {
  const told = lines.slice(0, 20).find((l) => /^(?:full )?name\s*:\s*\p{Lu}/iu.test(l.text));
  if (told) return told;
  const some = lines.slice(0, 60).filter((l) => !l.isItem && !headingOf(l) && !TITLE.test(l.text) && !SCHOOL.test(l.text) && !isPlace(l.text) && !/^(?:curriculum vitae|r[ée]sum[ée]|cv)\b/i.test(l.text)
    && /^\p{Lu}[\p{L}.'’-]*(?:\s+(?:\p{Lu}[\p{L}.'’-]*|de|da|del|van|von|der|bin|al|el|la|di|du|dos)){1,5}(?:\s*[,(|].*)?$/u.test(l.text.split('\t')[0]));
  const first = some.filter((l) => lines.indexOf(l) < 8);
  const largest = Math.max(0, ...some.map((l) => l.size ?? 0));
  return (largest && some.find((l) => l.size === largest && (first.includes(l) || l.size > 1.3 * median(lines)))) || first[0] || null;
}
const median = (lines) => lines.map((l) => l.size ?? 0).sort((a, b) => a - b)[Math.floor(lines.length / 2)];
const asName = (text) => {
  const name = text.replace(/^(?:full )?name\s*:\s*/i, '').split(/\t|\s*[,(|]/)[0].trim();
  return isLoud(name) ? name.toLowerCase().replace(/(?<![\p{L}'’])\p{L}|(?<=['’-])\p{L}(?=\p{L}{2})/gu, (c) => c.toUpperCase()) : name;
};

const list = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

/** "Austin, TX" doesn't name the country, and Navlen goes by it. */
function withCountry(place) {
  if (!place || isCountry(place.split(',').at(-1))) return place;
  const [country, ...more] = countriesIn(place);
  return country && !more.length ? `${place}, ${country}` : place;
}

/** Years with a job, counting months with two jobs once. */
export function yearsIn(jobs) {
  let [months, until] = [0, 0];
  for (const { start, end } of [...jobs].sort((a, b) => a.start - b.start)) {
    const from = Math.max(start, until);
    if (end >= from) { months += end - from + 1; until = end + 1; }
  }
  return Math.floor(months / 12);
}

/** Lines → { resume, notes }: a resume like resume.example.json, and what to look at first. */
export function readResumeLines({ lines, links = [] }) {
  const sections = sectionsOf(lines);
  const of = (...keys) => sections.filter((s) => keys.includes(s.key)).flatMap((s) => s.lines);
  const notes = [];
  const top = of('head', 'contact');
  const named = nameLine(lines);
  const everything = lines.map((l) => l.text).join('\n');
  const reach = `${links.join('\n')}\n${top.map((l) => l.text).join('\n')}\n${everything}`;

  const phone = top.map((l) => PHONE.exec(l.text.replace(EMAIL, ' ').replace(RANGE, ' '))?.[0]).find((p) => p && p.replace(/\D/g, '').length >= 8) ?? '';
  const pieces = top.filter((l) => l !== named).flatMap((l) => l.text.split(/\t|\s*[|•·◦]\s*|\s+[–—-]\s+|\s{2,}/))
    .map((p) => p.replace(/^(?:(?:address|location|city|based in|lives in)\s*:?|[\p{L} ]{3,12}:)\s*/iu, '').replace(EMAIL, '').replace(PHONE, '').replace(/^[\s,;]+|[\s,;]+$/g, '')).filter(Boolean);
  const place = pieces.find((p) => p.includes(',') && isPlace(p)) ?? pieces.find((p) => isPlace(p) && isCountry(p))
    ?? pieces.map((p) => byComma(p).slice(-2).join(', ')).find((p) => p.includes(',') && isPlace(p)) ?? '';

  const jobs = jobsIn(of('experience'));
  const experience = jobs.map(({ start, end, keywords, ...job }) => ({
    ...job, keywords: [...new Set([...keywords, ...skillsIn([job.title, ...job.highlights].join('\n')).map((s) => s.skill.name)])].slice(0, 20),
  }));
  const skills = skillGroups(of('skills'));
  const spoken = of('languages').flatMap((l) => listIn(l.text));
  if (spoken.length) skills['Spoken languages'] = spoken;
  if (!Object.keys(skills).some((k) => k !== 'Spoken languages')) {
    const used = skillsIn(everything).map((s) => s.skill.name);
    if (used.length) {
      skills.Skills = used;
      notes.push({ at: 'skills', text: 'There was no list of skills, so these are the ones your jobs name.' });
    }
  }

  const summaries = of('summary').length ? of('summary') : top.filter((l) => l !== named && l.text.length > 110);
  let summary = summaries.map((l) => l.text).join(' ').trim();
  const told = Number(/\b(\d{1,2})\+?\s*(?:years?|yrs)\b/i.exec(summary)?.[1]);
  const yearsOfExperience = told > 0 && told < 50 ? told : yearsIn(jobs);
  if (!summary && experience.length) {
    const best = Object.entries(skills).filter(([k]) => k !== 'Spoken languages').flatMap(([, items]) => items).slice(0, 5);
    summary = `${experience[0].title || 'Professional'} with ${yearsOfExperience || 'less than one'} ${yearsOfExperience === 1 || !yearsOfExperience ? 'year' : 'years'} of experience${best.length ? ` in ${list(best)}` : ''}.`;
    notes.push({ at: 'summary', text: 'There was no summary, so this one is put together from your jobs and skills. Say it in your own words.' });
  }

  const resume = {
    name: named ? asName(named.text) : '',
    email: EMAIL.exec(reach)?.[0] ?? '',
    phone: phone.replace(/\s+/g, ' ').trim(),
    linkedin: (LINKEDIN.exec(reach)?.[0] ?? '').replace(/^www\./, ''),
    location: withCountry(place),
    yearsOfExperience,
    summary,
    skills,
    experience,
    education: schoolsIn(of('education')),
    certifications: certificatesIn(of('certifications')),
  };

  const odd = resume.experience.filter((e) => !e.title || !e.company).length;
  if (odd) notes.push({ at: 'experience', text: odd === 1 ? "One job has no title or no employer that Navlen could find." : `${odd} jobs have no title or no employer that Navlen could find.` });
  const left = [...new Set(sections.filter((s) => s.key === 'other' && s.lines.length && !/interest|hobb|referenc|activit|additional/i.test(s.title)).map((s) => (isLoud(s.title) ? s.title.charAt(0) + s.title.slice(1).toLowerCase() : s.title)))];
  if (left.length) notes.push({ at: 'experience', text: `Not taken over: ${list(left)}. Put what matters for a job under the job it belongs to.` });
  return { resume, notes };
}

/** A PDF or Word file → { resume, notes }. */
export const readResumeFile = async (file) => readResumeLines(await readFileLines(file));
