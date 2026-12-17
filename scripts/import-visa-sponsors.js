// Marks companies from a JSON list as known visa sponsors (company_flags.visa_sponsor = 1).
// The scoring prompt tells Gemini when a job's company is on this list.
//   npm run import:visa-sponsors [-- path/to/file.json]
// The file is { "knownSponsors": ["Google", "Stripe", ...] }; default data/visa-sponsors.json.
// Companies you already marked as non-sponsors in the dashboard are left alone.
import { readFile } from 'node:fs/promises';
import { getDb, closeDb } from '../src/db.js';
import { normalizeCompany } from '../src/ranking.js';

const path = process.argv[2] || new URL('../data/visa-sponsors.json', import.meta.url);
const names = JSON.parse(await readFile(path, 'utf8')).knownSponsors || [];
const rows = new Map();
for (const name of names) {
  const key = normalizeCompany(name).replace(/\s+/g, ' ');
  if (key && !rows.has(key)) rows.set(key, String(name).trim());
}
const p = await getDb();
let added = 0;
for (const [key, company] of rows) {
  const [r] = await p.execute(
    `INSERT INTO company_flags (company_key, company, visa_sponsor) VALUES (?, ?, 1)
     ON DUPLICATE KEY UPDATE visa_sponsor = IFNULL(visa_sponsor, 1)`,
    [key, company]
  );
  if (r.affectedRows === 1) added += 1;
}
const [[{ n }]] = await p.query('SELECT COUNT(*) AS n FROM company_flags WHERE visa_sponsor = 1');
console.log(`${rows.size} names read, ${added} new; ${n} companies are now marked as visa sponsors.`);
await closeDb();
