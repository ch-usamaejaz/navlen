// A resume as a file: the lines of a PDF or a Word document, each a whole sentence or item again, whatever
// the width of the page was. Read on this computer; nothing is sent anywhere.
import { decodeEntities } from './http.js';
import { unzip } from './unzip.js';

export class ResumeError extends Error {}

/** What opens an item in a list. Word's own bullets come as characters without a name. */
const BULLET = /^\s*(?:[•●▪■◦○‣⁃∙·➢➤►▸✓✔❖◆»*\uf000-\uf0ff]|[-–—](?=\s)|o(?=\s+\p{Lu}))\s*/u;

const MONTH = String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?`;
const POINT = String.raw`(?:(?:\d{1,2}(?:st|nd|rd|th)?\s+)?${MONTH}(?:\s+\d{1,2},)?,?\s*(?:(?:19|20)\d{2}|['’]\d{2})|(?:spring|summer|fall|autumn|winter)\s+(?:19|20)\d{2}|(?:0?[1-9]|1[0-2])\s*[/.]\s*(?:19|20)\d{2}|(?:19|20)\d{2}[-/.](?:0[1-9]|1[0-2])(?!\d)|(?:19|20)\d{2})`;
const NOW = String.raw`(?:present|current(?:ly)?|now|today|ongoing|to date)`;
/** "Mar 2022 – Present", "03/2019 to 02/2022", "Jan – Jun 2018", "since 2020". */
export const RANGE = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:(?<from>${POINT}|${MONTH}(?=\s*[-–—−]\s*${MONTH}\s))\s*(?:[-–—−]+|to|until|till|through)\s*(?<to>${POINT}|${NOW})|since\s+(?<since>${POINT}))(?![\p{L}\p{N}])`, 'iu');
export const DATE = new RegExp(String.raw`(?<![\p{L}\p{N}])${POINT}(?![\p{L}\p{N}])`, 'iu');

const tidy = (text) => text.normalize('NFKC').replace(/[\u200b-\u200d\ufeff\u00ad]/g, '').replace(/[\u2010\u2011]/g, '-').replace(/(?<=[\p{L}\p{N}])--(?=[\p{L}\p{N}])/gu, '-').replace(/ *\t[\t ]*/g, '\t').replace(/ {2,}/g, ' ').trim();
/** "E X P E R I E N C E" is a word. */
const closeUp = (text) => (/^(?:\p{Lu}{1,2}[ \t]){3,}\p{Lu}{1,2}$/u.test(text) && text.split(/\s/).filter((w) => w.length === 1).length > 2 ? text.replace(/ /g, '').replace(/\t/g, ' ') : text);

/**
 * The lines of a resume: { lines: [{ text, size, isItem, indent }], links }. Some programs draw their bullets
 * as little pictures; then the indent, in points, is all that shows an item. Where the file leaves a wide gap, like
 * before a date on the right, the text has a tab. Links are the addresses behind words, like "LinkedIn".
 */
export async function readFileLines(file) {
  if (!file?.length) throw new ResumeError('The file is empty.');
  if (file.subarray(0, 1024).includes('%PDF-')) return readPdf(file);
  const start = file.subarray(0, 4).toString('hex');
  if (start === '504b0304') return readWord(file);
  if (start === 'd0cf11e0') throw new ResumeError('That is the old Word format. Open it in Word, save it as .docx or PDF, and upload that.');
  throw new ResumeError('Navlen reads PDF and Word files (.docx). Save your resume as one of those.');
}

// --- PDF ----------------------------------------------------------------------------------------------

async function readPdf(file) {
  const { getDocumentProxy } = await import('unpdf');
  let pdf;
  try {
    pdf = await getDocumentProxy(new Uint8Array(file), { verbosity: 0 });
  } catch (e) {
    throw new ResumeError(e?.name === 'PasswordException' ? 'This PDF has a password. Save it without one and upload that.' : "This PDF can't be read. Export it again, or upload the Word file.");
  }
  const links = [];
  const rows = [];
  try {
    for (let n = 1; n <= Math.min(pdf.numPages, 12); n++) {
      const page = await pdf.getPage(n);
      rows.push(...rowsOf((await page.getTextContent()).items, n));
      for (const a of await page.getAnnotations().catch(() => [])) if (a.url) links.push(a.url);
    }
  } finally { await pdf.destroy?.(); }
  if (rows.reduce((n, r) => n + r.text.length, 0) < 80) {
    throw new ResumeError("There's no text in this PDF, only a picture of it. Export it from the program you wrote it in, or upload the Word file.");
  }
  return { lines: unwrap(rows), links };
}

/** The rows of a page in the order they were written, which keeps two columns apart. */
function rowsOf(items, page) {
  const rows = [];
  let row = null;
  let spaced = false;
  for (const item of items) {
    if (typeof item.str !== 'string') continue;
    const [, skew, , , x, y] = item.transform;
    if (Math.abs(skew) > 0.01) continue; // text on its side
    if (!item.str.trim()) { spaced = true; continue; }
    const size = Math.abs(item.transform[3]) || item.height || 10;
    const gap = row ? x - row.end : 0;
    if (row && Math.abs(y - row.y) < Math.max(size, row.size) * 0.45 && gap > -size * 0.4) {
      row.text += (gap > size * 1.6 ? '\t' : gap > size * 0.14 || spaced ? ' ' : '') + item.str;
      if (row.textX == null && !BULLET.test(`${row.text} `.slice(0, 2))) row.textX = x;
      row.end = x + item.width;
      row.size = Math.max(row.size, size);
    } else {
      row = { page, x, y, end: x + item.width, size, text: item.str };
      rows.push(row);
    }
    spaced = /\s$/.test(item.str);
  }
  // Some programs write the dates on the right after everything else: back to the row they stand on.
  for (const r of [...rows]) {
    const text = tidy(r.text);
    if (!RANGE.test(text) || text.replace(RANGE, '').replace(/[()\s]/g, '')) continue;
    const beside = rows.find((o) => o !== r && Math.abs(o.y - r.y) < r.size * 0.5 && o.end < r.x && !o.text.includes('\t'));
    if (!beside || rows.indexOf(r) - rows.indexOf(beside) === 1) continue;
    beside.text += `\t${text}`;
    beside.end = r.end;
    rows.splice(rows.indexOf(r), 1);
  }
  return rows.map((r) => {
    const raw = r.text.replace(/^\s+/, '');
    const mark = BULLET.exec(raw)?.[0] ?? '';
    const rest = raw.slice(mark.length);
    return { ...r, isItem: !!mark, text: closeUp(tidy(rest)), textX: mark ? r.x + (r.end - r.x) * (mark.length / raw.length) : r.x, isBare: !!mark && !rest.trim() };
  }).filter((r) => r.text || r.isBare);
}

/** Rows that went on to the next one because the page was full are one line again. */
function unwrap(rows) {
  const lines = [];
  for (let i = 0; i < rows.length; i++) {
    const next = rows[i];
    const last = lines.at(-1);
    // A bullet that was written on its own belongs to the text after it.
    if (last?.isBare) { Object.assign(last, next, { x: last.x, textX: next.x, isItem: true, isBare: false }); continue; }
    if (last && goesOn(last, next, rows)) {
      last.text += (/[\p{L}\p{N}]-$/u.test(last.text) ? '' : ' ') + next.text;
      Object.assign(last, { end: next.end, y: next.y, page: next.page });
    } else lines.push({ ...next });
  }
  return lines.filter((l) => l.text).map(({ text, size, isItem, x }) => ({ text, size, isItem, indent: Math.round(x - Math.min(...rows.filter((r) => Math.abs(r.x - x) < 60).map((r) => r.x))) }));
}

function goesOn(line, next, rows) {
  if (next.isItem || next.isBare || line.text.includes('\t') || next.text.includes('\t') || RANGE.test(line.text) || RANGE.test(next.text)) return false;
  if (Math.abs(line.size - next.size) > 0.6) return false;
  if (/:/.test(line.text) && /^\p{Lu}[^:,.]{1,30}:\s/u.test(next.text)) return false; // the next group of skills
  const down = line.y - next.y;
  if (next.page === line.page ? down < next.size * 0.8 || down > next.size * 2.1 : next.page !== line.page + 1) return false;
  if (next.x < line.x - 2 || next.x > line.textX + next.size * 2) return false;
  if (line.isItem && next.x < line.textX - next.size * 0.6 && /^\p{Lu}/u.test(next.text) && /[.!]$/.test(line.text)) return false;
  // In a narrow column every row is nearly full, so the words themselves have to go on.
  if (line.text.length < 40 && !line.isItem && /^[\p{Lu}\d]/u.test(next.text) && !/(?:[,&/-]|\b(?:and|or|of|the|in|for|with|to|a))$/i.test(line.text)) return false;
  // Would the next word still have fitted? Then the row ended because the line did.
  const right = Math.max(...rows.filter((r) => r.page === line.page && Math.abs(r.x - line.x) < 80).map((r) => r.end));
  const word = next.text.split(' ')[0];
  const needs = ((next.end - next.x) * word.length) / next.text.length + next.size * 0.25;
  return line.end + needs > right - next.size * 0.4;
}

// --- Word ---------------------------------------------------------------------------------------------

function readWord(file) {
  let parts;
  try { parts = unzip(file, 'a Word file'); } catch { parts = new Map(); }
  const body = parts.get('word/document.xml')?.();
  if (!body) throw new ResumeError('Navlen reads PDF and Word files (.docx). Save your resume as one of those.');
  // Names and contact details are sometimes in the page's header.
  const headers = [...parts.keys()].filter((name) => /^word\/header\d*\.xml$/.test(name)).map((name) => parts.get(name)());
  const styles = new Map([...(parts.get('word/styles.xml')?.() ?? '').matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g)]
    .map(([, id, xml]) => [id, { isItem: /<w:numPr>/.test(xml), size: sizeIn(xml) }]));
  const lines = [...new Set(headers), body].flatMap((xml) => paragraphsOf(xml, styles));
  if (lines.reduce((n, l) => n + l.text.length, 0) < 80) throw new ResumeError("There's no text in this file, only a picture of it. Save it again with the text in it.");
  const links = [...parts.keys()].filter((name) => /^word\/_rels\/.*\.rels$/.test(name))
    .flatMap((name) => [...parts.get(name)().matchAll(/Target="((?:https?:|mailto:)[^"]+)"/g)].map((m) => decodeEntities(m[1])));
  return { lines, links };
}

const sizeIn = (xml) => Math.max(0, ...[...xml.matchAll(/<w:sz w:val="(\d+)"/g)].map((m) => Number(m[1]) / 2)) || null;

function paragraphsOf(xml, styles) {
  const lines = [];
  const open = []; // a text box is a paragraph inside another
  // A text box is there twice, the second time for old programs.
  const tokens = xml.replace(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g, '').matchAll(/<(\/?)([\w:]+)([^>]*?)(\/?)>|([^<]+)/g);
  let isText = false;
  for (const [, close, tag, attributes, single, text] of tokens) {
    const p = open.at(-1);
    if (text !== undefined) { if (isText && p) p.text += decodeEntities(text); continue; }
    const value = /w:val="([^"]*)"/.exec(attributes)?.[1];
    if (tag === 'w:p' && !close && !single) open.push({ text: '', size: null, isItem: false });
    else if (tag === 'w:p' && close) {
      open.pop();
      for (const part of p?.text.split('\n') ?? []) {
        const mark = BULLET.exec(part)?.[0] ?? '';
        const clean = closeUp(tidy(part.slice(mark.length)));
        if (clean) lines.push({ text: clean, size: p.size, isItem: p.isItem || !!mark, indent: 0 });
      }
    } else if (tag === 'w:t') isText = !close && !single;
    else if (!p || close) continue;
    else if (tag === 'w:tab' && !/w:(?:val|pos)=/.test(attributes)) p.text += '\t';
    else if (tag === 'w:br' || tag === 'w:cr') p.text += '\n';
    else if (tag === 'w:numPr') p.isItem = true;
    else if (tag === 'w:numId' && value === '0') p.isItem = false;
    else if (tag === 'w:pStyle') { p.isItem ||= !!styles.get(value)?.isItem; p.size ??= styles.get(value)?.size ?? null; } else if (tag === 'w:sz' && p.text === '') p.size = Math.max(p.size ?? 0, Number(value) / 2);
  }
  return lines;
}
