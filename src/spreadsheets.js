// Reads the two kinds of table governments publish, CSV and Excel (.xlsx), as rows of text.
import { decodeEntities } from './http.js';
import { unzip } from './unzip.js';

/** The rows of a CSV file, one at a time. A quoted cell may hold commas, line breaks and doubled quotes. */
export function* readCsv(text) {
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') {
      row.push(cell.replace(/\r$/, ''));
      yield row;
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) yield [...row, cell];
}

const xmlText = (xml) => decodeEntities(xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').replace(/<[^>]+>/g, ''));
/** A cell's column from its address: 0 for "A7", 27 for "AB7". */
const columnOf = (ref) => [...ref.replace(/\d+$/, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** The rows of an Excel file's first sheet. Empty cells are empty text. */
export function readXlsx(file) {
  const parts = unzip(file);
  const shared = [...(parts.get('xl/sharedStrings.xml')?.() ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => xmlText(m[1]));
  const sheet = parts.get('xl/worksheets/sheet1.xml')?.();
  if (!sheet) throw new Error('the Excel file has no first sheet');
  return [...sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(([, cells]) => {
    const row = [];
    for (const [, attributes, content = ''] of cells.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const type = /\bt="(\w+)"/.exec(attributes)?.[1];
      const value = type === 'inlineStr' ? content : /<v>([\s\S]*?)<\/v>/.exec(content)?.[1] ?? '';
      row[columnOf(/\br="([A-Z]+\d+)"/.exec(attributes)[1])] = type === 's' ? shared[Number(value)] : xmlText(value);
    }
    return Array.from(row, (v) => (v ?? '').trim());
  });
}
