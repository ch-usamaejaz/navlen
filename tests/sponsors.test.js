import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { isRecruiter, nameKeys } from '../src/company-names.js';
import { countriesIn } from '../src/countries.js';
import { readCsv, readXlsx } from '../src/spreadsheets.js';
import {
  SPONSOR_LISTS, americanEmployers, canadianEmployers, dutchEmployers, irishEmployers, ukEmployers,
} from '../src/sponsor-lists.js';
import { answersFor, inWords, sponsorNote } from '../src/sponsors.js';
import { analysisFilterSql, analysisSummaryLine } from '../src/analysis.js';

// --- company names ---------------------------------------------------------------------------

const share = (kind, a, b) => nameKeys(a).some((x) => nameKeys(b).some((y) => x[kind] === y[kind]));

test('company names: a legal form, a country, punctuation and accents make no difference', () => {
  for (const [posting, listed] of [
    ['Harbor & Pine', 'HARBOR AND PINE LIMITED'], ['Glasswing', 'Glasswing (UK) Limited'], ['Lumen Orchard', 'LUMEN ORCHARD U.S.A. INC.'],
    ['Café Lumière', 'CAFE LUMIERE B.V.'], ['The Quill', 'Quill Ltd'], ['Kestrel Ledger, Inc.', 'KESTREL LEDGER LLC'], ['QuayWorks', 'Quay Works N.V.'],
  ]) assert.ok(share('exact', posting, listed), `${posting} = ${listed}`);
});

test('company names: the name after "trading as" or in brackets counts too', () => {
  assert.ok(share('exact', 'Toastling', 'Crumb Holdings UK Limited T/A Toastling'));
  assert.ok(share('exact', 'Handrail', 'BANISTER CORPORATION D B A HANDRAIL'));
  assert.ok(share('exact', 'Crumb', 'Crumb Ltd trading as Toastling'));
  assert.ok(share('exact', 'QWS', 'Quay Web Services (QWS)'));
});

test('company names: what companies add to their names makes it a maybe', () => {
  assert.ok(!share('exact', 'Wren', 'Wren Technologies Ltd'));
  assert.ok(share('close', 'Wren', 'Wren Technologies Ltd'));
  assert.ok(share('close', 'Wren Group', 'WREN LABS INC'));
  assert.ok(!share('close', 'Wren', 'Wrenfield Ltd'), 'part of a word is another name');
  assert.ok(!share('close', 'Bank of Orchards', 'Bank of Quays'));
  assert.deepEqual(nameKeys('Global Technologies Ltd'), [{ exact: 'globaltechnologies', close: 'globaltechnologies' }], 'a name of nothing but such words stays whole');
  for (const nothing of ['', null, 'Ltd', '(UK)']) assert.deepEqual(nameKeys(nothing), []);
});

test('company names: recruiters are told apart', () => {
  for (const name of ['Harbor Recruitment Ltd', 'Quay Staffing LLC', 'Pine Talent Partners']) assert.ok(isRecruiter(name), name);
  for (const name of ['Talented Pines', 'Harbor Labs', null]) assert.ok(!isRecruiter(name), String(name));
});

// --- where a job is ------------------------------------------------------------------------------

test('countriesIn: what follows a city decides which one it is', () => {
  const uk = 'United Kingdom';
  const us = 'United States';
  for (const [location, countries] of [
    ['London', [uk]], ['Cambridge, UK', [uk]], ['Cambridge, MA', [us]], ['London, ON, Canada', ['Canada']], ['Dublin, OH', [us]], ['Dublin, IE', ['Ireland']],
    ['Toronto, ON, CA', ['Canada']], ["St. John's, NL, Canada", ['Canada']], ['Utrecht, NL', ['Netherlands']], ['CA-Toronto', ['Canada']], ['San Francisco, CA', [us]], ['Portland, OR, or Remote in Canada', [us, 'Canada']],
    ['London, UK; New York City, NY', [uk, us]], ['London, New York, NY', [uk, us]], ['US / GB / NL / CA / FI', [us, uk, 'Netherlands', 'Canada']],
    ['Hilversum, Noord-Holland', ['Netherlands']], ['Belfast, Northern Ireland', [uk]], ['Sydney, New South Wales', []], ['Remote (U.S.)', [us]],
    ['Berlin, DE', []], ['Bengaluru, KA, IN', []], ['Remote', []], ['Contact us', []], [null, []],
  ]) assert.deepEqual(countriesIn(location).sort(), [...countries].sort(), String(location));
});

test('every sponsor list is of a country that locations are looked up for', () => {
  for (const l of SPONSOR_LISTS) assert.deepEqual(countriesIn(l.country), [l.country]);
});

// --- reading tables --------------------------------------------------------------------------------

test('readCsv: quoted cells, line breaks inside them and Windows line ends', () => {
  const text = '\uFEFFName,Town\r\n"Harbor, ""the"" Pine",London\r\n"Two\nlines",\r\nLast,Leeds';
  assert.deepEqual([...readCsv(text)], [['Name', 'Town'], ['Harbor, "the" Pine', 'London'], ['Two\nlines', ''], ['Last', 'Leeds']]);
});

/** A zip archive of these files, every other one packed. */
function zip(files) {
  const bodies = [];
  const directory = [];
  let offset = 0;
  Object.entries(files).forEach(([name, text], i) => {
    const packed = i % 2 === 0;
    const data = packed ? deflateRawSync(text) : Buffer.from(text);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(packed ? 8 : 0, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(text.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    directory.push(entry, Buffer.from(name));
    bodies.push(head, Buffer.from(name), data);
    offset += 30 + name.length + data.length;
  });
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...bodies, ...directory, end]);
}

test('readXlsx: shared, inline and plain cells, with the empty ones in between', () => {
  const file = zip({
    'xl/sharedStrings.xml': '<sst><si><t>Employer</t></si><si><r><t>Harbor </t></r><r><t>&amp; Pine</t></r></si></sst>',
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>
      <row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Total</t></is></c></row>
      <row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" s="3"/><c r="C2"><v>12</v></c></row>
      <row r="3"><c r="AB3"><v>7</v></c></row></sheetData></worksheet>`,
  });
  const rows = readXlsx(file);
  assert.deepEqual(rows.slice(0, 2), [['Employer', '', 'Total'], ['Harbor & Pine', '', '12']]);
  assert.equal(rows[2].length, 28);
  assert.equal(rows[2][27], '7');
  assert.throws(() => readXlsx(Buffer.from('<html>moved</html>')), /isn't an Excel file/);
});

// --- the official lists ----------------------------------------------------------------------------

test("the UK's list: only licences that let an employer take someone new on", () => {
  const csv = `Organisation Name,Town/City,County,Type & Rating,Route
Harbor & Pine Ltd ,London,,Worker (A rating),Skilled Worker
"Quay, Works Ltd",Leeds,,Worker (B rating),Skilled Worker
Glasswing Ltd,Bath,,Worker (A rating),Creative Worker
`;
  assert.deepEqual(ukEmployers(csv), [{ name: 'Harbor & Pine Ltd', place: 'London' }]);
  assert.throws(() => ukEmployers('Company,Place\nHarbor,London\n'), /no column like/);
});

test('the Dutch list: one employer per row of the page', () => {
  const html = '<table><tr><th scope="col">Organisation</th></tr><tr><th scope="row">Harbor &amp; Pine B.V.</th><td>12345678</td></tr></table>';
  assert.deepEqual(dutchEmployers(html), [{ name: 'Harbor & Pine B.V.' }]);
});

test('the Irish list: the totals are at the end one year and at the top another', () => {
  const thisYear = irishEmployers([
    ['Employer Name', 'Permits Issued Jan', 'Permits Issued Feb', 'Permits Issued Mar', 'Total'],
    ['Harbor Limited', '2', '', '', '2'], ['Total Glass Ltd', '', '1', '', '1'], ['Total', '2', '1', '0', '3'],
  ]);
  assert.deepEqual(thisYear, { employers: [{ name: 'Harbor Limited', permits: 2 }, { name: 'Total Glass Ltd', permits: 1 }], months: 2 });
  const lastYear = irishEmployers([
    ['Permits issued to companies'], ['', 'January', 'December', 'Grand Total'], ['Grand Total', '1,200', '3', '1,203'], ['Harbor Limited', '1,200', '3', '1,203'],
  ]);
  assert.deepEqual(lastYear, { employers: [{ name: 'Harbor Limited', permits: 1203 }], months: 12 });
});

test('the Canadian list: without farm work, low-wage jobs and the notes below the table', () => {
  const rows = [
    ['Employers Who Were Issued a Positive LMIA, April to June 2026'],
    ['Province/Territory', 'Program Stream', 'Employer', 'Address', 'Occupation', 'Incorporate Status', 'Approved LMIAs', 'Approved Positions'],
    ['Ontario', 'Global Talent Stream', 'Harbor Inc.', '', '21232-Software developers', '', '1', '3'],
    ['Ontario', 'High Wage', 'Quay Ltd.', '', '', '', '1', '2'],
    ['Alberta', 'Low Wage', 'Crumb Bakery', '', '', '', '1', '4'],
    ['Alberta', 'Primary Agriculture', 'Pine Farms', '', '', '', '1', '9'],
    ['4. Effective September 2024, NOC 2021 is being used.'],
  ];
  assert.deepEqual(canadianEmployers(rows), [{ name: 'Harbor Inc.', permits: 3 }, { name: 'Quay Ltd.', permits: 2 }]);
});

test('the US list: approvals for people new to the employer', () => {
  const csv = `Employer (Petitioner) Name,Fiscal Year   ,Industry (NAICS) Code,Measure Names,Petitioner City,Petitioner State,Petitioner Zip Code,Tax ID,Line by line,Measure Values
HARBOR INC,2026,,New Employment Approval,DALLAS,TX,75275,1,1,"1,204"
HARBOR INC,2026,,Change of Employer Approval,DALLAS,TX,75275,1,1,3
HARBOR INC,2026,,Continuation Approval,DALLAS,TX,75275,1,1,50
QUAY LLC,2026,,New Employment Approval,DALLAS,TX,75275,1,1,0
,2026,,New Employment Approval,,,,,1,2
`;
  assert.deepEqual(americanEmployers(csv), [{ name: 'HARBOR INC', permits: 1204 }, { name: 'HARBOR INC', permits: 3 }]);
});

// --- in words -----------------------------------------------------------------------------------------

const uk = { list: 'uk', found: 'same', name: 'Harbor & Pine Ltd', place: 'London', permits: null, since: null, asOf: '2026-12-10' };
const us = { list: 'us', found: 'same', name: 'HARBOR INC', place: null, permits: 12, since: '2024-10-01', asOf: '2026-09-30' };

test('inWords: says what the list shows, and no more', () => {
  assert.deepEqual(inWords(uk), { short: 'Can sponsor a visa', text: "Can sponsor a visa: Harbor & Pine Ltd (London) is on the UK's list of licensed sponsors" });
  assert.equal(inWords({ ...uk, found: 'close' }).text, "May be able to sponsor a visa: Harbor & Pine Ltd (London) is on the UK's list of licensed sponsors");
  assert.deepEqual(inWords({ ...uk, found: 'none', name: null }), { short: 'Not a listed visa sponsor', text: "Not on the UK's list of licensed sponsors under this name" });
  assert.deepEqual(inWords(us), {
    short: 'Has sponsored visas', text: 'Has sponsored visas: HARBOR INC was approved for 12 new H-1B hires between October 2024 and September 2026',
  });
  assert.match(inWords({ ...us, permits: 1 }).text, /for 1 new H-1B hire between/);
  // No permits so far isn't a no.
  assert.deepEqual(inWords({ ...us, found: 'none', name: null }), { short: '', text: 'No new H-1B hires approved under this name between October 2024 and September 2026' });
});

test('answersFor: the lists stay out of it when no visa is needed or the posting rules one out', () => {
  const answers = [{ found: 'same' }];
  assert.equal(answersFor(answers, { visaOutlook: 'likely', visaSignal: 'unknown' }), answers);
  assert.equal(answersFor(answers, { visaOutlook: null, visaSignal: 'unknown' }), answers, 'not scored in full yet');
  assert.deepEqual(answersFor(answers, { visaOutlook: 'not_needed' }), []);
  assert.deepEqual(answersFor(answers, { visaOutlook: 'excluded' }), []);
  assert.deepEqual(answersFor(answers, { visaOutlook: null, visaSignal: 'no_sponsorship' }), []);
  assert.deepEqual(answersFor(undefined, {}), []);
});

test('sponsorNote: your own mark first, then the list, and it says when the name only looks alike', () => {
  const answer = (row) => ({ found: row.found, ...inWords(row) });
  assert.match(sponsorNote([answer(uk)], true), /^YES \(on the curated list/);
  assert.match(sponsorNote([answer(uk)]), /^YES \(Can sponsor a visa: Harbor & Pine Ltd \(London\) is on the UK's list/);
  assert.match(sponsorNote([answer({ ...uk, found: 'close' })]), /^MAYBE \(.*if that is this company/);
  assert.match(sponsorNote([answer({ ...uk, found: 'none' })]), /^NO \(Not on the UK's list/);
  assert.match(sponsorNote(), /^NO \(not on the curated list; rely on what you know/);
});

test('the sponsor lists in the filter and the digest', () => {
  const params = [];
  assert.match(analysisFilterSql({ visa: 'listed' }, params).join(), /job_sponsors/);
  assert.deepEqual(params, []);
  const score = { visaOutlook: 'unlikely', locationFit: 'relocation', seniorityFit: 'match', missingSkills: [] };
  assert.equal(analysisSummaryLine(score, 'Can sponsor a visa'), 'Can sponsor a visa; relocation; no missing skills');
  assert.equal(analysisSummaryLine({ ...score, visaOutlook: 'offered' }, 'Can sponsor a visa'), 'Sponsorship offered; relocation; no missing skills');
  assert.equal(analysisSummaryLine(null, 'Can sponsor a visa'), 'Can sponsor a visa');
});
