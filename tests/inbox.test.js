// What a mail in your Gmail means for your jobs. The companies are made up; the sentences are the kind employers send.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyEmail, daysToRead, isSensitiveEmail, norm, readMail } from '../src/inbox.js';

const job = (id, company, title, status = 'applied') => ({ id, company, title, status, normCompany: norm(company) });
const ATS = 'no-reply@ashbyhq.com';
const LINKEDIN = { fromName: 'LinkedIn', fromAddr: 'jobs-noreply@linkedin.com' };

test('the ways employers say no', () => {
  for (const text of [
    'Based on your responses, your application does not meet the required criteria for this role. As a result, we are unable to proceed further.',
    "Unfortunately, the position you've applied for has been filled and will be removed from our careers page shortly if it has not been removed already.",
    'After careful consideration, we have unfortunately decided to move forward in the selection process with other candidates whose profiles align more closely.',
    'We received applications from many qualified candidates and unfortunately are going in a direction that better fits our needs at this time.',
    "However, we've decided not to move forward with your application for this particular role.",
    'We’ve determined there isn’t an ideal fit, and we will not be moving forward with your candidacy.',
    'Dear Sam,&nbsp;we have decided to proceed with other candidates.',
  ]) assert.equal(classifyEmail('Thank you for applying', text)?.type, 'rejection', text);
});

test('sentences that only sound like a no', () => {
  for (const text of [
    'We received your application. If you are not selected for this position, keep an eye on our jobs page.',
    'We have received your application. Unfortunately, we are unable to reply to every applicant.',
    'Thank you for applying. Should your profile not be selected, we will keep it on file.',
  ]) assert.equal(classifyEmail('Thank you for applying', text)?.type, 'application_ack', text);
});

test("LinkedIn passes on the employer's answer in the HTML only, with other jobs below it", () => {
  const mail = {
    ...LINKEDIN, subject: 'Your application to Senior Frontend Engineer at Northlight | Energy',
    text: 'Your update from Northlight\n----------\nThis email was intended for Sam Rivera',
    html: '<p>Your update from Northlight</p><p>Unfortunately, we will not be moving forward with your application.</p><h2>Top jobs looking for your skills</h2><p>Backend Engineer, Copperkite</p>',
  };
  const jobs = [job(1, 'Copperkite', 'Backend Engineer'), job(2, 'Northlight', 'Senior Backend Engineer'), job(3, 'Northlight', 'Senior Frontend Engineer')];
  const read = readMail(mail, jobs);
  assert.equal(read.job.id, 3);
  assert.equal(read.newStatus, 'rejected_by_employer');
  assert.equal(readMail({ ...mail, html: '<p>Your application was viewed</p>' }, jobs).newStatus ?? null, null);
});

test("LinkedIn's confirmation counts for the role it names, not for the jobs it recommends", () => {
  const mail = { ...LINKEDIN, subject: 'Sam, your application was sent to Copperkite', text: 'Your application was sent to Copperkite\nLead Data Engineer\nCopperkite\nOslo\nView job: x\nSimilar: Senior Frontend Engineer' };
  assert.equal(readMail(mail, [job(1, 'Copperkite', 'Senior Frontend Engineer', 'new')]).newStatus, null);
  assert.equal(readMail(mail, [job(1, 'Copperkite', 'Senior Frontend Engineer', 'new'), job(2, 'Copperkite', 'Data Engineer', 'new')]).job.id, 2);
});

test('a no without the title counts when it can only be about one application', () => {
  const mail = { fromName: 'Saltmarsh Hiring Team', fromAddr: ATS, subject: 'Update from Saltmarsh', text: 'Unfortunately, the position you applied for has been filled.' };
  const one = [job(1, 'Saltmarsh', 'Senior Fullstack Engineer (Node)'), job(2, 'Saltmarsh', 'Data Engineer', 'new')];
  assert.deepEqual([readMail(mail, one).job.id, readMail(mail, one).newStatus], [1, 'rejected_by_employer']);
  const two = [...one, job(3, 'Saltmarsh | Games', 'Designer', 'no_answer')];
  assert.equal(readMail(mail, two).newStatus, null, 'it could be about either');
  for (const other of [
    { ...mail, subject: 'Your Application to Technical Lead at Saltmarsh' },
    { ...mail, text: 'Thank you for applying for the Technical Lead position. Unfortunately, we will not be moving forward.' },
  ]) assert.equal(readMail(other, one).newStatus, null, 'it names another role');
});

test("a second mail about a no doesn't go on to the next job like it", () => {
  const mail = { fromName: 'Copperkite', fromAddr: ATS, subject: 'Senior Frontend Engineer at Copperkite', text: 'We have decided not to proceed with your application.' };
  const read = readMail(mail, [job(1, 'Copperkite', 'Senior Frontend Engineer', 'rejected_by_employer'), job(2, 'Copperkite', 'Senior Frontend Engineer', 'new')]);
  assert.deepEqual([read.job.id, read.newStatus], [1, null]);
});

test('an answer after a long silence still moves the job', () => {
  const read = readMail({ fromName: 'Copperkite', fromAddr: 'mia@copperkite.example', subject: 'Frontend Engineer at Copperkite', text: 'We would like to schedule an interview with you.' },
    [job(1, 'Copperkite', 'Senior Frontend Engineer', 'no_answer')]);
  assert.equal(read.newStatus, 'interviewing');
});

test('a company called "Software Limited" isn\'t in every "Limited"', () => {
  const jobs = [job(1, 'Software Limited', 'Senior Software Engineer')];
  const no = { text: 'Unfortunately, we will not be moving forward with your application.' };
  assert.equal(readMail({ ...LINKEDIN, ...no, subject: 'Your application to Senior Software Engineer at Harbour People (Private) Limited' }, jobs), null);
  assert.equal(readMail({ ...LINKEDIN, ...no, subject: 'Your application to Senior Software Engineer at Software Limited' }, jobs).newStatus, 'rejected_by_employer');
  assert.equal(readMail({ fromName: 'Harbour Limited', fromAddr: 'hr@harbour.example', subject: 'Senior Software Engineer', ...no }, jobs), null);
});

test("a bank's mail is left alone, unless it is about your application", () => {
  assert.equal(isSensitiveEmail('Barclays', 'news@barclays.example', 'Your weekly summary'), true);
  assert.equal(isSensitiveEmail('Chase', 'info@chase.example', 'Your application for a credit card'), true);
  assert.equal(isSensitiveEmail('Barclays', 'no-reply@careers.barclays.example', 'Your application for our Full Stack Engineer role at Barclays'), false);
  assert.equal(isSensitiveEmail('Coinbase', 'no-reply@us.greenhouse-mail.io', 'Thank you for applying to Coinbase'), false);
  assert.equal(isSensitiveEmail('Coinbase', 'no-reply@us.greenhouse-mail.io', 'Your account statement'), true);
});

test('how far back the mail is read: to the last check that worked', () => {
  const now = new Date(2026, 11, 16, 22);
  assert.equal(daysToRead(null, { now }), 2);
  assert.equal(daysToRead(new Date(2026, 11, 16, 21), { now }), 2);
  assert.equal(daysToRead(new Date(2026, 11, 16, 21), { now, least: 3 }), 3);
  assert.equal(daysToRead(new Date(2026, 11, 8, 22), { now }), 9);
  assert.equal(daysToRead(new Date(2026, 5, 1), { now }), 30);
});

test('a confirmation that names no job is for the one you applied to there', () => {
  const mail = { fromName: 'Copperkite', fromAddr: ATS, subject: 'Thanks for applying to Copperkite', text: "Thanks for applying to Copperkite. We're really glad you're interested in the product we are building. Our team reviews every application." };
  const jobs = [job(1, 'Copperkite', 'Product Lead - Infrastructure', 'new'), job(2, 'Copperkite', 'API Engineer', 'applied')];
  assert.deepEqual([readMail(mail, jobs).job.id, readMail(mail, jobs).type], [2, 'application_ack']);
  const named = { ...mail, text: 'We received your application for the Data Engineer role at Copperkite.' };
  const read = readMail(named, [job(2, 'Copperkite', 'API Engineer', 'applied'), job(3, 'Copperkite', 'Data Engineer', 'new')]);
  assert.deepEqual([read.job.id, read.newStatus], [3, 'applied'], 'one it names is another application');
});
