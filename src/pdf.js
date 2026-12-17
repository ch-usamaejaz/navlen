import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { loadResume, pickProfile } from './profiles.js';
import { keywordPattern } from './kit.js';

// The standard PDF fonts only draw Windows-1252 characters. Anything else is swapped for a
// near equivalent (accents dropped, arrows spelled out) or left out, so text edited in the
// dashboard can't make an export fail.
const CP1252_EXTRA = new Set([0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160,
  0x2039, 0x0152, 0x017d, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161,
  0x203a, 0x0153, 0x017e, 0x0178]);
const SUBSTITUTES = {
  '\u2192': '->', '\u2190': '<-', '\u2194': '<->', '\u21d2': '=>', '\u2264': '<=', '\u2265': '>=', '\u2260': '!=',
  '\u2212': '-', '\u2010': '-', '\u2011': '-', '\u2012': '-', '\u2015': '-', '\u2009': ' ', '\u200a': ' ',
  '\u202f': ' ', '\u2007': ' ', '\u2032': "'", '\u2033': '"', '\u2713': '', '\u2714': '',
};
const drawable = (cp) => (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff) || CP1252_EXTRA.has(cp);

export function toWinAnsi(text) {
  let out = '';
  for (const ch of String(text ?? '')) {
    const cp = ch.codePointAt(0);
    if (drawable(cp) || ch === '\n') out += ch;
    else if (ch === '\t') out += ' ';
    else if (ch in SUBSTITUTES) out += SUBSTITUTES[ch];
    else {
      const base = ch.normalize('NFD').replace(/\p{M}/gu, '');
      if (base && base !== ch && [...base].every((c) => drawable(c.codePointAt(0)))) out += base;
    }
  }
  return out;
}

function winAnsiDeep(v) {
  if (typeof v === 'string') return toWinAnsi(v);
  if (Array.isArray(v)) return v.map(winAnsiDeep);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, winAnsiDeep(x)]));
  return v;
}

const PAGE = [612, 792];

export async function buildCoverLetterPdf({ job, coverLetter }) {
  const r = winAnsiDeep(await loadResume(pickProfile(job || {})));
  const doc = await PDFDocument.create();
  let page = doc.addPage(PAGE);
  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const helvBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const MARGIN_X = 54;
  const MARGIN_TOP = 54;
  const MAX_WIDTH = 612 - MARGIN_X * 2;

  let y = 792 - MARGIN_TOP;

  for (const l of wrap(r.name || '', helvBold, 18, MAX_WIDTH)) {
    page.drawText(l, { x: MARGIN_X, y, size: 18, font: helvBold, color: rgb(0.1, 0.1, 0.1) });
    y -= 22;
  }

  const contact = contactLines([r.email, r.phone, r.linkedin], helv, 9.5, MAX_WIDTH);
  contact.forEach((l, i) => page.drawText(l, { x: MARGIN_X, y: y - i * 13, size: 9.5, font: helv, color: rgb(0.3, 0.3, 0.3) }));
  y -= 28 + Math.max(0, contact.length - 2) * 13; // two lines fit above the rule

  page.drawLine({ start: { x: MARGIN_X, y }, end: { x: 612 - MARGIN_X, y }, thickness: 0.5, color: rgb(0.8, 0.8, 0.8) });
  y -= 22;

  const today = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  page.drawText(today, { x: MARGIN_X, y, size: 10, font: helv, color: rgb(0.4, 0.4, 0.4) });
  y -= 18;

  if (job?.company) {
    const re = toWinAnsi(`Re: ${job.title || 'Open Role'} — ${job.company}`);
    for (const l of wrap(re, helvBold, 11, MAX_WIDTH)) {
      page.drawText(l, { x: MARGIN_X, y, size: 11, font: helvBold, color: rgb(0.1, 0.1, 0.1) });
      y -= 14;
    }
    y -= 8;
  }

  // Long letters continue on a second page instead of being cut off.
  const lines = wrapParagraphs(toWinAnsi(coverLetter), helv, 11, MAX_WIDTH);
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  for (const line of lines) {
    if (y < 60) { page = doc.addPage(PAGE); y = 792 - MARGIN_TOP; }
    if (line) page.drawText(line, { x: MARGIN_X, y, size: 11, font: helv, color: rgb(0.15, 0.15, 0.15) });
    y -= 15;
  }

  return Buffer.from(await doc.save());
}

/** A letter's lines. A line break inside a paragraph stays, as on screen: your name goes under "Sincerely,". */
export function wrapParagraphs(text, font, size, maxWidth) {
  const out = [];
  for (const para of (text || '').split(/\n\s*\n/)) {
    for (const line of para.split('\n')) out.push(...wrap(line, font, size, maxWidth));
    out.push('');
  }
  return out;
}

/** A word that is wider than the line, like a long web address, in pieces that fit. */
function pieces(word, font, size, maxWidth) {
  if (font.widthOfTextAtSize(word, size) <= maxWidth) return [word];
  const out = [''];
  for (const ch of word) {
    if (out.at(-1) && font.widthOfTextAtSize(out.at(-1) + ch, size) > maxWidth) out.push('');
    out[out.length - 1] += ch;
  }
  return out;
}

function wrap(text, font, size, maxWidth) {
  if (!text.trim()) return [];
  const words = text.split(/\s+/).flatMap((w) => pieces(w, font, size, maxWidth));
  const lines = [];
  let cur = '';
  for (const w of words) {
    const candidate = cur ? `${cur} ${w}` : w;
    const width = font.widthOfTextAtSize(candidate, size);
    if (width > maxWidth && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = candidate;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Your contact details on as few lines as they need. A line ends between two of them, not inside a number. */
function contactLines(details, font, size, maxWidth) {
  const lines = [];
  for (const detail of details.filter(Boolean)) {
    const longer = lines.length ? `${lines.at(-1)}  ·  ${detail}` : '';
    if (longer && font.widthOfTextAtSize(longer, size) <= maxWidth) lines[lines.length - 1] = longer;
    else lines.push(...wrap(detail, font, size, maxWidth));
  }
  return lines;
}

/**
 * The resume as a PDF. With keywords (an application kit), the resume is used as edited and
 * the skills the keywords name are bold. With only a job, skills are reordered by how often
 * the posting mentions them.
 */
export async function buildResumePdf({ resume, job, keywords = null }) {
  const clean = winAnsiDeep(resume || (await loadResume(pickProfile(job || {}))));
  const shaped = keywords
    ? markKeywordSkills(clean, keywords)
    : job ? tailorResume(clean, job) : { ...clean, _matchedSkills: new Set() };
  const { _matchedSkills: matchedSkills = new Set(), ...r } = shaped;
  const doc = await PDFDocument.create();
  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const helvBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const helvOblique = await doc.embedFont(StandardFonts.HelveticaOblique);

  const MARGIN_X = 48;
  const MARGIN_TOP = 44;
  const MAX_WIDTH = 612 - MARGIN_X * 2;
  const INK = rgb(0.15, 0.15, 0.15);

  let page = doc.addPage(PAGE);
  let y = 792 - MARGIN_TOP;
  const room = (needed) => {
    if (y < needed) { page = doc.addPage(PAGE); y = 792 - MARGIN_TOP; }
  };
  const heading = (text) => {
    room(90); // keep a heading with at least a few lines of its section
    page.drawText(text, { x: MARGIN_X, y, size: 11, font: helvBold, color: INK });
    y -= 14;
  };
  const paragraph = (text, { font = helv, size = 9.5, indent = 0, hang = 0, color = rgb(0.2, 0.2, 0.2), lineHeight = 12 } = {}) => {
    const lines = wrap(text, font, size, MAX_WIDTH - indent - hang);
    lines.forEach((l, j) => {
      room(60);
      page.drawText(l, { x: MARGIN_X + indent + (j === 0 ? 0 : hang), y, size, font, color });
      y -= lineHeight;
    });
  };

  for (const l of wrap(r.name || '', helvBold, 20, MAX_WIDTH)) {
    page.drawText(l, { x: MARGIN_X, y, size: 20, font: helvBold, color: rgb(0.08, 0.08, 0.08) });
    y -= 22;
  }

  const contact = contactLines([r.email, r.phone, r.linkedin, r.location], helv, 9.5, MAX_WIDTH);
  contact.forEach((l, i) => page.drawText(l, { x: MARGIN_X, y: y - i * 12, size: 9.5, font: helv, color: rgb(0.3, 0.3, 0.3) }));
  y -= 18 + Math.max(0, contact.length - 2) * 12; // two lines fit above the rule

  page.drawLine({ start: { x: MARGIN_X, y }, end: { x: 612 - MARGIN_X, y }, thickness: 0.5, color: rgb(0.85, 0.85, 0.85) });
  y -= 14;

  if (r.summary) {
    heading('Summary');
    paragraph(r.summary, { size: 10, color: rgb(0.18, 0.18, 0.18), lineHeight: 13 });
    y -= 6;
  }

  const skillGroups = Object.entries(r.skills || {}).filter(([, v]) => Array.isArray(v) && v.length);
  if (skillGroups.length) {
    heading('Skills');
    for (const [k, v] of skillGroups) {
      const result = renderSkillLine(page, doc, categoryLabel(k) + ': ', v, matchedSkills, MARGIN_X, y, MAX_WIDTH, helv, helvBold);
      page = result.page;
      y = result.y;
    }
    y -= 6;
  }

  if (r.experience?.length) {
    heading('Experience');
    for (const e of r.experience) {
      room(100);
      paragraph(`${e.title}, ${e.company}`, { font: helvBold, size: 10.5, color: rgb(0.12, 0.12, 0.12), lineHeight: 13 });
      page.drawText(`${e.from} — ${e.to}`, { x: MARGIN_X, y, size: 9, font: helvOblique, color: rgb(0.45, 0.45, 0.45) });
      y -= 13;
      for (const b of e.highlights || []) paragraph(`• ${b}`, { hang: 10 });
      y -= 4;
    }
  }

  if (r.education?.length) {
    y -= 2;
    heading('Education');
    for (const ed of r.education) {
      paragraph([ed.degree, ed.institution].filter(Boolean).join(', '), { font: helvBold, size: 10, color: rgb(0.12, 0.12, 0.12), lineHeight: 13 });
      if (ed.years) {
        room(60);
        page.drawText(ed.years, { x: MARGIN_X, y, size: 9, font: helvOblique, color: rgb(0.45, 0.45, 0.45) });
        y -= 12;
      }
      if (ed.note) paragraph(ed.note);
      y -= 4;
    }
  }

  if (r.certifications?.length) {
    y -= 2;
    heading('Certifications');
    for (const c of r.certifications) {
      paragraph(`${c.name}${c.issuer ? ` — ${c.issuer}` : ''}${c.date ? ` (${c.date})` : ''}${c.credentialId ? `, ID ${c.credentialId}` : ''}`);
    }
  }

  return Buffer.from(await doc.save());
}

/** Mark the skills a kit's keywords name, for bold type. */
function markKeywordSkills(resume, keywords) {
  const patterns = keywords.map(keywordPattern).filter(Boolean);
  const matched = new Set();
  for (const items of Object.values(resume.skills || {})) {
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      const own = keywordPattern(item);
      if (patterns.some((re) => re.test(item)) || (own && keywords.some((k) => own.test(k)))) {
        matched.add(String(item).toLowerCase());
      }
    }
  }
  return { ...resume, _matchedSkills: matched };
}

// "projectManagement" → "Project management". The same as categoryLabel in web/src/format.js.
const SPELLED = { devops: 'DevOps', soft: 'Soft skills' };
function categoryLabel(key) {
  if (/^\p{Lu}|[ &/]/u.test(key)) return key;
  const words = String(key).replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').toLowerCase();
  return SPELLED[words] ?? words.charAt(0).toUpperCase() + words.slice(1);
}

const CATEGORY_ORDER = {
  frontend: ['frontend', 'languages', 'backend', 'databases', 'devops', 'projectManagement', 'collaboration', 'soft'],
  backend:  ['backend', 'databases', 'languages', 'frontend', 'devops', 'projectManagement', 'collaboration', 'soft'],
  fullstack:['frontend', 'backend', 'languages', 'databases', 'devops', 'projectManagement', 'collaboration', 'soft'],
  default:  ['languages', 'frontend', 'backend', 'databases', 'devops', 'projectManagement', 'collaboration', 'soft'],
};

function tailorResume(resume, job) {
  const jdText = `${job.title || ''} ${(job.tags || []).join(' ')} ${(job.description || '').slice(0, 6000)}`.toLowerCase();
  const keywordFreq = (term) => {
    const re = new RegExp(`\\b${term.replace(/[.+*?()[\]{}|\\^$]/g, '\\$&').replace(/\s+/g, '\\s+')}\\b`, 'gi');
    return (jdText.match(re) || []).length;
  };

  const matchedSkills = new Set();
  const skills = {};
  for (const [category, items] of Object.entries(resume.skills || {})) {
    if (!Array.isArray(items)) { skills[category] = items; continue; }
    const scored = items.map((item, idx) => {
      const score = keywordFreq(item);
      if (score > 0) matchedSkills.add(item.toLowerCase());
      return { item, idx, score };
    });
    scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
    skills[category] = scored.map((s) => s.item);
  }

  // Reorder categories so most relevant ones to this role appear first.
  const role = pickProfile(job);
  const desiredOrder = CATEGORY_ORDER[role] || CATEGORY_ORDER.default;
  const orderedSkills = {};
  for (const cat of desiredOrder) {
    if (skills[cat] !== undefined) orderedSkills[cat] = skills[cat];
  }
  for (const [cat, v] of Object.entries(skills)) {
    if (orderedSkills[cat] === undefined) orderedSkills[cat] = v;
  }

  return { ...resume, skills: orderedSkills, _matchedSkills: matchedSkills };
}

function renderSkillLine(page, doc, label, items, matched, x, y, maxWidth, helv, helvBold) {
  const SIZE = 9.5;
  const LINE_HEIGHT = 12;
  const INDENT = 8;
  if (y < 60) { page = doc.addPage([612, 792]); y = 792 - 44; }
  page.drawText(label, { x, y, size: SIZE, font: helvBold, color: rgb(0.15, 0.15, 0.15) });
  let cursorX = x + helvBold.widthOfTextAtSize(label, SIZE);

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const sep = i < items.length - 1 ? ', ' : '';
    const isMatched = matched.has(item.toLowerCase());
    const font = isMatched ? helvBold : helv;
    const color = isMatched ? rgb(0.05, 0.05, 0.05) : rgb(0.3, 0.3, 0.3);

    const sepWidth = helv.widthOfTextAtSize(sep, SIZE);
    const isLong = font.widthOfTextAtSize(item, SIZE) > maxWidth - INDENT;

    // A skill stays on one line, unless it's a whole sentence.
    for (const part of isLong ? wrap(item, font, SIZE, maxWidth - INDENT) : [item]) {
      const partWidth = font.widthOfTextAtSize(part, SIZE);
      if (cursorX + partWidth > x + maxWidth) {
        y -= LINE_HEIGHT;
        cursorX = x + INDENT;
        if (y < 60) { page = doc.addPage([612, 792]); y = 792 - 44; }
      }
      page.drawText(part, { x: cursorX, y, size: SIZE, font, color });
      cursorX += partWidth;
    }
    if (sep) {
      page.drawText(sep, { x: cursorX, y, size: SIZE, font: helv, color: rgb(0.3, 0.3, 0.3) });
      cursorX += sepWidth;
    }
  }
  return { page, y: y - LINE_HEIGHT };
}
