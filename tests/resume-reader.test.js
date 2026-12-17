import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crc32, deflateRawSync } from 'node:zlib';
import { getDocumentProxy } from 'unpdf';
import { buildResumePdf } from '../src/pdf.js';
import { DATE, RANGE, readFileLines } from '../src/resume-file.js';
import { readResumeFile, readResumeLines, yearsIn } from '../src/resume-reader.js';

const example = JSON.parse(readFileSync(new URL('../resume.example.json', import.meta.url), 'utf8'));

/** Lines as the files give them: "• " opens an item, and a number in front is the size of the type. */
const lines = (text) => text.trim().split('\n').map((l) => {
  const [, size, mark, rest] = /^\s*(?:(\d+)> )?(• )?(.*)$/.exec(l);
  return { text: rest.replace(/ {3,}/g, '\t'), size: Number(size) || 11, isItem: !!mark, indent: 0 };
});
const read = (text, links) => readResumeLines({ lines: lines(text), links }).resume;
const jobs = (text) => read(`Ana Lima\nExperience\n${text}`).experience.map((e) => [e.title, e.company, e.from, e.to, ...e.highlights]);

// --- files ---------------------------------------------------------------------------------------------------

test("Navlen's own PDF comes back as the resume it was made from", async () => {
  const { resume, notes } = await readResumeFile(await buildResumePdf({ resume: example, keywords: [] }));
  for (const key of ['name', 'email', 'phone', 'linkedin', 'location', 'yearsOfExperience', 'summary', 'skills', 'certifications']) {
    assert.deepEqual(resume[key], example[key], key);
  }
  assert.deepEqual(resume.experience.map(({ keywords, ...e }) => e), example.experience.map(({ keywords, ...e }) => e));
  assert.deepEqual(resume.education, example.education);
  assert.deepEqual(notes, []);
});

function zip(files) {
  const [local, central, at] = [[], [], { n: 0 }];
  for (const [name, text] of Object.entries(files)) {
    const [raw, title] = [Buffer.from(text), Buffer.from(name)];
    const data = deflateRawSync(raw);
    const [head, entry] = [Buffer.alloc(30), Buffer.alloc(46)];
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(8, 8); head.writeUInt32LE(crc32(raw), 14);
    head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(title.length, 26);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(raw.length, 24); entry.writeUInt16LE(title.length, 28); entry.writeUInt32LE(at.n, 42);
    local.push(head, title, data);
    central.push(entry, title);
    at.n += 30 + title.length + data.length;
  }
  const [directory, end] = [Buffer.concat(central), Buffer.alloc(22)];
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(at.n, 16);
  return Buffer.concat([...local, directory, end]);
}
const p = (text, style = '', more = '') => `<w:p><w:pPr><w:pStyle w:val="${style}"/>${more}<w:tabs><w:tab w:val="right" w:pos="9360"/></w:tabs></w:pPr>${text.split('\t').map((t) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`).join('<w:r><w:tab/></w:r>')}</w:p>`;
const item = (text) => p(text, 'ListParagraph', '<w:numPr><w:numId w:val="1"/></w:numPr>');

test('a Word file: styles, numbered lists, tables, text boxes, the page header and links', async () => {
  const box = (inside) => `<w:p><w:r><mc:AlternateContent><mc:Choice><w:txbxContent>${inside}</w:txbxContent></mc:Choice><mc:Fallback><w:txbxContent>${inside}</w:txbxContent></mc:Fallback></mc:AlternateContent></w:r></w:p>`;
  const body = [
    p('Profile', 'Heading1'), p('Backend engineer who likes small systems &amp; quiet nights.'),
    p('Work Experience', 'Heading1'), p('Senior Backend Engineer, Wawel Systems\tFeb 2021 – Present'), item('Split the order service in three.'), item('Brought the error rate under 0.1%.'),
    `<w:tbl><w:tr><w:tc>${p('Test Analyst')}${p('Shamrock Retail Ltd.')}</w:tc><w:tc>${p('01/2019 to 01/2021')}</w:tc></w:tr></w:tbl>`, p('Tested the tills.', 'ListBullet'),
    box(p('Key Skills') + p('Java • Kafka • Jenkins')),
  ].join('');
  const { resume } = await readResumeFile(zip({
    'word/document.xml': `<w:document><w:body>${body}</w:body></w:document>`,
    'word/header1.xml': `<w:hdr>${p('Marek Nowicki', 'Title')}${p('Kraków, Poland | +48 12 555 01 23 | marek@example.com | LinkedIn')}</w:hdr>`,
    'word/styles.xml': '<w:styles><w:style w:type="paragraph" w:styleId="Title"><w:rPr><w:sz w:val="56"/></w:rPr></w:style><w:style w:styleId="ListBullet"><w:pPr><w:numPr/><w:numPr></w:numPr></w:pPr></w:style></w:styles>',
    'word/_rels/document.xml.rels': '<Relationships><Relationship Target="https://www.linkedin.com/in/marek-demo" TargetMode="External"/></Relationships>',
  }));
  assert.deepEqual([resume.name, resume.email, resume.phone, resume.linkedin, resume.location], ['Marek Nowicki', 'marek@example.com', '+48 12 555 01 23', 'linkedin.com/in/marek-demo', 'Kraków, Poland']);
  assert.equal(resume.summary, 'Backend engineer who likes small systems & quiet nights.');
  assert.deepEqual(resume.skills, { Skills: ['Java', 'Kafka', 'Jenkins'] });
  assert.deepEqual(resume.experience.map((e) => [e.title, e.company, e.from, e.to, e.highlights.length]), [
    ['Senior Backend Engineer', 'Wawel Systems', 'Feb 2021', 'Present', 2], ['Test Analyst', 'Shamrock Retail Ltd.', 'Jan 2019', 'Jan 2021', 1],
  ]);
});

test('files that are no resume say what to do instead', async () => {
  const says = (file, what) => assert.rejects(() => readFileLines(file), (e) => e.constructor.name === 'ResumeError' && what.test(e.message));
  await says(null, /empty/);
  await says(Buffer.alloc(0), /empty/);
  await says(Buffer.from('x'), /PDF and Word/);
  await says(Buffer.from('just some text, longer than a header'), /PDF and Word/);
  await says(Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(64)]), /old Word format/);
  await says(Buffer.from('%PDF-1.7\nnot really'), /can't be read|no text/);
  await says(zip({ 'xl/workbook.xml': '<x/>' }), /PDF and Word/);
  await says(zip({ 'word/document.xml': '<w:document><w:body><w:p><w:r><w:drawing/></w:r></w:p></w:body></w:document>' }), /only a picture/);
  await says(Buffer.concat([Buffer.from('504b0304', 'hex'), Buffer.alloc(40)]), /PDF and Word/);
});

// --- who you are -----------------------------------------------------------------------------------------------

test('the name: the largest line, a labelled one, never a title or "Curriculum Vitae"', () => {
  assert.equal(read('24> PRIYA O\'NEILL-RAMAN\n11> priya@example.com').name, "Priya O'Neill-Raman");
  assert.equal(read('24> Curriculum Vitae\nName: Ingrid Solheim\nAddress: Storgata 12, Oslo, Norway').name, 'Ingrid Solheim');
  assert.equal(read('Senior Software Engineer\nJuan de la Cruz\nMadrid, Spain').name, 'Juan de la Cruz');
  // LinkedIn's PDF starts with a column beside it.
  const r = read('13> Contact\nana@example.com\n13> Top Skills\nFigma\n26> Ana Lima\nDesigner at Maré\nLisbon, Portugal\n15> Experience\nMaré\nDesigner\nMarch 2023 - Present (3 years 10 months)');
  assert.deepEqual([r.name, r.location, r.skills.Skills], ['Ana Lima', 'Lisbon, Portugal', ['Figma']]);
});

test('where you live, with the country added where it is certain', () => {
  const place = (text) => read(`Ana Lima\n${text}`).location;
  assert.equal(place('Lisbon, Portugal | ana@example.com'), 'Lisbon, Portugal');
  assert.equal(place('12 High Street, Leeds, United Kingdom'), 'Leeds, United Kingdom');
  assert.equal(place('ana@example.com   Austin, TX'), 'Austin, TX, United States');
  assert.equal(place('ana@example.com   +351 21 555 0123'), '');
});

// --- jobs ----------------------------------------------------------------------------------------------------------

test('a job, however its title, employer and dates are laid out', () => {
  const want = ['Backend Engineer', 'Acme Pay', 'Mar 2022', 'Present', 'Built the payouts.'];
  for (const head of [
    'Backend Engineer, Acme Pay   Mar 2022 – Present', 'Acme Pay   March 2022 - present\nBackend Engineer', 'Backend Engineer\nAcme Pay | Berlin, Germany | 03/2022 – today',
    'Backend Engineer at Acme Pay (Mar 2022 – Present)', 'Mar 2022 – now\nBackend Engineer, Acme Pay', 'Acme Pay, Berlin, Germany\nBackend Engineer (Remote)\nSince March 2022',
    'Acme Pay — Backend Engineer — 2022-03 to current', 'Backend Engineer | Full-time\nAcme Pay\nMar 2022 – Present · 4 yrs 10 mos\nBerlin, Germany',
  ]) assert.deepEqual(jobs(`${head}\n• Built the payouts.`), [want], head);
});

test('several jobs, with and without points, and several titles at one employer', () => {
  assert.deepEqual(jobs('Engineer, Acme\n2019 – 2022\nDeveloper, Bolt\n2016 – 2018'), [['Engineer', 'Acme', '2019', '2022'], ['Developer', 'Bolt', '2016', '2018']]);
  assert.deepEqual(jobs(`Maré Systems   2016 – Present
Staff Engineer   Mar 2022 – Present
• Runs the roadmap.
Senior Engineer   Jan 2019 – Feb 2022
• Moved 60 services.
Ponte Digital, Porto, Portugal   Sep 2013 – May 2016
Junior Developer
• Built shops.`), [
    ['Staff Engineer', 'Maré Systems', 'Mar 2022', 'Present', 'Runs the roadmap.'], ['Senior Engineer', 'Maré Systems', 'Jan 2019', 'Feb 2022', 'Moved 60 services.'],
    ['Junior Developer', 'Ponte Digital', 'Sep 2013', 'May 2016', 'Built shops.'],
  ]);
  assert.deepEqual(jobs('2019 – present\nData Engineer, Fjord\nBuilds the pipelines behind the forecast.\n2015 – 2019\nSoftware Engineer, Nordlys\nWorked on the billing system.'), [
    ['Data Engineer', 'Fjord', '2019', 'Present', 'Builds the pipelines behind the forecast.'], ['Software Engineer', 'Nordlys', '2015', '2019', 'Worked on the billing system.'],
  ]);
});

test('a summer job has one date, and a line about the tools becomes its skills', () => {
  const [job] = read('Ana Lima\nExperience\nIntern, Acme   Summer 2022\n• Wrote reports in SQL.\nTechnologies: Python, dbt').experience;
  assert.deepEqual([job.from, job.to, job.keywords], ['Jun 2022', 'Aug 2022', ['Python', 'dbt', 'SQL']]);
});

test('a job without an employer is kept, and said', () => {
  const { resume, notes } = readResumeLines({ lines: lines('Ana Lima\nExperience\nFreelance Developer   2020 – 2022\n• Made websites.') });
  assert.deepEqual([resume.experience[0].title, resume.experience[0].company], ['Freelance Developer', '']);
  assert.ok(notes.some((n) => n.at === 'experience' && /One job has no title or no employer/.test(n.text)));
});

test('years: overlapping jobs count once, gaps not at all', () => {
  const at = (y, m) => y * 12 + m;
  assert.equal(yearsIn([{ start: at(2018, 0), end: at(2019, 11) }, { start: at(2019, 0), end: at(2020, 11) }, { start: at(2024, 0), end: at(2024, 11) }]), 4);
  assert.equal(yearsIn([]), 0);
  assert.equal(read('Ana Lima\nSummary\nEngineer with 12+ years of experience.\nExperience\nEngineer, Acme   2020 – 2022').yearsOfExperience, 12, 'your own word goes first');
});

test('dates in the ways people write them', () => {
  for (const text of ['Mar 2022 – Present', 'March 2022 - June 2023', '03/2022 — 06/2023', '2019-03 to 2020-01', 'Sept. 2019 until now', 'Jan – Jun 2018', 'since 2020', '2019–2022', "Mar '19 – Jun '21"]) assert.match(text, RANGE, text);
  for (const text of ['from 20 to 40 people', 'Windows 2000', '10-12 engineers', 'a 2019 award']) assert.doesNotMatch(text, RANGE, text);
  assert.match('Issued Mar 2023', DATE);
});

// --- skills, schools, certificates ------------------------------------------------------------------------------------

test('skills: groups in a line, names over their lists, one to a line, spoken languages apart', () => {
  const skills = (text) => read(`Ana Lima\n${text}`).skills;
  assert.deepEqual(skills('SKILLS\nProgramming Languages: Go, SQL\nCloud & DevOps: AWS (S3, Lambda), Docker'), { languages: ['Go', 'SQL'], 'Cloud & DevOps': ['AWS (S3, Lambda)', 'Docker'] });
  assert.deepEqual(skills('Skills\nLanguages\nJava, Kotlin\nTools\nDocker, Kafka\nLanguages\nPolish (native), English'), { languages: ['Java', 'Kotlin'], Tools: ['Docker', 'Kafka'], 'Spoken languages': ['Polish (native)', 'English'] });
  assert.deepEqual(skills('Technical Skills\n• React\n• React\n• Node.js'), { Skills: ['React', 'Node.js'] });
});

test('without a list of skills, the ones your jobs name; without a summary, one from the facts', () => {
  const { resume, notes } = readResumeLines({ lines: lines('Ana Lima\nExperience\nBackend Engineer, Acme   Jan 2019 – Dec 2022\n• Built APIs in Go and PostgreSQL.') });
  assert.deepEqual(resume.skills, { Skills: ['Go', 'PostgreSQL'] });
  assert.equal(resume.summary, 'Backend Engineer with 4 years of experience in Go and PostgreSQL.');
  assert.deepEqual(notes.map((n) => n.at), ['skills', 'summary']);
});

test('schools and certificates', () => {
  const r = read(`Ana Lima
Education
MSc Computer Science, University of Trondheim   2010 – 2015
Universidade do Tejo
BSc Informatics
Expected Graduation: June 2008
GPA: 3.5
Certifications
• AWS Certified Developer – Associate, Amazon Web Services, Mar 2023
• Certified Kubernetes Administrator (CKA) — CNCF, 2022`);
  assert.deepEqual(r.education, [
    { degree: 'MSc Computer Science', institution: 'University of Trondheim', years: '2010 – 2015', note: '' },
    { degree: 'BSc Informatics', institution: 'Universidade do Tejo', years: 'Jun 2008', note: 'GPA: 3.5' },
  ]);
  assert.deepEqual(r.certifications.map((c) => [c.name, c.issuer, c.date]), [['AWS Certified Developer – Associate', 'Amazon Web Services', 'Mar 2023'], ['Certified Kubernetes Administrator (CKA)', 'CNCF', '2022']]);
  assert.deepEqual(read('Ana Lima\nCertifications\nScrum Fundamentals Certified\nScrumStudy | February 2024 | Credential ID: 1018118').certifications, [{ name: 'Scrum Fundamentals Certified', issuer: 'ScrumStudy', date: 'Feb 2024', credentialId: '1018118' }]);
});

test('what has no place in the resume is said, not dropped in silence', () => {
  const { notes } = readResumeLines({ lines: lines('Ana Lima\nSUMMARY\nDeveloper.\nPERSONAL PROJECTS\n• A game.\nINTERESTS\n• Chess') });
  assert.match(notes.at(-1).text, /^Not taken over: Personal projects\. /);
});

test('nothing people put in a resume makes it fail', () => {
  const words = ['Experience', 'SKILLS', 'Education', 'Languages', '2019 – 2022', 'Mar 2022 – Present', 'Engineer', 'Acme, Inc.', ',', '|', '()', '(((', '• •', 'a@b.co', '+1 555 010 0000', 'Summer 2022', '日本語', '\u{1f600}', ':', 'Tools:', 'ID: 1234', '–', "Mar '19", 'x'.repeat(400), 'University', 'BSc'];
  let seed = 7;
  const next = (n) => { seed = (seed * 16807) % 2147483647; return seed % n; };
  for (let round = 0; round < 400; round++) {
    const some = Array.from({ length: next(14) }, () => ({ text: Array.from({ length: 1 + next(4) }, () => words[next(words.length)]).join(['\t', ' ', ', '][next(3)]), size: [null, 11, 20][next(3)], isItem: !next(3), indent: next(3) * 10 }));
    const { resume } = readResumeLines({ lines: some });
    assert.ok(Array.isArray(resume.experience) && typeof resume.name === 'string');
  }
});

test('a PDF keeps a long name, long contact details and a skill that is a sentence on the page', async () => {
  const email = `${'maximiliana.alexandrowna.'.repeat(3)}@example.com`;
  const long = { ...example, name: `Maximiliana Alexandrowna ${'Wolfeschlegel'.repeat(5)}`, email, linkedin: `linkedin.com/in/${'a-long-path-'.repeat(12)}`, skills: { Tools: ['Everything there is to know about '.repeat(6).trim(), 'Git'] } };
  const pdf = await buildResumePdf({ resume: long, keywords: [] });
  const doc = await getDocumentProxy(new Uint8Array(pdf));
  const { items } = await (await doc.getPage(1)).getTextContent();
  const printed = items.filter((i) => i.str.trim()).map((i) => ({ text: i.str, right: i.transform[4] + i.width, y: i.transform[5] }));
  assert.ok(printed.every((l) => l.right < 612 - 36), 'nothing runs off the page');
  const contact = printed.filter((l) => /@example|\+27|a-long-path|Cape Town/.test(l.text));
  assert.ok(contact.length > 2 && contact.some((l) => l.text.startsWith(email)), 'the address is whole');
  const below = printed.find((l) => l.text === 'Summary').y;
  assert.ok(contact.every((l) => l.y > below + 11), 'and no line is printed over the heading under it');
  assert.equal((await readResumeFile(pdf)).resume.summary, example.summary);
});
